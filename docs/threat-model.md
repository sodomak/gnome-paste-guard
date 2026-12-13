# Threat model

Paste Guard reduces one mistake: a configured paste shortcut delivering clipboard text to the focused client before anyone looks at it. The clipboard is untrusted input. Gitleaks is a local detector, not a proof that the text is safe.

## In scope

- Textual clipboard offers, including plain text, HTML, RTF, URI lists, and the XWayland text atoms exposed through the same compositor selection
- A second textual offer that was not read or not scanned
- Offers Paste Guard cannot classify
- Reads that time out, exceed the size cap, or return a prefix
- Gitleaks output that is empty, malformed, truncated, or produced after the parent killed the process
- A scanner binary that fails its private-key self-test
- A shortcut that is not actually registered
- A focus window, workspace, lock, or extension disable that changes while a check is in progress
- One confirmation applying only to the fingerprinted offers that were scanned

## Out of scope

- Paste paths that are not the configured shortcuts, including context menus, middle click, and primary selection
- A person who chooses Paste anyway
- A secret written into an image, file payload, or other known non-text offer with no textual sibling
- The widget or browser tab inside one window. Wayland does not tell the compositor which one will receive the replayed key
- A local process that replaces `gitleaks`, `prlimit`, or the GNOME session
- Network exfiltration. The extension does not open one
- Another user's clipboard, or a clipboard Paste Guard was not asked to read

## Trust

The extension trusts the GNOME Shell process it runs in and the `gitleaks` and `prlimit` binaries it executes. It does not trust clipboard bytes, Gitleaks stdout, or a `GITLEAKS_CONFIG` value inherited from the session. The scanner is started with a minimal environment and an empty private working directory. Clipboard bytes are written only to that process's standard input.

## Fail closed

Text is pasted only after a clean report for every textual offer, after Paste redacted replaces each detected match with `<REDACTED>`, or after an explicit Paste anyway for one detection of those same bytes. A clipboard that carries `x-kde-passwordManagerHint` is not treated as clean: Paste Guard asks first, and Paste redacted replaces that clipboard text with `<REDACTED>`. An unknown offer next to text is not scanned and does not cancel that text. An unknown offer with no text, a failed scan, or any other unfinished check asks first. **Cancel** is the default. **Paste anyway** sends that clipboard once. Images, audio, video, and the known file offers pass through only when no textual offer is present.

Operational status is separate from the enabled switch. The panel icon stays
visible until the self-test has passed and every configured shortcut has been
accepted by Shell's keybinding registration API.
