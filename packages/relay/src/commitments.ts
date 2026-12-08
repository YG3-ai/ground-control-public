import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { boardSecretMatches, boardWriteAuth, requestHasBoardKey, setBoardAuthCookie } from "./board-auth.js";
import type { RelayConfig } from "./config.js";

type Rpc = (action: string, payload: Record<string, unknown>) => Promise<unknown>;
const scope = z.enum(["work", "personal"]);
const state = z.enum(["with-you", "waiting", "needs-check"]);
const page = join(dirname(fileURLToPath(import.meta.url)), "commitments.html");
const bounded = (max: number) => z.string().trim().max(max);
const webLink = bounded(2000).refine(value => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}, "Enter an HTTP or HTTPS link.");
const itemInput = z.object({
  space: scope,
  project: bounded(100).min(1),
  title: bounded(160).min(1),
  context: bounded(10000).default(""),
  source: webLink.default(""),
  next: bounded(400).default(""),
  prompt: bounded(16000).default(""),
  workspace: bounded(500).default(""),
  state: state.default("with-you"),
  captureKey: bounded(200).min(1).optional(),
});
const itemEdit = itemInput.omit({ space: true, captureKey: true }).extend({
  revision: z.number().int().positive(),
});
const launchInput = z.object({
  revision: z.number().int().positive(),
  agent: z.enum(["codex", "cursor", "mock"]),
  prompt: bounded(16000).min(1),
});
type Input = z.infer<typeof itemInput>;
type Item = Omit<Input, "captureKey"> & {
  id: string;
  revision: number;
  updated: string;
  result: string;
  verifiedAt: string;
};
type Run = { id: string; itemId: string; jobId: string; agent: string; prompt: string; workspace: string; status: string };
type Job = { id?: string; job_id?: string; status?: string; title?: string; workspace?: string; project_id?: string; mission_id?: string };
type Board = {
  active_tasks?: Job[];
  recent_tasks?: Job[];
  enabled_agents?: string[];
  missions?: Array<Record<string, unknown>>;
  mission_queue?: Array<{ mission_id?: string; linked_job_id?: string; queue_state?: string }>;
};
const workerActive = new Set(["queued", "preparing", "running", "awaiting_followup"]);
const activeRun = new Set(["launching", "retry", ...workerActive]);
const jobId = (job: Job | undefined) => job?.id || job?.job_id || "";
const invalid = (res: Response, code: string, status = 400) => res.status(status).json({ error: code });

export function registerCommitmentsRoutes(app: Express, cfg: RelayConfig, rpc: Rpc, options: { demoProject?: string; workMissionIds?: (missions: Array<Record<string, unknown>>) => Set<string> } = {}): void {
  mkdirSync(cfg.dataDir, { recursive: true });
  const db = new Database(join(cfg.dataDir, "commitments.sqlite"));
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, space TEXT NOT NULL,
      capture_key TEXT, payload TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
      updated TEXT NOT NULL, result TEXT NOT NULL DEFAULT '', verifiedAt TEXT NOT NULL DEFAULT '',
      UNIQUE (owner, space, capture_key)
    );
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, itemId TEXT NOT NULL, jobId TEXT NOT NULL DEFAULT '',
      agent TEXT NOT NULL, prompt TEXT NOT NULL, workspace TEXT NOT NULL, status TEXT NOT NULL,
      created TEXT NOT NULL, FOREIGN KEY (itemId) REFERENCES items(id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON runs(itemId)
      WHERE status IN ('launching', 'retry', 'queued', 'preparing', 'running', 'awaiting_followup');
  `);
  const record = (row: Record<string, unknown>): Item => ({
    ...JSON.parse(String(row.payload)),
    id: String(row.id), revision: Number(row.revision), updated: String(row.updated),
    result: String(row.result), verifiedAt: String(row.verifiedAt),
  });
  const latest = db.prepare("SELECT * FROM runs WHERE itemId = ? ORDER BY rowid DESC LIMIT 1");
  const find = db.prepare("SELECT * FROM items WHERE id = ? AND owner = ?");
  const get = (id: string): Item | undefined => {
    const row = find.get(id, cfg.ownerId) as Record<string, unknown> | undefined;
    return row && record(row);
  };
  const owned = (req: Request, res: Response, write = false): boolean => {
    if (write) {
      let valid = false;
      try {
        const origin = new URL(req.header("origin") || "").origin;
        const host = new URL(`${req.protocol}://${req.get("host") || ""}`);
        valid = origin === new URL(cfg.publicBaseUrl).origin ||
          (["127.0.0.1", "localhost", "[::1]"].includes(host.hostname) && origin === host.origin);
      } catch { /* Invalid origin. */ }
      if (!valid || req.header("x-ground-commitments-edit") !== "1") {
        invalid(res, "invalid_origin", 403);
        return false;
      }
    }
    res.setHeader("Cache-Control", "no-store");
    return Boolean(boardWriteAuth(req, res, cfg));
  };
  const updateRun = db.prepare("UPDATE runs SET jobId = ?, status = ? WHERE id = ?");
  const refresh = (run: Run | undefined, jobs: Map<string, Job>): Run | undefined => {
    if (!run?.jobId || !activeRun.has(run.status)) return run;
    const status = jobs.get(run.jobId)?.status;
    if (status && status !== run.status) {
      updateRun.run(run.jobId, status, run.id);
      return { ...run, status };
    }
    return run;
  };
  const statusFor = (item: Item, run?: Run, live = true): string => {
    if (run?.status === "retry" || run?.status === "launching") return "needs-check";
    if (run && workerActive.has(run.status)) return live && run.status !== "awaiting_followup" ? "ground" : "needs-check";
    if (item.result && item.verifiedAt) return "verified";
    if (run) return "needs-check";
    return item.state;
  };
  const present = (i: Item, run?: Run, live = true) => ({
    ...i, status: statusFor(i, run, live), run: run ? { id: run.id, jobId: run.jobId, status: run.status, agent: run.agent } : null,
  });
  const readBoard = async (): Promise<Board | null> => {
    try { return ((await rpc("get_board", {})) || {}) as Board; } catch { return null; }
  };

  const signInPage = (message = "") => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ground Control</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f5ef;color:#1b302c;font:15px/1.45 system-ui,sans-serif}
form{width:min(420px,calc(100vw - 32px));background:#fffef9;border:1px solid #d4dbd1;border-radius:12px;padding:28px}
h1{font:normal 40px/1 Georgia,serif;letter-spacing:-.04em;margin:0 0 8px}
p{color:#52665e;margin:0 0 18px}
label{display:block;font-size:12px;font-weight:650}
input{display:block;width:100%;margin:6px 0 14px;box-sizing:border-box;border:1px solid #acbeb0;border-radius:6px;padding:9px 10px;font:inherit}
button{background:#2b604e;color:#fff;border:0;border-radius:6px;padding:9px 14px;font:inherit;font-weight:650}
.err{color:#934c41;font-size:13px;margin:0 0 12px}
</style></head><body>
<form method="post" action="/api/board/enter">
<h1>Ground Control</h1>
<p>Enter the owner key from this Mac to open the projects board.</p>
${message ? `<p class="err">${message}</p>` : ""}
<label>Owner key<input name="key" type="password" autocomplete="current-password" required></label>
<button type="submit">Open board</button>
</form></body></html>`;

  app.post("/api/board/enter", (req, res) => {
    const key = String((req.body as { key?: string })?.key ?? "");
    if (!boardSecretMatches(key, cfg)) {
      res.status(401).setHeader("Cache-Control", "no-store").type("html").send(signInPage("That key did not match."));
      return;
    }
    setBoardAuthCookie(res, cfg);
    res.redirect(303, "/");
  });

  // Keep /board available for existing bookmarks, but make the generic Today board
  // the only shipped browser surface.
  app.get(["/", "/board", "/board/", "/projects", "/commitments"], (req, res) => {
    if (!requestHasBoardKey(req, cfg)) {
      res.status(401).setHeader("Cache-Control", "no-store").type("html").send(signInPage());
      return;
    }
    if (!owned(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(readFileSync(page, "utf8"));
  });
  app.get("/api/commitments", async (req, res) => {
    if (!owned(req, res)) return;
    const parsed = scope.safeParse(req.query.space);
    if (!parsed.success) return void invalid(res, "invalid_space");
    const board = await readBoard();
    const jobs = new Map([...(board?.recent_tasks ?? []), ...(board?.active_tasks ?? [])].map(j => [jobId(j), j]));
    const rows = db.prepare("SELECT * FROM items WHERE owner = ? AND space = ? ORDER BY rowid").all(cfg.ownerId, parsed.data);
    const records = rows.map(row => record(row as Record<string, unknown>));
    const missing = records.map(item => latest.get(item.id) as Run | undefined)
      .filter((run): run is Run => Boolean(run?.jobId && workerActive.has(run.status) && !jobs.has(run.jobId)))
      .slice(0, 12);
    if (board) await Promise.allSettled(missing.map(async run => {
      const job = await rpc("get_task", { jobId: run.jobId }) as Job;
      if (job?.status) jobs.set(run.jobId, job);
    }));
    const items = records.map(item => {
      const run = refresh(latest.get(item.id) as Run | undefined, jobs);
      return present(item, run, Boolean(board && (!run || !workerActive.has(run.status) || jobs.has(run.jobId))));
    });
    const queue: Array<{ id: string; title: string; phase: string; mission?: string }> = items
      .filter(item => item.status === "ground")
      .map(item => ({ id: item.id, title: item.title, phase: item.run?.status || "queued" }));
    if (parsed.data === "work" && board && options.workMissionIds) {
      const known = options.workMissionIds(board.missions ?? []);
      const allLinked = new Set((db.prepare("SELECT jobId FROM runs JOIN items ON runs.itemId = items.id WHERE items.owner = ? AND jobId != ''").all(cfg.ownerId) as Array<{ jobId: string }>).map(r => r.jobId));
      const seen = new Set<string>();
      const missionTitles = new Map((board.missions ?? []).map(m => [String(m.id), String(m.title)]));
      for (const task of board.active_tasks ?? []) {
        const mission = task.mission_id || "";
        const id = jobId(task);
        if (!id || allLinked.has(id) || !known.has(mission) || !["queued", "preparing", "running"].includes(task.status || "")) continue;
        seen.add(mission);
        queue.push({ id, mission, title: missionTitles.get(mission) || "Ground mission", phase: task.status || "running" });
      }
      for (const job of board.mission_queue ?? []) {
        const mission = job.mission_id || "";
        if (job.queue_state !== "queued" || !known.has(mission) || seen.has(mission) || allLinked.has(job.linked_job_id || "")) continue;
        seen.add(mission);
        queue.push({ id: mission, mission, title: missionTitles.get(mission) || "Ground mission", phase: "queued" });
      }
    }
    queue.sort((a,b) => Number(a.phase === "queued") - Number(b.phase === "queued"));
    const agents = (board?.enabled_agents ?? []).filter(agent => agent === "codex" || agent === "cursor" || (agent === "mock" && options.demoProject));
    res.json({ items, queue, agents, live: Boolean(board), demo: Boolean(options.demoProject) });
  });

  const insert = db.prepare("INSERT INTO items (id, owner, space, capture_key, payload, updated) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner, space, capture_key) DO NOTHING");
  const captureLookup = db.prepare("SELECT id FROM items WHERE owner = ? AND space = ? AND capture_key = ?");
  const capture = db.transaction((items: Input[]) => items.map(({ captureKey, ...input }) => {
    const id = randomUUID();
    const inserted = insert.run(id, cfg.ownerId, input.space, captureKey ?? null, JSON.stringify(input), new Date().toISOString());
    const retained = inserted.changes ? id : (captureLookup.get(cfg.ownerId, input.space, captureKey) as { id: string }).id;
    return { id: retained, created: Boolean(inserted.changes) };
  }));
  app.post("/api/commitments", (req, res) => {
    if (!owned(req, res, true)) return;
    const parsed = z.object({ items: z.array(itemInput).min(1).max(100) }).safeParse(req.body);
    if (!parsed.success) return void invalid(res, "invalid_commitment");
    res.status(201).json({ placements: capture(parsed.data.items) });
  });

  app.patch("/api/commitments/:id", (req, res) => {
    if (!owned(req, res, true)) return;
    const item = get(String(req.params.id));
    if (!item) return void invalid(res, "missing_commitment", 404);
    const parsed = itemEdit.safeParse(req.body);
    if (!parsed.success) return void invalid(res, "invalid_commitment");
    const { revision, ...fields } = parsed.data;
    const change = db.prepare("UPDATE items SET payload = ?, revision = revision + 1, updated = ? WHERE id = ? AND owner = ? AND revision = ?")
      .run(JSON.stringify({ ...fields, space: item.space }), new Date().toISOString(), item.id, cfg.ownerId, revision);
    if (!change.changes) return void invalid(res, "stale_card", 409);
    res.json({ item: get(item.id) });
  });

  const reserve = db.transaction((item: Item, agent: string, prompt: string): Run | null => {
    const prior = latest.get(item.id) as Run | undefined;
    if (prior && activeRun.has(prior.status)) return prior.status === "retry" ? prior : null;
    const run: Run = { id: randomUUID(), itemId: item.id, jobId: "", agent, prompt, workspace: item.workspace, status: "launching" };
    try {
      db.prepare("INSERT INTO runs (id,itemId,agent,prompt,workspace,status,created) VALUES (?,?,?,?,?,?,?)")
        .run(run.id, run.itemId, run.agent, run.prompt, run.workspace, run.status, new Date().toISOString());
    } catch {
      // The partial unique index is the final duplicate-launch guard when two
      // requests race after reading the same prior run.
      return null;
    }
    return run;
  });
  // An interrupted request has an uncertain outcome. A retry reuses the Ground key.
  db.prepare("UPDATE runs SET status = 'retry' WHERE status = 'launching'").run();
  app.post("/api/commitments/:id/launch", async (req, res) => {
    if (!owned(req, res, true)) return;
    const item = get(String(req.params.id));
    if (!item) return void invalid(res, "missing_commitment", 404);
    const parsed = launchInput.safeParse(req.body);
    if (!parsed.success) return void invalid(res, "invalid_launch");
    const { revision, agent, prompt } = parsed.data;
    if (revision !== item.revision) return void invalid(res, "stale_card", 409);
    if (item.result) return void invalid(res, "output_already_verified", 409);
    if (agent === "mock" ? !options.demoProject : !item.workspace) return void invalid(res, "missing_workspace");
    const run = reserve(item, agent, prompt);
    if (!run) return void invalid(res, "run_already_in_progress", 409);
    updateRun.run("", "launching", run.id);
    try {
      const launched = (await rpc("start_task", {
        agent: run.agent,
        prompt: run.prompt,
        ...(run.agent === "mock" ? { projectId: options.demoProject } : { workspace: run.workspace }),
        idempotencyKey: `commitment:${run.id}`,
      })) as Job;
      const id = jobId(launched);
      if (!id) throw Error("missing_job_id");
      updateRun.run(id, launched.status || "queued", run.id);
      const payload = itemInput.parse({ ...item, prompt: run.prompt });
      db.prepare("UPDATE items SET payload = ?, revision = revision + 1, updated = ? WHERE id = ? AND owner = ? AND revision = ?")
        .run(JSON.stringify(payload), new Date().toISOString(), item.id, cfg.ownerId, revision);
      res.status(202).json({ jobId: id });
    } catch {
      updateRun.run("", "retry", run.id);
      invalid(res, "launch_unconfirmed", 502);
    }
  });

  app.get("/api/commitments/:id/run-output", async (req, res) => {
    if (!owned(req, res)) return;
    const item = get(String(req.params.id));
    const run = item && latest.get(item.id) as Run | undefined;
    if (!run?.jobId) return void invalid(res, "missing_run", 404);
    try {
      const output = await rpc("get_task_output", { jobId: run.jobId }) as { logs?: string; status?: string };
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.type("text").send(output.logs || "This run has no output yet.");
    } catch {
      invalid(res, "run_output_unavailable", 502);
    }
  });

  app.post("/api/commitments/:id/result", (req, res) => {
    if (!owned(req, res, true)) return;
    const item = get(String(req.params.id));
    if (!item) return void invalid(res, "missing_commitment", 404);
    const parsed = z.object({ result: webLink.refine(Boolean), revision: z.number().int().positive() }).safeParse(req.body);
    if (!parsed.success) return void invalid(res, "invalid_result");
    const run = latest.get(item.id) as Run | undefined;
    if (run && activeRun.has(run.status)) return void invalid(res, "run_already_in_progress", 409);
    const now = new Date().toISOString();
    const changed = db.prepare("UPDATE items SET result = ?, verifiedAt = ?, revision = revision + 1, updated = ? WHERE id = ? AND owner = ? AND revision = ?")
      .run(parsed.data.result, now, now, item.id, cfg.ownerId, parsed.data.revision);
    if (!changed.changes) return void invalid(res, "stale_card", 409);
    res.json({ item: get(item.id) });
  });
}
