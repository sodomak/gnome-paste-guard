// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {isReservedReplayAccelerator} from './shared/accelerator.js';
import {clampSuspendUntil, clampTimeoutSeconds} from './shared/limits.js';
import {runScannerSelfTest} from './src/scanner.js';

const MODIFIER_KEYS = new Set([
    Gdk.KEY_Control_L,
    Gdk.KEY_Control_R,
    Gdk.KEY_Shift_L,
    Gdk.KEY_Shift_R,
    Gdk.KEY_Alt_L,
    Gdk.KEY_Alt_R,
    Gdk.KEY_Super_L,
    Gdk.KEY_Super_R,
    Gdk.KEY_Meta_L,
    Gdk.KEY_Meta_R,
    Gdk.KEY_ISO_Level3_Shift,
]);

export default class PasteGuardPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({
            title: _('Paste Guard'),
            icon_name: 'edit-paste-symbolic',
        });
        window.add(page);

        const protection = new Adw.PreferencesGroup({
            title: _('Protection'),
            description: _('Turning protection on does not by itself mean a paste shortcut is intercepted. The panel icon stays visible until protection is operational.'),
        });
        page.add(protection);
        const enabled = new Adw.SwitchRow({
            title: _('Check configured paste shortcuts'),
            subtitle: _('Text paste stays blocked when the check cannot be completed.'),
        });
        settings.bind('enabled', enabled, 'active', Gio.SettingsBindFlags.DEFAULT);
        protection.add(enabled);

        const shortcuts = new Adw.PreferencesGroup({
            title: _('Shortcuts'),
            description: _('No shortcut is intercepted until you set one here.'),
        });
        page.add(shortcuts);
        this._addShortcutRow(window, settings, shortcuts, 'paste-shortcut', _('First paste shortcut'));
        this._addShortcutRow(window, settings, shortcuts, 'paste-alternate-shortcut', _('Second paste shortcut'));

        const scanner = new Adw.PreferencesGroup({title: _('Scanner')});
        page.add(scanner);
        const scannerRow = new Adw.ActionRow({
            title: _('Local Gitleaks self-test'),
            subtitle: _('Checking the scanner…'),
        });
        scanner.add(scannerRow);
        const timeout = new Adw.SpinRow({
            title: _('Scanner timeout'),
            subtitle: _('Seconds for one check. The parent stops the scanner when this elapses.'),
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 10,
                step_increment: 1,
                page_increment: 1,
                value: settings.get_int('scan-timeout'),
            }),
        });
        timeout.connect('notify::value', () => {
            const next = clampTimeoutSeconds(timeout.get_value());
            if (settings.get_int('scan-timeout') !== next)
                settings.set_int('scan-timeout', next);
        });
        settings.connect('changed::scan-timeout', () => {
            timeout.set_value(settings.get_int('scan-timeout'));
        });
        scanner.add(timeout);

        const suspendGroup = new Adw.PreferencesGroup({
            title: _('Suspend'),
            description: _('While suspended, paste shortcuts are not intercepted. Suspension ends automatically and cannot be longer than four hours.'),
        });
        page.add(suspendGroup);
        const suspendRow = new Adw.ActionRow({title: _('Current suspension')});
        suspendGroup.add(suspendRow);
        const controls = new Gtk.Box({spacing: 8, margin_top: 6, margin_bottom: 6});
        const choices = [
            [_('15 minutes'), 15 * 60],
            [_('1 hour'), 60 * 60],
            [_('4 hours'), 4 * 60 * 60],
        ];
        for (const [label, seconds] of choices) {
            const button = new Gtk.Button({label});
            button.connect('clicked', () => {
                const now = Math.floor(Date.now() / 1000);
                settings.set_int64('suspend-until', clampSuspendUntil(now, now + seconds));
            });
            controls.append(button);
        }
        const resume = new Gtk.Button({label: _('Resume now')});
        resume.connect('clicked', () => settings.set_int64('suspend-until', 0));
        controls.append(resume);
        const controlRow = new Adw.ActionRow({title: _('Change suspension')});
        controlRow.add_suffix(controls);
        suspendGroup.add(controlRow);

        const refreshSuspend = () => {
            const until = settings.get_int64('suspend-until');
            const now = Math.floor(Date.now() / 1000);
            if (until <= now) {
                suspendRow.set_subtitle(_('Not suspended'));
                return;
            }
            const when = GLib.DateTime.new_from_unix_local(until).format('%H:%M');
            suspendRow.set_subtitle(_('Suspended until the saved clock time.') + ` ${when}`);
        };
        settings.connect('changed::suspend-until', refreshSuspend);
        refreshSuspend();

        runScannerSelfTest({timeoutSeconds: settings.get_int('scan-timeout')}).then(result => {
            scannerRow.set_subtitle(result.passed
                ? _('The self-test passed in this preferences process. The panel still shows whether the Shell session is operational.')
                : _('The self-test failed. Text paste stays blocked until a self-test passes.'));
        }).catch(() => {
            scannerRow.set_subtitle(_('The self-test failed. Text paste stays blocked until a self-test passes.'));
        });
    }

    _addShortcutRow(window, settings, group, key, title) {
        const row = new Adw.ActionRow({title});
        const refresh = () => {
            const values = settings.get_strv(key);
            row.set_subtitle(values.length > 0
                ? GLib.markup_escape_text(values[0], -1)
                : _('Not set'));
        };
        settings.connect(`changed::${key}`, refresh);
        refresh();

        const assign = (accelerator, label) => {
            const button = new Gtk.Button({label});
            button.connect('clicked', () => settings.set_strv(key, [accelerator]));
            row.add_suffix(button);
        };
        assign('<Control>v', _('Ctrl+V'));
        assign('<Control><Shift>v', _('Ctrl+Shift+V'));

        const record = new Gtk.Button({label: _('Record')});
        record.connect('clicked', () => this._recordShortcut(window, settings, key, row));
        row.add_suffix(record);

        const clear = new Gtk.Button({label: _('Clear')});
        clear.connect('clicked', () => settings.set_strv(key, []));
        row.add_suffix(clear);
        group.add(row);
    }

    _recordShortcut(window, settings, key, row) {
        if (this._recording)
            return;
        this._recording = true;
        row.set_subtitle(_('Press a shortcut that includes a modifier.'));
        const controller = new Gtk.EventControllerKey();
        const stop = () => {
            this._recording = false;
            window.remove_controller(controller);
        };
        controller.connect('key-pressed', (_source, keyval, _keycode, state) => {
            if (MODIFIER_KEYS.has(keyval))
                return Gdk.EVENT_STOP;
            stop();
            const mask = state & Gtk.accelerator_get_default_mod_mask();
            if (mask === 0) {
                row.set_subtitle(_('Nothing was saved. A shortcut needs a modifier.'));
                return Gdk.EVENT_STOP;
            }
            const accelerator = Gtk.accelerator_name(keyval, mask);
            if (!accelerator) {
                this._restoreShortcutSubtitle(settings, key, row);
                return Gdk.EVENT_STOP;
            }
            if (isReservedReplayAccelerator(accelerator)) {
                row.set_subtitle(_('Nothing was saved. Shift+Insert is reserved for approved pastes.'));
                return Gdk.EVENT_STOP;
            }
            settings.set_strv(key, [accelerator]);
            return Gdk.EVENT_STOP;
        });
        window.add_controller(controller);
    }

    _restoreShortcutSubtitle(settings, key, row) {
        const values = settings.get_strv(key);
        row.set_subtitle(values.length > 0
            ? GLib.markup_escape_text(values[0], -1)
            : _('Not set'));
    }
}
