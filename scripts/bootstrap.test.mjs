import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";

const repoRoot = join(import.meta.dirname, "..");

test("bootstrap only-dirs does not overwrite existing env", () => {
  const dir = mkdtempSync(join(tmpdir(), "gc-boot-"));
  writeFileSync(join(dir, "config.example.yaml"), "owner:\n  id: x\n");
  writeFileSync(join(dir, ".env"), "KEEP=1\n");
  writeFileSync(join(dir, "package.json"), '{"name":"t","scripts":{}}');
  execFileSync("bash", [join(repoRoot, "scripts/bootstrap.sh"), "--only-dirs"], {
    cwd: dir,
    env: { ...process.env, GROUND_CONTROL_BOOTSTRAP_ROOT: dir },
  });
  assert.equal(readFileSync(join(dir, ".env"), "utf8").trim(), "KEEP=1");
  assert.ok(existsSync(join(dir, "data/relay")));
  rmSync(dir, { recursive: true, force: true });
});

test("bootstrap generates local secrets and config", () => {
  const dir = mkdtempSync(join(tmpdir(), "gc-boot-"));
  writeFileSync(join(dir, "config.example.yaml"), "owner:\n  id: x\n");
  writeFileSync(join(dir, "package.json"), '{"name":"t","scripts":{}}');
  execFileSync("bash", [join(repoRoot, "scripts/bootstrap.sh"), "--only-dirs"], {
    cwd: dir,
    env: { ...process.env, GROUND_CONTROL_BOOTSTRAP_ROOT: dir },
  });
  assert.ok(existsSync(join(dir, ".env")));
  assert.ok(existsSync(join(dir, "config.yaml")));
  const env = readFileSync(join(dir, ".env"), "utf8");
  assert.match(env, /^WORKER_TOKEN=[a-f0-9]{64}$/m);
  assert.match(env, /^RELAY_JWT_SECRET=[a-f0-9]{96}$/m);
  assert.match(env, /^OWNER_APPROVAL_SECRET=[a-f0-9]{64}$/m);
  assert.match(env, /^PUBLIC_BASE_URL=http:\/\/127\.0\.0\.1:8787$/m);
  assert.equal(statSync(join(dir, ".env")).mode & 0o777, 0o600);
  rmSync(dir, { recursive: true, force: true });
});
