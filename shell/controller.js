// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {acceleratorsEquivalent, parseAccelerator} from '../shared/accelerator.js';
import {contextStillValid, decideConfirmation, decideInspection, decideScanResult} from '../shared/decision.js';
import {REPLAY_DROP_MS, clampTimeoutSeconds} from '../shared/limits.js';
import {describeStatus} from '../shared/status.js';
import {fingerprintParts, sha256Hex} from '../shared/sha256.js';
import {forceExitScans, scanParts, runScannerSelfTest} from '../src/scanner.js';
import {cancelClipboardRead, readTextOffers} from './clipboard.js';
import {askDetection, closeDialog, reportFailure} from './confirmDialog.js';
import {createIndicator} from './indicator.js';
import {keyvalFor, modifierMask, queueReplay} from './keyReplay.js';
import {createPassthrough} from '../shared/replay.js';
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
    const passthrough = createPassthrough();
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
    let filterId = 0;
    let focusId = 0;
    let workspaceId = 0;
    let lockId = 0;
    let lockedId = 0;
    let dropTimer = 0;
    let suspendTimer = 0;
    let verifyToken = 0;
    let selfTestToken = 0;
    let probeId = 0;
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

    function clearDropTimer() {
        if (!dropTimer)
            return;
        GLib.Source.remove(dropTimer);
        dropTimer = 0;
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
        passthrough.clear();
        clearDropTimer();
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

    function disconnectProbe() {
        if (!probeId)
            return;
        try {
            global.stage.disconnect(probeId);
        } catch {
            // The stage connection is already gone.
        }
        probeId = 0;
    }

    function observeKeycode(keyval) {
        return new Promise(resolve => {
            let settled = false;
            const finish = code => {
                if (settled)
                    return;
                settled = true;
                if (timeoutId)
                    GLib.Source.remove(timeoutId);
                disconnectProbe();
                resolve(code);
            };
            const timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
                finish(null);
                return GLib.SOURCE_REMOVE;
            });
            try {
                probeId = global.stage.connect('captured-event', (_stage, event) => {
                    if (event.type() !== Clutter.EventType.KEY_PRESS)
                        return Clutter.EVENT_PROPAGATE;
                    if (event.get_key_symbol() !== keyval)
                        return Clutter.EVENT_STOP;
                    const code = event.get_key_code();
                    finish(code > 0 ? code : null);
                    return Clutter.EVENT_STOP;
                });
                virtualDevice.notify_keyval(GLib.get_monotonic_time(), keyval, Clutter.KeyState.PRESSED);
                virtualDevice.notify_keyval(GLib.get_monotonic_time() + 1000, keyval, Clutter.KeyState.RELEASED);
            } catch {
                finish(null);
            }
        });
    }

    async function verifyAll() {
        const token = ++verifyToken;
        for (const shortcut of shortcuts) {
            if (stopped || token !== verifyToken)
                return;
            if (!shortcut.registered || !shortcut.parsed || !virtualDevice)
                continue;
            const keyval = keyvalFor(shortcut.parsed.key);
            if (keyval === null)
                continue;
            const held = takeGrab();
            if (!held)
                continue;
            const keycode = await observeKeycode(keyval);
            releaseGrab();
            if (stopped || token !== verifyToken)
                return;
            if (!keycode)
                continue;
            let action = Meta.KeyBindingAction.NONE;
            try {
                action = global.display.get_keybinding_action(
                    keycode,
                    modifierMask(shortcut.parsed.modifiers));
            } catch {
                action = Meta.KeyBindingAction.NONE;
            }
            shortcut.verified = action === shortcut.action;
        }
        if (!stopped && token === verifyToken)
            refresh();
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

    function applyBindings() {
        verifyToken += 1;
        disconnectProbe();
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
            const conflict = accelerator !== null &&
                others.some(other => acceleratorsEquivalent(accelerator, other));
            let action = Meta.KeyBindingAction.NONE;
            let registered = false;
            if (enabled && !suspended && accelerator) {
                try {
                    action = Main.wm.addKeybinding(
                        name,
                        settings,
                        Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                        Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
                        () => onActivated(name));
                    registered = action !== Meta.KeyBindingAction.NONE;
                    if (registered)
                        addedBindings.add(name);
                } catch {
                    registered = false;
                }
            }
            return {
                name,
                configured: accelerator !== null,
                conflict,
                registered,
                verified: false,
                action,
                parsed: accelerator ? parseAccelerator(accelerator) : null,
            };
        });
        if (enabled && !suspended)
            verifyAll().catch(() => {});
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

    function armDropTimer() {
        clearDropTimer();
        dropTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REPLAY_DROP_MS, () => {
            dropTimer = 0;
            passthrough.releaseHandlerDrop();
            return GLib.SOURCE_REMOVE;
        });
    }

    function replay(op) {
        if (op.replayed || !operationAlive(op))
            return false;
        op.replayed = true;
        passthrough.arm(op.name);
        const queued = queueReplay(virtualDevice, op.shortcut.parsed);
        if (!queued) {
            passthrough.clear();
            return false;
        }
        armDropTimer();
        return true;
    }

    async function showFailure(op, reason) {
        if (!operationAlive(op))
            return;
        dialogOpen = true;
        try {
            await reportFailure(reason);
        } finally {
            dialogOpen = false;
        }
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
            await showFailure(op, decision.reason);
            if (operation === op)
                clearOperation();
            return;
        }
        if (decision.action === 'scan') {
            if (scannerState !== 'passed') {
                releaseGrab();
                await showFailure(op, scannerState === 'pending' ? 'scanner-pending' : 'scanner-failed');
                if (operation === op)
                    clearOperation();
                return;
            }
            const fingerprint = fingerprintParts(decision.parts);
            const scan = await scanParts(decision.parts, {timeoutSeconds: timeoutSeconds()});
            if (!operationAlive(op))
                return;
            releaseGrab();
            const outcome = decideScanResult(scan.class);
            if (outcome === 'fail') {
                await showFailure(op, scan.reason);
                if (operation === op)
                    clearOperation();
                return;
            }
            if (outcome === 'confirm') {
                dialogOpen = true;
                let accepted = false;
                try {
                    accepted = await askDetection(scan.ruleIds);
                } finally {
                    dialogOpen = false;
                }
                if (!operationAlive(op))
                    return;
                if (decideConfirmation({
                    accepted,
                    contextOk: contextStillValid(
                        {...snapshot(), fingerprint},
                        {
                            generation: op.generation,
                            workspaceIndex: op.workspaceIndex,
                            windowId: op.windowId,
                            fingerprint,
                        },
                    ),
                }) !== 'replay') {
                    clearOperation();
                    return;
                }
            }
            const same = await confirmChanged(op, fingerprint);
            if (!operationAlive(op))
                return;
            if (!same) {
                await showFailure(op, 'changed');
                if (operation === op)
                    clearOperation();
                return;
            }
            if (!replay(op))
                await showFailure(op, 'replay-failed');
            if (operation === op)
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
            await showFailure(op, 'changed');
            if (operation === op)
                clearOperation();
            return;
        }
        if (!replay(op))
            await showFailure(op, 'replay-failed');
        if (operation === op)
            clearOperation();
    }

    function onActivated(name) {
        if (stopped)
            return;
        if (passthrough.takeHandler())
            return;
        if (operation)
            return;
        inspect(name).catch(() => {
            if (operation)
                invalidateOperation();
        });
    }

    function onFilter(_wm, binding) {
        let name = '';
        try {
            name = binding.get_name();
        } catch {
            return false;
        }
        return passthrough.filter(name);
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
            filterId = global.window_manager.connect('filter-keybinding', onFilter);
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
            verifyToken += 1;
            invalidateOperation();
            if (suspendTimer) {
                GLib.Source.remove(suspendTimer);
                suspendTimer = 0;
            }
            disconnectProbe();
            removeBindings();
            if (settings && settingsId) {
                settings.disconnect(settingsId);
                settingsId = 0;
            }
            if (filterId) {
                global.window_manager.disconnect(filterId);
                filterId = 0;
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
