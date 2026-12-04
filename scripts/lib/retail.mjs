// Parse the Online Retail II CSV into drill-ready invoices. Pure functions, no network.
import { readFileSync } from "node:fs";

export function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const SKU = /^\d{5}[A-Z]{0,2}$/;
const PRICE = /^\d{1,6}(\.\d{1,2})?$/;

/**
 * Returns { invoices, stats }. An invoice is kept only if every line is a
 * positive-quantity product line with a 2-decimal price, repeated SKUs agree on
 * price, and it has 1..32 distinct SKUs (the engine's seeded-SKU limit).
 */
export function loadInvoices(csvPath) {
  const lines = readFileSync(csvPath, "utf8").split("\n");
  const byInvoice = new Map();
  let rows = 0;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    rows++;
    const [inv, sku, desc, qty, date, price] = parseCsvLine(lines[i].replace(/\r$/, ""));
    let e = byInvoice.get(inv);
    if (!e) {
      e = { id: inv, date: date.slice(0, 16), rows: [] };
      byInvoice.set(inv, e);
    }
    e.rows.push({ sku, desc: desc.trim(), qty, price });
  }
  const invoices = [];
  const stats = {
    csvRows: rows,
    invoicesSeen: byInvoice.size,
    kept: 0,
    droppedCancelOrNonSale: 0,
    droppedNonProductOrPrice: 0,
    droppedSkuLimit: 0
  };
  for (const e of byInvoice.values()) {
    if (!/^\d+$/.test(e.id)) {
      stats.droppedCancelOrNonSale++;
      continue;
    }
    const merged = new Map();
    let ok = true;
    for (const r of e.rows) {
      const q = Number(r.qty);
      if (
        !SKU.test(r.sku) ||
        !Number.isInteger(q) ||
        q < 1 ||
        q > 1000 ||
        !PRICE.test(r.price) ||
        Number(r.price) <= 0
      ) {
        ok = false;
        break;
      }
      const m = merged.get(r.sku);
      if (m) {
        if (m.price !== r.price) {
          ok = false;
          break;
        }
        m.qty += q;
      } else merged.set(r.sku, { sku: r.sku, desc: r.desc, qty: q, price: Number(r.price).toFixed(2) });
    }
    if (!ok) {
      stats.droppedNonProductOrPrice++;
      continue;
    }
    if (merged.size < 1 || merged.size > 32 || [...merged.values()].some((l) => l.qty > 1000)) {
      stats.droppedSkuLimit++;
      continue;
    }
    invoices.push({ id: e.id, date: e.date, lines: [...merged.values()] });
    stats.kept++;
  }
  return { invoices, stats };
}
