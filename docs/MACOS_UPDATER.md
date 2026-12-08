# macOS updater operator setup

The menu-bar app is built as a local Swift package and currently has no updater configured. This is intentional: a standard macOS updater (Sparkle) needs a release signing workflow and a stable HTTPS appcast. Do not add a placeholder public key or an unsigned update feed.

Before enabling Sparkle for a distributed `.app`, the release operator must:

1. Create and protect a Sparkle EdDSA private key outside this repository; commit only its matching public key in the app bundle.
2. Sign and notarize each app archive with the distribution identity held by the release operator.
3. Publish versioned archives and a TLS-protected appcast at an operator-controlled URL.
4. Sign every appcast enclosure with the private updater key, then test update and rollback behavior from the immediately preceding signed version.
5. Add the Sparkle dependency, `SUFeedURL`, and `SUPublicEDKey` only in the same reviewed change that introduces the real public key and feed URL.

Until those prerequisites exist, release the menu-bar app as a manually installed artifact. The existing **Check for updates** command may be configured at packaging time with a public, unsigned release manifest and download page; it does not download or install anything. No signing keys, appcast credentials, or distribution URLs belong in this repository.
