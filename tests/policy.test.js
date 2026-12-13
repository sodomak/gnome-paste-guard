// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';

import {clampSuspendUntil, clampTimeoutSeconds} from '../shared/limits.js';
import {fingerprintParts, sha256Hex} from '../shared/sha256.js';
import {classifyMime, classifyOffers, hasPasswordManagerHint} from '../shared/mime.js';
import {interpretReport} from '../shared/report.js';
import {buildScanArgv, buildScanCommand, commandContainsPayload} from '../shared/command.js';
import {describeStatus, isOperational} from '../shared/status.js';
import {buildReplaySteps, deliveryPlan, triggerPressCount} from '../shared/replay.js';
import {
    acceleratorsConflict,
    acceleratorsEquivalent,
    isReservedReplayAccelerator,
    parseAccelerator,
} from '../shared/accelerator.js';
import {contextStillValid, decideConfirmation, decideInspection, decidePrompt, decideScanResult} from '../shared/decision.js';
import {REDACTED_MARKER, redactOffers, redactPasswordManagerTexts, redactText} from '../shared/redact.js';

test('sha256 matches the platform implementation', () => {
    for (const value of ['', 'abc', 'hello paste guard', 'a'.repeat(1000)]) {
        const bytes = new TextEncoder().encode(value);
        assert.equal(sha256Hex(bytes), createHash('sha256').update(bytes).digest('hex'));
    }
});

test('fingerprint changes when any representation changes', () => {
    const plain = new TextEncoder().encode('alpha');
    const html = new TextEncoder().encode('<b>alpha</b>');
    const first = fingerprintParts([
        {mime: 'text/plain', bytes: plain},
        {mime: 'text/html', bytes: html},
    ]);
    const swapped = fingerprintParts([
        {mime: 'text/html', bytes: html},
        {mime: 'text/plain', bytes: plain},
    ]);
    const changed = fingerprintParts([
        {mime: 'text/plain', bytes: plain},
        {mime: 'text/html', bytes: new TextEncoder().encode('<b>beta</b>')},
    ]);
    assert.equal(first, swapped);
    assert.notEqual(first, changed);
});

test('timeout and suspend values are clamped', () => {
    assert.equal(clampTimeoutSeconds(0), 1);
    assert.equal(clampTimeoutSeconds(3.9), 3);
    assert.equal(clampTimeoutSeconds(99), 10);
    assert.equal(clampTimeoutSeconds('nope'), 3);
    assert.equal(clampSuspendUntil(1000, 1000), 0);
    assert.equal(clampSuspendUntil(1000, 1300), 1300);
    assert.equal(clampSuspendUntil(1000, 1000 + (8 * 60 * 60)), 1000 + (4 * 60 * 60));
});

test('mime classification separates text, files, and unknown offers', () => {
    assert.equal(classifyMime('text/plain;charset=utf-8'), 'textual');
    assert.equal(classifyMime('text/html'), 'textual');
    assert.equal(classifyMime('TEXT/RTF'), 'textual');
    assert.equal(classifyMime('UTF8_STRING'), 'textual');
    assert.equal(classifyMime('COMPOUND_TEXT'), 'textual');
    assert.equal(classifyMime('text/uri-list'), 'textual');
    assert.equal(classifyMime('image/png'), 'non-text');
    assert.equal(classifyMime('x-special/gnome-copied-files'), 'non-text');
    assert.equal(classifyMime('application/octet-stream'), 'unknown');
    assert.equal(classifyMime('x-kde-passwordManagerHint'), 'non-text');

    assert.equal(classifyOffers([]).kind, 'empty');
    assert.equal(classifyOffers(['image/png']).kind, 'non-text');
    const mixed = classifyOffers(['image/png', 'text/html', 'text/plain']);
    assert.equal(mixed.kind, 'text');
    assert.deepEqual(mixed.textual, ['text/html', 'text/plain']);
    assert.equal(classifyOffers(['image/png', 'application/octet-stream']).kind, 'ambiguous');
    assert.equal(classifyOffers(['text/plain', 'application/x-unknown']).kind, 'text');
    assert.equal(classifyOffers(['text/plain;charset=utf-8', 'text/plain', 'x-kde-passwordManagerHint']).kind, 'text');
});

test('inspection fails closed for unread, oversized, or ambiguous text', () => {
    const text = classifyOffers(['text/plain', 'text/html']);
    const plain = new Uint8Array([1, 2, 3]);
    const html = new Uint8Array([4]);
    assert.equal(decideInspection({
        classification: text,
        reads: [
            {mime: 'text/plain', ok: true, bytes: plain},
            {mime: 'text/html', ok: true, bytes: html},
        ],
    }).action, 'scan');
    assert.equal(decideInspection({
        classification: text,
        reads: [{mime: 'text/plain', ok: true, bytes: plain}],
    }).reason, 'unreadable-offer');
    assert.equal(decideInspection({
        classification: classifyOffers(['image/png']),
        reads: [],
    }).action, 'passthrough');
    assert.equal(decideInspection({
        classification: classifyOffers(['text/plain', 'application/octet-stream']),
        reads: [{mime: 'text/plain', ok: true, bytes: plain}],
    }).action, 'scan');
    assert.equal(decideInspection({
        classification: classifyOffers(['application/octet-stream']),
        reads: [],
    }).reason, 'ambiguous-offer');
    assert.equal(decideInspection({
        classification: classifyOffers(['text/plain']),
        reads: [{mime: 'text/plain', ok: false, reason: 'clipboard-timeout', bytes: null}],
    }).reason, 'clipboard-timeout');
});

test('a clean sibling does not authorize a changed clipboard or window', () => {
    const start = {
        generation: 1,
        workspaceIndex: 0,
        windowId: 7,
        fingerprint: 'abc',
    };
    assert.equal(contextStillValid(start, {...start}), true);
    assert.equal(contextStillValid(start, {...start, fingerprint: 'def'}), false);
    assert.equal(contextStillValid(start, {...start, windowId: 8}), false);
    assert.equal(contextStillValid(start, {...start, workspaceIndex: 1}), false);
    assert.equal(contextStillValid(start, {...start, generation: 2}), false);
    assert.equal(decideScanResult('clean'), 'replay');
    assert.equal(decideScanResult('detection'), 'confirm');
    assert.equal(decideScanResult('failure'), 'fail');
    assert.equal(decidePrompt({scanClass: 'clean', passwordHint: false}), 'replay');
    assert.equal(decidePrompt({scanClass: 'clean', passwordHint: true}), 'confirm');
    assert.equal(decidePrompt({scanClass: 'detection', passwordHint: true}), 'confirm');
    assert.equal(decidePrompt({scanClass: 'failure', passwordHint: true}), 'fail');
    const hinted = classifyOffers(['text/plain', 'x-kde-passwordManagerHint']);
    assert.equal(hasPasswordManagerHint(hinted), true);
    assert.equal(hasPasswordManagerHint(classifyOffers(['text/plain'])), false);
    assert.equal(decideConfirmation({choice: 'replay', contextOk: true}), 'replay');
    assert.equal(decideConfirmation({choice: 'redact', contextOk: true}), 'redact');
    assert.equal(decideConfirmation({choice: 'replay', contextOk: false}), 'cancel');
    assert.equal(decideConfirmation({choice: 'redact', contextOk: false}), 'cancel');
    assert.equal(decideConfirmation({choice: 'cancel', contextOk: true}), 'cancel');
});

test('gitleaks reports distinguish clean, detection, and failure', () => {
    assert.equal(interpretReport({exitCode: 0, stdout: '[]\n'}).class, 'clean');
    assert.equal(interpretReport({exitCode: 0, stdout: '[]'}).class, 'clean');
    const detection = interpretReport({
        exitCode: 0,
        stdout: JSON.stringify([{
            RuleID: 'generic-api-key',
            Description: 'ignored',
            Secret: 'super-secret-value',
            Match: 'super-secret-value',
        }]),
    });
    assert.equal(detection.class, 'detection');
    assert.deepEqual(detection.ruleIds, ['generic-api-key']);
    assert.equal(JSON.stringify(detection).includes('super-secret-value'), false);
    assert.equal(interpretReport({
        exitCode: 1,
        stdout: JSON.stringify([{RuleID: 'not a safe id'}]),
    }).class, 'detection');
    assert.deepEqual(interpretReport({exitCode: 1, stdout: '[]'}).class, 'failure');
    assert.equal(interpretReport({exitCode: 2, stdout: '[]'}).reason, 'ambiguous-exit');
    assert.equal(interpretReport({exitCode: 0, stdout: ''}).reason, 'empty-output');
    assert.equal(interpretReport({exitCode: 0, stdout: '{'}).reason, 'malformed-output');
    assert.equal(interpretReport({exitCode: 0, stdout: 'null'}).reason, 'malformed-output');
    assert.equal(interpretReport({exitCode: 0, stdout: '[]', killed: true}).reason, 'killed');
    assert.equal(interpretReport({exitCode: 0, stdout: '[]', truncated: true}).reason, 'truncated-output');
});

test('scanner argv cannot carry clipboard text or a custom config', () => {
    const argv = buildScanCommand('/usr/bin/gitleaks', 3);
    const payload = 'token = synthetic-value-should-not-be-an-argument';
    assert.equal(commandContainsPayload(argv, payload), false);
    assert.equal(argv.includes('--config'), false);
    assert.equal(argv.includes('--report-path'), true);
    assert.equal(argv[argv.indexOf('--report-path') + 1], '-');
    assert.equal(argv.includes('--redact=0'), true);
    assert.equal(argv.includes('--ignore-gitleaks-allow'), true);
    assert.deepEqual(buildScanArgv(0).at(-3), '1');
    assert.equal(buildScanArgv(99).includes('10'), true);
});

test('protection status is operational only when interception is real', () => {
    const ready = {
        enabled: true,
        suspended: false,
        scanner: 'passed',
        shortcuts: [{configured: true, registered: true, verified: true, conflict: false}],
    };
    assert.equal(isOperational(describeStatus(ready)), true);
    assert.equal(describeStatus({...ready, enabled: false}).state, 'disabled');
    assert.equal(describeStatus({...ready, suspended: true}).state, 'suspended');
    assert.equal(describeStatus({...ready, scanner: 'pending'}).state, 'unavailable');
    assert.equal(describeStatus({...ready, scanner: 'failed'}).reason, 'scanner-failed');
    assert.equal(describeStatus({...ready, shortcuts: []}).state, 'not-configured');
    assert.equal(describeStatus({
        ...ready,
        shortcuts: [{configured: true, registered: false, verified: false, conflict: false}],
    }).reason, 'shortcut-failed');
    assert.equal(describeStatus({
        ...ready,
        shortcuts: [{configured: true, registered: true, verified: false, conflict: false}],
    }).reason, 'shortcut-unverified');
    assert.equal(describeStatus({
        ...ready,
        shortcuts: [{configured: true, registered: true, verified: true, conflict: true}],
    }).reason, 'shortcut-conflict');
});

test('replay emits one trigger press and preserves held modifiers', () => {
    const steps = buildReplaySteps({
        modifiers: ['control', 'shift'],
        key: 'v',
        heldModifiers: ['control'],
    });
    assert.equal(triggerPressCount(steps), 1);
    assert.equal(steps.filter(step => step.key === 'Control_L').length, 0);
    assert.equal(steps[0].key, 'Shift_L');
    assert.equal(steps.filter(step => step.trigger && step.phase === 'press').length, 1);

    const full = buildReplaySteps({modifiers: ['control'], key: 'v'});
    assert.equal(triggerPressCount(full), 1);
    assert.deepEqual(full[0], {key: 'Control_L', phase: 'press', trigger: false});
    assert.equal(full.at(-1).key, 'Control_L');

    const paste = buildReplaySteps({modifiers: ['shift'], key: 'Insert'});
    assert.deepEqual(paste, [
        {key: 'Shift_L', phase: 'press', trigger: false},
        {key: 'Insert', phase: 'press', trigger: true},
        {key: 'Insert', phase: 'release', trigger: true},
        {key: 'Shift_L', phase: 'release', trigger: false},
    ]);
});

test('ctrl+v is delivered as shift+insert and other triggers are replayed', () => {
    assert.deepEqual(deliveryPlan(parseAccelerator('<Control>v')), {
        mode: 'insert',
        modifiers: ['shift'],
        key: 'Insert',
    });
    assert.deepEqual(deliveryPlan(parseAccelerator('<Control><Shift>v')), {
        mode: 'trigger',
        modifiers: ['control', 'shift'],
        key: 'v',
    });
    assert.equal(deliveryPlan(null), null);
    assert.equal(deliveryPlan({modifiers: [], key: 'v'}), null);
});

test('redaction replaces every detected value and keeps the surrounding text', () => {
    assert.equal(redactText('token=abc secret abc', ['abc']), `token=${REDACTED_MARKER} secret ${REDACTED_MARKER}`);
    assert.equal(redactText('short and shorter', ['short', 'shorter']), `${REDACTED_MARKER} and ${REDACTED_MARKER}`);
    assert.equal(redactText('nothing', ['abc']), null);
    assert.equal(redactText(REDACTED_MARKER, [REDACTED_MARKER]), null);
    assert.equal(redactPasswordManagerTexts(['secret-value', 'secret-value']), REDACTED_MARKER);
    assert.equal(redactPasswordManagerTexts(['']), null);
    assert.equal(JSON.stringify(redactPasswordManagerTexts(['secret-value'])).includes('secret-value'), false);

    const report = JSON.stringify([{Match: 'SECRET', RuleID: 'generic-api-key', Secret: 'SECRET'}]);
    assert.equal(redactOffers(
        ['hello SECRET', '<b>SECRET</b>'],
        ['text/plain', 'text/html'],
        report,
    ), `hello ${REDACTED_MARKER}`);
    assert.equal(redactOffers(['<b>SECRET</b>'], ['text/html'], report), `<b>${REDACTED_MARKER}</b>`);
    assert.equal(redactOffers(['plain text'], ['text/plain'], report), null);
    assert.equal(JSON.stringify(redactOffers(
        ['hello SECRET'],
        ['text/plain'],
        report,
    )).includes('SECRET'), false);
});

test('accelerators require a modifier and do not treat empty as a binding', () => {
    assert.deepEqual(parseAccelerator('<Control>v'), {modifiers: ['control'], key: 'v'});
    assert.deepEqual(parseAccelerator('<Control><Shift>v'), {
        modifiers: ['control', 'shift'],
        key: 'v',
    });
    assert.equal(parseAccelerator(''), null);
    assert.equal(parseAccelerator('disabled'), null);
    assert.equal(parseAccelerator('v'), null);
    assert.equal(parseAccelerator('<Control>'), null);
    assert.equal(acceleratorsConflict('<Control>v', '<control>v'), true);
    assert.equal(acceleratorsConflict('<Control>v', '<Control><Shift>v'), false);
    assert.equal(acceleratorsEquivalent('<Control><Shift>v', '<Shift><Control>v'), true);
    assert.equal(acceleratorsEquivalent('<Primary>v', '<Control>v'), true);
    assert.equal(acceleratorsEquivalent('<Control>v', '<Control>c'), false);
    assert.equal(isReservedReplayAccelerator('<Shift>Insert'), true);
    assert.equal(isReservedReplayAccelerator('<SHIFT>Insert'), true);
    assert.equal(isReservedReplayAccelerator('<Control>v'), false);
});
