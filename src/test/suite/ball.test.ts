import * as assert from 'assert';
import { JSDOM } from 'jsdom';
import { PetSize } from '../../common/types';
import { Finley } from '../../panel/pets/finley';
import { ChaseState, FrameResult } from '../../panel/states';

suite('Multi-ball manager', () => {
    const modulePath = require.resolve('../../panel/ball');
    let manager: typeof import('../../panel/ball');
    let originalModule: NodeJS.Module | undefined;
    let dom: JSDOM;
    let canvas: HTMLCanvasElement;
    let now: number;
    let originalNow: typeof Date.now;
    let frames: Map<number, FrameRequestCallback>;
    let cancelledFrames: number[];
    let drawnCenters: number[][];
    let clearCount: number;
    let fillCount: number;
    let hasContext: boolean;
    const originalGlobals = new Map<string, PropertyDescriptor | undefined>();

    function mockGlobal(name: string, value: unknown): void {
        originalGlobals.set(
            name,
            Object.getOwnPropertyDescriptor(globalThis, name),
        );
        Object.defineProperty(globalThis, name, {
            configurable: true,
            writable: true,
            value,
        });
    }

    function advanceFrame(elapsed: number): void {
        now += elapsed;
        const pending = [...frames.keys()];
        for (const id of pending) {
            const callback = frames.get(id);
            frames.delete(id);
            callback?.(now);
        }
    }

    function assertRedraw(expectedCenters: number[][]): void {
        clearCount = 0;
        fillCount = 0;
        drawnCenters = [];
        manager.drawBalls();
        assert.strictEqual(clearCount, 1);
        assert.strictEqual(fillCount, expectedCenters.length);
        assert.deepStrictEqual(drawnCenters, expectedCenters);
    }

    setup(() => {
        dom = new JSDOM('<canvas id="ballCanvas"></canvas>');
        const fixture = dom.window.document.querySelector('canvas');
        assert.ok(fixture);
        canvas = fixture;
        frames = new Map();
        cancelledFrames = [];
        drawnCenters = [];
        clearCount = 0;
        fillCount = 0;
        hasContext = true;
        now = 1000;
        originalNow = Date.now;
        Date.now = () => now;

        const context = {
            clearRect: () => {
                clearCount++;
            },
            beginPath: () => {},
            arc: (x: number, y: number) => drawnCenters.push([x, y]),
            fill: () => {
                fillCount++;
            },
        };
        Object.defineProperty(canvas, 'getContext', {
            value: () => (hasContext ? context : null),
        });

        let nextId = 0;
        mockGlobal('document', dom.window.document);
        mockGlobal(
            'requestAnimationFrame',
            (callback: FrameRequestCallback) => {
                const id = nextId++;
                frames.set(id, callback);
                return id;
            },
        );
        mockGlobal('cancelAnimationFrame', (id: number) => {
            cancelledFrames.push(id);
            frames.delete(id);
        });

        // Isolate the module's private frame throttle and canvas as well as its
        // active balls. Preserve the instance used by other panel suites.
        originalModule = require.cache[modulePath];
        delete require.cache[modulePath];
        manager = require('../../panel/ball');
        manager.setupBallThrowing(canvas.id, PetSize.medium, 0);
    });

    teardown(() => {
        try {
            manager.clearBalls();
        } finally {
            frames.clear();
            if (originalModule) {
                require.cache[modulePath] = originalModule;
            } else {
                delete require.cache[modulePath];
            }
            Date.now = originalNow;
            for (const [name, descriptor] of originalGlobals) {
                if (descriptor) {
                    Object.defineProperty(globalThis, name, descriptor);
                } else {
                    Reflect.deleteProperty(globalThis, name);
                }
            }
            originalGlobals.clear();
            dom.window.close();
        }
    });

    test('At capacity one, a new ball replaces the previous ball', () => {
        manager.setMaxBalls(1);
        const first = manager.spawnBall(50, 50, 1, 0);
        const second = manager.spawnBall(60, 50, 2, 0);

        assert.strictEqual(manager.activeBallCount(), 1);
        assert.strictEqual(first.paused, true);
        assert.strictEqual(second.paused, false);
        assertRedraw([[60, 50]]);
    });

    test('Three independent balls coexist at capacity three', () => {
        manager.setMaxBalls(3);
        const balls = [50, 60, 70].map((x) => manager.spawnBall(x, 50, 1, 0));

        assert.strictEqual(manager.activeBallCount(), 3);
        assert.strictEqual(new Set(balls).size, 3);
        assert.ok(balls.every((ball) => !ball.paused));
        assertRedraw([
            [50, 50],
            [60, 50],
            [70, 50],
        ]);
    });

    test('A sixth ball evicts only the oldest, and lowering capacity trims immediately', () => {
        manager.setMaxBalls(5);
        const balls = [50, 60, 70, 80, 90, 100].map((x) =>
            manager.spawnBall(x, 50, 1, 0),
        );

        assert.strictEqual(manager.activeBallCount(), 5);
        assert.deepStrictEqual(
            balls.map((ball) => ball.paused),
            [true, false, false, false, false, false],
        );
        assertRedraw([
            [60, 50],
            [70, 50],
            [80, 50],
            [90, 50],
            [100, 50],
        ]);

        drawnCenters = [];
        manager.setMaxBalls(2);

        assert.strictEqual(manager.activeBallCount(), 2);
        assert.deepStrictEqual(
            balls.map((ball) => ball.paused),
            [true, true, true, true, false, false],
        );
        assert.deepStrictEqual(drawnCenters, [
            [90, 50],
            [100, 50],
        ]);
        assertRedraw([
            [90, 50],
            [100, 50],
        ]);
    });

    test('Increasing capacity preserves the same active ball objects', () => {
        manager.setMaxBalls(2);
        const moving = manager.spawnBall(50, 50, 2, 0);
        const held = manager.spawnBall(60, 50, 0, 0, true);

        manager.setMaxBalls(5);

        assert.strictEqual(manager.activeBallCount(), 2);
        manager.releaseBall(held, -3, 0);
        advanceFrame(50);
        assert.strictEqual(moving.cx, 52);
        assert.strictEqual(held.cx, 57);
    });

    test('Removal uses object identity and repeated removal leaves survivors visible', () => {
        manager.setMaxBalls(3);
        const first = manager.spawnBall(50, 50, 1, 0);
        const removed = manager.spawnBall(50, 50, 1, 0);
        const third = manager.spawnBall(70, 50, 1, 0);

        clearCount = 0;
        drawnCenters = [];
        manager.removeBall(removed);
        manager.removeBall(removed);
        manager.releaseBall(removed, 7, 8);

        assert.strictEqual(manager.activeBallCount(), 2);
        assert.strictEqual(removed.paused, true);
        assert.deepStrictEqual([removed.vx, removed.vy], [1, 0]);
        assert.strictEqual(first.paused, false);
        assert.strictEqual(third.paused, false);
        assert.strictEqual(canvas.style.display, 'block');
        assert.strictEqual(clearCount, 1);
        assert.deepStrictEqual(drawnCenters, [
            [50, 50],
            [70, 50],
        ]);
    });

    test('An evicted or cleared held ball cannot be released back into play', () => {
        manager.setMaxBalls(1);
        const evicted = manager.spawnBall(50, 50, 0, 0, true);
        const cleared = manager.spawnBall(60, 50, 0, 0, true);
        manager.releaseBall(evicted, 7, 8);

        assert.strictEqual(manager.activeBallCount(), 1);
        assertRedraw([[60, 50]]);

        manager.clearBalls();
        manager.releaseBall(cleared, 7, 8);

        assert.strictEqual(manager.activeBallCount(), 0);
        for (const ball of [evicted, cleared]) {
            assert.strictEqual(ball.paused, true);
            assert.deepStrictEqual([ball.vx, ball.vy], [0, 0]);
        }
        assert.strictEqual(frames.size, 0);
        assertRedraw([]);
    });

    test('Clearing pauses moving balls, cancels their frame, and hides the canvas', () => {
        manager.setMaxBalls(2);
        const first = manager.spawnBall(50, 50, 1, 0);
        const second = manager.spawnBall(60, 50, 2, 0);
        const pending = [...frames.keys()];

        manager.clearBalls();

        assert.strictEqual(manager.activeBallCount(), 0);
        assert.ok(first.paused && second.paused);
        assert.strictEqual(canvas.style.display, 'none');
        assert.deepStrictEqual(cancelledFrames, pending);
        assert.strictEqual(frames.size, 0);
    });

    test('Rapid spawns share one loop with independent physics and one redraw per eligible frame', () => {
        manager.setMaxBalls(3);
        const first = manager.spawnBall(50, 50, 2, 3);
        const second = manager.spawnBall(70, 60, -4, -2);
        const third = manager.spawnBall(90, 50, 3, 0);
        assert.strictEqual(frames.size, 1);
        clearCount = 0;
        fillCount = 0;
        drawnCenters = [];

        advanceFrame(50);

        assert.strictEqual(clearCount, 1);
        assert.strictEqual(fillCount, 3);
        assert.strictEqual(frames.size, 1);
        assert.deepStrictEqual(drawnCenters, [
            [52, 53.6],
            [66, 58.6],
            [93, 50.6],
        ]);
        assert.deepStrictEqual([first.cx, second.cx, third.cx], [52, 66, 93]);

        advanceFrame(1);

        assert.strictEqual(clearCount, 1);
        assert.strictEqual(frames.size, 1);
        assert.deepStrictEqual([first.cx, second.cx, third.cx], [52, 66, 93]);
    });

    test('Only the first pet catches a shared target and the other ball keeps moving', () => {
        const createPet = (name: string) => {
            const image = document.createElement('img');
            image.width = 30;
            return new Finley(
                image,
                document.createElement('div'),
                document.createElement('div'),
                PetSize.small,
                50,
                0,
                '/finley/blue',
                0,
                name,
                2,
            );
        };
        const firstPet = createPet('First');
        const secondPet = createPet('Second');
        manager.setMaxBalls(2);
        const target = manager.spawnBall(
            firstPet.left + firstPet.speed / 2,
            canvas.height,
            1,
            0,
        );
        const survivor = manager.spawnBall(80, 60, 2, 0);
        secondPet.positionLeft(target.cx - secondPet.speed / 2);
        const firstChase = new ChaseState(
            firstPet,
            target,
            canvas,
            manager.removeBall,
        );
        const secondChase = new ChaseState(
            secondPet,
            target,
            canvas,
            manager.removeBall,
        );

        assert.strictEqual(firstChase.nextFrame(), FrameResult.stateComplete);
        assert.strictEqual(manager.activeBallCount(), 1);
        assert.strictEqual(target.paused, true);
        assert.strictEqual(survivor.paused, false);
        assert.strictEqual(canvas.style.display, 'block');
        assert.strictEqual(secondChase.nextFrame(), FrameResult.stateCancel);
        assert.strictEqual(manager.activeBallCount(), 1);
        assertRedraw([[80, 60]]);

        drawnCenters = [];
        advanceFrame(50);

        assert.strictEqual(survivor.cx, 82);
        assert.deepStrictEqual(drawnCenters, [[82, 60.6]]);
        assert.strictEqual(canvas.style.display, 'block');
        assert.strictEqual(frames.size, 1);
    });

    test('A held ball renders without moving and release applies its velocity', () => {
        manager.setMaxBalls(2);
        const held = manager.spawnBall(50, 50, 4, 5, true);
        assert.strictEqual(frames.size, 0);
        const moving = manager.spawnBall(70, 60, 2, 0);
        assertRedraw([
            [50, 50],
            [70, 60],
        ]);

        advanceFrame(50);

        assert.strictEqual(manager.activeBallCount(), 2);
        assert.deepStrictEqual([held.cx, held.cy], [50, 50]);
        assert.strictEqual(moving.cx, 72);
        manager.releaseBall(held, -3, 2);
        assert.strictEqual(held.paused, false);
        assert.deepStrictEqual([held.vx, held.vy], [-3, 2]);
        assert.strictEqual(frames.size, 1);

        advanceFrame(50);

        assert.deepStrictEqual([held.cx, held.cy], [47, 52.6]);
    });

    test('Removing the last moving ball cancels its frame while a held ball stays visible', () => {
        manager.setMaxBalls(2);
        const moving = manager.spawnBall(50, 50, 2, 0);
        const held = manager.spawnBall(60, 60, 0, 0, true);
        const pending = [...frames.keys()];

        manager.removeBall(moving);

        assert.strictEqual(pending.length, 1);
        assert.deepStrictEqual(cancelledFrames, pending);
        assert.strictEqual(frames.size, 0);
        assert.strictEqual(manager.activeBallCount(), 1);
        assert.strictEqual(canvas.style.display, 'block');
        assert.deepStrictEqual([held.cx, held.cy], [60, 60]);
        assertRedraw([[60, 60]]);
    });

    test('Drawing an empty collection clears the canvas without drawing a ball', () => {
        assert.strictEqual(manager.activeBallCount(), 0);
        assertRedraw([]);
        assert.strictEqual(canvas.style.display, 'none');
    });

    test('A missing canvas is safe during spawn, redraw, and clear', () => {
        manager.setupBallThrowing('missingCanvas', PetSize.medium, 0);
        assert.doesNotThrow(() => {
            manager.spawnBall(50, 50, 1, 0);
            manager.drawBalls();
            manager.clearBalls();
        });
        assert.strictEqual(frames.size, 0);
    });

    test('Recovering a canvas redraws active balls and resumes one animation loop', () => {
        manager.setupBallThrowing('missingCanvas', PetSize.medium, 0);
        manager.setMaxBalls(2);
        const moving = manager.spawnBall(50, 50, 2, 0);
        const held = manager.spawnBall(60, 60, 3, 4, true);
        assert.strictEqual(frames.size, 0);
        assert.deepStrictEqual(drawnCenters, []);

        manager.setupBallThrowing(canvas.id, PetSize.medium, 0);

        assert.strictEqual(manager.activeBallCount(), 2);
        assert.deepStrictEqual(drawnCenters, [
            [50, 50],
            [60, 60],
        ]);
        assert.strictEqual(canvas.style.display, 'block');
        assert.strictEqual(frames.size, 1);

        manager.setupBallThrowing(canvas.id, PetSize.medium, 0);
        assert.strictEqual(frames.size, 1);
        advanceFrame(50);

        assert.deepStrictEqual([moving.cx, moving.cy], [52, 50.6]);
        assert.deepStrictEqual(
            [held.cx, held.cy, held.vx, held.vy],
            [60, 60, 3, 4],
        );
        assert.strictEqual(held.paused, true);
        assert.strictEqual(frames.size, 1);
    });

    test('A missing 2D context is safe during animation and clear', () => {
        hasContext = false;
        assert.doesNotThrow(() => {
            manager.spawnBall(50, 50, 1, 0);
            advanceFrame(50);
            manager.drawBalls();
            manager.clearBalls();
        });
        assert.strictEqual(clearCount, 0);
        assert.strictEqual(canvas.style.display, 'none');
        assert.strictEqual(frames.size, 0);
    });
});
