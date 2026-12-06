// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Dialog from 'resource:///org/gnome/shell/ui/dialog.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';

import {describeRules} from './ruleLabels.js';

let current = null;
let settle = null;

function failureDescription(reason) {
    switch (reason) {
    case 'timeout':
        return _('The check timed out. The paste was not sent.');
    case 'oversized-offer':
        return _('The clipboard text is larger than Paste Guard can check. The paste was not sent.');
    case 'ambiguous-offer':
        return _('The clipboard includes an offer Paste Guard cannot classify. The paste was not sent.');
    case 'unreadable-offer':
        return _('A clipboard offer could not be read completely. The paste was not sent.');
    case 'changed':
        return _('The clipboard or the focused window changed during the check. The paste was not sent.');
    default:
        return _('The scanner did not return a trustworthy result. The paste was not sent.');
    }
}

function finish(accepted) {
    const resolve = settle;
    settle = null;
    current = null;
    if (resolve)
        resolve(accepted);
}

export function closeDialog() {
    const dialog = current;
    finish(false);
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

function openDialog({title, description, destructive}) {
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
        dialog.addButton({
            label: _('Cancel'),
            default: true,
            action: () => {
                const open = current;
                finish(false);
                open?.close();
            },
        });
        if (destructive) {
            const button = dialog.addButton({
                label: _('Paste anyway'),
                action: () => {
                    const open = current;
                    finish(true);
                    open?.close();
                },
            });
            button.add_style_class_name('destructive-action');
        }
        const escape = new Clutter.KeyController();
        escape.connect('key-release', () => {
            const [, symbol] = escape.get_key();
            if (symbol !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            const open = current;
            finish(false);
            open?.close();
            return Clutter.EVENT_STOP;
        });
        dialog.add_action(escape);
        if (!dialog.open()) {
            finish(false);
            try {
                dialog.destroy();
            } catch {
                // open() already rejected the grab.
            }
        }
    });
}

export function askDetection(ruleIds) {
    const rules = describeRules(ruleIds);
    const listed = rules.length > 0 ? rules.join(', ') : _('a secret pattern');
    const description = _('Paste anyway sends this clipboard to the focused window once. Cancel leaves it unchanged.') +
        `\n\n${listed}`;
    return openDialog({
        title: _('Clipboard may contain a secret'),
        description,
        destructive: true,
    });
}

export function reportFailure(reason) {
    return openDialog({
        title: _('Paste was not sent'),
        description: failureDescription(reason),
        destructive: false,
    });
}
