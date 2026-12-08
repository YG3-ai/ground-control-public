import {
  FICTION_BUSINESS_NAME,
  publicBoardFictionSnapshot,
  publicNoteFictionRead,
  publicNotesFictionFeed,
} from "./public-fiction.js";
import type { WorldListPayload } from "./public-redact.js";

/** Fixed clock for anonymous demo feeds (never reflects live measurement). */
export const PUBLIC_DEMO_MEASURED_AT = "2020-01-01T00:00:00.000Z";

const BOARD_KEYS = [
  "at",
  "public_preview",
  "health",
  "owner",
  "missions",
  "columns",
  "approvals",
  "tasks",
  "active_tasks",
  "recent_tasks",
  "terminal_sessions",
  "kpis",
  "usage",
  "system_state",
  "user_led_project",
] as const;

function pickAllowlisted(board: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of BOARD_KEYS) {
    if (board[key] !== undefined) out[key] = board[key];
  }
  return out;
}

export function publicBoardSnapshotDemo(): Record<string, unknown> {
  return pickAllowlisted(publicBoardFictionSnapshot());
}

/** Anonymous board snapshot when the worker hub is disconnected (relay-only demo). */
export function publicBoardFeedDemo(): Record<string, unknown> {
  return publicBoardSnapshotDemo();
}

export function publicWorldFeedDemo(): WorldListPayload {
  return {
    ok: true,
    summary: {
      entities: 3,
      missions: 3,
      people: 2,
      services: 2,
    },
    entities: [
      {
        entity_id: "demo-entity-1",
        entity_type: "mission",
        label: "Spring catalog refresh",
        state: "active",
        sensitivity: "public",
      },
    ],
  };
}

export {
  publicNotesFictionFeed,
  publicNoteFictionRead,
  FICTION_BUSINESS_NAME,
};
