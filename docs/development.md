# Development status

This snapshot is not production-ready. The notes below separate checks that were run from behavior that is still an assumption. Nothing here enabled Paste Guard in the live GNOME session, restarted that session, or read its clipboard.

## Verified locally

Policy decisions, MIME classification, report interpretation, protection status, accelerator parsing, and the one-shot replay guard are covered by Node tests. Those tests do not start GNOME Shell.

The Node checks against the installed Gitleaks 8.30.1 binary showed:

- Ordinary text exits clean, and a runtime-built private-key sample is a detection. The token text is not present in the redacted report.
- The issue 2328 fixture with a 125000-byte prefix and no leading newline is reported clean. The same bytes with one leading newline are reported as `github-pat`. The wrapper always sends that extra newline, and only to the scanner.
- `gitleaks --timeout 1` left a process blocked on open standard input alive for more than a second. The extension's parent watchdog is what stops a scan.

The GJS scanner tests, using Gio subprocesses and the same synthetic fixtures, passed after the address-space limit was set to 3 GiB. A smaller limit aborted this Go runtime before it scanned. On that run, the ordinary text sample completed in about 23 ms. That number is scanner time only. It is not the time from a keypress to a paste.

ESLint completed without findings. A Gitleaks scan of the working tree reported no leaks. The private-key header and the test token are assembled at runtime so the source does not contain those strings.

`scripts/pack.sh` produces a zip whose root contains `metadata.json`, `extension.js`, and the `shared/`, `shell/`, and `src/` directories. A `gnome-extensions install` into a private data directory, with a private runtime directory, unpacked that layout. That command did not use the live session bus.

A private `dbus-run-session` then ran `gnome-shell --headless --wayland` (GNOME Shell and Mutter 51.1) with its own home, config, data, and runtime directories. The packed extension was enabled only in that session. `gnome-extensions info` reported Paste Guard enabled and `ACTIVE`, and the shell log from that run had no JavaScript exception. The live `org.gnome.shell enabled-extensions` value was the same before and after. The headless Shell did contact logind and GDM while it started. It used its own Wayland socket. No paste shortcut was configured, so the run did not read a clipboard, open the confirmation dialog, or replay a key.

## Not verified

- A configured shortcut intercepted in the headless Shell, or in the live session
- Replay into a real Wayland client or an XWayland client
- The confirmation dialog, Cancel, Escape, and Paste anyway
- Clipboard transfer through Mutter, including a cap, a timeout, and mixed text and image offers
- The shortcut-confirmation probe (`get_keybinding_action()`)
- Time from the shortcut to the replayed key
- Uninstall or disable from the running desktop
- Upgrade behavior of a Gitleaks build other than 8.30.1

Until those are run, end-to-end interception is an assumption, including the residual race described in [limitations.md](limitations.md). The panel is specified to stay visible unless every operational condition is true, which is covered by the status unit tests and not by a live paste.
