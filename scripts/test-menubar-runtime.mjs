#!/usr/bin/env node
/** Verify an app-bundled runtime can bootstrap from a clean user-owned root. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const app = join(root, "apps", "menu-bar", "dist", "Ground Control.app");
const bundled = join(app, "Contents", "Resources", "runtime");
const testRoot = mkdtempSync(join(tmpdir(), "ground-control-clean-runtime-"));

function fail(message) {
  console.error(`runtime_test_failed: ${message}`);
  process.exitCode = 1;
}

try {
  for (const required of ["node", "bootstrap.mjs", "runtime-service.mjs", "packages/relay/dist/cli.js", "packages/worker/dist/cli.js", "node_modules"]) {
    if (!existsSync(join(bundled, required))) fail(`missing_bundled_${required}`);
  }
  if (!existsSync(bundled)) throw new Error("menu_bar_app_not_built");

  const copied = spawnSync("/usr/bin/ditto", [bundled, testRoot], { encoding: "utf8" });
  if (copied.status !== 0) throw new Error(`runtime_copy_failed:${copied.stderr}`);

  const boot = spawnSync(join(testRoot, "node"), [join(testRoot, "bootstrap.mjs"), "--root", testRoot, "--no-launchd", "--start"], {
    cwd: testRoot,
    encoding: "utf8",
    timeout: 30_000,
  });
  if (boot.status !== 0) throw new Error(`bootstrap_failed:${boot.stdout}\n${boot.stderr}`);
  const env = readFileSync(join(testRoot, ".env"), "utf8");
  if (!/YG3_MCP_ENABLED=0/.test(env) || /\/Users\/(?!YOU)/.test(env)) fail("unexpected_initial_env");
  if (existsSync(join(app, "Contents", "Resources", "runtime", ".env"))) fail("state_embedded_in_bundle");

  let healthText = "";
  for (let attempt = 0; attempt < 50; attempt++) {
    const health = spawnSync("/usr/bin/curl", ["-fsS", "http://127.0.0.1:8787/healthz"], { encoding: "utf8", timeout: 2_000 });
    healthText = health.stdout || health.stderr;
    if (health.status === 0 && healthText.includes('"ok":true') && healthText.includes('"connected":true')) break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  if (!healthText.includes('"ok":true') || !healthText.includes('"connected":true')) {
    throw new Error(`health_or_worker_failed:${healthText}`);
  }
  const stop = spawnSync(join(testRoot, "node"), [join(testRoot, "bootstrap.mjs"), "--root", testRoot, "--stop"], { encoding: "utf8" });
  if (stop.status !== 0) fail(`stop_failed:${stop.stdout}${stop.stderr}`);
  console.log("menu_bar_runtime: clean_root_bootstrap_passed");
} finally {
  rmSync(testRoot, { recursive: true, force: true });
}
