# Limitations

These are properties of this snapshot, not temporary wording.

## Replay is not atomic

Bindings stay registered while protection is enabled. A one-shot `filter-keybinding` handler lets a single matching accelerator through to the focused client, and the extension queues that chord with a virtual keyboard in the same turn. The filter sees the binding name, not the input event, so a physical chord already queued can consume the pass-through. The keyboard grab during the check makes that window smaller. It does not close it. If that happens, the physical chord is delivered without a new scan, and the synthetic chord is dropped instead of being scanned again.

Autorepeat is ignored. A shortcut pressed while a check is already running is consumed and not forwarded. Disable, lock, and settings changes cancel the check and do not queue a replay. A replay that was already queued can still arrive. That is the paste that was approved.

Modifier state is read with `global.get_pointer()` when that call works. Modifiers that are already down are not pressed again. The Clutter keymap getter for the modifier mask is not available to extensions on this Shell, so a failed pointer query falls back to pressing and releasing the whole chord.

## The destination inside a window is unknown

Paste Guard records the focused window id and the active workspace. It cancels when that window, the workspace, the grab, the lock, or the extension changes. It cannot see the widget or browser tab inside the window. After the shortcut is replayed, the client decides where the key goes.

## Clipboard coverage

Every textual offer is read up to 256 KiB and scanned. A clean result for one offer does not authorize another. Unknown, malformed, and unreadable offers fail closed. Known image, audio, video, and file offers are not sent to Gitleaks, and only when they are the entire clipboard. An image next to `text/html` or `text/plain` still requires those text offers to pass.

The size cap bounds the copy Paste Guard keeps. It does not cap memory Mutter may use before that limit applies. Primary selection is not read. Context-menu paste, middle click, and Shift+Insert are not intercepted unless you also bind those shortcuts, and even then only the shortcut event is seen.

## Scanner

The parent process is the watchdog. On Gitleaks 8.30.1, `--timeout` did not stop a process blocked on open standard input, so a scanner timeout flag is not treated as proof that the process stopped. The parent kills it and reports failure.

Gitleaks issue 2328 is a false negative: a long first line whose later chunk starts with a binary signature can be reported as clean. This snapshot prepends one newline to the bytes it sends the scanner. That newline is not part of the clipboard and is not pasted. The regression test expects the installed 8.30.1 binary to miss the unprefixed fixture at a 125000-byte prefix and to report `github-pat` once the newline is present. An upgrade that reports the prefixed fixture as clean fails the test.

Rule names that match a short safe pattern are the only scanner fields kept. Match text, secrets, fingerprints, and descriptions are discarded. There is no custom rule config, baseline, or allow list.

The child address-space limit is 3 GiB. Smaller limits aborted this Go runtime before it could scan. CPU time is limited to 15 seconds. Paste Guard does not set `RLIMIT_NPROC`: Linux applies that limit to the whole real user, so a value low enough to constrain one scanner can prevent Go from creating threads when the desktop user already has many processes. Go is instead started with `GOMAXPROCS=2`. If `prlimit` cannot attach the address-space and CPU limits while the process still exists, the scan fails. Standard output is capped at 1 MiB. These limits are not a sandbox.

The enable-time self-test scans a synthetic private-key block built at runtime. If that does not report `private-key`, text paste fails closed. Known non-text clipboards can still pass through.

## Status

Enabled means the switch is on. Operational means the self-test passed, protection is not suspended, at least one shortcut is configured, and each configured shortcut is registered, free of a string conflict with the checked system keybindings, and confirmed with `get_keybinding_action()`. Until that confirmation succeeds, the panel shows a degraded state even if the binding was added. The confirmation probe sends the shortcut's key without modifiers while a grab is held. It can fail open from the status point of view: the binding may still be registered, and text paste is still checked, but the icon does not claim success.

Suspension removes the bindings until the saved time, at most four hours ahead, so paste works and the panel says protection is suspended.

## What this is not

Paste Guard is not a data-loss-prevention product, not a clipboard manager, and not a guarantee that a secret cannot leave the machine. It keeps no clipboard history and it does not log clipboard bytes.
