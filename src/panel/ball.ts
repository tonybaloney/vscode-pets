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
var ballState: BallState;

var canvas: HTMLCanvasElement | null;
var ballRadius: number;
var floor: number;

// Max simultaneous balls (vscode-pets.maxBalls, 1-5). When the limit is reached,
// spawning a new ball removes the oldest one (issue #974).
let maxBalls: number = DEFAULT_MAX_BALLS;

export function setMaxBalls(n: number): void {
    maxBalls = clampMaxBalls(n);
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
}

// ---- TEMPORARY single-ball stand-ins for the multi-ball interface (#974).
// ---- Lynsey's multi-ball implementation replaces this whole block.
// ---- Keep the function names and signatures.

/** Creates a ball; a held ball is drawn but not thrown until released. */
export function spawnBall(
    cx: number,
    cy: number,
    vx: number,
    vy: number,
    held: boolean = false,
): BallState {
    if (ballState) {
        ballState.paused = true;
    }
    if (canvas) {
        canvas.style.display = 'block';
    }
    ballState = new BallState(cx, cy, vx, vy);
    if (held) {
        ballState.paused = true;
        drawBall();
    } else {
        throwBall();
    }
    return ballState;
}

/** Throws a held ball with the given velocity. */
export function releaseBall(ball: BallState, vx: number, vy: number): void {
    // A held ball replaced by another throw becomes the current ball again,
    // matching the old mouseup behavior.
    if (ball !== ballState) {
        if (ballState) {
            ballState.paused = true;
        }
        ballState = ball;
    }
    ball.vx = vx;
    ball.vy = vy;
    ball.paused = false;
    throwBall();
}

/** Redraws every active ball. */
export function drawBalls(): void {
    drawBall();
}

/** Stops every ball and hides the canvas. */
export function clearBalls(): void {
    if (ballState) {
        ballState.paused = true;
    }
    if (canvas) {
        canvas.style.display = 'none';
    }
}

/** Returns how many balls are active. */
export function activeBallCount(): number {
    if (ballState !== undefined) {
        return 1;
    }
    return 0;
}

/** Stops the given ball. */
export function removeBall(ball: BallState): void {
    if (ball === ballState) {
        ball.paused = true;
    }
}

// ---- End of TEMPORARY stand-ins.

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

export function throwBall() {
    if (!canvas) {
        return;
    }

    if (!ballState.paused) {
        requestAnimationFrame(throwBall);
    }

    // throttling the frame rate
    const now = Date.now();
    const elapsed = now - then;
    if (elapsed <= interval) {
        return;
    }
    then = now - (elapsed % interval);

    if (ballState.cx + ballRadius >= canvas.width) {
        ballState.vx = -ballState.vx * damping;
        ballState.cx = canvas.width - ballRadius;
    } else if (ballState.cx - ballRadius <= 0) {
        ballState.vx = -ballState.vx * damping;
        ballState.cx = ballRadius;
    }
    if (ballState.cy + ballRadius + floor >= canvas.height) {
        ballState.vy = -ballState.vy * damping;
        ballState.cy = canvas.height - ballRadius - floor;
        // traction here
        ballState.vx *= traction;
    } else if (ballState.cy - ballRadius <= 0) {
        ballState.vy = -ballState.vy * damping;
        ballState.cy = ballRadius;
    }

    ballState.vy += gravity;

    ballState.cx += ballState.vx;
    ballState.cy += ballState.vy;
    drawBall();
}

function drawBall() {
    if (!canvas) {
        return;
    }
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.beginPath();
    ctx.arc(ballState.cx, ballState.cy, ballRadius, 0, 2 * Math.PI, false);
    ctx.fillStyle = '#2ed851';
    ctx.fill();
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
