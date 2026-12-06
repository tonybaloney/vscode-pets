import * as assert from 'assert';
import { JSDOM } from 'jsdom';
import { PetSize } from '../../common/types';
import { Finley } from '../../panel/pets/finley';
import { ChaseState, FrameResult, States } from '../../panel/states';

class TestFinley extends Finley {
    randomizeSpeed(speed: number): number {
        return speed;
    }
}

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

    function createChasingPet(
        name: string,
        left: number,
        speed = 2,
        { size = PetSize.small, width = 30, floor = 0 } = {},
    ) {
        const image = document.createElement('img');
        image.width = width;
        const pet = new TestFinley(
            image,
            document.createElement('div'),
            document.createElement('div'),
            size,
            left,
            floor,
            '/finley/blue',
            floor,
            name,
            speed,
        );
        return { pet, image };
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
        mockGlobal('window', dom.window);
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

    function mouse(type: string, x = 50, y = 50): void {
        window.dispatchEvent(
            new dom.window.MouseEvent(type, { clientX: x, clientY: y }),
        );
    }

    function assertDragFinished(): void {
        assert.strictEqual(window.onmousemove, null);
        assert.strictEqual(window.onmouseup, null);
    }

    test('Mouse dragging replaces the previous ball at capacity one and releases with the last movement', () => {
        const previous = manager.spawnBall(80, 60, 2, 0);
        manager.dynamicThrowOn();
        mouse('mousedown');
        assert.strictEqual(previous.paused, true);
        assert.strictEqual(manager.activeBallCount(), 1);
        assert.strictEqual(frames.size, 0);
        mouse('mousemove', 60, 55);
        mouse('mousemove', 64, 57);
        assertRedraw([[64, 57]]);
        mouse('mouseup', 64, 57);
        assertDragFinished();
        advanceFrame(50);
        assertRedraw([[68, 59.6]]);
    });

    test('Dragging moves only the held ball while other balls keep animating', () => {
        manager.setMaxBalls(3);
        const moving = manager.spawnBall(80, 60, 2, 0);
        manager.dynamicThrowOn();
        mouse('mousedown');
        mouse('mousemove', 60, 55);
        assertRedraw([
            [80, 60],
            [60, 55],
        ]);
        advanceFrame(50);
        assertRedraw([
            [82, 60.6],
            [60, 55],
        ]);
        assert.strictEqual(moving.paused, false);
        assert.strictEqual(frames.size, 1);
        const { pet } = createChasingPet('Mouse', 45);
        manager.chaseNearestBall(pet);
        assert.strictEqual(pet.chaseTarget, moving);
        mouse('mouseup');
        assertDragFinished();
        assert.strictEqual(frames.size, 1);
    });

    test('Releasing without movement starts with zero velocity and allows automatic targeting', () => {
        manager.dynamicThrowOn();
        mouse('mousedown');
        const { pet } = createChasingPet('Mouse', 45);
        manager.chaseNearestBall(pet);
        assert.strictEqual(Boolean(pet.chaseTarget), false);
        mouse('mouseup');
        manager.chaseNearestBall(pet);
        assert.ok(pet.chaseTarget);
        assert.strictEqual(pet.chaseTarget.vx, 0);
        assert.strictEqual(pet.chaseTarget.vy, 0);
        advanceFrame(50);
        assertRedraw([[50, 50.6]]);
    });

    test('Disabling during a drag removes only the held ball and re-enabling starts fresh', () => {
        manager.setMaxBalls(5);
        const moving = manager.spawnBall(80, 60, 2, 0);
        manager.dynamicThrowOn();
        mouse('mousedown');
        mouse('mousemove', 70, 65);
        manager.dynamicThrowOff();
        assertDragFinished();
        assert.strictEqual(window.onmousedown, null);
        assert.strictEqual(manager.activeBallCount(), 1);
        assert.strictEqual(moving.paused, false);
        mouse('mousemove', 90, 90);
        mouse('mouseup');
        mouse('mousedown');
        assertRedraw([[80, 60]]);
        advanceFrame(50);
        assertRedraw([[82, 60.6]]);
        manager.dynamicThrowOff();
        manager.dynamicThrowOn();
        manager.dynamicThrowOn();
        mouse('mousedown');
        assert.strictEqual(manager.activeBallCount(), 2);
        mouse('mouseup');
        assertDragFinished();
        advanceFrame(50);
        assertRedraw([
            [84, 60.6 + 1.2],
            [50, 50.6],
        ]);
        manager.dynamicThrowOff();
        assert.strictEqual(manager.activeBallCount(), 2);
    });

    test('A second mouse-down cancels the previous drag without leaving an orphaned ball', () => {
        manager.setMaxBalls(5);
        manager.dynamicThrowOn();
        mouse('mousedown');
        mouse('mousedown', 70, 60);
        assert.strictEqual(manager.activeBallCount(), 1);
        mouse('mouseup');
        advanceFrame(50);
        assertRedraw([[70, 60.6]]);
    });

    for (const removal of ['command', 'capacity', 'clear']) {
        test(`Removing a held ball via ${removal} immediately clears drag handlers`, () => {
            manager.setMaxBalls(2);
            manager.dynamicThrowOn();
            mouse('mousedown');
            manager.throwToolbarBall();
            if (removal === 'command') {
                manager.throwToolbarBall();
            } else if (removal === 'capacity') {
                manager.setMaxBalls(1);
            } else {
                manager.clearBalls();
            }
            assertDragFinished();
            const count = manager.activeBallCount();
            mouse('mousemove', 90, 90);
            mouse('mouseup');
            assert.strictEqual(manager.activeBallCount(), count);
            manager.dynamicThrowOff();
            assert.strictEqual(manager.activeBallCount(), count);
            manager.dynamicThrowOn();
            mouse('mousedown', 60, 60);
            mouse('mouseup');
            assertDragFinished();
            assert.ok(frames.size > 0);
        });
    }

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
        const { pet: firstPet } = createChasingPet('First', 50);
        const { pet: secondPet } = createChasingPet('Second', 50);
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

    test('Eligible pets select different nearest balls and keep valid targets', () => {
        manager.setMaxBalls(5);
        const { pet: leftPet } = createChasingPet('Left', 20);
        const { pet: rightPet } = createChasingPet('Right', 215);
        const { pet: stillPet } = createChasingPet('Still', 20, 0);
        const overhead = manager.spawnBall(35, 20, 0, 0);
        const left = manager.spawnBall(48, 146, 0, 0);
        const right = manager.spawnBall(232, 146, 0, 0);
        manager.spawnBall(35, 135, 0, 0, true);

        for (const pet of [leftPet, rightPet, stillPet]) {
            manager.chaseNearestBall(pet);
        }
        assert.strictEqual(leftPet.chaseTarget, left);
        assert.strictEqual(rightPet.chaseTarget, right);
        assert.strictEqual(stillPet.chaseTarget, undefined);

        const originalChase = leftPet.currentState;
        manager.throwToolbarBall();
        overhead.cx = 35;
        overhead.cy = 135;
        manager.chaseNearestBall(leftPet);
        assert.strictEqual(leftPet.chaseTarget, left);
        assert.strictEqual(leftPet.currentState, originalChase);
    });

    test('Pets reassign an evicted or removed target on the next targeting pass', () => {
        manager.setMaxBalls(2);
        const { pet } = createChasingPet('Finley', 20);
        const oldest = manager.spawnBall(35, 100, 0, 0);
        const remaining = manager.spawnBall(80, 100, 0, 0);
        manager.chaseNearestBall(pet);
        assert.strictEqual(pet.chaseTarget, oldest);

        const newest = manager.spawnBall(120, 100, 0, 0);
        assert.strictEqual(oldest.paused, true);
        manager.chaseNearestBall(pet);
        assert.strictEqual(pet.chaseTarget, remaining);

        manager.removeBall(remaining);
        manager.chaseNearestBall(pet);
        assert.strictEqual(pet.chaseTarget, newest);

        manager.removeBall(newest);
        manager.chaseNearestBall(pet);
        pet.nextFrame();
        assert.strictEqual(pet.chaseTarget, undefined);
        assert.notStrictEqual(pet.currentStateEnum, States.idleWithBall);
    });

    test('A restored chase without a live target resumes the pet’s normal state', () => {
        const { pet } = createChasingPet('Finley', 20);
        pet.recoverState({ currentStateEnum: States.chase });
        manager.chaseNearestBall(pet);
        pet.nextFrame();

        assert.strictEqual(pet.chaseTarget, undefined);
        assert.strictEqual(pet.currentStateEnum, pet.sequence.startingState);
    });

    test('A second pet reassigns after a shared target is caught', () => {
        manager.setMaxBalls(2);
        const { pet: first } = createChasingPet('First', 20);
        const { pet: second } = createChasingPet('Second', 20);
        const target = manager.spawnBall(35, canvas.height - 4, 0, 0);
        const remaining = manager.spawnBall(120, canvas.height - 4, 0, 0);
        manager.chaseNearestBall(first);
        manager.chaseNearestBall(second);
        assert.strictEqual(first.chaseTarget, target);
        assert.strictEqual(second.chaseTarget, target);

        first.nextFrame();
        manager.chaseNearestBall(second);

        assert.strictEqual(first.currentStateEnum, States.idleWithBall);
        assert.strictEqual(second.chaseTarget, remaining);
        assert.strictEqual(manager.activeBallCount(), 1);
    });

    for (const { edge, size, width, floor, radius } of [
        { edge: 'left', size: PetSize.small, width: 30, floor: 24, radius: 3 },
        {
            edge: 'right',
            size: PetSize.large,
            width: 110,
            floor: 60,
            radius: 8,
        },
    ]) {
        test(`An airborne ${edge}-edge ball keeps the pet in bounds and can be caught on the raised floor`, () => {
            canvas.width = 300;
            canvas.height = 240;
            manager.setupBallThrowing(canvas.id, size, floor);
            const boundary = edge === 'left' ? 0 : canvas.width - width;
            const inward = edge === 'left' ? 1 : -1;
            const { pet } = createChasingPet(
                'Finley',
                boundary + 5 * inward,
                2,
                {
                    size,
                    width,
                    floor,
                },
            );
            const ball = manager.spawnBall(
                edge === 'left' ? radius : canvas.width - radius,
                20,
                0,
                0,
            );
            manager.chaseNearestBall(pet);

            for (const distance of [3, 1, 0, 0]) {
                pet.nextFrame();
                assert.strictEqual(pet.left, boundary + distance * inward);
                assert.strictEqual(pet.chaseTarget, ball);
                assert.strictEqual(manager.activeBallCount(), 1);
            }

            ball.cy = canvas.height - floor - radius;
            pet.nextFrame();
            assert.strictEqual(pet.left, boundary);
            assert.strictEqual(manager.activeBallCount(), 0);
            assert.strictEqual(pet.currentStateEnum, States.idleWithBall);
        });
    }

    test('A canvas narrower than the pet keeps its chase position at zero', () => {
        canvas.width = 20;
        const { pet } = createChasingPet('Finley', 12);
        const ball = manager.spawnBall(4, 20, 0, 0);
        manager.chaseNearestBall(pet);
        pet.nextFrame();
        assert.strictEqual(pet.left, 0);
        assert.strictEqual(pet.chaseTarget, ball);

        ball.cy = canvas.height - 4;
        pet.nextFrame();
        assert.strictEqual(pet.left, 0);
        assert.strictEqual(manager.activeBallCount(), 0);
    });

    test('A pet finishes each caught-ball animation and clears stationary floor balls without new throws', () => {
        manager.setMaxBalls(2);
        const { pet, image } = createChasingPet('Finley', 20);
        const first = manager.spawnBall(35, canvas.height - 4, 0, 0);
        const second = manager.spawnBall(85, canvas.height - 4, 0, 0);
        const tick = () => {
            manager.chaseNearestBall(pet);
            pet.nextFrame();
        };

        tick();
        assert.strictEqual(first.paused, true);
        assert.strictEqual(manager.activeBallCount(), 1);
        assert.strictEqual(pet.currentStateEnum, States.idleWithBall);
        for (let frame = 0; frame < 30; frame++) {
            tick();
            assert.ok(image.src.endsWith('blue_with_ball_8fps.gif'));
            assert.strictEqual(pet.chaseTarget, undefined);
            assert.strictEqual(manager.activeBallCount(), 1);
        }
        tick();
        assert.notStrictEqual(pet.currentStateEnum, States.idleWithBall);
        tick();
        assert.strictEqual(pet.chaseTarget, second);
        for (
            let frame = 0;
            frame < 30 && manager.activeBallCount() > 0;
            frame++
        ) {
            tick();
        }
        assert.strictEqual(second.paused, true);
        assert.strictEqual(manager.activeBallCount(), 0);
        assert.strictEqual(pet.currentStateEnum, States.idleWithBall);
        assert.strictEqual(canvas.style.display, 'none');
        for (let frame = 0; frame < 32; frame++) {
            tick();
        }
        assert.strictEqual(pet.chaseTarget, undefined);
        assert.notStrictEqual(pet.currentStateEnum, States.idleWithBall);
        assert.ok(!image.src.endsWith('blue_with_ball_8fps.gif'));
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
