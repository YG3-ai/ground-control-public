# Release checklist

Use before tagging or publishing a public archive.

## Legal and metadata

- [ ] `LICENSE` is unmodified PolyForm Shield 1.0.0 with `Required Notice: Copyright 2026 YG3`
- [ ] `NOTICE` present
- [ ] `THIRD_PARTY_NOTICES.md` updated if dependencies changed

## Hygiene

- [ ] Publish from a newly initialized repository with one root commit; do not mirror or push private history
- [ ] No `.env` or `.env.*` file, `config.yaml`, `data/`, `logs/`, or `launchd/rendered/` in the candidate
- [ ] `npm run check:release` passes
- [ ] `npm run stage:release-candidate` passes (secret + private path scan on staged tree)
- [ ] `npm run check:dependency-licenses` — no unknown or blocked licenses
- [ ] Review `docs/MACOS_UPDATER.md`; do not configure automatic updates without the release signing material

## Quality (macOS)

- [ ] `npm run test:setup`
- [ ] `npm run test:release`
- [ ] `npm run typecheck` and `npm run build`
- [ ] Relay public-demo and commitments tests pass

## Ship

- [ ] README commands verified with `npm run setup:mac -- --dry-run` on a clean temp root
- [ ] Do not publish until candidate manifest is clean

## Release notes

- [ ] Update `docs/RELEASE_NOTES.md` with user-visible changes and known limits
