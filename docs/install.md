# Install and uninstall

This is documentation for an unreleased development snapshot. These steps were not run against a live GNOME session, and the extension was not enabled there. Read [development.md](development.md) and [limitations.md](limitations.md) first. Do not treat a successful install as a finished security check.

## Packages

Install GNOME Shell 51, Gitleaks, and util-linux (`prlimit`). The extension does not bundle Gitleaks.

## User install

From a checkout:

```sh
scripts/pack.sh
gnome-extensions install --force dist/paste-guard@sodomak.github.io.shell-extension.zip
```

`scripts/pack.sh` builds `dist/paste-guard@sodomak.github.io.shell-extension.zip`. On this GNOME version, `gnome-extensions pack --extra-source` stores extra files by basename, which would break the `shared/`, `shell/`, and `src/` imports, so the script assembles the zip with those directories intact and compiles the schema into it.

A Shell restart is how GNOME loads a newly installed extension. That restart was not performed here. After you choose to load it, enable Paste Guard from Extensions and set a shortcut in preferences. Until a shortcut is set, nothing is intercepted. The panel icon remains visible until the status is operational.

## Uninstall

Disable Paste Guard, remove `~/.local/share/gnome-shell/extensions/paste-guard@sodomak.github.io`, and restart the Shell when you are ready for it to drop the extension. Uninstall from a running desktop was not tested. Disabling the extension is synchronous: it drops the grab, clears a pending replay, removes the shortcuts, and stops a scanner process. A key that was already queued can still be delivered.

## System package

[packaging/arch/PKGBUILD](../packaging/arch/PKGBUILD) describes an Arch package layout. It was not built and it was not published.
