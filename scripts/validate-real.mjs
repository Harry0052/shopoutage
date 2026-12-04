// Run the real engine over every eligible real invoice and score it against ground truth.
// Needs `npm run build` and data/raw/online_retail_II.csv. Writes docs/validation-results.json.
import { readFileSync, writeFileSync } from "node:fs";
import { parseScenario, runReferenceDrill } from "../dist/index.js";
import { invoiceScenario, loadInvoices, parseCsvLine } from "./lib/retail.mjs";

const CSV = "data/raw/online_retail_II.csv";
const { invoices, stats } = loadInvoices(CSV);

// Ground truth, computed independently from the raw CSV rows: invoice total in pence.
const truth = new Map();
for (const line of readFileSync(CSV, "utf8").split("\n").slice(1)) {
  if (!line) continue;
  const [inv, , , qty, , price] = parseCsvLine(line.replace(/\r$/, ""));
  truth.set(inv, (truth.get(inv) ?? 0) + Number(qty) * Math.round(Number(price) * 100));
}
const run = (inv, opts) => runReferenceDrill(parseScenario(invoiceScenario(inv, opts))).report;
const pick = (inv) => Number(inv.id.replace(/\D/g, "")) % inv.lines.length; // deterministic target

const m = {
  invoices: invoices.length,
  intents: 0,
  healthyPass: 0,
  healthyDiscrepancies: 0,
  amountMatch: 0,
  restartPass: 0,
  dupTrials: 0,
  dupExact: 0,
  missTrials: 0,
  missExact: 0,
  nonconvTrials: 0,
  nonconvOk: 0,
  falsePositives: 0
};
for (const inv of invoices) {
  m.intents += inv.lines.length;
  const t = pick(inv);
  const tgt = inv.lines[t];
  const tid = `i${inv.id}-${t + 1}`;
  const h = run(inv);
  const dh = h.discrepancies.orders.length + h.discrepancies.stock.length;
  if (h.state === "pass") m.healthyPass++;
  m.healthyDiscrepancies += dh;
  if (dh > 0) m.falsePositives++;
  if (h.orders.filter((o) => o.status === "committed").reduce((s, o) => s + o.amountCents, 0) === truth.get(inv.id))
    m.amountMatch++;
  if (run(inv, { restart: true }).state === "pass") m.restartPass++;

  const d = run(inv, { injection: "duplicate-replay", target: t });
  m.dupTrials++;
  const o = d.discrepancies.orders,
    s = d.discrepancies.stock;
  if (
    o.length === 1 &&
    o[0].intentId === tid &&
    o[0].sku === tgt.sku &&
    o[0].kind === "duplicate" &&
    o[0].observed === 2 &&
    s.length === 1 &&
    s[0].sku === tgt.sku &&
    s[0].kind === "excess-decrement" &&
    s[0].units === tgt.qty
  )
    m.dupExact++;

  const x = run(inv, { injection: "missing-stock", target: t });
  m.missTrials++;
  const xs = x.discrepancies.stock;
  if (
    x.discrepancies.orders.length === 0 &&
    xs.length === 1 &&
    xs[0].sku === tgt.sku &&
    xs[0].kind === "missing-decrement" &&
    xs[0].units === tgt.qty
  )
    m.missExact++;

  const n = run(inv, { injection: "never-converges" });
  m.nonconvTrials++;
  if (n.state === "inconclusive" && n.orders.length === inv.lines.length && n.cutoff.observationsPreserved)
    m.nonconvOk++;
}
const out = {
  dataset: "Online Retail II",
  csvSha256: "32569a66f3842a82b0d8c4d63b263c5d98a76bde5d1f65c6c01bf457e541d3a9",
  filterStats: stats,
  metrics: m
};
writeFileSync("docs/validation-results.json", JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(m));
const bad =
  m.healthyPass !== m.invoices ||
  m.amountMatch !== m.invoices ||
  m.restartPass !== m.invoices ||
  m.dupExact !== m.dupTrials ||
  m.missExact !== m.missTrials ||
  m.nonconvOk !== m.nonconvTrials;
process.exit(bad ? 1 : 0);
