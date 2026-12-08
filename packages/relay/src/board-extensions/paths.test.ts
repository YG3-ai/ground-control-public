import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  brainAdapterConfigured,
  resolveBoardExtensionPaths,
  resolveWorkRootFromEnv,
  workRootAdapterConfigured,
} from "./paths.js";

const relayPkg = join(import.meta.dirname, "..");

describe("resolveBoardExtensionPaths", () => {
  it("has no hardcoded owner work or brain roots by default", () => {
    const cfg = resolveBoardExtensionPaths(relayPkg, {});
    expect(cfg.workRoot).toBeNull();
    expect(cfg.brainRoot).toBeNull();
    expect(workRootAdapterConfigured(cfg)).toBe(false);
    expect(brainAdapterConfigured(cfg)).toBe(false);
  });

  it("uses the public work-root key", () => {
    expect(resolveWorkRootFromEnv({ GROUND_CONTROL_WORK_ROOT: "/tmp/gc-work" })).toBe(
      "/tmp/gc-work",
    );
  });

  it("enables adapters only when env is set", () => {
    const cfg = resolveBoardExtensionPaths(relayPkg, {
      GROUND_CONTROL_WORK_ROOT: "/tmp/gc-work",
      BRAIN_ROOT: "/tmp/gc-brain",
    });
    expect(cfg.workRoot).toBe("/tmp/gc-work");
    expect(cfg.brainVault).toBe("/tmp/gc-brain/vault");
    expect(workRootAdapterConfigured(cfg)).toBe(true);
    expect(brainAdapterConfigured(cfg)).toBe(true);
  });
});
