import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { parse, resolve } from "node:path";
import { observeOdoo } from "../adapters/odoo.js";
import { FixtureError } from "../contracts/errors.js";
import { formatOrderJsonl } from "../contracts/orders.js";
import type { DrillReport } from "../contracts/report.js";
import { parseScenarioBytes } from "../contracts/scenario.js";
import { runReferenceDrill } from "./drill.js";
import { renderHtml, renderText } from "../report/render.js";
import { openDrillFile, persistReport } from "../store/sqlite.js";
import { Telemetry, runIdFor } from "../obs/observability.js";

export interface RunOutput {
  report: DrillReport;
  reportPath: string;
  ordersPath: string;
  manifestPath: string;
  databasePath: string;
  virtualElapsedMs: number;
}

function assertOutputDirectory(outDir: string): string {
  const resolved = resolve(outDir);
  if (resolved === parse(resolved).root) {
    throw new FixtureError("bounds", "out", "Refusing to write the report to the filesystem root.");
  }
  return resolved;
}

function writeArtifacts(
  outDir: string,
  scenarioId: string,
  fixturePath: string,
  fixtureSha256: string,
  timeOrigin: string,
  adapterName: string,
  adapterVersion: string,
  virtualElapsedMs: number,
  report: DrillReport
): RunOutput {
  const resolved = assertOutputDirectory(outDir);
  mkdirSync(resolved, { recursive: true });
  const reportPath = `${resolved}/report.json`;
  const ordersPath = `${resolved}/orders.jsonl`;
  const manifestPath = `${resolved}/manifest.json`;
  const textPath = `${resolved}/report.txt`;
  const htmlPath = `${resolved}/report.html`;
  const databasePath = `${resolved}/drill.sqlite`;
  const body = `${JSON.stringify(report, null, 2)}\n`;
  writeFileSync(reportPath, body);
  writeFileSync(textPath, renderText(report, fixturePath));
  writeFileSync(htmlPath, renderHtml(report, fixturePath));
  writeFileSync(ordersPath, formatOrderJsonl(report.orders));
  const manifest = {
    schemaVersion: "1.0.0",
    scenarioId,
    adapter: { name: adapterName, version: adapterVersion },
    timeOrigin,
    fixtureSha256,
    fixturePath,
    virtualElapsedMs,
    virtualClock: true,
    randomSeed: null
  };
  const telemetry = new Telemetry(runIdFor(`${scenarioId}:${fixtureSha256}`));
  telemetry.log("info", "drill.finished", {
    scenarioId,
    adapter: adapterName,
    state: report.state,
    virtualElapsedMs,
    orderDiscrepancies: report.discrepancies.orders.length,
    stockDiscrepancies: report.discrepancies.stock.length
  });
  telemetry.inc("shopoutage_runs_total");
  telemetry.inc("shopoutage_orders_observed_total", report.orders.length);
  telemetry.inc("shopoutage_order_discrepancies_total", report.discrepancies.orders.length);
  telemetry.inc("shopoutage_stock_discrepancies_total", report.discrepancies.stock.length);
  writeFileSync(`${resolved}/run.log.jsonl`, telemetry.jsonLines());
  writeFileSync(`${resolved}/metrics.prom`, telemetry.metricsText());
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  rmSync(databasePath, { force: true });
  const db = openDrillFile(databasePath);
  try {
    db.prepare(
      `INSERT INTO run_manifest (
        scenario_id, adapter_name, adapter_version, time_origin, fixture_sha256, virtual_elapsed_ms, report_state
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(scenarioId, adapterName, adapterVersion, timeOrigin, fixtureSha256, virtualElapsedMs, report.state);
    db.prepare("INSERT INTO report (scenario_id, body) VALUES (?, ?)").run(scenarioId, body);
    persistReport(db, report);
  } finally {
    db.close();
  }
  return { report, reportPath, ordersPath, manifestPath, databasePath, virtualElapsedMs };
}

export function runFixtureBytes(bytes: Buffer, fixturePath: string, outDir: string): RunOutput {
  const scenario = parseScenarioBytes(bytes, fixturePath);
  const fixtureSha256 = createHash("sha256").update(bytes).digest("hex");
  if (scenario.adapter.name === "odoo") {
    const observed = observeOdoo(scenario);
    return writeArtifacts(
      outDir,
      scenario.scenarioId,
      fixturePath,
      fixtureSha256,
      scenario.timeOrigin,
      scenario.adapter.name,
      scenario.adapter.version,
      0,
      observed.report
    );
  }
  const { report, virtualElapsedMs } = runReferenceDrill(scenario);
  return writeArtifacts(
    outDir,
    scenario.scenarioId,
    fixturePath,
    fixtureSha256,
    scenario.timeOrigin,
    scenario.adapter.name,
    scenario.adapter.version,
    virtualElapsedMs,
    report
  );
}

export function runFixtureFile(fixturePath: string, outDir: string): RunOutput {
  return runFixtureBytes(readFileSync(fixturePath), fixturePath, outDir);
}

export function exitCodeForState(state: DrillReport["state"]): number {
  if (state === "pass") {
    return 0;
  }
  if (state === "fail") {
    return 3;
  }
  return 4;
}
