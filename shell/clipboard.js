// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {CLIPBOARD_TIMEOUT_MS, TEXT_CAP_BYTES} from '../shared/limits.js';
import {classifyOffers} from '../shared/mime.js';

let activeCancellable = null;
let activeTimeout = 0;

export function cancelClipboardRead() {
    if (activeTimeout) {
        GLib.Source.remove(activeTimeout);
        activeTimeout = 0;
    }
    if (activeCancellable) {
        activeCancellable.cancel();
        activeCancellable = null;
    }
}

function uniqueOffers(values) {
    const seen = new Set();
    const offers = [];
    for (const value of values ?? []) {
        const mime = String(value);
        if (mime === '' || seen.has(mime))
            continue;
        seen.add(mime);
        offers.push(mime);
    }
    return offers;
}

function listedMimes(source) {
    try {
        return uniqueOffers(source());
    } catch {
        return [];
    }
}

export function listClipboardOffers() {
    const fromSelection = listedMimes(() => {
        return global.display.get_selection().get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD);
    });
    const fromToolkit = listedMimes(() => {
        return St.Clipboard.get_default().get_mimetypes(St.ClipboardType.CLIPBOARD);
    });
    return uniqueOffers([...fromSelection, ...fromToolkit]);
}

function bytesFromStream(stream) {
    stream.close(null);
    const stolen = stream.steal_as_bytes();
    const raw = stolen?.get_data?.() ?? new Uint8Array();
    return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
}

function readOne(mime, cancellable) {
    return new Promise(resolve => {
        let stream;
        try {
            stream = Gio.MemoryOutputStream.new_resizable();
            global.display.get_selection().transfer_async(
                Meta.SelectionType.SELECTION_CLIPBOARD,
                mime,
                TEXT_CAP_BYTES + 1,
                stream,
                cancellable,
                (source, result) => {
                    if (cancellable.is_cancelled()) {
                        resolve({mime, ok: false, reason: 'timeout'});
                        return;
                    }
                    try {
                        source.transfer_finish(result);
                        const bytes = bytesFromStream(stream);
                        if (bytes.byteLength > TEXT_CAP_BYTES) {
                            resolve({mime, ok: false, reason: 'oversized-offer'});
                            return;
                        }
                        resolve({mime, ok: true, bytes});
                    } catch {
                        resolve({mime, ok: false, reason: 'unreadable-offer'});
                    }
                });
        } catch {
            resolve({mime, ok: false, reason: 'unreadable-offer'});
        }
    });
}

export function replaceClipboardText(text) {
    if (typeof text !== 'string')
        return false;
    let replaced = false;
    try {
        const bytes = new TextEncoder().encode(text);
        const source = Meta.SelectionSourceMemory.new('text/plain', GLib.Bytes.new(bytes));
        global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, source);
        replaced = true;
    } catch {
        replaced = false;
    }
    try {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        replaced = true;
    } catch {
        // The toolkit clipboard is optional when the selection owner was replaced.
    }
    return replaced;
}

export function readTextOffers() {
    cancelClipboardRead();
    const classification = classifyOffers(listClipboardOffers());
    if (classification.kind !== 'text')
        return Promise.resolve({classification, reads: []});

    const cancellable = new Gio.Cancellable();
    activeCancellable = cancellable;
    return new Promise(resolve => {
        let settled = false;
        const finish = value => {
            if (settled)
                return;
            settled = true;
            if (activeTimeout) {
                GLib.Source.remove(activeTimeout);
                activeTimeout = 0;
            }
            if (activeCancellable === cancellable)
                activeCancellable = null;
            resolve(value);
        };
        activeTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CLIPBOARD_TIMEOUT_MS, () => {
            activeTimeout = 0;
            cancellable.cancel();
            finish({
                classification,
                reads: classification.textual.map(mime => ({mime, ok: false, reason: 'timeout'})),
            });
            return GLib.SOURCE_REMOVE;
        });
        const run = async () => {
            const reads = [];
            for (const mime of classification.textual) {
                if (cancellable.is_cancelled())
                    return;
                reads.push(await readOne(mime, cancellable));
            }
            finish({classification, reads});
        };
        run().catch(() => {
            finish({
                classification,
                reads: classification.textual.map(mime => ({mime, ok: false, reason: 'unreadable-offer'})),
            });
        });
    });
}
