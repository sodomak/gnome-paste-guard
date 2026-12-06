# Paste Guard

Paste Guard is an unreleased development snapshot for GNOME Shell 51 on Wayland. It is not a stable release and it is not production-ready.

Before a paste shortcut that you configure, Paste Guard reads the textual clipboard offers on this computer and scans them with the local Gitleaks binary. A clean scan replays that shortcut. A detection asks you to cancel or paste once. A failed, truncated, or untrustworthy check does not paste. Nothing in the clipboard is sent over the network.

No paste shortcut is intercepted until you set one in the extension preferences. Protection can be turned on in settings while the panel icon still shows that interception is not operational.

End-to-end paste into a live Wayland or XWayland client has not been verified. See [docs/development.md](docs/development.md) for what was checked and what remains an assumption. See [docs/limitations.md](docs/limitations.md) before relying on it.

## What you configure

- Protection, on by default
- Two paste shortcuts, empty by default, with explicit Ctrl+V and Ctrl+Shift+V actions
- Scanner timeout, 1 to 10 seconds, default 3
- Suspension for up to 4 hours, with a visible panel state

The panel icon is hidden only while protection is operational: enabled, not suspended, scanner self-test passed, and every configured shortcut registered, confirmed, and free of conflicts.

## Requirements

- GNOME Shell 51
- Gitleaks on `PATH`
- `prlimit` from util-linux

## Layout

Shared decisions live in `shared/` and can be tested with Node. The GNOME Shell process uses `extension.js`, `shell/`, and `src/scanner.js`. Preferences use `prefs.js` in a separate process.

Install notes are in [docs/install.md](docs/install.md). They are documentation for this snapshot; the author did not install or enable the extension in a live session.
