import * as assert from 'assert';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import * as path from 'path';
import { runInNewContext } from 'vm';
import * as vscode from 'vscode';
import { ExtPosition, PetColor, PetType } from '../../common/types';

const spawnPet = 'vscode-pets.spawn-pet';
const throwBall = 'vscode-pets.throw-ball';

interface PickerItem extends vscode.QuickPickItem {
    value: string;
}

function activatePicker(initialMaxBalls = 1, ...selections: string[]) {
    const commands = new Map<string, () => unknown>();
    const invocations: string[] = [];
    const pickers: PickerItem[][] = [];
    const inputBoxes: vscode.InputBoxOptions[] = [];
    const messages: unknown[] = [];
    const state = new Map<string, unknown>();
    let provider: vscode.WebviewViewProvider | undefined;
    let configurationChangeListener:
        ((event: vscode.ConfigurationChangeEvent) => void) | undefined;
    let configuredMaxBalls = initialMaxBalls;
    let resolvedWebviewHtml: string | undefined;
    const viewDisposed = new vscode.EventEmitter<void>();
    const disposable = () => new vscode.Disposable(() => {});
    function getState<T>(key: string): T | undefined;
    function getState<T>(key: string, fallback: T): T;
    function getState<T>(key: string, fallback?: T): T | undefined {
        return (state.get(key) as T | undefined) ?? fallback;
    }
    const executeCommand = async (id: string) => {
        invocations.push(id);
        await commands.get(id)?.();
    };
    const extensionPath = require.resolve('../../extension/extension');
    const requireExtensionDependency = createRequire(extensionPath);
    const extension = {} as typeof import('../../extension/extension');

    // Isolate activation so command registration and pet persistence stay
    // outside the live VS Code extension instance.
    runInNewContext(readFileSync(extensionPath, 'utf8'), {
        exports: extension,
        console,
        setInterval: () => 1,
        require(id: string) {
            if (id !== 'vscode') {
                return requireExtensionDependency(id);
            }
            return {
                ...vscode,
                commands: {
                    executeCommand,
                    registerCommand: (id: string, handler: () => unknown) => {
                        commands.set(id, handler);
                        return disposable();
                    },
                },
                window: {
                    activeColorTheme: vscode.window.activeColorTheme,
                    createStatusBarItem: () => ({
                        show: () => {},
                        dispose: () => {},
                    }),
                    onDidChangeActiveTextEditor: disposable,
                    onDidChangeTextEditorSelection: disposable,
                    registerWebviewPanelSerializer: disposable,
                    registerWebviewViewProvider: (
                        id: string,
                        registered: vscode.WebviewViewProvider,
                    ) => {
                        assert.strictEqual(id, 'petsView');
                        provider = registered;
                        return disposable();
                    },
                    showQuickPick: async (items: PickerItem[]) => {
                        pickers.push(items);
                        const selection = selections.shift();
                        return items.find((item) => item.value === selection);
                    },
                    showInputBox: async (options: vscode.InputBoxOptions) => {
                        inputBoxes.push(options);
                        return 'Toolbar Cat';
                    },
                },
                workspace: {
                    fs: vscode.workspace.fs,
                    getConfiguration: () => ({
                        get: (key: string, fallback: unknown) =>
                            key === 'position'
                                ? ExtPosition.explorer
                                : key === 'maxBalls'
                                  ? configuredMaxBalls
                                  : fallback,
                    }),
                    onDidChangeConfiguration: (
                        listener: (
                            event: vscode.ConfigurationChangeEvent,
                        ) => void,
                    ) => {
                        configurationChangeListener = listener;
                        return disposable();
                    },
                },
            };
        },
    });

    const context: Pick<
        vscode.ExtensionContext,
        'subscriptions' | 'extensionUri' | 'globalState'
    > = {
        subscriptions: [],
        extensionUri: vscode.Uri.file(path.resolve(__dirname, '../../..')),
        globalState: {
            keys: () => [...state.keys()],
            get: getState,
            update: async (key: string, value: unknown) => {
                state.set(key, value);
            },
            setKeysForSync: () => {},
        },
    };
    extension.activate(context as vscode.ExtensionContext);

    return {
        async resolveView() {
            assert.ok(provider);
            const webview: vscode.Webview = {
                html: '',
                options: {},
                asWebviewUri: (uri) => uri,
                cspSource: 'test-webview',
                onDidReceiveMessage: disposable,
                postMessage: async (message: unknown) => {
                    messages.push(message);
                    return true;
                },
            };
            const view: vscode.WebviewView = {
                viewType: 'petsView',
                visible: true,
                onDidDispose: viewDisposed.event,
                onDidChangeVisibility: disposable,
                show: () => {},
                webview,
            };
            const cancellation = new vscode.CancellationTokenSource();
            try {
                await provider.resolveWebviewView(
                    view,
                    { state: undefined },
                    cancellation.token,
                );
                resolvedWebviewHtml = webview.html;
            } finally {
                cancellation.dispose();
            }
        },
        closeView() {
            viewDisposed.fire();
            viewDisposed.dispose();
        },
        executeCommand,
        changeMaxBalls(value: number) {
            configuredMaxBalls = value;
            configurationChangeListener?.({
                affectsConfiguration: (section) =>
                    section === 'vscode-pets.maxBalls',
            } as vscode.ConfigurationChangeEvent);
        },
        getWebviewHtml: () => resolvedWebviewHtml,
        invocations,
        pickers,
        inputBoxes,
        messages,
        state,
    };
}

suite('Spawn picker ball option', () => {
    for (const { configured, effective } of [
        { configured: 1, effective: 1 },
        { configured: 3, effective: 3 },
        { configured: 5, effective: 5 },
        { configured: 0, effective: 1 },
        { configured: 6, effective: 5 },
    ]) {
        test(`Initial maxBalls ${configured} starts the webview with limit ${effective}`, async () => {
            const picker = activatePicker(configured);
            await picker.resolveView();
            try {
                assert.ok(
                    picker
                        .getWebviewHtml()
                        ?.includes(`undefined, ${effective});`),
                );
            } finally {
                picker.closeView();
            }
        });
    }

    test('A maxBalls configuration change is forwarded to the open webview', async () => {
        const picker = activatePicker();
        await picker.resolveView();
        try {
            picker.changeMaxBalls(3);

            assert.strictEqual(
                JSON.stringify(picker.messages),
                '[{"command":"set-max-balls","maxBalls":3}]',
            );
        } finally {
            picker.closeView();
        }
    });

    test('Ball appears in the picker and each selection sends one throw through the existing command', async () => {
        const picker = activatePicker(1, 'ball', 'ball');
        await picker.resolveView();
        try {
            await picker.executeCommand(spawnPet);
            await picker.executeCommand(spawnPet);

            assert.strictEqual(picker.pickers.length, 2);
            for (const items of picker.pickers) {
                const ball = items.find((item) => item.value === 'ball');
                assert.strictEqual(ball?.label, vscode.l10n.t('Ball'));
                assert.ok(items.some((item) => item.value === PetType.cat));
            }
            assert.strictEqual(picker.inputBoxes.length, 0);
            assert.strictEqual(picker.state.size, 0);
            assert.strictEqual(
                picker.invocations.filter((id) => id === throwBall).length,
                2,
            );
            assert.deepStrictEqual(
                picker.messages.map((message) => JSON.stringify(message)),
                ['{"command":"throw-ball"}', '{"command":"throw-ball"}'],
            );
        } finally {
            picker.closeView();
        }
    });

    test('Selecting a pet still prompts for its color and name and spawns it', async () => {
        const picker = activatePicker(1, PetType.cat, PetColor.black);
        await picker.resolveView();
        try {
            await picker.executeCommand(spawnPet);

            assert.strictEqual(picker.pickers.length, 2);
            assert.strictEqual(picker.inputBoxes.length, 1);
            assert.ok(!picker.invocations.includes(throwBall));
            assert.strictEqual(
                JSON.stringify(picker.messages[0]),
                '{"command":"spawn-pet","type":"cat","color":"black","name":"Toolbar Cat"}',
            );
            assert.strictEqual(
                JSON.stringify(
                    picker.state.get('vscode-pets.extra-pets.types'),
                ),
                '["cat"]',
            );
        } finally {
            picker.closeView();
        }
    });

    test('Canceling the picker sends no messages and persists nothing', async () => {
        const picker = activatePicker();
        await picker.resolveView();
        try {
            await picker.executeCommand(spawnPet);

            assert.strictEqual(picker.pickers.length, 1);
            assert.strictEqual(picker.inputBoxes.length, 0);
            assert.ok(!picker.invocations.includes(throwBall));
            assert.strictEqual(picker.messages.length, 0);
            assert.strictEqual(picker.state.size, 0);
        } finally {
            picker.closeView();
        }
    });

    test('Selecting Ball with an unresolved or disposed view is safe', async () => {
        const picker = activatePicker(1, 'ball', 'ball');
        await picker.executeCommand(spawnPet);
        await picker.resolveView();
        picker.closeView();
        await picker.executeCommand(spawnPet);

        assert.strictEqual(picker.pickers.length, 2);
        assert.strictEqual(picker.messages.length, 0);
        assert.strictEqual(picker.inputBoxes.length, 0);
        assert.strictEqual(picker.state.size, 0);
    });
});
