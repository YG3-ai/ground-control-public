# macOS distribution channel

Ground Control is source-available at [ground-control-public](https://github.com/YG3-ai/ground-control-public) and offered as a free downloadable macOS app. Build the app artifact locally with:

```bash
bash scripts/build-menubar.sh
```

The resulting `apps/menu-bar/dist/Ground Control.app` contains the menu-bar executable, `Info.plist`, icon resources, and a generic built relay/worker runtime. It does not package the repository, `.git`, `.env`, relay data, Keychain contents, or local workspaces.

By default, **Check for updates** uses the public `ground-control-public` GitHub Releases feed and opens that repository’s Releases page. A release operator may configure another public HTTPS download page and version-manifest URL for a distribution build:

```bash
GROUND_CONTROL_RELEASE_API_URL=https://updates.example.com/ground-control/latest.json \
GROUND_CONTROL_RELEASE_PAGE_URL=https://downloads.example.com/ground-control \
bash scripts/build-menubar.sh
```

The manifest must return a JSON `tag_name` string, for example `"v0.2.0"`. **Check for updates** compares the packaged version with the manifest and opens the public release page when newer.

Do not publish or distribute an artifact until it is signed and reviewed. See [MACOS_UPDATER.md](MACOS_UPDATER.md) for the later Sparkle, signing, notarization, and automatic-update work.
# Downloadable macOS app

`Ground Control.app` embeds a generic relay/worker runtime and a Node runtime. On first launch, the app installs that runtime into `~/Library/Application Support/Ground Control/runtime`, generates fresh local service secrets there, and starts it with a per-user LaunchAgent. A downloaded app therefore does not require a private repository checkout or a separate Node installation.

The app bundle contains no `.env`, account metadata, task data, or OAuth tokens. Each user connects their own YG3 account from **Connect YG3 account…**; tokens are stored in that macOS user's Keychain and public OAuth client metadata is generated under the Application Support runtime data directory.

Build configuration may set `GROUND_CONTROL_RELEASE_API_URL` and `GROUND_CONTROL_RELEASE_PAGE_URL`; absent values use the public GitHub Releases defaults. Before any release, build architecture-specific (or universal) artifacts with an appropriate matching bundled Node executable and sign and notarize them.
