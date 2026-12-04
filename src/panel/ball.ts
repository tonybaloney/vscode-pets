import { PetSize } from '../common/types';
import { BallState, IPetType } from './states';
import { clampMaxBalls, DEFAULT_MAX_BALLS } from '../common/balls';

/// Bouncing ball components, credit https://stackoverflow.com/a/29982343
const gravity: number = 0.6,
    damping: number = 0.9,
    traction: number = 0.8,
    interval: number = 1000 / 24; // msec for single frame
let then: number = 0; // last draw
const activeBalls: BallState[] = [];
let animationFrame: number | undefined;
let draggedBall: BallState | undefined;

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
        if (ball === draggedBall) {
            resetDrag();
        }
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
    if (ball === draggedBall) {
        resetDrag();
    }
    drawBalls();
    updateAnimation();
}

export function dynamicThrowOn() {
    let startMouseX: number;
    let startMouseY: number;
    let endMouseX: number;
    let endMouseY: number;
    console.log('Enabling dynamic throw');
    window.onmousedown = (e) => {
        cancelDrag();
        endMouseX = e.clientX;
        endMouseY = e.clientY;
        startMouseX = e.clientX;
        startMouseY = e.clientY;
        const held = spawnBall(e.clientX, e.clientY, 0, 0, true);
        draggedBall = held;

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
            resetDrag();

            releaseBall(held, endMouseX - startMouseX, endMouseY - startMouseY);
        };
    };
}

/** Detaches the current drag without changing any balls. */
function resetDrag(): void {
    window.onmouseup = null;
    window.onmousemove = null;
    draggedBall = undefined;
}

/** Cancels only the held ball; released balls keep moving. */
function cancelDrag(): void {
    const held = draggedBall;
    resetDrag();
    if (held) {
        removeBall(held);
    }
}

export function dynamicThrowOff() {
    console.log('Disabling dynamic throw');
    window.onmousedown = null;
    cancelDrag();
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

function clampLaunchCoordinate(position: number, extent: number): number {
    if (!Number.isFinite(extent) || extent <= 0) {
        return position;
    }
    const inset = Math.min(ballRadius, extent / 2);
    return Math.max(inset, Math.min(position, extent - inset));
}

function toolbarLaunchX(preferred: number, width: number): number {
    const anchor = clampLaunchCoordinate(preferred, width);
    const survivors = activeBalls.slice(
        Math.max(0, activeBalls.length - getMaxBalls() + 1),
    );
    if (survivors.length === 0 || !Number.isFinite(width) || width <= 0) {
        return anchor;
    }

    const diameter = 2 * ballRadius;
    const left = clampLaunchCoordinate(0, width);
    const right = clampLaunchCoordinate(width, width);
    const centers = survivors.map((ball) => ball.cx).sort((a, b) => a - b);
    const candidates = [anchor, left, right];
    for (const [index, center] of centers.entries()) {
        candidates.push(center - diameter, center + diameter);
        if (index > 0) {
            // The midpoint gives the most clearance when the gap is too small.
            candidates.push((centers[index - 1] + center) / 2);
        }
    }

    let launch = anchor;
    let bestClearance = 0;
    for (const candidate of candidates) {
        const x = Math.max(left, Math.min(candidate, right));
        const clearance = Math.min(
            diameter,
            ...centers.map((center) => Math.abs(center - x)),
        );
        if (
            clearance > bestClearance ||
            (clearance === bestClearance &&
                Math.abs(x - anchor) < Math.abs(launch - anchor))
        ) {
            launch = x;
            bestClearance = clearance;
        }
    }
    return launch;
}

export function throwToolbarBall() {
    const x = toolbarLaunchX(100, canvas?.width ?? 0);
    const y = clampLaunchCoordinate(100, canvas?.height ?? 0);
    spawnBall(x, y, 4, 5);
}

export function chaseNearestBall(pet: IPetType): void {
    if (!canvas || !pet.canAcquireBall) {
        return;
    }
    const target = pet.chaseTarget;
    if (target && !target.paused && activeBalls.includes(target)) {
        return;
    }

    const petX = pet.left + pet.width / 2;
    const petY = canvas.height - pet.bottom - pet.width / 2;
    let nearest: BallState | undefined;
    let nearestDistance = Infinity;
    for (const ball of activeBalls) {
        if (!ball.paused) {
            const distance = (ball.cx - petX) ** 2 + (ball.cy - petY) ** 2;
            if (distance < nearestDistance) {
                nearest = ball;
                nearestDistance = distance;
            }
        }
    }
    if (nearest) {
        pet.chase(nearest, canvas, removeBall);
    }
}
