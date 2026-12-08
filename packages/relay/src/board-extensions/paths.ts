import { existsSync } from "node:fs";
import { join } from "node:path";

export type BoardExtensionPaths = {
  /** Set when GROUND_CONTROL_WORK_ROOT is configured. */
  workRoot: string | null;
  workEnvFile: string | null;
  brainRoot: string | null;
  brainPython: string | null;
  brainScript: string | null;
  brainVault: string | null;
  /** Optional Second Brain slug for owner identity on Home (env only — never hardcoded). */
  brainOwnerProfileSlug: string | null;
};

export function repoRootFromRelayPackage(relayPackageRoot: string): string {
  return join(relayPackageRoot, "..", "..");
}

export function workRootAdapterConfigured(pathsCfg: BoardExtensionPaths): boolean {
  return pathsCfg.workRoot != null && pathsCfg.workRoot.length > 0;
}

export function brainAdapterConfigured(pathsCfg: BoardExtensionPaths): boolean {
  return (
    pathsCfg.brainRoot != null &&
    pathsCfg.brainPython != null &&
    pathsCfg.brainScript != null &&
    pathsCfg.brainVault != null
  );
}

export function resolveWorkRootFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const workTrim = env.GROUND_CONTROL_WORK_ROOT?.trim();
  return workTrim ? workTrim.replace(/\/$/, "") : null;
}

export function resolveBoardExtensionPaths(
  relayPackageRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): BoardExtensionPaths {
  const workRoot = resolveWorkRootFromEnv(env);

  let workEnvFile: string | null = null;
  if (workRoot) {
    const envLocal = join(workRoot, ".env.local");
    workEnvFile = existsSync(envLocal)
      ? envLocal
      : join(workRoot, ".env");
  }

  const brainRootTrim = env.BRAIN_ROOT?.trim();
  const brainRoot = brainRootTrim ? brainRootTrim.replace(/\/$/, "") : null;

  const profileSlug = env.BRAIN_OWNER_PROFILE_SLUG?.trim() || "";

  const brainPython =
    env.BRAIN_PYTHON?.trim() ||
    (brainRoot ? join(brainRoot, ".venv/bin/python") : null);
  const brainScript =
    env.BRAIN_SCRIPT?.trim() || (brainRoot ? join(brainRoot, "brain.py") : null);
  const brainVault =
    env.BRAIN_VAULT?.trim().replace(/\/$/, "") ||
    (brainRoot ? join(brainRoot, "vault") : null);

  return {
    workRoot,
    workEnvFile,
    brainRoot,
    brainPython,
    brainScript,
    brainVault,
    brainOwnerProfileSlug: profileSlug.length > 0 ? profileSlug : null,
  };
}
