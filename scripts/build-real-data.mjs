// Derive demo data and the committed test sample from the checksum-verified CSV.
// Usage: node scripts/build-real-data.mjs   (run scripts/fetch_data.mjs first)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { loadInvoices } from "./lib/retail.mjs";

const { invoices, stats } = loadInvoices("data/raw/online_retail_II.csv");
const SOURCE = {
  dataset: "Online Retail II (UCI 502)",
  license: "CC BY 4.0",
  doi: "10.24432/C5CG6D",
  csvSha256: "32569a66f3842a82b0d8c4d63b263c5d98a76bde5d1f65c6c01bf457e541d3a9"
};
const MONTH = "2010-12"; // demo window: real December 2010 invoices
const demo = invoices.filter((i) => i.date.startsWith(MONTH));
const compact = (inv) => ({ id: inv.id, date: inv.date, lines: inv.lines.map((l) => [l.sku, l.desc, l.qty, l.price]) });
const body = JSON.stringify({ source: SOURCE, window: MONTH, filterStats: stats, invoices: demo.map(compact) });
mkdirSync("demo/public/data", { recursive: true });
writeFileSync("demo/public/data/invoices.json", body);

// Small committed sample for unit tests: first 12 kept invoices of 2010-12-01 with 2..6 lines.
const sample = demo
  .filter((i) => i.date.startsWith("2010-12-01") && i.lines.length >= 2 && i.lines.length <= 6)
  .slice(0, 12);
const sampleBody = JSON.stringify({ source: SOURCE, invoices: sample.map(compact) }, null, 1) + "\n";
mkdirSync("fixtures/real", { recursive: true });
writeFileSync("fixtures/real/sample-invoices.json", sampleBody);
console.log(
  `demo invoices=${demo.length} bytes=${body.length}; sample invoices=${sample.length} sha256=${createHash("sha256").update(sampleBody).digest("hex")}`
);
