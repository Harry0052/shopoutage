import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import type { DrillReport } from "../contracts/report.js";

const require = createRequire(import.meta.url);

function openDatabase(filename: string): DatabaseSync {
  const original = process.emitWarning.bind(process);
  process.emitWarning = ((warning, ...args: unknown[]) => {
    const text = typeof warning === "string" ? warning : warning instanceof Error ? warning.message : "";
    if (text.includes("SQLite is an experimental feature")) {
      return;
    }
    return original(warning, ...(args as []));
  }) as typeof process.emitWarning;
  try {
    const sqlite = require("node:sqlite") as typeof import("node:sqlite");
    const db = new sqlite.DatabaseSync(filename);
    migrate(db);
    return db;
  } finally {
    process.emitWarning = original;
  }
}

/**
 * Drill-state schema, versioned with PRAGMA user_version. Each migration runs once, in order.
 * Migration 1 keeps the original run manifest and the saved report body (the reopenable evidence).
 * Migration 2 normalizes the report into queryable tables with constraints and indexes.
 * `node:sqlite` is still marked experimental on Node 22, so callers may see one ExperimentalWarning.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE run_manifest (
    scenario_id TEXT NOT NULL,
    adapter_name TEXT NOT NULL,
    adapter_version TEXT NOT NULL,
    time_origin TEXT NOT NULL,
    fixture_sha256 TEXT NOT NULL,
    virtual_elapsed_ms INTEGER NOT NULL,
    report_state TEXT NOT NULL
  );
  CREATE TABLE report (
    scenario_id TEXT PRIMARY KEY,
    body TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE order_effect (
    scenario_id TEXT NOT NULL REFERENCES report(scenario_id) ON DELETE CASCADE,
    source_row_id TEXT NOT NULL,
    intent_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity >= 1),
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    status TEXT NOT NULL CHECK (status IN ('committed','pending','rejected')),
    PRIMARY KEY (scenario_id, source_row_id)
  );
  -- Reconciliation groups committed orders by intent: this index serves that lookup.
  CREATE INDEX idx_order_effect_intent ON order_effect (scenario_id, intent_id, status);
  CREATE TABLE stock_effect (
    scenario_id TEXT NOT NULL REFERENCES report(scenario_id) ON DELETE CASCADE,
    sku TEXT NOT NULL,
    intent_id TEXT NOT NULL,
    opening_qty INTEGER NOT NULL,
    expected_qty INTEGER NOT NULL,
    observed_qty INTEGER NOT NULL,
    PRIMARY KEY (scenario_id, sku)
  ) WITHOUT ROWID;
  CREATE TABLE discrepancy (
    id INTEGER PRIMARY KEY,
    scenario_id TEXT NOT NULL REFERENCES report(scenario_id) ON DELETE CASCADE,
    scope TEXT NOT NULL CHECK (scope IN ('order','stock')),
    kind TEXT NOT NULL,
    intent_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    expected INTEGER,
    observed INTEGER,
    units INTEGER
  );
  -- "Which intent / which SKU?" lookups from the evidence report.
  CREATE INDEX idx_discrepancy_intent ON discrepancy (scenario_id, intent_id);
  CREATE INDEX idx_discrepancy_sku ON discrepancy (sku);
  `
];

function migrate(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = ON");
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let version = row.user_version; version < MIGRATIONS.length; version += 1) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version] as string);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

/** Write the report into the normalized tables. Requires the `report` row to exist first. */
export function persistReport(db: DatabaseSync, report: DrillReport): void {
  const id = report.scenarioId;
  const order = db.prepare("INSERT INTO order_effect VALUES (?, ?, ?, ?, ?, ?, ?)");
  const stock = db.prepare("INSERT INTO stock_effect VALUES (?, ?, ?, ?, ?, ?)");
  const disc = db.prepare(
    "INSERT INTO discrepancy (scenario_id, scope, kind, intent_id, sku, expected, observed, units) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  for (const o of report.orders) {
    order.run(id, o.sourceRowId, o.intentId, o.sku, o.quantity, o.amountCents, o.status);
  }
  for (const s of report.stock) {
    stock.run(id, s.sku, s.intentId, s.openingQty, s.expectedQty, s.observedQty);
  }
  for (const d of report.discrepancies.orders) {
    disc.run(id, "order", d.kind, d.intentId, d.sku, d.expected, d.observed, null);
  }
  for (const d of report.discrepancies.stock) {
    disc.run(id, "stock", d.kind, d.intentId, d.sku, null, null, d.units);
  }
}

export function openMemoryDrillState(): DatabaseSync {
  return openDatabase(":memory:");
}

export function openDrillFile(filename: string): DatabaseSync {
  return openDatabase(filename);
}
