import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";

export type WorkOutputCredit = {
  id: string;
  owner_id: string;
  mission_id: string | null;
  completion_key: string;
  completed_at: string;
  hours: number;
  rationale: string;
  client: string | null;
  project: string | null;
  active: boolean;
  provenance: string;
  created_at: string;
  updated_at: string;
};

type WorkOutputRow = Omit<WorkOutputCredit, "active"> & { active: number };

function toCredit(row: WorkOutputRow): WorkOutputCredit {
  return { ...row, active: Boolean(row.active) };
}

/**
 * Owner-scoped, local-only estimates of person-hours represented by completed
 * work. Credits are current-state rows; revisions retain an append-only audit
 * trail. Nothing is seeded into a new ledger.
 */
export class WorkOutputStore {
  constructor(private readonly db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS work_output_credits (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        mission_id TEXT,
        completion_key TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        hours REAL NOT NULL CHECK(hours >= 0),
        rationale TEXT NOT NULL,
        client TEXT,
        project TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        provenance TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(owner_id, completion_key)
      );
      CREATE INDEX IF NOT EXISTS work_output_credits_owner_date
        ON work_output_credits(owner_id, completed_at);
      CREATE TABLE IF NOT EXISTS work_output_revisions (
        id TEXT PRIMARY KEY,
        credit_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        action TEXT NOT NULL,
        snapshot TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS work_output_revisions_credit
        ON work_output_revisions(credit_id, recorded_at);
    `);
  }

  upsert(
    input: Omit<WorkOutputCredit, "id" | "active" | "created_at" | "updated_at">,
  ): WorkOutputCredit {
    const existing = this.db
      .prepare(
        "SELECT * FROM work_output_credits WHERE owner_id = ? AND completion_key = ?",
      )
      .get(input.owner_id, input.completion_key) as WorkOutputRow | undefined;
    const now = new Date().toISOString();

    if (existing) {
      const unchanged =
        existing.mission_id === input.mission_id &&
        existing.completed_at === input.completed_at &&
        existing.hours === input.hours &&
        existing.rationale === input.rationale &&
        existing.client === input.client &&
        existing.project === input.project &&
        existing.provenance === input.provenance &&
        existing.active === 1;
      if (unchanged) return toCredit(existing);

      this.db
        .prepare(
          `UPDATE work_output_credits
             SET mission_id = ?, completed_at = ?, hours = ?, rationale = ?,
                 client = ?, project = ?, active = 1, provenance = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.mission_id,
          input.completed_at,
          input.hours,
          input.rationale,
          input.client,
          input.project,
          input.provenance,
          now,
          existing.id,
        );
      const updated = this.getById(existing.id)!;
      this.recordRevision(updated, existing.active ? "updated" : "reinstated");
      return updated;
    }

    const credit: WorkOutputCredit = {
      id: randomUUID(),
      ...input,
      active: true,
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(
        `INSERT INTO work_output_credits (
          id, owner_id, mission_id, completion_key, completed_at, hours, rationale,
          client, project, active, provenance, created_at, updated_at
        ) VALUES (
          @id, @owner_id, @mission_id, @completion_key, @completed_at, @hours, @rationale,
          @client, @project, @active, @provenance, @created_at, @updated_at
        )`,
      )
      .run({ ...credit, active: 1 });
    this.recordRevision(credit, "created");
    return credit;
  }

  deactivateMission(ownerId: string, missionId: string): number {
    const rows = this.db
      .prepare(
        "SELECT * FROM work_output_credits WHERE owner_id = ? AND mission_id = ? AND active = 1",
      )
      .all(ownerId, missionId) as WorkOutputRow[];
    const now = new Date().toISOString();
    for (const row of rows) {
      this.db
        .prepare("UPDATE work_output_credits SET active = 0, updated_at = ? WHERE id = ?")
        .run(now, row.id);
      this.recordRevision({ ...toCredit(row), active: false, updated_at: now }, "reopened");
    }
    return rows.length;
  }

  list(ownerId: string): WorkOutputCredit[] {
    return (
      this.db
        .prepare(
          "SELECT * FROM work_output_credits WHERE owner_id = ? ORDER BY completed_at DESC, created_at DESC",
        )
        .all(ownerId) as WorkOutputRow[]
    ).map(toCredit);
  }

  private getById(id: string): WorkOutputCredit | null {
    const row = this.db
      .prepare("SELECT * FROM work_output_credits WHERE id = ?")
      .get(id) as WorkOutputRow | undefined;
    return row ? toCredit(row) : null;
  }

  private recordRevision(credit: WorkOutputCredit, action: string): void {
    this.db
      .prepare(
        `INSERT INTO work_output_revisions
          (id, credit_id, owner_id, recorded_at, action, snapshot)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        credit.id,
        credit.owner_id,
        new Date().toISOString(),
        action,
        JSON.stringify(credit),
      );
  }
}
