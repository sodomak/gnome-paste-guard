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

- GNOME Shell 51 on Wayland
- Gitleaks on `PATH`
- `prlimit` from util-linux
- `zip` and `glib-compile-schemas`, used by `scripts/pack.sh`

The current development snapshot was revalidated with GNOME Shell 51.2,
Mutter 51.2, GJS 1.90.2, GLib 2.90.2, and GTK 4.24.2. The metadata declares
Shell major version `51`, so it covers 51.x releases. End-to-end paste into a
real client is still unverified; see [docs/development.md](docs/development.md).

On Arch Linux:

```sh
sudo pacman -S --needed gitleaks zip glib2
```

GNOME Shell and util-linux are already part of a GNOME install.

## Install

From a checkout of this repository:

```sh
scripts/pack.sh
gnome-extensions install --force dist/paste-guard@sodomak.github.io.shell-extension.zip
```

Log out and back in so the Shell loads the new extension. On Wayland, a Shell restart from the keyboard does not reload extensions. Then enable it:

```sh
gnome-extensions enable paste-guard@sodomak.github.io
```

The same switch is in the Extensions application. Enabling it does not intercept a paste until you set a shortcut.

## Configure

Open the preferences:

```sh
gnome-extensions prefs paste-guard@sodomak.github.io
```

In the Extensions application, use the gear icon on Paste Guard.

- **Check configured paste shortcuts** is on by default. Leave it on.
- On **First paste shortcut**, click **Ctrl+V**. On **Second paste shortcut**, click **Ctrl+Shift+V**. **Record** captures another chord that includes a modifier. **Clear** removes that shortcut. Until one of these is set, nothing is intercepted.
- **Scanner timeout** is 3 seconds. The allowed range is 1 to 10.
- **15 minutes**, **1 hour**, and **4 hours** suspend interception until that time. **Resume now** turns it back on. Four hours is the maximum.

The warning icon in the top bar stays visible while protection is off, suspended, still starting, or not fully registered. It disappears only when the self-test has passed and every shortcut you set is registered. A clean paste then goes through with no dialog. A detection shows **Cancel**, **Paste redacted**, and **Paste anyway**. **Cancel** is the default, and Escape cancels too. **Paste redacted** replaces each detected value with `<REDACTED>`.

## Uninstall

```sh
gnome-extensions disable paste-guard@sodomak.github.io
rm -rf ~/.local/share/gnome-shell/extensions/paste-guard@sodomak.github.io
```

Log out and back in afterward. More detail is in [docs/install.md](docs/install.md).

## Layout

Shared decisions live in `shared/` and can be tested with Node. The GNOME Shell process uses `extension.js`, `shell/`, and `src/scanner.js`. Preferences use `prefs.js` in a separate process. The longer install notes are in [docs/install.md](docs/install.md).
