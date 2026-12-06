// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';

const FOREIGN_SCHEMAS = [
    'org.gnome.shell.keybindings',
    'org.gnome.desktop.wm.keybindings',
    'org.gnome.mutter.keybindings',
    'org.gnome.mutter.wayland.keybindings',
    'org.gnome.settings-daemon.plugins.media-keys',
];

function acceleratorsFromSettings(settings) {
    const found = [];
    let keys = [];
    try {
        keys = settings.list_keys();
    } catch {
        return found;
    }
    for (const key of keys) {
        let value;
        try {
            value = settings.get_value(key);
        } catch {
            continue;
        }
        if (value.get_type_string() !== 'as')
            continue;
        for (const accelerator of value.get_strv()) {
            if (accelerator)
                found.push(accelerator);
        }
    }
    return found;
}

export function foreignAccelerators() {
    const found = [];
    for (const schema of FOREIGN_SCHEMAS) {
        try {
            if (!Gio.SettingsSchemaSource.get_default()?.lookup(schema, true))
                continue;
            const settings = new Gio.Settings({schema_id: schema});
            found.push(...acceleratorsFromSettings(settings));
        } catch {
            // A missing schema is not a shortcut conflict.
        }
    }
    return found;
}
