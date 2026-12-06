// SPDX-License-Identifier: GPL-2.0-or-later

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {createController} from './shell/controller.js';

export default class PasteGuardExtension extends Extension {
    enable() {
        this._controller = createController();
        this._controller.enable(this);
    }

    disable() {
        this._controller?.disable();
        this._controller = null;
    }
}
