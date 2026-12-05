import * as assert from 'assert';
import * as vscode from 'vscode';
import { activate } from '../../extension/extension';

suite('Pet collection Settings Sync', () => {
    test('registers saved pet keys at activation without changing the collection', () => {
        let keys: readonly string[] = [];
        let writes = 0;
        const context = {
            subscriptions: [],
            globalState: {
                setKeysForSync: (value: readonly string[]) => {
                    keys = value;
                },
                update: async () => {
                    writes++;
                },
            },
        } as unknown as vscode.ExtensionContext;
        const stopActivation = new Error('Stop before registering commands');
        const commands: {
            registerCommand: typeof vscode.commands.registerCommand;
        } = vscode.commands;
        const registerCommand = commands.registerCommand;

        // The VS Code test host may already have activated the extension.
        // Stop before registering a duplicate command and verify startup alone.
        commands.registerCommand = () => {
            throw stopActivation;
        };
        try {
            assert.throws(
                () => activate(context),
                (error) => error === stopActivation,
            );
        } finally {
            commands.registerCommand = registerCommand;
        }

        assert.deepStrictEqual(keys, [
            'vscode-pets.extra-pets.types',
            'vscode-pets.extra-pets.colors',
            'vscode-pets.extra-pets.names',
        ]);
        assert.strictEqual(writes, 0);
    });
});
