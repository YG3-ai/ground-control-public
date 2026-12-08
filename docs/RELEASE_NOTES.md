# Release notes

## Unreleased

- Added the authenticated Work and Personal project board at `/projects`, including Today lanes, card detail, resumable context, verified-output links, and guarded task launch.
- Reintroduced an optional generic YG3 OAuth connection for the current Mac user. It stores tokens in Keychain and does not include workspace selection, account imports, or background sync.
- Kept the existing anonymous board demo deterministic and source-only.

## Known limits

- Ground Control remains source-available under PolyForm Shield 1.0.0; it is not OSI open source.
- The macOS menu-bar app can show a configured release prompt, but automatic signed updates are not yet enabled. See `MACOS_DISTRIBUTION.md` and `MACOS_UPDATER.md` before distribution.
