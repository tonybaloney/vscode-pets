export const DEFAULT_MAX_BALLS = 1;
export const MIN_MAX_BALLS = 1;
export const MAX_MAX_BALLS = 5;

// Normalize a vscode-pets.maxBalls value: non-numbers and NaN fall back to
// the default, everything else is floored and clamped to [MIN, MAX].
export function clampMaxBalls(value: unknown): number {
    if (typeof value !== 'number' || Number.isNaN(value)) {
        return DEFAULT_MAX_BALLS;
    }
    const whole = Math.floor(value);
    if (whole < MIN_MAX_BALLS) {
        return MIN_MAX_BALLS;
    }
    if (whole > MAX_MAX_BALLS) {
        return MAX_MAX_BALLS;
    }
    return whole;
}
