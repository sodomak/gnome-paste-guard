# Security

Paste Guard is an unreleased development snapshot. It is not a finished security control. [docs/threat-model.md](docs/threat-model.md) and [docs/limitations.md](docs/limitations.md) are part of that claim.

## Reporting

Report a vulnerability privately in the GitHub repository once it exists. Do not include a real clipboard, a real credential, or a crash dump that might contain one. A synthetic fixture is enough.

## Data handling

Clipboard bytes stay in the Shell process and in the standard input of one local Gitleaks process. They are not written to the scanner's working directory, not logged, and not sent on the network. Scanner findings keep only rule names that match a short safe pattern. Match text is held only long enough to replace it with `<REDACTED>` and is not shown or logged. The confirmation dialog does not show the clipboard.

## Checks that are enforced in code

- Textual offers are scanned together. One clean offer does not authorize an unread sibling
- Reads are capped and timed. A prefix is a failure
- The parent kills a scanner that exceeds the configured timeout
- `prlimit` must attach, or that scan fails
- The self-test must report `private-key`, or text paste stays blocked
- Paste anyway authorizes one replay. That includes a check that did not finish, and Cancel stays the default
- Paste redacted installs only text whose detected matches were replaced, then pastes that clipboard once. A password-manager hint replaces the clipboard text with `<REDACTED>` instead of a Gitleaks span
- A focus, workspace, lock, or disable change cancels the check

## Checks that are not claims

Live paste into Wayland and XWayland clients, the residual replay race, and uninstall from a running session are described in the development notes. They are not closed by this file.
