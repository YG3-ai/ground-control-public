import type { Express, Request, Response } from "express";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BoardAuthFn } from "./board-auth.js";
import type { RelayConfig } from "./config.js";
import type { WorkerHub } from "./worker-hub.js";
import {
  filterWorkOutput,
  rankMonthlyClients,
  workOutputSeries,
  workOutputSummary,
  type WorkOutputFilters,
  type WorkOutputRow,
} from "./work-output-stats.js";

const page = join(dirname(fileURLToPath(import.meta.url)), "work-output.html");

function ownerOnly(req: Request, res: Response, cfg: RelayConfig, auth: BoardAuthFn): boolean {
  const audience = auth(req, res, cfg);
  if (!audience) return false;
  if (audience === "public") {
    res.status(403).json({ error: "owner_only" });
    return false;
  }
  return true;
}

function queryValue(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

export function registerWorkOutputRoutes(
  app: Express,
  cfg: RelayConfig,
  hub: WorkerHub,
  readAuth: BoardAuthFn,
): void {
  app.get("/work-output", (req, res) => {
    if (!ownerOnly(req, res, cfg, readAuth)) return;
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(readFileSync(page, "utf8"));
  });

  app.get("/api/work-output", async (req, res) => {
    if (!ownerOnly(req, res, cfg, readAuth)) return;
    if (!hub.connected) {
      res.status(503).json({ error: "worker_offline" });
      return;
    }
    const filters: WorkOutputFilters = {
      from: queryValue(req.query.from),
      to: queryValue(req.query.to),
      client: queryValue(req.query.client),
      project: queryValue(req.query.project),
    };
    const month = queryValue(req.query.month) ?? new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: "invalid_month" });
      return;
    }
    try {
      const credits = await hub.request<WorkOutputRow[]>(
        "list_work_output",
        {},
        cfg.ownerId,
        15_000,
      );
      const rows = filterWorkOutput(credits, filters);
      res.setHeader("Cache-Control", "no-store");
      res.json({
        filters,
        rows,
        summary: workOutputSummary(rows),
        series: {
          daily: workOutputSeries(rows, "daily"),
          weekly: workOutputSeries(rows, "weekly"),
          monthly: workOutputSeries(rows, "monthly"),
        },
        monthly_client_ranking: rankMonthlyClients(rows, month),
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
