# Work Output

Work Output is a local, owner-scoped ledger of estimated person-hours represented by completed missions. It starts empty: Ground Control never seeds estimates, labels, or historical records.

When completing a mission, optionally provide a non-negative `person_hours` estimate and a short `work_output_rationale`; `client` and `project` are optional labels. The completion key makes retries idempotent. If a completed mission is reopened, its active credit is deactivated while the local ledger retains a revision history.

Open `/work-output` after authenticating to view daily, weekly, monthly, and lifetime totals, including a clearly labelled **Internal / unassigned · lifetime hours** metric. Filter by date, client, or project; the selected month’s client ranking groups null or blank client labels in an explicit **Internal / unassigned** row and shows current-month hours, prior-month hours, and the change. The page has no external-service integration. Ledger data stays in the worker's local `missions.db` and should be backed up with other runtime data.
