// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import {readdirSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const CODE_DIRS = ['shared', 'shell', 'src'];
const CODE_FILES = ['extension.js', 'prefs.js'];

function walk(directory) {
    const files = [];
    for (const entry of readdirSync(directory)) {
        const full = path.join(directory, entry);
        if (statSync(full).isDirectory())
            files.push(...walk(full));
        else if (full.endsWith('.js') || full.endsWith('.gjs'))
            files.push(full);
    }
    return files;
}

function codeFiles() {
    const files = [];
    for (const directory of CODE_DIRS) {
        const full = path.join(ROOT, directory);
        try {
            files.push(...walk(full));
        } catch {
            // Directory is added with later commits.
        }
    }
    for (const file of CODE_FILES) {
        const full = path.join(ROOT, file);
        try {
            statSync(full);
            files.push(full);
        } catch {
            // Added with the shell modules.
        }
    }
    return files;
}

test('extension code does not reference network clients or clipboard logging helpers', () => {
    const forbidden = [
        [/gi:\/\/Soup/, 'Soup'],
        [/XMLHttpRequest/, 'XMLHttpRequest'],
        [/\bfetch\s*\(/, 'fetch'],
        [/child_process/, 'child_process'],
        [/console\.log\s*\(/, 'console.log'],
        [/https?:\/\//, 'URL'],
    ];
    for (const file of codeFiles()) {
        const text = readFileSync(file, 'utf8');
        for (const [pattern, label] of forbidden)
            assert.equal(pattern.test(text), false, `${file} contains ${label}`);
        if (text.includes('--report-path'))
            assert.match(text, /--report-path',\s*'-'|--report-path",\s*"-"/);
    }
});

test('scanner does not apply a process limit to the whole desktop user', () => {
    const scanner = readFileSync(path.join(ROOT, 'src/scanner.js'), 'utf8');
    assert.doesNotMatch(scanner, /--nproc|RLIMIT_NPROC|PRLIMIT_NPROC/);
});

test('ctrl+v is delivered as shift+insert and other chords lift their binding', () => {
    const controller = readFileSync(path.join(ROOT, 'shell/controller.js'), 'utf8');
    const keyReplay = readFileSync(path.join(ROOT, 'shell/keyReplay.js'), 'utf8');
    const replay = readFileSync(path.join(ROOT, 'shared/replay.js'), 'utf8');
    assert.match(controller, /queuePaste\(virtualDevice\)/);
    assert.match(controller, /deliveryPlan\(/);
    assert.match(controller, /deliverTrigger\(/);
    assert.match(replay, /mode: 'insert'/);
    assert.match(replay, /mode: 'trigger'/);
    assert.doesNotMatch(controller, /removeKeybinding\(op\.name\)|queueReplay/);
    assert.doesNotMatch(controller, /filter-keybinding/);
    assert.match(keyReplay, /modifiers:\s*\['shift'\]/);
    assert.match(keyReplay, /key:\s*'Insert'/);
});
