import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RelayConfig } from "./config.js";
import { registerCommitmentsRoutes } from "./commitments.js";

const key = "board-secret-key";
const directories: string[] = [];

function makeServer() {
  const dataDir = mkdtempSync(join(tmpdir(), "ground-commitments-"));
  directories.push(dataDir);
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  const cfg = {
    dataDir,
    publicBaseUrl: "http://127.0.0.1:8787",
    boardViewSecret: key,
    ownerId: "test-owner",
  } as RelayConfig;
  let launches = 0;
  registerCommitmentsRoutes(app, cfg, async (action, payload) => {
    if (action === "get_board") return { enabled_agents: ["codex"], active_tasks: [], recent_tasks: [] };
    if (action === "start_task") return { id: `job-${++launches}`, status: "queued", workspace: payload.workspace };
    return {};
  });
  const server = app.listen(0, "127.0.0.1");
  return { server, launches: () => launches };
}

async function urlFor(server: ReturnType<typeof makeServer>["server"]) {
  if (!server.listening) {
    await new Promise<void>((resolve) => server.once("listening", resolve));
  }
  const address = server.address();
  if (!address || typeof address === "string") throw Error("missing address");
  return `http://127.0.0.1:${address.port}`;
}

async function closeServer(server: ReturnType<typeof makeServer>["server"]) {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("commitments HTTP boundary", () => {
  it("makes Today the authenticated root and retains /board as an alias", async () => {
    const { server } = makeServer();
    try {
      const base = await urlFor(server);
      const locked = await fetch(base + "/");
      expect(locked.status).toBe(401);
      expect(await locked.text()).toContain("Owner key");
      const root = await fetch(base + `/?k=${key}`);
      const board = await fetch(base + `/board?k=${key}`);
      expect(root.status).toBe(200);
      expect(await root.text()).toContain("Today");
      expect(await board.text()).toContain("Personal");
      const denied = await fetch(base + "/api/board/enter", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "key=nope",
        redirect: "manual",
      });
      expect(denied.status).toBe(401);
      const entered = await fetch(base + "/api/board/enter", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: `key=${encodeURIComponent(key)}`,
        redirect: "manual",
      });
      expect(entered.status).toBe(303);
      const cookie = entered.headers.get("set-cookie")?.split(";")[0] ?? "";
      expect(cookie).toMatch(/^gc_board_v=/);
      const opened = await fetch(base + "/", { headers: { cookie } });
      expect(opened.status).toBe(200);
      expect(await opened.text()).toContain("Today");
    } finally { await closeServer(server); }
  });

  it("requires same-origin intent for writes and de-duplicates captures and launches", async () => {
    const { server, launches } = makeServer();
    try {
      const base = await urlFor(server);
      const headers = { "content-type": "application/json", "x-ground-board-key": key, "x-ground-commitments-edit": "1", origin: "http://127.0.0.1:8787" };
      const item = { space: "work", project: "Release", title: "Check card", workspace: "repo", captureKey: "capture-1" };
      const blocked = await fetch(base + "/api/commitments", { method: "POST", headers: { ...headers, origin: "https://attacker.example" }, body: JSON.stringify({ items: [item] }) });
      expect(blocked.status).toBe(403);
      const first = await fetch(base + "/api/commitments", { method: "POST", headers, body: JSON.stringify({ items: [item] }) });
      const second = await fetch(base + "/api/commitments", { method: "POST", headers, body: JSON.stringify({ items: [item] }) });
      const a = await first.json() as { placements: Array<{ id: string; created: boolean }> };
      const b = await second.json() as { placements: Array<{ id: string; created: boolean }> };
      expect(a.placements[0].created).toBe(true);
      expect(b.placements[0]).toEqual({ id: a.placements[0].id, created: false });
      const launchesResult = await Promise.all([
        fetch(base + `/api/commitments/${a.placements[0].id}/launch`, { method: "POST", headers, body: JSON.stringify({ revision: 1, agent: "codex", prompt: "Do the safe next step." }) }),
        fetch(base + `/api/commitments/${a.placements[0].id}/launch`, { method: "POST", headers, body: JSON.stringify({ revision: 1, agent: "codex", prompt: "Do the safe next step." }) }),
      ]);
      expect(launchesResult.map((response) => response.status).sort()).toEqual([202, 409]);
      expect(launches()).toBe(1);
    } finally { await closeServer(server); }
  });
});
