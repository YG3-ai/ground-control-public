# Connect your YG3 account

Ground Control can connect this Mac to the current user's YG3 account through the official MCP OAuth flow. The connection is optional and is disabled by default.

## Sign in

Either accept the YG3 prompt in `npm run setup:mac`, or add `YG3_MCP_ENABLED=1` to your local `.env` and run:

```bash
npm run yg3:login
```

The command opens a browser and accepts its callback only on a temporary loopback address. OAuth tokens are saved in the current macOS user's Keychain. Non-secret dynamic-client registration metadata is stored under the configured `RELAY_DATA_DIR` with restrictive local permissions; it is ignored by Git and must never be copied into a release.

## Release boundary

This distribution intentionally has no YG3 workspace selector, account records, account-data import, board feed, raw cache, or background sync. Signing in authorizes the local connection only. Ground Control does not print OAuth tokens, account identifiers, or callback parameters.

If access is revoked, run `npm run yg3:login` again. To remove local connection state, remove the `ground-control-yg3-mcp` Keychain item and the local `data/relay/yg3/` directory on that Mac; do not remove shared or other users' data.
