// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

function stateLabel(state) {
    switch (state) {
    case 'disabled':
        return _('Disabled');
    case 'not-configured':
        return _('Not configured');
    case 'suspended':
        return _('Suspended');
    case 'unavailable':
        return _('Unavailable');
    case 'degraded':
        return _('Degraded');
    case 'operational':
        return _('Operational');
    default:
        return _('Unavailable');
    }
}

function stateDetail(reason) {
    switch (reason) {
    case 'disabled':
        return _('Protection is turned off. Paste shortcuts are not intercepted.');
    case 'suspended':
        return _('Protection is suspended. Paste shortcuts are not intercepted.');
    case 'scanner-pending':
        return _('The scanner self-test has not finished. Text paste stays blocked.');
    case 'scanner-failed':
        return _('The scanner self-test failed. Text paste stays blocked.');
    case 'not-configured':
        return _('No paste shortcut is set, so nothing is intercepted.');
    case 'shortcut-conflict':
        return _('A configured shortcut conflicts with another shortcut.');
    case 'shortcut-failed':
        return _('A configured shortcut could not be registered.');
    case 'shortcut-unverified':
        return _('A configured shortcut is not confirmed as intercepted.');
    case 'ready':
        return _('Configured paste shortcuts are intercepted.');
    default:
        return _('Paste protection is not operational.');
    }
}

export function createIndicator() {
    const button = new PanelMenu.Button(0.0, 'Paste Guard');
    const box = new St.BoxLayout({style_class: 'paste-guard-indicator'});
    const icon = new St.Icon({
        icon_name: 'dialog-warning-symbolic',
        style_class: 'system-status-icon',
    });
    const label = new St.Label({
        text: '',
        y_align: Clutter.ActorAlign.CENTER,
    });
    box.add_child(icon);
    box.add_child(label);
    button.add_child(box);
    const item = new PopupMenu.PopupMenuItem('', {reactive: false});
    button.menu.addMenuItem(item);
    Main.panel.addToStatusArea('paste-guard', button);

    return {
        update(status) {
            const operational = status.state === 'operational';
            button.visible = !operational;
            label.text = operational ? '' : stateLabel(status.state);
            item.label.text = stateDetail(status.reason);
        },
        destroy() {
            button.destroy();
        },
    };
}
