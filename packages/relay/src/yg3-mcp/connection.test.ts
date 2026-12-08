import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildKeychainAddArgs, buildKeychainFindArgs } from "./keychain.js";
import { Yg3MetadataStore } from "./metadata-store.js";
import { Yg3OAuthProvider } from "./oauth-provider.js";
import { MemoryTokenStore } from "./token-store.js";
import { validateYg3McpUrl } from "./url.js";

describe("generic YG3 connection", () => {
  it("requires HTTPS except for an explicit loopback test endpoint", () => {
    expect(() => validateYg3McpUrl("http://example.test/mcp")).toThrow();
    expect(validateYg3McpUrl("https://mcp.yg3.ai/mcp").protocol).toBe("https:");
    expect(validateYg3McpUrl("http://127.0.0.1:9999/mcp").hostname).toBe("127.0.0.1");
  });

  it("uses Keychain argv arrays and never shells token payloads", () => {
    const add = buildKeychainAddArgs("token-json");
    expect(add[0]).toBe("add-generic-password");
    expect(add).toContain("-w");
    expect(buildKeychainFindArgs()).not.toContain("-w");
  });

  it("keeps dynamic-client metadata local and clears temporary PKCE state", () => {
    const dir = mkdtempSync(join(tmpdir(), "gc-yg3-connection-"));
    const store = Yg3MetadataStore.defaultPath(dir);
    store.save({
      client: {
        client_id: "local-dynamic-client",
        redirect_uris: ["http://127.0.0.1/callback"],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      oauthState: "temporary-state",
      codeVerifier: "temporary-verifier",
      redirectUri: "http://127.0.0.1/callback",
    });
    store.clearPkceSession();

    const data = store.load();
    expect(data.client?.client_id).toBe("local-dynamic-client");
    expect(data.oauthState).toBeUndefined();
    expect(data.codeVerifier).toBeUndefined();
    expect(statSync(join(dir, "yg3", "oauth-client.json")).mode & 0o077).toBe(0);
    expect(readFileSync(join(dir, "yg3", "oauth-client.json"), "utf8")).not.toContain("token-json");
    rmSync(dir, { recursive: true, force: true });
  });

  it("registers a local OAuth client without embedding an account identity", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gc-yg3-provider-"));
    const metadataStore = Yg3MetadataStore.defaultPath(dir);
    const provider = new Yg3OAuthProvider({
      redirectUrl: "http://127.0.0.1/callback",
      metadataStore,
      tokenStore: new MemoryTokenStore(),
    });
    expect(provider.clientMetadata.client_name).toBe("Ground Control");
    expect(provider.clientMetadata.redirect_uris).toEqual(["http://127.0.0.1/callback"]);
    expect(await provider.tokens()).toBeUndefined();
    rmSync(dir, { recursive: true, force: true });
  });
});
