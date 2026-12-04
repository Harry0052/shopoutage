import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  Telemetry,
  invoiceScenario,
  invoiceTotalCents,
  openMemoryDrillState,
  parseScenario,
  persistReport,
  runIdFor,
  runReferenceDrill,
  MIGRATIONS
} from "../src/index.ts";
import type { InvoiceDrillOptions } from "../src/index.ts";

// Fixture derived from real Online Retail II invoices (see docs/data-sources.md).
const raw = readFileSync(new URL("../fixtures/real/sample-invoices.json", import.meta.url));
const data = JSON.parse(raw.toString("utf8")) as {
  invoices: { id: string; date: string; lines: [string, string, number, string][] }[];
};
const invoices = data.invoices.map((i) => ({
  id: i.id,
  date: i.date,
  lines: i.lines.map(([sku, desc, qty, price]) => ({ sku, desc, qty, price }))
}));
const run = (inv: (typeof invoices)[number], opts: InvoiceDrillOptions = {}) =>
  runReferenceDrill(parseScenario(invoiceScenario(inv, opts))).report;

describe("real invoice fixture", () => {
  it("matches the recorded checksum", () => {
    expect(createHash("sha256").update(raw).digest("hex")).toBe(
      "13a714420fb96cf365cd834b49882d5bc25c55fe77047b35cefb7b17d1467b9c"
    );
    expect(invoices).toHaveLength(12);
  });

  it("healthy drill of every real invoice has zero discrepancies and the real invoice total", () => {
    for (const inv of invoices) {
      const report = run(inv);
      expect(report.state).toBe("pass");
      expect(report.discrepancies.orders).toEqual([]);
      expect(report.discrepancies.stock).toEqual([]);
      expect(report.orders.reduce((sum, order) => sum + order.amountCents, 0)).toBe(invoiceTotalCents(inv));
    }
  });

  it("is stable when replayed twice", () => {
    const inv = invoices[0]!;
    expect(run(inv)).toEqual(run(inv));
  });

  it("pins a seeded duplicate to its exact intent and a missing stock effect to its exact SKU", () => {
    const inv = invoices.find((i) => i.lines.length >= 3)!;
    const dup = run(inv, { injection: "duplicate-replay", target: 1 });
    expect(dup.state).toBe("fail");
    expect(dup.discrepancies.orders).toHaveLength(1);
    expect(dup.discrepancies.orders[0]).toMatchObject({
      intentId: `i${inv.id}-2`,
      sku: inv.lines[1]!.sku,
      kind: "duplicate",
      observed: 2
    });
    const miss = run(inv, { injection: "missing-stock", target: 2 });
    expect(miss.discrepancies.orders).toEqual([]);
    expect(miss.discrepancies.stock).toHaveLength(1);
    expect(miss.discrepancies.stock[0]).toMatchObject({
      sku: inv.lines[2]!.sku,
      kind: "missing-decrement",
      units: inv.lines[2]!.qty
    });
  });

  it("keeps a reconnect that never converges inconclusive with observations preserved", () => {
    const inv = invoices[0]!;
    const report = run(inv, { injection: "never-converges" });
    expect(report.state).toBe("inconclusive");
    expect(report.cutoff.observationsPreserved).toBe(true);
    expect(report.orders).toHaveLength(inv.lines.length);
  });

  it("does not double count after restart following an acknowledged intent", () => {
    const report = run(invoices[0]!, { restart: true });
    expect(report.state).toBe("pass");
    expect(report.orders).toHaveLength(invoices[0]!.lines.length);
  });

  it("rejects an injection target that is not an intent of the scenario", () => {
    const sc = {
      ...invoiceScenario(invoices[0]!, { injection: "duplicate-replay", target: 0 }),
      injectionTarget: "no-such-intent"
    };
    expect(() => parseScenario(sc)).toThrow(/injectionTarget/);
  });
});

describe("drill state schema", () => {
  it("migrates to the latest version and answers intent lookups through an index", () => {
    const db = openMemoryDrillState();
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(MIGRATIONS.length);
    const inv = invoices.find((i) => i.lines.length >= 2)!;
    const report = run(inv, { injection: "duplicate-replay", target: 0 });
    db.prepare("INSERT INTO report (scenario_id, body) VALUES (?, ?)").run(report.scenarioId, "{}");
    persistReport(db, report);
    const rows = db.prepare("SELECT intent_id, sku, kind FROM discrepancy WHERE scope = 'order'").all();
    expect(rows).toEqual([{ intent_id: `i${inv.id}-1`, sku: inv.lines[0]!.sku, kind: "duplicate" }]);
    const plan = db
      .prepare(
        "EXPLAIN QUERY PLAN SELECT * FROM order_effect WHERE scenario_id = ? AND intent_id = ? AND status = 'committed'"
      )
      .all(report.scenarioId, "x")
      .map((row) => JSON.stringify(row))
      .join(" ");
    expect(plan).toContain("idx_order_effect_intent");
    expect(() => db.prepare("INSERT INTO order_effect VALUES ('s','r','i','K',0,0,'committed')").run()).toThrow();
    db.close();
  });
});

describe("telemetry", () => {
  it("produces stable run ids, JSON lines and Prometheus counters", () => {
    expect(runIdFor("a")).toBe(runIdFor("a"));
    expect(runIdFor("a")).toMatch(/^[0-9a-f]{16}$/);
    const t = new Telemetry(runIdFor("run"), () => "2026-01-01T00:00:00.000Z");
    t.log("info", "x", { n: 1 });
    t.inc("c_total", 2);
    expect(JSON.parse(t.jsonLines())).toMatchObject({ level: "info", event: "x", n: 1, runId: t.runId });
    expect(t.metricsText()).toContain(`c_total{run_id="${t.runId}"} 2`);
  });
});
