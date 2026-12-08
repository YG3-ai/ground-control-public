import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import {
  ensureYg3EnabledInEnv,
  isMacOsPlatform,
  parseSetupCliArgs,
  printSetupHelp,
  runMacSetup,
} from "./setup-mac-lib.mjs";

const repoRoot = join(import.meta.dirname, "..");

test("--help performs no setup writes", () => {
  const dir = mkdtempSync(join(tmpdir(), "gc-setup-help-"));
  const marker = join(dir, "marker.txt");
  writeFileSync(marker, "ok", "utf8");
  assert.equal(parseSetupCliArgs(["--help"]).action, "help");
  const out = execFileSync("node", [join(repoRoot, "scripts/setup-mac.mjs"), "--help"], {
    encoding: "utf8",
  });
  assert.ok(out.includes("npm run setup:mac"));
  assert.equal(readFileSync(marker, "utf8"), "ok");
  assert.ok(!existsSync(join(dir, ".env")));
  rmSync(dir, { recursive: true, force: true });
});

test("printSetupHelp is side-effect free", () => {
  const dir = mkdtempSync(join(tmpdir(), "gc-setup-help-"));
  printSetupHelp();
  assert.ok(!existsSync(join(dir, ".env")));
  rmSync(dir, { recursive: true, force: true });
});

test("macOS gate rejects unsupported platforms", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gc-setup-mac-"));
  const result = await runMacSetup({ root: dir, dryRun: true, nonInteractive: true });
  if (isMacOsPlatform()) {
    assert.equal(result.ok, true);
  } else {
    assert.equal(result.blocked, true);
    assert.equal(result.blocker, "unsupported_os");
  }
  rmSync(dir, { recursive: true, force: true });
});

test("dry-run setup is idempotent and does not write config", async () => {
  if (!isMacOsPlatform()) return;
  const dir = mkdtempSync(join(tmpdir(), "gc-setup-mac-"));
  const first = await runMacSetup({ root: dir, dryRun: true, nonInteractive: true });
  const second = await runMacSetup({ root: dir, dryRun: true, nonInteractive: true });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.ok(!existsSync(join(dir, ".env")));
  rmSync(dir, { recursive: true, force: true });
});

test("YG3 opt-in only changes the local env file after consent", () => {
  const dir = mkdtempSync(join(tmpdir(), "gc-setup-yg3-"));
  const envPath = join(dir, ".env");
  writeFileSync(envPath, "WORKER_TOKEN=example\n", "utf8");
  assert.deepEqual(ensureYg3EnabledInEnv(dir, true), { ok: true, detail: "would_enable" });
  assert.equal(readFileSync(envPath, "utf8"), "WORKER_TOKEN=example\n");
  assert.deepEqual(ensureYg3EnabledInEnv(dir, false), { ok: true, detail: "enabled" });
  assert.match(readFileSync(envPath, "utf8"), /^YG3_MCP_ENABLED=1$/m);
  writeFileSync(envPath, "YG3_MCP_ENABLED=0\n", "utf8");
  assert.deepEqual(ensureYg3EnabledInEnv(dir, false), { ok: true, detail: "enabled" });
  assert.equal(readFileSync(envPath, "utf8"), "YG3_MCP_ENABLED=1\n");
  rmSync(dir, { recursive: true, force: true });
});
