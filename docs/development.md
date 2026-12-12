# Development status

This snapshot is not production-ready. The notes below separate checks that were run from behavior that is still an assumption. Nothing here enabled Paste Guard in the live GNOME session, restarted that session, or read its clipboard.

## Verified locally

The December 10 revalidation used the installed GNOME Shell 51.2, Mutter
51.2, GJS 1.90.2, GLib 2.90.2, and GTK 4.24.2 packages. Gitleaks remained
8.30.1. The extension metadata continues to declare Shell major version
`51`, which is the GNOME extension compatibility convention for 51.x.

Policy decisions, MIME classification, report interpretation, protection status, accelerator parsing, and the one-shot replay guard are covered by Node tests. Those tests do not start GNOME Shell.

The Node checks against the installed Gitleaks 8.30.1 binary showed:

- Ordinary text exits clean, and a runtime-built private-key sample is a detection. The scan result keeps the rule name and a `<REDACTED>` replacement; it does not keep the key text.
- The issue 2328 fixture with a 125000-byte prefix and no leading newline is reported clean. The same bytes with one leading newline are reported as `github-pat`. The wrapper always sends that extra newline, and only to the scanner.
- `gitleaks --timeout 1` left a process blocked on open standard input alive for more than a second. The extension's parent watchdog is what stops a scan.

The GJS scanner tests, using Gio subprocesses and the same synthetic fixtures, passed after the address-space limit was set to 3 GiB. A smaller limit aborted this Go runtime before it scanned. Across the 51.2 revalidation runs, the ordinary text sample completed in about 24 to 33 ms. Those numbers are scanner time only. They are not the time from a keypress to a paste.

ESLint completed without findings. A Gitleaks scan of the working tree reported no leaks. The private-key header and the test token are assembled at runtime so the source does not contain those strings.

`scripts/pack.sh` produces a zip whose root contains `metadata.json`, `extension.js`, and the `shared/`, `shell/`, and `src/` directories. A `gnome-extensions install` into a private data directory, with a private runtime directory, unpacked that layout. That command did not use the live session bus.

A required-API probe against the 51.2 typelibs confirmed the Clutter actor,
context, backend, seat, and virtual-input methods; Meta selection and
keybinding methods; St clipboard methods; Shell action modes; and Gio
subprocess support. Mutter 51.2 removed the old top-level
`Clutter.get_default_seat()` helper. Paste Guard now obtains the seat through
the stage's Clutter context and backend, while retaining the old helper as a
fallback for earlier 51.x builds.

A separate preferences API probe confirmed the Adwaita preferences page,
group, switch, spin, and action-row APIs and the GTK shortcut-capture APIs
used by `prefs.js` against GTK 4.24.2.

The first live self-test after the upgrade exposed a resource-limit bug:
`RLIMIT_NPROC=64` was applied to the entire desktop user, not just Gitleaks.
In the user service manager, Go aborted with `pthread_create failed` because
the account already had more processes and threads than that limit. The
per-user process limit was removed. The address-space and CPU limits,
`GOMAXPROCS=2`, input and output caps, and parent watchdog remain. A scanner
self-test run in a transient user service passed after this change.

A private `dbus-run-session` then ran `gnome-shell --headless --wayland` (GNOME Shell and Mutter 51.2) with its own home, config, data, and runtime directories. The packed extension was enabled only in that session. `gnome-extensions info` reported Paste Guard enabled and `ACTIVE`, and the shell log from that run had no JavaScript exception. The live `org.gnome.shell enabled-extensions` value was the same before and after. The headless Shell did contact logind and GDM while it started. It used its own Wayland socket. GPU, portal, accessibility, and service warnings caused by the isolated environment were present and did not stop the extension from loading. No paste shortcut was configured, so the run did not read a clipboard, open the confirmation dialog, or replay a key.

The first configured clean paste in the updated live session exposed a replay
bug: the same global binding remained registered and consumed the synthetic
shortcut, so the focused text editor received nothing. A second live attempt
proved that removing the binding immediately before injection still did not
make Mutter deliver the repeated chord. `Ctrl+V` is still delivered as
`Shift+Insert` with that binding left in place. `Ctrl+Shift+V` is delivered as
itself after the bindings are lifted for 50 ms on each side, because a terminal
does not treat `Shift+Insert` as paste. That lift is not yet confirmed in a
live terminal.

Reinstalling the zip in the same session does not load revised JavaScript: Shell
51.2 retains the old ES module after disable, enable, and reset. Its advertised
`ReloadExtension` D-Bus method returns `NotSupported`, so loading a revision
used to require the next login. The package now assigns runtime code a
content-derived module path, while the root extension reads that path from the
installed metadata on each enable. In the isolated Shell 51.2 test, the original
runtime directory was removed, metadata was changed to a new valid path, and
disable/enable loaded the replacement with the extension still `ACTIVE`.
Loading this root loader for the first time still requires a new Shell process.

## Not verified

- The revised replay into a real Wayland client or an XWayland client
- The confirmation dialog, Cancel, Escape, Paste redacted, and Paste anyway
- Clipboard transfer through Mutter, including a cap, a timeout, and mixed text and image offers
- Time from the shortcut to the replayed key
- Uninstall or disable from the running desktop
- Upgrade behavior of a Gitleaks build other than 8.30.1

Until those are run, end-to-end interception is an assumption, subject to the
constraints in [limitations.md](limitations.md). The panel is specified to stay
visible unless every operational condition is true, which is covered by the
status unit tests and not by a live paste.
