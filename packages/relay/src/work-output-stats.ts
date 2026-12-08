export type WorkOutputRow = {
  completed_at: string;
  hours: number;
  rationale: string;
  client: string | null;
  project: string | null;
  active: boolean;
};

export type WorkOutputFilters = {
  from?: string;
  to?: string;
  client?: string;
  project?: string;
};

export type WorkOutputPeriod = "daily" | "weekly" | "monthly";

function utcDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function monthKey(value: Date): string {
  return value.toISOString().slice(0, 7);
}

function weekKey(value: Date): string {
  const monday = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return utcDate(monday);
}

function periodKey(row: WorkOutputRow, period: WorkOutputPeriod): string {
  const date = new Date(row.completed_at);
  if (period === "monthly") return monthKey(date);
  if (period === "weekly") return weekKey(date);
  return utcDate(date);
}

function total(rows: WorkOutputRow[]): number {
  return rows.reduce((sum, row) => sum + Number(row.hours), 0);
}

export function filterWorkOutput(
  rows: WorkOutputRow[],
  filters: WorkOutputFilters,
): WorkOutputRow[] {
  const from = filters.from?.trim();
  const to = filters.to?.trim();
  const client = filters.client?.trim().toLocaleLowerCase();
  const project = filters.project?.trim().toLocaleLowerCase();
  return rows.filter((row) => {
    if (!row.active) return false;
    const day = row.completed_at.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    if (client && (row.client ?? "").toLocaleLowerCase() !== client) return false;
    if (project && (row.project ?? "").toLocaleLowerCase() !== project) return false;
    return true;
  });
}

export function workOutputSeries(
  rows: WorkOutputRow[],
  period: WorkOutputPeriod,
  now = new Date(),
): Array<{ key: string; hours: number }> {
  const keys: string[] = [];
  if (period === "daily") {
    for (let offset = 13; offset >= 0; offset -= 1) {
      keys.push(utcDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset))));
    }
  } else if (period === "weekly") {
    const thisWeek = new Date(`${weekKey(now)}T00:00:00.000Z`);
    for (let offset = 7; offset >= 0; offset -= 1) {
      const date = new Date(thisWeek);
      date.setUTCDate(date.getUTCDate() - offset * 7);
      keys.push(utcDate(date));
    }
  } else {
    for (let offset = 11; offset >= 0; offset -= 1) {
      keys.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1))));
    }
  }
  return keys.map((key) => ({
    key,
    hours: total(rows.filter((row) => periodKey(row, period) === key)),
  }));
}

export function workOutputSummary(rows: WorkOutputRow[], now = new Date()): {
  daily: number;
  weekly: number;
  monthly: number;
  lifetime: number;
  unassigned_lifetime_hours: number;
} {
  const day = utcDate(now);
  const week = weekKey(now);
  const month = monthKey(now);
  return {
    daily: total(rows.filter((row) => periodKey(row, "daily") === day)),
    weekly: total(rows.filter((row) => periodKey(row, "weekly") === week)),
    monthly: total(rows.filter((row) => periodKey(row, "monthly") === month)),
    lifetime: total(rows),
    unassigned_lifetime_hours: total(rows.filter((row) => !row.client?.trim())),
  };
}

export function rankMonthlyClients(
  rows: WorkOutputRow[],
  month: string,
): Array<{
  client: string;
  hours: number;
  prior_month_hours: number;
  change: number;
}> {
  const monthDate = new Date(`${month}-01T00:00:00.000Z`);
  const previous = monthKey(new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() - 1, 1)));
  const currentTotals = new Map<string, number>();
  const previousTotals = new Map<string, number>();
  for (const row of rows) {
    const label = row.client?.trim() || "Internal / unassigned";
    const key = periodKey(row, "monthly");
    const totals = key === month ? currentTotals : key === previous ? previousTotals : null;
    if (totals) totals.set(label, (totals.get(label) ?? 0) + Number(row.hours));
  }
  return [...currentTotals]
    .map(([client, hours]) => {
      const prior_month_hours = previousTotals.get(client) ?? 0;
      return { client, hours, prior_month_hours, change: hours - prior_month_hours };
    })
    .sort((a, b) => b.hours - a.hours || a.client.localeCompare(b.client));
}
