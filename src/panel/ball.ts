import { PetSize } from '../common/types';
import { PetElement } from './pets';
import { BallState } from './states';
import { clampMaxBalls, DEFAULT_MAX_BALLS } from '../common/balls';

/// Bouncing ball components, credit https://stackoverflow.com/a/29982343
const gravity: number = 0.6,
    damping: number = 0.9,
    traction: number = 0.8,
    interval: number = 1000 / 24; // msec for single frame
let then: number = 0; // last draw
const activeBalls: BallState[] = [];
let animationFrame: number | undefined;

var canvas: HTMLCanvasElement | null;
var ballRadius: number;
var floor: number;

// Max simultaneous balls (vscode-pets.maxBalls, 1-5). When the limit is reached,
// spawning a new ball removes the oldest one (issue #974).
let maxBalls: number = DEFAULT_MAX_BALLS;

export function setMaxBalls(n: number): void {
    maxBalls = clampMaxBalls(n);
    if (activeBalls.length > maxBalls) {
        removeOldestBalls(activeBalls.length - maxBalls);
        drawBalls();
        updateAnimation();
    }
}

export function getMaxBalls(): number {
    return maxBalls;
}

function calculateBallRadius(size: PetSize): number {
    if (size === PetSize.nano) {
        return 2;
    } else if (size === PetSize.small) {
        return 3;
    } else if (size === PetSize.medium) {
        return 4;
    } else if (size === PetSize.large) {
        return 8;
    } else {
        return 1; // Shrug
    }
}

export function setupBallThrowing(
    canvasName: string,
    petSize: PetSize,
    floor_: number,
): void {
    canvas = document.getElementById(canvasName) as HTMLCanvasElement;
    ballRadius = calculateBallRadius(petSize);
    floor = floor_;
    if (activeBalls.length > 0) {
        drawBalls();
        updateAnimation();
    }
}

function removeOldestBalls(count: number): void {
    for (const ball of activeBalls.splice(0, count)) {
        ball.paused = true;
    }
}

/** Creates a ball; a held ball is drawn but not thrown until released. */
export function spawnBall(
    cx: number,
    cy: number,
    vx: number,
    vy: number,
    held: boolean = false,
): BallState {
    const limit = getMaxBalls();
    if (activeBalls.length >= limit) {
        removeOldestBalls(activeBalls.length - limit + 1);
    }
    const ball = new BallState(cx, cy, vx, vy);
    ball.paused = held;
    activeBalls.push(ball);
    drawBalls();
    updateAnimation();
    return ball;
}

/** Throws a held ball with the given velocity. */
export function releaseBall(ball: BallState, vx: number, vy: number): void {
    if (!ball.paused || !activeBalls.includes(ball)) {
        return;
    }
    ball.vx = vx;
    ball.vy = vy;
    ball.paused = false;
    updateAnimation();
}

/** Redraws every active ball. */
export function drawBalls(): void {
    if (!canvas) {
        return;
    }
    canvas.style.display = activeBalls.length > 0 ? 'block' : 'none';
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2ed851';
    for (const ball of activeBalls) {
        ctx.beginPath();
        ctx.arc(ball.cx, ball.cy, ballRadius, 0, 2 * Math.PI, false);
        ctx.fill();
    }
}

/** Stops every ball and hides the canvas. */
export function clearBalls(): void {
    removeOldestBalls(activeBalls.length);
    drawBalls();
    updateAnimation();
}

/** Returns how many balls are active. */
export function activeBallCount(): number {
    return activeBalls.length;
}

/** Stops the given ball. */
export function removeBall(ball: BallState): void {
    const index = activeBalls.indexOf(ball);
    if (index === -1) {
        return;
    }
    ball.paused = true;
    activeBalls.splice(index, 1);
    drawBalls();
    updateAnimation();
}

export function dynamicThrowOn(pets: PetElement[]) {
    let startMouseX: number;
    let startMouseY: number;
    let endMouseX: number;
    let endMouseY: number;
    console.log('Enabling dynamic throw');
    window.onmousedown = (e) => {
        endMouseX = e.clientX;
        endMouseY = e.clientY;
        startMouseX = e.clientX;
        startMouseY = e.clientY;
        const held = spawnBall(e.clientX, e.clientY, 0, 0, true);

        pets.forEach((petEl) => {
            if (petEl.pet.canChase && canvas) {
                petEl.pet.chase(held, canvas);
            }
        });

        window.onmousemove = (ev) => {
            ev.preventDefault();
            startMouseX = endMouseX;
            startMouseY = endMouseY;
            endMouseX = ev.clientX;
            endMouseY = ev.clientY;
            held.cx = ev.clientX;
            held.cy = ev.clientY;
            drawBalls();
        };
        window.onmouseup = (ev) => {
            ev.preventDefault();
            window.onmouseup = null;
            window.onmousemove = null;

            pets.forEach((petEl) => {
                if (petEl.pet.canChase && canvas) {
                    petEl.pet.chase(held, canvas);
                }
            });
            releaseBall(held, endMouseX - startMouseX, endMouseY - startMouseY);
        };
    };
}

export function dynamicThrowOff() {
    console.log('Disabling dynamic throw');
    window.onmousedown = null;
    clearBalls();
}

function updateAnimation(): void {
    if (canvas && activeBalls.some((ball) => !ball.paused)) {
        if (animationFrame === undefined) {
            animationFrame = requestAnimationFrame(animateBalls);
        }
    } else if (animationFrame !== undefined) {
        cancelAnimationFrame(animationFrame);
        animationFrame = undefined;
    }
}

function animateBalls(): void {
    animationFrame = undefined;
    const now = Date.now();
    const elapsed = now - then;
    if (canvas && elapsed > interval) {
        then = now - (elapsed % interval);
        for (const ball of activeBalls) {
            if (!ball.paused) {
                updateBallPosition(ball, canvas);
            }
        }
        drawBalls();
    }
    updateAnimation();
}

function updateBallPosition(ball: BallState, canvas: HTMLCanvasElement): void {
    if (ball.cx + ballRadius >= canvas.width) {
        ball.vx = -ball.vx * damping;
        ball.cx = canvas.width - ballRadius;
    } else if (ball.cx - ballRadius <= 0) {
        ball.vx = -ball.vx * damping;
        ball.cx = ballRadius;
    }
    if (ball.cy + ballRadius + floor >= canvas.height) {
        ball.vy = -ball.vy * damping;
        ball.cy = canvas.height - ballRadius - floor;
        ball.vx *= traction;
    } else if (ball.cy - ballRadius <= 0) {
        ball.vy = -ball.vy * damping;
        ball.cy = ballRadius;
    }

    ball.vy += gravity;
    ball.cx += ball.vx;
    ball.cy += ball.vy;
}

export function throwAndChase(pets: PetElement[]) {
    const ball = spawnBall(100, 100, 4, 5);
    // Chase target selection may change with the multi-ball chase work (#974).
    pets.forEach((petEl) => {
        if (petEl.pet.canChase && canvas) {
            petEl.pet.chase(ball, canvas);
        }
    });
}
