// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    acceleratorsEquivalent,
    isReservedReplayAccelerator,
    parseAccelerator,
} from '../shared/accelerator.js';
import {contextStillValid, decideConfirmation, decideInspection, decidePrompt} from '../shared/decision.js';
import {
    REPLAY_MODIFIER_POLL_MS,
    REPLAY_MODIFIER_WAIT_MS,
    REPLAY_UNBIND_MS,
    clampTimeoutSeconds,
} from '../shared/limits.js';
import {deliveryPlan} from '../shared/replay.js';
import {describeStatus} from '../shared/status.js';
import {hasPasswordManagerHint} from '../shared/mime.js';
import {redactPasswordManagerTexts} from '../shared/redact.js';
import {fingerprintParts, sha256Hex} from '../shared/sha256.js';
import {forceExitScans, scanParts, runScannerSelfTest} from '../src/scanner.js';
import {cancelClipboardRead, readTextOffers, replaceClipboardText} from './clipboard.js';
import {askDetection, closeDialog, reportFailure} from './confirmDialog.js';
import {createIndicator} from './indicator.js';
import {pasteModifiersReleased, queueChord, queuePaste} from './keyReplay.js';
import {foreignAccelerators} from './shortcuts.js';

const SHORTCUT_KEYS = ['paste-shortcut', 'paste-alternate-shortcut'];

function offerFingerprint(classification) {
    const names = [
        ...(classification?.textual ?? []),
        ...(classification?.nonText ?? []),
        ...(classification?.unknown ?? []),
    ].sort();
    return sha256Hex(new TextEncoder().encode(`${classification?.kind ?? ''}\n${names.join('\n')}`));
}

export function createController() {
    let settings = null;
    let indicator = null;
    let barrier = null;
    let virtualDevice = null;
    let grab = null;
    let stopped = false;
    let generation = 0;
    let operation = null;
    let dialogOpen = false;
    let scannerState = 'pending';
    let shortcuts = [];
    let settingsId = 0;
    let focusId = 0;
    let workspaceId = 0;
    let lockId = 0;
    let lockedId = 0;
    let suspendTimer = 0;
    let selfTestToken = 0;
    let delivering = false;
    let deliveryStolen = false;
    const addedBindings = new Set();

    function timeoutSeconds() {
        return clampTimeoutSeconds(settings.get_int('scan-timeout'));
    }

    function suspendedNow() {
        const until = settings.get_int64('suspend-until');
        return until > Math.floor(Date.now() / 1000);
    }

    function snapshot() {
        let windowId = null;
        let workspaceIndex = 0;
        try {
            windowId = global.display.get_focus_window()?.get_id() ?? null;
        } catch {
            windowId = null;
        }
        try {
            workspaceIndex = global.workspace_manager.get_active_workspace_index();
        } catch {
            workspaceIndex = 0;
        }
        return {generation, windowId, workspaceIndex};
    }

    function operationAlive(op) {
        return !stopped && operation === op && generation === op.generation;
    }

    function refresh() {
        const status = describeStatus({
            enabled: settings.get_boolean('enabled'),
            suspended: suspendedNow(),
            scanner: scannerState,
            shortcuts,
        });
        indicator?.update(status);
    }

    function delay(milliseconds) {
        return new Promise(resolve => {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, milliseconds, () => {
                resolve();
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    function releaseGrab() {
        const held = grab;
        grab = null;
        if (!held)
            return;
        try {
            Main.popModal(held);
        } catch {
            // The grab was already released.
        }
    }

    function takeGrab() {
        releaseGrab();
        try {
            const next = Main.pushModal(barrier, {actionMode: Shell.ActionMode.NONE});
            if (!next || next.is_revoked()) {
                if (next)
                    Main.popModal(next);
                return null;
            }
            grab = next;
            return next;
        } catch {
            return null;
        }
    }

    function clearOperation() {
        operation = null;
    }

    function invalidateOperation() {
        generation += 1;
        releaseGrab();
        cancelClipboardRead();
        forceExitScans();
        closeDialog();
        dialogOpen = false;
        operation = null;
    }

    function notifyGrabFailed() {
        try {
            Main.notify(
                'Paste Guard',
                'The paste was not sent because the keyboard could not be grabbed.');
        } catch {
            // Notification is optional.
        }
    }

    function removeBindings() {
        for (const name of addedBindings) {
            try {
                Main.wm.removeKeybinding(name);
            } catch {
                // The binding was already removed.
            }
        }
        addedBindings.clear();
    }

    function registerShortcut(shortcut) {
        let action = Meta.KeyBindingAction.NONE;
        let registered = false;
        try {
            action = Main.wm.addKeybinding(
                shortcut.name,
                settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
                () => onActivated(shortcut.name));
            registered = action !== Meta.KeyBindingAction.NONE;
            if (registered)
                addedBindings.add(shortcut.name);
        } catch {
            registered = false;
        }
        shortcut.registered = registered;
        shortcut.verified = registered;
        return registered;
    }

    function applyBindings() {
        releaseGrab();
        removeBindings();
        const enabled = settings.get_boolean('enabled');
        const suspended = suspendedNow();
        const foreign = foreignAccelerators();
        shortcuts = SHORTCUT_KEYS.map(name => {
            const values = settings.get_strv(name);
            const accelerator = values.find(value => parseAccelerator(value)) ?? null;
            const others = [
                ...foreign,
                ...SHORTCUT_KEYS
                    .filter(other => other !== name)
                    .flatMap(other => settings.get_strv(other)),
            ];
            const reserved = isReservedReplayAccelerator(accelerator);
            const conflict = accelerator !== null && (
                reserved ||
                others.some(other => acceleratorsEquivalent(accelerator, other))
            );
            const shortcut = {
                name,
                configured: accelerator !== null,
                conflict,
                registered: false,
                verified: false,
                parsed: accelerator ? parseAccelerator(accelerator) : null,
            };
            if (enabled && !suspended && accelerator && !reserved)
                registerShortcut(shortcut);
            return shortcut;
        });
        refresh();
    }

    function scheduleSuspend() {
        if (suspendTimer) {
            GLib.Source.remove(suspendTimer);
            suspendTimer = 0;
        }
        const until = settings.get_int64('suspend-until');
        const now = Math.floor(Date.now() / 1000);
        if (until <= now)
            return;
        const seconds = Math.max(1, Math.min(until - now, 4 * 60 * 60));
        suspendTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            suspendTimer = 0;
            if (stopped)
                return GLib.SOURCE_REMOVE;
            applyBindings();
            return GLib.SOURCE_REMOVE;
        });
    }

    function runSelfTest() {
        const token = ++selfTestToken;
        scannerState = 'pending';
        refresh();
        runScannerSelfTest({timeoutSeconds: timeoutSeconds()}).then(result => {
            if (stopped || token !== selfTestToken)
                return;
            scannerState = result.passed ? 'passed' : 'failed';
            refresh();
        }).catch(() => {
            if (stopped || token !== selfTestToken)
                return;
            scannerState = 'failed';
            refresh();
        });
    }

    async function deliverTrigger(op, plan) {
        delivering = true;
        deliveryStolen = false;
        removeBindings();
        try {
            await delay(REPLAY_UNBIND_MS);
            if (!operationAlive(op) || !pasteModifiersReleased() || deliveryStolen)
                return false;
            const sent = queueChord(virtualDevice, plan);
            await delay(REPLAY_UNBIND_MS);
            return sent && !deliveryStolen && operationAlive(op);
        } finally {
            delivering = false;
            if (!stopped)
                applyBindings();
        }
    }

    async function replay(op) {
        if (op.replayed || !operationAlive(op))
            return false;
        const plan = deliveryPlan(op.shortcut?.parsed);
        if (!plan)
            return false;
        op.replayed = true;
        const attempts = Math.ceil(REPLAY_MODIFIER_WAIT_MS / REPLAY_MODIFIER_POLL_MS);
        for (let attempt = 0; attempt < attempts; attempt++) {
            if (!operationAlive(op))
                return false;
            if (!pasteModifiersReleased()) {
                await delay(REPLAY_MODIFIER_POLL_MS);
                continue;
            }
            if (plan.mode === 'insert')
                return queuePaste(virtualDevice);
            return deliverTrigger(op, plan);
        }
        return false;
    }

    async function offerUnverifiedPaste(op, reason) {
        if (!operationAlive(op))
            return;
        dialogOpen = true;
        let choice = 'cancel';
        try {
            choice = await reportFailure(reason);
        } finally {
            dialogOpen = false;
        }
        if (!operationAlive(op) || choice !== 'replay') {
            if (operation === op)
                clearOperation();
            return;
        }
        op.replayed = false;
        const sent = await replay(op);
        if (!operationAlive(op))
            return;
        if (!sent)
            await offerUnverifiedPaste(op, 'replay-failed');
        else if (operation === op)
            clearOperation();
    }

    async function installRedactedPaste(op, expected) {
        if (typeof expected !== 'string' || !replaceClipboardText(expected))
            return false;
        const held = takeGrab();
        if (!held || !operationAlive(op)) {
            releaseGrab();
            return false;
        }
        const again = await readTextOffers();
        releaseGrab();
        if (!operationAlive(op))
            return false;
        const now = snapshot();
        if (now.windowId !== op.windowId || now.workspaceIndex !== op.workspaceIndex)
            return false;
        if (again.classification.kind !== 'text' || again.classification.nonText.length > 0)
            return false;
        if ((again.reads ?? []).length === 0)
            return false;
        const decoder = new TextDecoder('utf-8', {fatal: true});
        for (const read of again.reads) {
            if (!read.ok)
                return false;
            try {
                if (decoder.decode(read.bytes) !== expected)
                    return false;
            } catch {
                return false;
            }
        }
        return true;
    }

    async function confirmChanged(op, expected) {
        const held = takeGrab();
        if (!held || !operationAlive(op)) {
            releaseGrab();
            return false;
        }
        const again = await readTextOffers();
        releaseGrab();
        if (!operationAlive(op))
            return false;
        const decision = decideInspection(again);
        if (decision.action !== 'scan')
            return false;
        const fingerprint = fingerprintParts(decision.parts);
        const now = snapshot();
        return contextStillValid(
            {
                generation: op.generation,
                workspaceIndex: op.workspaceIndex,
                windowId: op.windowId,
                fingerprint: expected,
            },
            {...now, fingerprint});
    }

    async function inspect(name) {
        const shortcut = shortcuts.find(item => item.name === name);
        if (!shortcut?.parsed || !shortcut.registered || operation)
            return;
        const start = snapshot();
        const op = {
            name,
            shortcut,
            generation,
            windowId: start.windowId,
            workspaceIndex: start.workspaceIndex,
            replayed: false,
        };
        operation = op;
        const held = takeGrab();
        if (!held) {
            clearOperation();
            notifyGrabFailed();
            return;
        }
        const duringGrab = snapshot();
        if (duringGrab.windowId !== op.windowId || duringGrab.workspaceIndex !== op.workspaceIndex) {
            releaseGrab();
            clearOperation();
            return;
        }
        const offer = await readTextOffers();
        if (!operationAlive(op))
            return;
        if (grab?.is_revoked()) {
            invalidateOperation();
            return;
        }
        const decision = decideInspection(offer);
        if (decision.action === 'fail') {
            releaseGrab();
            await offerUnverifiedPaste(op, decision.reason);
            return;
        }
        if (decision.action === 'scan') {
            if (scannerState !== 'passed') {
                releaseGrab();
                await offerUnverifiedPaste(op, scannerState === 'pending' ? 'scanner-pending' : 'scanner-failed');
                return;
            }
            const fingerprint = fingerprintParts(decision.parts);
            const scan = await scanParts(decision.parts, {timeoutSeconds: timeoutSeconds()});
            if (!operationAlive(op))
                return;
            releaseGrab();
            const hinted = hasPasswordManagerHint(offer.classification);
            const outcome = decidePrompt({scanClass: scan.class, passwordHint: hinted});
            if (outcome === 'fail') {
                await offerUnverifiedPaste(op, scan.reason);
                return;
            }
            if (outcome === 'confirm') {
                const texts = decision.parts.map(part => {
                    try {
                        return new TextDecoder('utf-8', {fatal: true}).decode(part.bytes);
                    } catch {
                        return null;
                    }
                });
                const redactedText = hinted ? redactPasswordManagerTexts(texts) : scan.redactedText;
                const ruleIds = hinted ? [...scan.ruleIds, 'password-manager'] : scan.ruleIds;
                dialogOpen = true;
                let choice = 'cancel';
                try {
                    choice = await askDetection(ruleIds, typeof redactedText === 'string');
                } finally {
                    dialogOpen = false;
                }
                if (!operationAlive(op))
                    return;
                const action = decideConfirmation({
                    choice,
                    contextOk: contextStillValid(
                        {...snapshot(), fingerprint},
                        {
                            generation: op.generation,
                            workspaceIndex: op.workspaceIndex,
                            windowId: op.windowId,
                            fingerprint,
                        },
                    ),
                });
                if (action === 'cancel') {
                    clearOperation();
                    return;
                }
                if (action === 'redact') {
                    const redacted = await installRedactedPaste(op, redactedText);
                    if (!operationAlive(op))
                        return;
                    if (!redacted) {
                        await offerUnverifiedPaste(op, 'redact-failed');
                        return;
                    }
                    if (!await replay(op))
                        await offerUnverifiedPaste(op, 'replay-failed');
                    else if (operation === op)
                        clearOperation();
                    return;
                }
            }
            const same = await confirmChanged(op, fingerprint);
            if (!operationAlive(op))
                return;
            if (!same) {
                await offerUnverifiedPaste(op, 'changed');
                return;
            }
            if (!await replay(op))
                await offerUnverifiedPaste(op, 'replay-failed');
            else if (operation === op)
                clearOperation();
            return;
        }

        const mimeFingerprint = offerFingerprint(offer.classification);
        releaseGrab();
        const againHeld = takeGrab();
        if (!againHeld || !operationAlive(op)) {
            releaseGrab();
            if (operation === op)
                clearOperation();
            return;
        }
        const again = await readTextOffers();
        releaseGrab();
        if (!operationAlive(op))
            return;
        const unchanged = offerFingerprint(again.classification) === mimeFingerprint &&
            again.classification.kind !== 'text' &&
            again.classification.kind !== 'ambiguous';
        const now = snapshot();
        if (!unchanged || now.windowId !== op.windowId || now.workspaceIndex !== op.workspaceIndex) {
            await offerUnverifiedPaste(op, 'changed');
            return;
        }
        if (!await replay(op))
            await offerUnverifiedPaste(op, 'replay-failed');
        else if (operation === op)
            clearOperation();
    }

    function onActivated(name) {
        if (delivering) {
            deliveryStolen = true;
            return;
        }
        if (stopped)
            return;
        if (operation)
            return;
        inspect(name).catch(() => {
            if (operation)
                invalidateOperation();
        });
    }

    function onFocus() {
        if (!operation || grab || dialogOpen)
            return;
        const now = snapshot();
        if (now.windowId !== operation.windowId)
            invalidateOperation();
    }

    function onWorkspace() {
        if (!operation)
            return;
        const now = snapshot();
        if (now.workspaceIndex !== operation.workspaceIndex)
            invalidateOperation();
    }

    function onLock() {
        if (Main.screenShield.locked || Main.screenShield.active)
            invalidateOperation();
    }

    function onSettings(_source, key) {
        if (stopped)
            return;
        invalidateOperation();
        applyBindings();
        scheduleSuspend();
        if (key === 'enabled' || key === 'scan-timeout')
            runSelfTest();
        else
            refresh();
    }

    return {
        enable(extension) {
            stopped = false;
            settings = extension.getSettings();
            indicator = createIndicator();
            barrier = new St.Widget({
                reactive: true,
                can_focus: true,
                width: 1,
                height: 1,
                opacity: 0,
            });
            Main.layoutManager.uiGroup.add_child(barrier);
            try {
                const seat = typeof Clutter.get_default_seat === 'function'
                    ? Clutter.get_default_seat()
                    : global.stage.get_context().get_backend().get_default_seat();
                virtualDevice = seat.create_virtual_device(
                    Clutter.InputDeviceType.KEYBOARD_DEVICE);
            } catch {
                virtualDevice = null;
            }
            focusId = global.display.connect('notify::focus-window', onFocus);
            workspaceId = global.workspace_manager.connect('active-workspace-changed', onWorkspace);
            lockId = Main.screenShield.connect('lock-screen-shown', () => invalidateOperation());
            lockedId = Main.screenShield.connect('locked-changed', onLock);
            settingsId = settings.connect('changed', onSettings);
            applyBindings();
            scheduleSuspend();
            runSelfTest();
        },
        disable() {
            stopped = true;
            selfTestToken += 1;
            invalidateOperation();
            if (suspendTimer) {
                GLib.Source.remove(suspendTimer);
                suspendTimer = 0;
            }
            removeBindings();
            if (settings && settingsId) {
                settings.disconnect(settingsId);
                settingsId = 0;
            }
            if (focusId) {
                global.display.disconnect(focusId);
                focusId = 0;
            }
            if (workspaceId) {
                global.workspace_manager.disconnect(workspaceId);
                workspaceId = 0;
            }
            if (lockId) {
                Main.screenShield.disconnect(lockId);
                lockId = 0;
            }
            if (lockedId) {
                Main.screenShield.disconnect(lockedId);
                lockedId = 0;
            }
            virtualDevice = null;
            barrier?.destroy();
            barrier = null;
            indicator?.destroy();
            indicator = null;
            settings = null;
            shortcuts = [];
        },
    };
}
