# Limitations

These are properties of this snapshot, not temporary wording.

## Approved paste chord

`Ctrl+V` is delivered as `Shift+Insert`. Repeating `Ctrl+V` would activate the
same global binding again, and Mutter consumes that chord before the focused
client receives it. `Shift+Insert` is reserved and cannot be configured as an
intercepted trigger. Text controls treat it as paste. A terminal does not: it
inserts the key sequence into the shell.

Any other configured trigger, including `Ctrl+Shift+V`, is sent as itself.
Paste Guard removes its bindings, waits 50 ms, sends the chord, waits another
50 ms, then registers the bindings again. If that chord still reaches Paste
Guard, the paste is cancelled instead of injecting `Shift+Insert`. During those
two waits the shortcuts are not intercepted.

Paste Guard waits up to 500 ms for physical Control, Alt, and Super modifiers to
be released before sending the chord. Holding one longer cancels the paste.
Most Linux text controls treat `Shift+Insert` as paste, but an application can
choose not to support it.

Autorepeat is ignored. A shortcut pressed while a check is already running is consumed and not forwarded. Disable, lock, and settings changes cancel the check and do not queue a replay. A replay that was already queued can still arrive. That is the paste that was approved.

Modifier state is read with `global.get_pointer()` when that call works. A
physical Shift that is already down is not pressed again. If the pointer query
fails, Paste Guard treats the modifiers as released and sends the complete
chord.

## The destination inside a window is unknown

Paste Guard records the focused window id and the active workspace. It cancels when that window, the workspace, the grab, the lock, or the extension changes. It cannot see the widget or browser tab inside the window. After the shortcut is replayed, the client decides where the key goes.

## Clipboard coverage

Every textual offer is read up to 256 KiB and scanned. A clean result for one offer does not authorize another. An unknown offer beside text does not cancel the paste; the text is scanned and the extra offer is not. An unknown offer with no text, and a malformed or unreadable text offer, ask before pasting. **Cancel** is the default. **Paste anyway** sends the clipboard once. `x-kde-passwordManagerHint` is the marker KeePassXC-style tools place next to a password. That marker asks before the paste even when Gitleaks reports the text as clean. Paste redacted then replaces the clipboard text with `<REDACTED>`. Known image, audio, video, and file offers are not sent to Gitleaks, and only when they are the entire clipboard. An image next to `text/html` or `text/plain` still requires those text offers to pass.

The size cap bounds the copy Paste Guard keeps. It does not cap memory Mutter may use before that limit applies. Primary selection is not read. Context-menu paste, middle click, and Shift+Insert are not intercepted unless you also bind those shortcuts, and even then only the shortcut event is seen.

## Scanner

The parent process is the watchdog. On Gitleaks 8.30.1, `--timeout` did not stop a process blocked on open standard input, so a scanner timeout flag is not treated as proof that the process stopped. The parent kills it and reports failure.

Gitleaks issue 2328 is a false negative: a long first line whose later chunk starts with a binary signature can be reported as clean. This snapshot prepends one newline to the bytes it sends the scanner. That newline is not part of the clipboard and is not pasted. The regression test expects the installed 8.30.1 binary to miss the unprefixed fixture at a 125000-byte prefix and to report `github-pat` once the newline is present. An upgrade that reports the prefixed fixture as clean fails the test.

Rule names that match a short safe pattern are the only scanner fields kept. Match text is used in memory to build a redacted replacement and is then discarded. Secrets, fingerprints, and descriptions are not kept. There is no custom rule config, baseline, or allow list.

Paste redacted replaces every exact detected match with `<REDACTED>`, including repeated copies, and pastes the plain-text result. A password-manager hint replaces the whole clipboard text with `<REDACTED>`, because that text is the copied secret even when Gitleaks reports it clean. The clipboard is replaced with that text, so the original is not left available for the next paste. Encoded or split copies that Gitleaks did not report as the same match are not rewritten. If the replacement cannot be verified, nothing is pasted.

The child address-space limit is 3 GiB. Smaller limits aborted this Go runtime before it could scan. CPU time is limited to 15 seconds. Paste Guard does not set `RLIMIT_NPROC`: Linux applies that limit to the whole real user, so a value low enough to constrain one scanner can prevent Go from creating threads when the desktop user already has many processes. Go is instead started with `GOMAXPROCS=2`. If `prlimit` cannot attach the address-space and CPU limits while the process still exists, the scan fails. Standard output is capped at 1 MiB. These limits are not a sandbox.

The enable-time self-test scans a synthetic private-key block built at runtime. If that does not report `private-key`, text paste fails closed. Known non-text clipboards can still pass through.

## Status

Enabled means the switch is on. Operational means the self-test passed,
protection is not suspended, at least one shortcut is configured, and
`addKeybinding()` returned a nonzero action for every configured shortcut with
no string conflict among the checked system keybindings. An earlier synthetic
`get_keybinding_action()` probe produced false degraded status on Mutter 51.2
even while the shortcut was demonstrably intercepted, so registration itself is
now authoritative.

Suspension removes the bindings until the saved time, at most four hours ahead, so paste works and the panel says protection is suspended.

## What this is not

Paste Guard is not a data-loss-prevention product, not a clipboard manager, and not a guarantee that a secret cannot leave the machine. It keeps no clipboard history and it does not log clipboard bytes.
