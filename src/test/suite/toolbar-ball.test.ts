import * as assert from 'assert';
import { readFileSync } from 'fs';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import {
    ColorThemeKind,
    PetColor,
    PetSize,
    PetType,
    Theme,
} from '../../common/types';

interface ToolbarManifest {
    contributes: {
        menus: {
            // eslint-disable-next-line @typescript-eslint/naming-convention
            'view/title': Array<{
                command: string;
                when: string;
                group: string;
            }>;
        };
        commands: Array<{
            command: string;
            icon?: { dark: string; light: string };
        }>;
        configuration: {
            properties: Record<
                string,
                {
                    type: string;
                    default: number;
                    minimum: number;
                    maximum: number;
                }
            >;
        }[];
    };
}

function withToolbarPanel(
    maxBalls: number,
    check: (panel: {
        throwBall: () => number;
        activeBallCount: () => number;
        updateMaxBalls: (maxBalls: number) => void;
        advanceFrame: () => void;
        drawnX: number[];
        drawnY: number[];
        window: JSDOM['window'];
    }) => void,
    viewport = { width: 1024, height: 768 },
): void {
    const dom = new JSDOM(`
        <canvas id="ballCanvas"></canvas>
        <div id="petsContainer"></div>
        <div id="foreground"></div>
        <div id="background"></div>
    `);
    const { window } = dom;
    Object.defineProperties(window, {
        innerWidth: { value: viewport.width },
        innerHeight: { value: viewport.height },
    });
    const canvas = window.document.querySelector('canvas');
    assert.ok(canvas);
    const drawnX: number[] = [];
    const drawnY: number[] = [];
    Object.defineProperty(canvas, 'getContext', {
        value: () => context,
    });
    const context = {
        canvas,
        clearRect: () => {
            drawnX.length = 0;
            drawnY.length = 0;
        },
        beginPath: () => {},
        arc: (x: number, y: number) => {
            drawnX.push(x);
            drawnY.push(y);
        },
        fill: () => {},
    };

    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 0;
    let now = 1000;
    const mockGlobals = {
        window,
        document: window.document,
        requestAnimationFrame: (callback: FrameRequestCallback) => {
            const id = nextFrameId++;
            frames.set(id, callback);
            return id;
        },
        cancelAnimationFrame: (id: number) => frames.delete(id),
    };
    const globals = Object.entries(mockGlobals);
    const originalGlobals = globals.map(([name]) =>
        Object.getOwnPropertyDescriptor(globalThis, name),
    );
    const originalNow = Date.now;
    // Reload both modules so the panel listener and the assertions share the
    // same isolated ball manager.
    const modulePaths = [
        require.resolve('../../panel/main'),
        require.resolve('../../panel/ball'),
    ];
    const originalModules = modulePaths.map((id) => require.cache[id]);
    let manager: typeof import('../../panel/ball') | undefined;

    try {
        for (const [name, value] of globals) {
            Object.defineProperty(globalThis, name, {
                configurable: true,
                writable: true,
                value,
            });
        }
        Date.now = () => now;
        for (const id of modulePaths) {
            delete require.cache[id];
        }
        const ball: typeof import('../../panel/ball') = require('../../panel/ball');
        manager = ball;
        const panel: typeof import('../../panel/main') = require('../../panel/main');
        panel.petPanelApp(
            'https://test.example',
            Theme.none,
            ColorThemeKind.dark,
            PetColor.black,
            PetSize.medium,
            PetType.cat,
            false,
            true,
            {
                getState: () => ({ petStates: [], petCounter: 1 }),
                setState: () => {},
                postMessage: () => {},
            },
            maxBalls,
        );

        check({
            throwBall: () => {
                window.dispatchEvent(
                    new window.MessageEvent('message', {
                        data: { command: 'throw-ball' },
                    }),
                );
                return ball.activeBallCount();
            },
            activeBallCount: () => ball.activeBallCount(),
            updateMaxBalls: (newMaxBalls: number) => {
                window.dispatchEvent(
                    new window.MessageEvent('message', {
                        data: {
                            command: 'set-max-balls',
                            maxBalls: newMaxBalls,
                        },
                    }),
                );
            },
            advanceFrame: () => {
                now += 50;
                const pending = [...frames.keys()];
                for (const id of pending) {
                    const callback = frames.get(id);
                    frames.delete(id);
                    callback?.(now);
                }
            },
            drawnX,
            drawnY,
            window,
        });
    } finally {
        try {
            manager?.clearBalls();
        } finally {
            frames.clear();
            window.close();
            modulePaths.forEach((id, index) => {
                const original = originalModules[index];
                if (original) {
                    require.cache[id] = original;
                } else {
                    delete require.cache[id];
                }
            });
            Date.now = originalNow;
            globals.forEach(([name], index) => {
                const descriptor = originalGlobals[index];
                if (descriptor) {
                    Object.defineProperty(globalThis, name, descriptor);
                } else {
                    Reflect.deleteProperty(globalThis, name);
                }
            });
        }
    }
}

suite('Toolbar ball integration', () => {
    test('Increasing maxBalls at runtime preserves the active ball and allows more throws', () => {
        withToolbarPanel(
            1,
            ({ throwBall, activeBallCount, updateMaxBalls }) => {
                assert.strictEqual(throwBall(), 1);
                updateMaxBalls(3);
                assert.strictEqual(activeBallCount(), 1);

                assert.strictEqual(throwBall(), 2);
                assert.strictEqual(throwBall(), 3);
                assert.strictEqual(activeBallCount(), 3);
            },
        );
    });

    test('The maxBalls setting defaults to one and is constrained to one through five', () => {
        const manifest: ToolbarManifest = JSON.parse(
            readFileSync(
                path.resolve(__dirname, '../../../package.json'),
                'utf8',
            ),
        );
        const setting =
            manifest.contributes.configuration[0].properties[
                'vscode-pets.maxBalls'
            ];

        assert.deepStrictEqual(setting, {
            type: 'integer',
            default: 1,
            minimum: 1,
            maximum: 5,
            description: '%vscode-pets.maxBalls.description%',
        });
    });

    for (const { configured, effective } of [
        { configured: 1, effective: 1 },
        { configured: 3, effective: 3 },
        { configured: 5, effective: 5 },
        { configured: 0, effective: 1 },
        { configured: 6, effective: 5 },
    ]) {
        test(`A live maxBalls update to ${configured} applies an effective limit of ${effective}`, () => {
            withToolbarPanel(
                5,
                ({ throwBall, activeBallCount, updateMaxBalls }) => {
                    for (let count = 1; count <= 5; count++) {
                        assert.strictEqual(throwBall(), count);
                    }

                    updateMaxBalls(configured);
                    assert.strictEqual(activeBallCount(), effective);

                    assert.strictEqual(throwBall(), effective);
                },
            );
        });
    }

    for (const maxBalls of [1, 3]) {
        test(`Mouse and command throws share capacity ${maxBalls} through panel messages`, () => {
            withToolbarPanel(
                maxBalls,
                ({ throwBall, advanceFrame, drawnX, window }) => {
                    const enableMouse = (enabled: boolean) => {
                        window.dispatchEvent(
                            new window.MessageEvent('message', {
                                data: { command: 'throw-with-mouse', enabled },
                            }),
                        );
                    };
                    const mouse = (type: string, x = 50) => {
                        window.dispatchEvent(
                            new window.MouseEvent(type, {
                                clientX: x,
                                clientY: 50,
                            }),
                        );
                    };
                    enableMouse(true);
                    throwBall();
                    mouse('mousedown');
                    mouse('mousemove', 60);
                    assert.deepStrictEqual(
                        drawnX,
                        maxBalls === 1 ? [60] : [100, 60],
                    );
                    advanceFrame();
                    assert.deepStrictEqual(
                        drawnX,
                        maxBalls === 1 ? [60] : [104, 60],
                    );
                    throwBall();
                    if (maxBalls === 1) {
                        assert.strictEqual(window.onmousemove, null);
                        assert.strictEqual(window.onmouseup, null);
                    }
                    mouse('mouseup');
                    advanceFrame();
                    assert.deepStrictEqual(
                        drawnX,
                        maxBalls === 1 ? [104] : [108, 70, 100],
                    );

                    mouse('mousedown');
                    enableMouse(false);
                    assert.strictEqual(window.onmousedown, null);
                    assert.strictEqual(window.onmousemove, null);
                    assert.strictEqual(window.onmouseup, null);
                    assert.deepStrictEqual(
                        drawnX,
                        maxBalls === 1 ? [] : [70, 100],
                    );
                    mouse('mousemove', 90);
                    mouse('mouseup');
                    enableMouse(true);
                    enableMouse(true);
                    mouse('mousedown');
                    mouse('mouseup');
                    advanceFrame();
                    assert.deepStrictEqual(
                        drawnX,
                        maxBalls === 1 ? [50] : [80, 104, 50],
                    );
                },
            );
        });
    }

    test('The petsView circle throws a ball and the plus spawns a pet', () => {
        const manifest: ToolbarManifest = JSON.parse(
            readFileSync(
                path.resolve(__dirname, '../../../package.json'),
                'utf8',
            ),
        );
        const toolbar = manifest.contributes.menus['view/title'].filter(
            (item) => item.when === 'view == petsView',
        );
        for (const [command, group, icon] of [
            ['vscode-pets.throw-ball', 'navigation@2', 'circle-outline'],
            ['vscode-pets.spawn-pet', 'navigation@1', 'add'],
        ]) {
            assert.ok(
                toolbar.some(
                    (item) => item.command === command && item.group === group,
                ),
            );
            assert.deepStrictEqual(
                manifest.contributes.commands.find(
                    (item) => item.command === command,
                )?.icon,
                {
                    dark: `media/icon/dark-${icon}.svg`,
                    light: `media/icon/light-${icon}.svg`,
                },
            );
        }
    });

    test('With mouse throwing disabled, four toolbar throws reach capacity and evict the oldest', () => {
        withToolbarPanel(3, ({ throwBall, advanceFrame, drawnX, window }) => {
            assert.strictEqual(window.onmousedown, null);
            assert.strictEqual(throwBall(), 1);
            advanceFrame();
            assert.strictEqual(throwBall(), 2);
            advanceFrame();
            assert.strictEqual(throwBall(), 3);
            advanceFrame();
            assert.deepStrictEqual(drawnX, [112, 104, 96]);

            assert.strictEqual(throwBall(), 3);
            assert.deepStrictEqual(drawnX, [104, 96, 88]);
        });
    });

    test('Rapid toolbar throws stay distinguishable before and after a physics frame', () => {
        withToolbarPanel(5, ({ throwBall, advanceFrame, drawnX }) => {
            assert.strictEqual(throwBall(), 1);
            assert.deepStrictEqual(drawnX, [100]);
            for (const count of [2, 3, 4, 5]) {
                assert.strictEqual(throwBall(), count);
            }
            assert.deepStrictEqual(drawnX, [100, 92, 108, 84, 116]);

            assert.strictEqual(throwBall(), 5);
            assert.deepStrictEqual(drawnX, [92, 108, 84, 116, 100]);

            advanceFrame();
            assert.deepStrictEqual(drawnX, [96, 112, 88, 120, 104]);
        });
    });

    test('A narrow canvas keeps rapid throws in bounds and reuses the evicted position', () => {
        withToolbarPanel(
            3,
            ({ throwBall, drawnX, drawnY }) => {
                assert.strictEqual(throwBall(), 1);
                assert.deepStrictEqual(drawnX, [24]);
                assert.strictEqual(throwBall(), 2);
                assert.strictEqual(throwBall(), 3);
                assert.deepStrictEqual(drawnX, [24, 16, 8]);
                assert.deepStrictEqual(drawnY, [36, 36, 36]);

                assert.strictEqual(throwBall(), 3);
                assert.deepStrictEqual(drawnX, [16, 8, 24]);
            },
            { width: 28, height: 40 },
        );
    });

    test('A cramped canvas uses the widest remaining gap when balls must overlap', () => {
        withToolbarPanel(
            3,
            ({ throwBall, drawnX }) => {
                throwBall();
                throwBall();
                assert.strictEqual(throwBall(), 3);
                assert.deepStrictEqual(drawnX, [16, 8, 12]);
            },
            { width: 20, height: 110 },
        );
    });

    test('A canvas smaller than a ball centers the throw on each axis', () => {
        withToolbarPanel(
            2,
            ({ throwBall, drawnX, drawnY }) => {
                throwBall();
                assert.strictEqual(throwBall(), 2);
                assert.deepStrictEqual(drawnX, [3, 3]);
                assert.deepStrictEqual(drawnY, [2, 2]);
            },
            { width: 6, height: 4 },
        );
    });

    test('A zero-sized canvas uses finite default launch coordinates', () => {
        withToolbarPanel(
            2,
            ({ throwBall, drawnX, drawnY }) => {
                throwBall();
                assert.strictEqual(throwBall(), 2);
                assert.deepStrictEqual(drawnX, [100, 100]);
                assert.deepStrictEqual(drawnY, [100, 100]);
            },
            { width: 0, height: 0 },
        );
    });

    test('At maxBalls one, a second toolbar throw replaces the first', () => {
        withToolbarPanel(1, ({ throwBall, advanceFrame, drawnX, drawnY }) => {
            assert.strictEqual(throwBall(), 1);
            advanceFrame();
            assert.deepStrictEqual(drawnX, [104]);

            assert.strictEqual(throwBall(), 1);
            assert.deepStrictEqual(drawnX, [100]);
            assert.deepStrictEqual(drawnY, [100]);
            advanceFrame();
            assert.deepStrictEqual(drawnX, [104]);
            assert.deepStrictEqual(drawnY, [105.6]);
        });
    });
});
