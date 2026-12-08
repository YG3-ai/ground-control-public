#!/usr/bin/env node
/**
 * First-run installer for the runtime embedded in Ground Control.app.
 *
 * This file is copied with the runtime into the user's Application Support
 * directory.  It deliberately writes no state next to the app bundle: OAuth
 * metadata lives under data/ and OAuth tokens live in the user's Keychain.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const valueAfter = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const runtimeRoot = resolve(valueAfter("--root") || process.cwd());
const noLaunchd = args.includes("--no-launchd");
const shouldStart = args.includes("--start");
const shouldStop = args.includes("--stop");
const shouldLoginYg3 = args.includes("--yg3-login");
const node = join(runtimeRoot, "node");
const relayPort = Number(process.env.RELAY_PORT || 8787);
const label = "com.groundcontrol.runtime";

function token(bytes) {
  return randomBytes(bytes).toString("hex");
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function xml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function ensureUserState() {
  mkdirSync(join(runtimeRoot, "data", "relay", "yg3"), { recursive: true });
  mkdirSync(join(runtimeRoot, "data", "worker"), { recursive: true });
  mkdirSync(join(runtimeRoot, "data", "policy"), { recursive: true });
  mkdirSync(join(runtimeRoot, "logs"), { recursive: true });

  const envPath = join(runtimeRoot, ".env");
  if (!existsSync(envPath)) {
    // Per-installation secrets are generated locally. They are never embedded
    // in the app or in the release candidate.
    writeFileSync(
      envPath,
      [
        "# Generated locally by Ground Control. Do not share this file.",
        `WORKER_TOKEN=${token(24)}`,
        `RELAY_JWT_SECRET=${token(32)}`,
        `OWNER_APPROVAL_SECRET=${token(18)}`,
        "PUBLIC_BASE_URL=http://127.0.0.1:8787",
        "RELAY_HOST=127.0.0.1",
        `RELAY_PORT=${relayPort}`,
        "OWNER_ID=local-user",
        `RELAY_DATA_DIR=${join(runtimeRoot, "data", "relay")}`,
        "YG3_MCP_ENABLED=0",
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
  }

  const configPath = join(runtimeRoot, "config.yaml");
  if (!existsSync(configPath)) {
    writeFileSync(configPath, readFileSync(join(runtimeRoot, "config.template.yaml"), "utf8"), {
      mode: 0o600,
    });
  }
}

function pidFile(name) {
  return join(runtimeRoot, "data", `${name}.pid`);
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function stopDetached(name) {
  const path = pidFile(name);
  if (!existsSync(path)) return;
  const pid = Number(readFileSync(path, "utf8").trim());
  if (Number.isInteger(pid) && pid > 1 && processAlive(pid)) {
    try { process.kill(pid, "SIGTERM"); } catch { /* best effort */ }
  }
}

async function waitForRelay() {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${relayPort}/healthz`);
      if (response.ok) return true;
    } catch { /* still starting */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  return false;
}

function launchDetached(command) {
  const child = spawn(node, [join(runtimeRoot, "runtime-service.mjs"), command], {
    cwd: runtimeRoot,
    detached: true,
    stdio: "ignore",
    env: { ...process.env, GROUND_CONTROL_RUNTIME_ROOT: runtimeRoot },
  });
  child.unref();
  writeFileSync(pidFile(command), `${child.pid}\n`, { mode: 0o600 });
}

function plistPath() {
  return join(process.env.HOME || "", "Library", "LaunchAgents", `${label}.plist`);
}

function installLaunchAgent() {
  const path = plistPath();
  if (!process.env.HOME) throw new Error("HOME is required for LaunchAgent installation");
  mkdirSync(dirname(path), { recursive: true });
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>WorkingDirectory</key><string>${xml(runtimeRoot)}</string>
<key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(join(runtimeRoot, "runtime-service.mjs"))}</string><string>all</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>5</integer>
<key>StandardOutPath</key><string>${xml(join(runtimeRoot, "logs", "service.out.log"))}</string>
<key>StandardErrorPath</key><string>${xml(join(runtimeRoot, "logs", "service.err.log"))}</string>
</dict></plist>\n`;
  writeFileSync(path, body, { mode: 0o600 });
  const uid = String(process.getuid?.() ?? 501);
  const domain = `gui/${uid}`;
  // Refresh a prior version without treating an unloaded old plist as failure.
  spawnSync("launchctl", ["bootout", `${domain}/${label}`], { stdio: "ignore" });
  const boot = spawnSync("launchctl", ["bootstrap", domain, path], { stdio: "ignore" });
  if (boot.status !== 0) throw new Error("launchagent_bootstrap_failed");
  spawnSync("launchctl", ["kickstart", "-k", `${domain}/${label}`], { stdio: "ignore" });
}

function printStatus(ok, detail) {
  process.stdout.write(`${JSON.stringify({ ok, runtimeRoot, detail, runtime: createHash("sha256").update(runtimeRoot).digest("hex").slice(0, 12) })}\n`);
}

if (!existsSync(node)) {
  printStatus(false, "bundled_node_missing");
  process.exit(1);
}
ensureUserState();

if (shouldLoginYg3) {
  const envPath = join(runtimeRoot, ".env");
  const current = readFileSync(envPath, "utf8");
  const enabled = /^YG3_MCP_ENABLED=/m.test(current)
    ? current.replace(/^YG3_MCP_ENABLED=.*$/m, "YG3_MCP_ENABLED=1")
    : `${current.trimEnd()}\nYG3_MCP_ENABLED=1\n`;
  writeFileSync(envPath, enabled, { mode: 0o600 });
  const login = spawnSync(node, [join(runtimeRoot, "packages", "relay", "dist", "yg3-mcp", "login-cli.js")], {
    cwd: runtimeRoot,
    stdio: "inherit",
    env: { ...process.env, GROUND_CONTROL_RUNTIME_ROOT: runtimeRoot },
  });
  printStatus(login.status === 0, login.status === 0 ? "yg3_login_complete" : "yg3_login_failed");
  process.exit(login.status ?? 1);
}

if (shouldStop) {
  stopDetached("worker");
  stopDetached("relay");
  printStatus(true, "stopped");
  process.exit(0);
}

if (!shouldStart) {
  printStatus(true, "initialized");
  process.exit(0);
}

if (!noLaunchd && process.platform === "darwin") {
  installLaunchAgent();
  printStatus(true, "launchagent_started");
  process.exit(0);
}

if (!(await waitForRelay())) launchDetached("relay");
if (!(await waitForRelay())) {
  printStatus(false, "relay_start_failed");
  process.exit(1);
}
launchDetached("worker");
printStatus(true, "detached_services_started");
