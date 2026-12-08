#!/usr/bin/env node
/** Foreground relay/worker service used by the per-user LaunchAgent. */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

const root = resolve(process.env.GROUND_CONTROL_RUNTIME_ROOT || process.cwd());
const node = join(root, "node");
const command = process.argv[2] || "all";
const env = { ...process.env, GROUND_CONTROL_RUNTIME_ROOT: root };

function run(module, extraEnv = {}) {
  return spawn(node, [module], {
    cwd: root,
    stdio: "inherit",
    env: { ...env, ...extraEnv },
  });
}

async function relayReady() {
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${process.env.RELAY_PORT || 8787}/healthz`);
      if (response.ok) return true;
    } catch { /* still starting */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  return false;
}

if (!existsSync(node)) throw new Error("bundled_node_missing");
if (command === "relay") {
  const child = run(join(root, "packages", "relay", "dist", "cli.js"));
  const stop = () => child.kill("SIGTERM");
  process.on("SIGTERM", stop); process.on("SIGINT", stop);
  child.on("exit", (code) => process.exit(code ?? 1));
} else if (command === "worker") {
  const child = run(join(root, "packages", "worker", "dist", "cli.js"), {
    RELAY_URL: `ws://127.0.0.1:${process.env.RELAY_PORT || 8787}/worker`,
  });
  const stop = () => child.kill("SIGTERM");
  process.on("SIGTERM", stop); process.on("SIGINT", stop);
  child.on("exit", (code) => process.exit(code ?? 1));
} else if (command === "all") {
  const relay = run(join(root, "packages", "relay", "dist", "cli.js"));
  const ready = await relayReady();
  if (!ready) {
    relay.kill("SIGTERM");
    process.exit(1);
  }
  const worker = run(join(root, "packages", "worker", "dist", "cli.js"), {
    RELAY_URL: `ws://127.0.0.1:${process.env.RELAY_PORT || 8787}/worker`,
  });
  const stop = () => { relay.kill("SIGTERM"); worker.kill("SIGTERM"); };
  process.on("SIGTERM", stop); process.on("SIGINT", stop);
  worker.on("exit", (code) => { relay.kill("SIGTERM"); process.exit(code ?? 1); });
  relay.on("exit", (code) => { worker.kill("SIGTERM"); process.exit(code ?? 1); });
} else {
  throw new Error("unknown_runtime_service_command");
}
