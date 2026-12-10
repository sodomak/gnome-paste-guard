// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const RUNTIME_VERSION = /^[a-f0-9]{16}$/;

export default class PasteGuardExtension extends Extension {
    enable() {
        const generation = (this._generation ?? 0) + 1;
        this._generation = generation;
        this._loadController(generation).catch(error => {
            if (this._generation === generation)
                console.warn('Paste Guard could not load its runtime', error);
        });
    }

    disable() {
        this._generation = (this._generation ?? 0) + 1;
        this._controller?.disable();
        this._controller = null;
    }

    async _loadController(generation) {
        const metadataPath = GLib.build_filenamev([this.path, 'metadata.json']);
        const [loaded, contents] = GLib.file_get_contents(metadataPath);
        if (!loaded)
            throw new Error('metadata.json could not be read');
        const metadata = JSON.parse(new TextDecoder().decode(contents));
        const version = metadata['runtime-version'];
        const modulePath = RUNTIME_VERSION.test(version ?? '')
            ? `./runtime/${version}/shell/controller.js`
            : './shell/controller.js';
        const {createController} = await import(modulePath);
        if (this._generation !== generation)
            return;
        this._controller = createController();
        this._controller.enable(this);
    }
}
