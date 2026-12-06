# Contributing

Paste Guard is a development snapshot. Changes should keep the fail-closed behavior and should not claim a live paste path that was not run.

## Local checks

```sh
scripts/check.sh
```

That runs the Node tests, ESLint, a Gitleaks scan of the tree when the binary is installed, and the GJS scanner tests when `gjs` is installed. The GJS tests talk to the local Gitleaks binary and use runtime-built synthetic values. Do not commit a real secret, a real clipboard, or a home-directory path.

`scripts/isolated-shell.sh` starts a private headless Shell. It is not part of the default check. Do not enable the extension in the live session as a test.

## Code boundaries

- `shared/` must not import Clutter, Meta, St, Shell, Gtk, or Adw
- `src/scanner.js` may import GLib and Gio only
- `prefs.js` must not import Clutter, Meta, St, or Shell
- `disable()` stays synchronous
- Do not log clipboard bytes, scanner standard output, or process arguments that contain them
- Do not add a default paste shortcut
- Do not add a network client

## Commits

Prefer a commit that explains why the behavior changed. Do not commit `node_modules/`, extension zip files, or compiled schemas.
