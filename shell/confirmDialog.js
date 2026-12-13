// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Dialog from 'resource:///org/gnome/shell/ui/dialog.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';

import {REDACTED_MARKER} from '../shared/redact.js';
import {describeRules} from './ruleLabels.js';

let current = null;
let settle = null;

function failureDescription(reason) {
    switch (reason) {
    case 'timeout':
        return _('The check timed out.');
    case 'oversized-offer':
        return _('The clipboard text is larger than Paste Guard can check.');
    case 'ambiguous-offer':
        return _('The clipboard includes an offer Paste Guard cannot check.');
    case 'unreadable-offer':
        return _('A clipboard offer could not be read completely.');
    case 'changed':
        return _('The clipboard or the focused window changed during the check.');
    case 'redact-failed':
        return _('The detected text could not be replaced safely.');
    case 'replay-failed':
        return _('The paste could not be delivered.');
    default:
        return _('The check did not finish.');
    }
}

function finish(choice) {
    const resolve = settle;
    settle = null;
    current = null;
    if (resolve)
        resolve(choice ?? 'cancel');
}

export function closeDialog() {
    const dialog = current;
    finish('cancel');
    if (!dialog)
        return;
    try {
        dialog.close();
    } catch {
        try {
            dialog.destroy();
        } catch {
            // The dialog is already gone.
        }
    }
}

function openDialog({title, description, choices}) {
    closeDialog();
    return new Promise(resolve => {
        const dialog = new ModalDialog.ModalDialog({
            destroyOnClose: true,
            shouldFadeIn: false,
            shouldFadeOut: false,
        });
        current = dialog;
        settle = resolve;
        const content = new Dialog.MessageDialogContent({title, description});
        dialog.contentLayout.add_child(content);
        for (const choice of choices) {
            const button = dialog.addButton({
                label: choice.label,
                default: Boolean(choice.default),
                action: () => {
                    const open = current;
                    finish(choice.id);
                    open?.close();
                },
            });
            if (choice.destructive)
                button.add_style_class_name('destructive-action');
        }
        const escape = new Clutter.KeyController();
        escape.connect('key-release', () => {
            const [, symbol] = escape.get_key();
            if (symbol !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            const open = current;
            finish('cancel');
            open?.close();
            return Clutter.EVENT_STOP;
        });
        dialog.add_action(escape);
        if (!dialog.open()) {
            finish('cancel');
            try {
                dialog.destroy();
            } catch {
                // open() already rejected the grab.
            }
        }
    });
}

export function askDetection(ruleIds, allowRedact) {
    const rules = describeRules(ruleIds);
    const passwordManager = rules.includes('password-manager');
    const listed = rules.length > 0
        ? rules.map(rule => rule === 'password-manager' ? _('password manager') : rule).join(', ')
        : _('a secret pattern');
    const description = passwordManager && allowRedact
        ? _('Paste redacted replaces the clipboard text with %s and pastes that. Paste anyway sends the password unchanged. Cancel leaves it unchanged.').replace('%s', REDACTED_MARKER)
        : allowRedact
            ? _('Paste redacted replaces each detected value with %s and pastes that text. It also replaces the clipboard. Paste anyway sends the clipboard unchanged. Cancel leaves it unchanged.').replace('%s', REDACTED_MARKER)
            : _('Paste anyway sends this clipboard to the focused window once. Cancel leaves it unchanged.');
    const choices = [
        {id: 'cancel', label: _('Cancel'), default: true},
    ];
    if (allowRedact)
        choices.push({id: 'redact', label: _('Paste redacted')});
    choices.push({id: 'replay', label: _('Paste anyway'), destructive: true});
    return openDialog({
        title: _('Clipboard may contain a secret'),
        description: `${description}\n\n${listed}`,
        choices,
    });
}

export function reportFailure(reason) {
    return openDialog({
        title: _('Paste Guard could not check this clipboard'),
        description: `${failureDescription(reason)} ${_('Paste anyway sends the clipboard once. Cancel leaves it unchanged.')}`,
        choices: [
            {id: 'cancel', label: _('Cancel'), default: true},
            {id: 'replay', label: _('Paste anyway'), destructive: true},
        ],
    });
}
