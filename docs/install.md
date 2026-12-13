# Install and configure

These steps install Paste Guard into a GNOME Shell 51 session on Wayland. [limitations.md](limitations.md) records what a configured shortcut still cannot see.

## 1. Install the dependencies

The running extension needs `gitleaks` on `PATH`. `prlimit` comes from util-linux and is already present on a GNOME system. Packing a zip from a checkout also needs Python 3, `zip`, and `glib-compile-schemas`.

| Program | Arch | Fedora | Debian, Ubuntu |
| --- | --- | --- | --- |
| `gitleaks` | `gitleaks` | `gitleaks` | `gitleaks` |
| `python3` | `python` | `python3` | `python3` |
| `zip` | `zip` | `zip` | `zip` |
| `glib-compile-schemas` | `glib2` | `glib2` | `libglib2.0-bin` |

If a repository does not ship `gitleaks`, install the upstream release binary and put it on `PATH`.

Check the scanner:

```sh
gitleaks version
command -v prlimit
```

## 2. Pack and install the extension

From a checkout of this repository:

```sh
scripts/pack.sh
gnome-extensions install --force dist/paste-guard@sodomak.github.io.shell-extension.zip
```

The zip is `dist/paste-guard@sodomak.github.io.shell-extension.zip`. `scripts/pack.sh` keeps the `shared/`, `shell/`, and `src/` directories and compiles the GSettings schema. `gnome-extensions pack --extra-source` on this GNOME version stores extra files by basename, which would break those imports, so the script builds the zip itself.

Log out and back in after the first installation, or when upgrading from a build
that predates the versioned runtime loader. GNOME Shell 51.2 does not reload an
already imported root module; its advertised `ReloadExtension` D-Bus method
returns `NotSupported`.

Once the versioned loader has run in a session, later development builds can be
loaded without another logout:

```sh
gnome-extensions disable paste-guard@sodomak.github.io
gnome-extensions install --force dist/paste-guard@sodomak.github.io.shell-extension.zip
gnome-extensions enable paste-guard@sodomak.github.io
```

The package assigns changed runtime code a new module path. Disable before
replacing files so no scan is using the old path.

## 3. Enable it

```sh
gnome-extensions enable paste-guard@sodomak.github.io
```

You can also enable Paste Guard in the Extensions application. With the default settings it still does not intercept a paste: both shortcuts are empty.

## 4. Set the shortcuts

```sh
gnome-extensions prefs paste-guard@sodomak.github.io
```

In the Extensions application, open the gear icon on Paste Guard.

| Control | What to do |
| --- | --- |
| Check configured paste shortcuts | Leave this on. It is the default. |
| First paste shortcut | Click **Ctrl+V**, or **Record** and press your own chord. |
| Second paste shortcut | Click **Ctrl+Shift+V** if you also want the alternate paste. |
| Record | Press the next shortcut. It must include a modifier. |
| Clear | Remove that shortcut. |
| Scanner timeout | Seconds for one check. Default 3, range 1 to 10. |
| 15 minutes, 1 hour, 4 hours | Suspend interception until that time. |
| Resume now | End a suspension immediately. |

A shortcut with no modifier is rejected. `Shift+Insert` is reserved for
delivering an approved `Ctrl+V` and cannot be recorded as a trigger.
`Ctrl+Shift+V` is delivered as the same chord, so a terminal paste still works.
Suspension cannot be longer than four hours.

## 5. Read the panel icon

A warning icon stays in the top bar until protection is operational. Operational means the switch is on, protection is not suspended, the Gitleaks self-test passed, and every shortcut you saved is registered. The icon is hidden only in that state.

After that, a clean clipboard pastes with no dialog. A Gitleaks detection, or a clipboard marked by a password manager such as KeePassXC, shows **Cancel**, **Paste redacted**, and **Paste anyway**. **Cancel** is the default. Escape cancels. **Paste redacted** replaces each detected value with `<REDACTED>` and pastes that text. For a password-manager copy it replaces the clipboard text with `<REDACTED>`. A check that cannot finish shows **Cancel** and **Paste anyway**. **Cancel** is the default. **Paste anyway** sends the clipboard once.

## Uninstall

```sh
gnome-extensions disable paste-guard@sodomak.github.io
rm -rf ~/.local/share/gnome-shell/extensions/paste-guard@sodomak.github.io
```

Log out and back in so the running Shell drops it. Disable stops a scanner process, drops the keyboard grab, and removes the shortcuts. A key that was already queued can still arrive.

## System package

[packaging/arch/PKGBUILD](../packaging/arch/PKGBUILD) describes an Arch package layout. It was not built and it was not published. Use the user install above.
