<p align="center">
  <img src="apps/menu-bar/Resources/AppIcon.iconset/icon_256x256@2x.png" alt="Ground Control app icon" width="144" />
</p>

<h1 align="center">Ground Control</h1>

<p align="center"><strong>Turn your Mac into your team on the ground.</strong></p>

<p align="center">
  <a href="#install-on-your-mac">Install on Mac</a>
  ·
  <a href="https://donate.stripe.com/6oU5kD83bfj4fP4aDsb7y0j">Support development</a>
</p>

Start work from your phone. Ground Control hands missions to the right **local agents** on your Mac, keeps context in a **plain Markdown second brain**, and brings jobs, approvals, and signals back into one calm command view—so work keeps moving without sitting back down at a desk.

**macOS only** for the official first release (Windows is not supported). The project is **source-available and free to use** for your own business under [PolyForm Shield 1.0.0](LICENSE)—not OSI open source; do not repackage Ground Control as a competing product. See [NOTICE](NOTICE).

## What you get

- **Phone-side control** — Start and steer work from your phone; agents run on your Mac in your real project folders.
- **Local agents** — Cursor, Kimi, and Codex stay on your machine, where your code already lives.
- **Second brain** — Optional Markdown vault for notes, search, and capture (Obsidian works well; it is never required).
- **YG3 connection** — Optionally sign into your own YG3 account from this Mac; credentials stay in your macOS Keychain.
- **Work and Personal board** — Keep Today’s commitments, context, verified outputs, and safe local task launches together.
- **Work Output** — Optionally keep local, owner-only person-hour estimates for completed missions, with no seeded records or external accounting integration.

## See it in action

The public read-only board uses fictional demo data—no owner key required. See the [release notes](docs/RELEASE_NOTES.md) for current changes and limits.

| Phone (390×844) | Desktop command view |
| --- | --- |
| ![Ground Control on phone](docs/assets/ground-control-public-mobile-390x844.png) | ![Ground Control on desktop](docs/assets/ground-control-public-desktop-1280.png) |

Run your own anonymous demo locally with `BOARD_PUBLIC_READ_ONLY=1` on `/board`. Configure optional download and support links via `PUBLIC_DOWNLOAD_URL` and `PUBLIC_DONATION_URL` in your local `.env` ([docs/PUBLIC_DEMO.md](docs/PUBLIC_DEMO.md)).

Regenerate screenshots after UI changes (relay running in public mode):

```bash
BOARD_BASE_URL=http://127.0.0.1:8787 node scripts/capture-board-screenshots.mjs
```

## Three steps. Then walk away.

### 1. Install on your Mac

Download the free **Ground Control.app** from your organization’s public download page, move it to Applications, and open it. The app does not include local account data.

### 2. Connect your tools (optional)

- **YG3** — During setup, choose whether to sign into your own YG3 account. This release connects only; it does not select workspaces, import account data, or run background sync. Reconnect with `npm run yg3:login` if access is revoked.
- **Second brain** — Point `BRAIN_*` env vars at any local Markdown folder during setup.
- **Agents** — Set Cursor/Kimi/Codex paths in `config.yaml` when setup prompts you.

### 3. Start from your phone

Open the board, send the mission, and let your Mac be the team on the ground. Tokens live in Keychain; caches under `data/` (gitignored). Your production data never ships with this repository.

## Build from source

```bash
git clone https://github.com/YG3-ai/ground-control-public.git ground-control-public
cd ground-control-public
npm run setup:mac
npm run doctor
```

`setup:mac` is guided and idempotent: it runs bootstrap/build when needed, generates fresh local secrets in `.env` (mode `0600`), creates `config.yaml` when missing, can connect your YG3 account, and can record a Second Brain path. Set `PUBLIC_BASE_URL` yourself before exposing the service; never commit `.env`.

Open the owner board at `http://127.0.0.1:8787/board` after relay and worker are running ([Operator guide](docs/OPERATOR_GUIDE.md) for always-on services). For a step-by-step operator checklist (bootstrap flags, tunnels, verify), see [docs/SETUP_MAC.md](docs/SETUP_MAC.md).

## Troubleshooting

| Situation | What to run |
| --- | --- |
| Check configuration | `npm run doctor` |
| Reconnect your YG3 account | `npm run yg3:login` |
| Relay + worker development | `npm run relay` and `npm run worker` |

More: [docs/SETUP_MAC.md](docs/SETUP_MAC.md) · [Work Output](docs/WORK_OUTPUT.md) · [YG3 connection](docs/YG3_MCP_INTEGRATION.md) · [macOS distribution](docs/MACOS_DISTRIBUTION.md) · [docs/OPERATOR_GUIDE.md](docs/OPERATOR_GUIDE.md) · [release notes](docs/RELEASE_NOTES.md)

## Customize and contribute

Fork and adapt for your workflow. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Free to use and customize for your own business. Do not repackage Ground Control as a competing product.

[PolyForm Shield 1.0.0](LICENSE) · [NOTICE](NOTICE)

## Support

- **Source:** [ground-control-public](https://github.com/YG3-ai/ground-control-public)
- **Download:** Set `PUBLIC_DOWNLOAD_URL` for your distribution.
- **Donate:** [support Ground Control on Stripe](https://donate.stripe.com/6oU5kD83bfj4fP4aDsb7y0j) (optional; helps fund macOS development)
