import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export function isMacOsPlatform() {
  return process.platform === "darwin";
}

export function printSetupHelp() {
  const text = `Ground Control — macOS first-run setup

Usage:
  npm run setup:mac [options]

Options:
  --help, -h              Show this help (no setup, no writes)
  --dry-run               Print planned steps only
  --non-interactive       Fail instead of prompting (CI / automation)
  --brain-root PATH       Set BRAIN_ROOT in .env when missing
  --test-root PATH        Use an isolated root (never touches ~/Library/LaunchAgents)

What it does (idempotent):
  • Ensures dependencies and build (bootstrap when needed)
  • Generates a local .env with fresh secrets and creates config.yaml when missing
  • Optionally connects your own YG3 account (interactive OAuth, macOS Keychain)
  • Optionally records a local Markdown brain path
  • Leaves service installation as an explicit operator action

Advanced relay/worker services: see docs/OPERATOR_GUIDE.md
`;
  process.stdout.write(text);
}

export function parseSetupCliArgs(argv) {
  const args = argv ?? process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    return { action: "help" };
  }
  let brainRoot = process.env.GROUND_CONTROL_BRAIN_ROOT || "";
  let testRoot = process.env.GROUND_CONTROL_SETUP_ROOT?.trim() || "";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--brain-root" && args[i + 1]) brainRoot = args[i + 1];
    if (args[i] === "--test-root" && args[i + 1]) testRoot = args[i + 1];
  }
  return {
    action: "run",
    dryRun: args.includes("--dry-run"),
    nonInteractive: args.includes("--non-interactive"),
    brainRoot,
    testRoot,
  };
}

export function parseEnvFile(path) {
  if (!existsSync(path)) return new Map();
  const map = new Map();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 1) continue;
    map.set(t.slice(0, i), t.slice(i + 1));
  }
  return map;
}

export function brainRootConfigured(env) {
  const root = (env.get("BRAIN_ROOT") || "").trim();
  return Boolean(root && existsSync(root));
}

export function yg3EnabledFromEnv(env) {
  const v = (env.get("YG3_MCP_ENABLED") || "").trim().toLowerCase();
  return v === "1" || v === "true";
}

export function defaultKeychainTokensPresent() {
  if (!isMacOsPlatform()) return false;
  const r = spawnSync(
    "security",
    ["find-generic-password", "-s", "ground-control-yg3-mcp", "-a", "oauth-tokens"],
    { stdio: "ignore" },
  );
  return r.status === 0;
}

export function ensureYg3EnabledInEnv(root, dryRun) {
  const envPath = join(root, ".env");
  if (!existsSync(envPath)) return { ok: false, detail: "missing_env" };
  const cur = readFileSync(envPath, "utf8");
  if (/^YG3_MCP_ENABLED=(?:1|true)$/mi.test(cur)) {
    return { ok: true, detail: "already_enabled" };
  }
  if (dryRun) return { ok: true, detail: "would_enable" };
  if (/^YG3_MCP_ENABLED=/mi.test(cur)) {
    writeFileSync(
      envPath,
      cur.replace(/^YG3_MCP_ENABLED=.*$/mi, "YG3_MCP_ENABLED=1"),
      "utf8",
    );
    return { ok: true, detail: "enabled" };
  }
  writeFileSync(envPath, cur.trimEnd() + "\nYG3_MCP_ENABLED=1\n", "utf8");
  return { ok: true, detail: "enabled" };
}

function defaultRunYg3Login(root) {
  const r = spawnSync("npm", ["run", "yg3:login"], {
    cwd: root,
    stdio: "inherit",
    encoding: "utf8",
  });
  return r.status === 0;
}

export function projectArtifactsReady(root) {
  return (
    existsSync(join(root, "node_modules")) &&
    existsSync(join(root, "packages/relay/dist/cli.js"))
  );
}

export function runBootstrapDirs(root) {
  const r = spawnSync(
    "bash",
    [join(root, "scripts", "bootstrap.sh"), "--only-dirs"],
    {
      cwd: root,
      env: { ...process.env, GROUND_CONTROL_BOOTSTRAP_ROOT: root },
      encoding: "utf8",
    },
  );
  return r.status === 0;
}

export function runFullBootstrap(root) {
  const r = spawnSync("bash", [join(root, "scripts", "bootstrap.sh")], {
    cwd: root,
    env: { ...process.env, GROUND_CONTROL_BOOTSTRAP_ROOT: root },
    encoding: "utf8",
  });
  return r.status === 0;
}

export function runRelayBuild(root) {
  const r = spawnSync("npm", ["run", "build", "-w", "@agent-control/relay"], {
    cwd: root,
    encoding: "utf8",
  });
  return r.status === 0;
}

export function ensureConfigFromExamples(root, dryRun) {
  const created = [];
  const cfgEx = join(root, "config.example.yaml");
  const cfgPath = join(root, "config.yaml");
  if (!existsSync(cfgPath) && existsSync(cfgEx)) {
    if (!dryRun) writeFileSync(cfgPath, readFileSync(cfgEx, "utf8"), "utf8");
    created.push("config.yaml");
  }
  return created;
}

export function ensureBrainRootInEnv(root, brainRoot, dryRun) {
  const envPath = join(root, ".env");
  const env = parseEnvFile(envPath);
  if (brainRootConfigured(env)) return { ok: true, action: "already_set" };
  if (!brainRoot) return { ok: false, action: "missing_brain_root" };
  if (dryRun) return { ok: true, action: "would_set_brain_root" };
  const line = `BRAIN_ROOT=${brainRoot}\n`;
  if (!existsSync(envPath)) {
    writeFileSync(envPath, line, "utf8");
  } else {
    writeFileSync(envPath, readFileSync(envPath, "utf8").trimEnd() + "\n" + line, "utf8");
  }
  return { ok: true, action: "set_brain_root" };
}

/**
 * @param {object} opts
 * @param {string} opts.root
 * @param {boolean} [opts.dryRun]
 * @param {boolean} [opts.nonInteractive]
 * @param {string} [opts.brainRoot]
 * @param {boolean} [opts.testRootMode]
 * @param {object} [opts.deps]
 */
export async function runMacSetup(opts) {
  const root = opts.root;
  const dryRun = Boolean(opts.dryRun);
  const nonInteractive = Boolean(opts.nonInteractive);
  const testRootMode = Boolean(opts.testRootMode);
  const deps = opts.deps ?? {};
  const keychainTokensPresent = deps.keychainTokensPresent ?? defaultKeychainTokensPresent;
  const runYg3Login = deps.runYg3Login ?? defaultRunYg3Login;
  const promptYesNo =
    deps.promptYesNo ??
    (async (_q, def) => (nonInteractive ? def : def));
  const promptLine = deps.promptLine ?? (async () => "");
  const steps = [];

  if (!isMacOsPlatform()) {
    return { ok: false, blocked: true, blocker: "unsupported_os", steps };
  }
  steps.push({ id: "platform", status: "pass", detail: "darwin" });

  if (dryRun) {
    steps.push({ id: "bootstrap", status: "pass", detail: "skipped_dry_run" });
  } else if (projectArtifactsReady(root)) {
    steps.push({ id: "bootstrap", status: "pass", detail: "already_ready" });
    if (!runBootstrapDirs(root)) {
      return { ok: false, blocked: true, blocker: "bootstrap_dirs_failed", steps };
    }
  } else {
    if (!runFullBootstrap(root)) {
      return { ok: false, blocked: true, blocker: "bootstrap_failed", steps };
    }
    steps.push({ id: "bootstrap", status: "pass", detail: "full_bootstrap" });
    if (!projectArtifactsReady(root) && !runRelayBuild(root)) {
      return { ok: false, blocked: true, blocker: "build_failed", steps };
    }
  }

  const created = ensureConfigFromExamples(root, dryRun);
  steps.push({
    id: "config_files",
    status: "pass",
    detail: created.length ? `created_${created.join("_")}` : "present",
  });

  const existingEnv = parseEnvFile(join(root, ".env"));
  const hasYg3Token = keychainTokensPresent();
  if (yg3EnabledFromEnv(existingEnv) && hasYg3Token) {
    steps.push({ id: "yg3_connection", status: "pass", detail: "keychain_present" });
  } else if (dryRun || nonInteractive) {
    steps.push({
      id: "yg3_connection",
      status: "warn",
      detail: dryRun ? "skipped_dry_run" : "skipped_non_interactive",
    });
  } else {
    const connect = await promptYesNo(
      "Connect your YG3 account now? This opens a one-time browser sign-in. (y/N) ",
      false,
    );
    if (!connect) {
      steps.push({ id: "yg3_connection", status: "warn", detail: "declined" });
    } else {
      const enabled = ensureYg3EnabledInEnv(root, false);
      if (!enabled.ok || !runYg3Login(root) || !keychainTokensPresent()) {
        steps.push({ id: "yg3_connection", status: "warn", detail: "login_failed" });
      } else {
        steps.push({ id: "yg3_connection", status: "pass", detail: "keychain_present" });
      }
    }
  }

  let brainRoot = opts.brainRoot;
  if (!brainRoot && !nonInteractive && !dryRun) {
    const env = parseEnvFile(join(root, ".env"));
    if (!brainRootConfigured(env)) {
      const entered = await promptLine(
        "Second Brain folder path (Markdown vault root, Enter to skip for now): ",
      );
      if (entered.trim()) brainRoot = entered.trim();
    }
  }
  const brain = ensureBrainRootInEnv(root, brainRoot, dryRun);
  steps.push({
    id: "second_brain",
    status: brain.ok ? "pass" : "warn",
    detail: brain.action,
  });

  if (!dryRun) {
    mkdirSync(join(root, "logs"), { recursive: true });
  }

  return {
    ok: true,
    blocked: false,
    blocker: "none",
    steps,
  };
}
