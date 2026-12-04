import type { Scenario } from "../contracts/scenario.js";

/** One real invoice: lines are [sku, description, quantity, unit price as "12.34"]. */
export interface Invoice {
  id: string;
  date: string;
  lines: { sku: string; desc: string; qty: number; price: string }[];
}

export interface InvoiceDrillOptions {
  injection?: Scenario["injection"];
  /** Index of the line the fault applies to (duplicate-replay, missing-stock). */
  target?: number;
  /** Add a client restart after the sale was submitted and acknowledged. */
  restart?: boolean;
}

/**
 * Turn one real invoice into a drill scenario input (unvalidated object; pass it to parseScenario).
 * Opening stock is a drill parameter (quantity sold plus 50), not a dataset value.
 */
export function invoiceScenario(inv: Invoice, options: InvoiceDrillOptions = {}): Record<string, unknown> {
  const injection = options.injection ?? "none";
  const restart = options.restart ?? false;
  const intents = inv.lines.map((line, index) => ({
    intentId: `i${inv.id}-${index + 1}`,
    sku: line.sku,
    quantity: line.qty
  }));
  const connectivity = restart
    ? [
        { offsetMs: 0, event: "submit" },
        { offsetMs: 100, event: "restart" },
        { offsetMs: 300, event: "disconnect" },
        { offsetMs: 500, event: "reconnect" }
      ]
    : [
        { offsetMs: 0, event: "submit" },
        { offsetMs: 100, event: "disconnect" },
        { offsetMs: 500, event: "reconnect" }
      ];
  const scenario: Record<string, unknown> = {
    schemaVersion: "1.0.0",
    scenarioId: `inv-${inv.id}-${injection}${restart ? "-restart" : ""}`,
    timeOrigin: "2026-01-01T00:00:00.000Z",
    recoveryDeadlineMs: 5000,
    stabilityWindowMs: 1000,
    currency: "XTS",
    minorUnitScale: 100,
    seededSkus: inv.lines.map((line) => ({ sku: line.sku, openingQty: line.qty + 50, unitPrice: line.price })),
    intents,
    connectivity,
    injection,
    adapter: { name: "reference", version: "0.1.0", endpoint: "fixture://reference", datastore: "fixture:memory" }
  };
  if (options.target !== undefined) {
    scenario.injectionTarget = intents[options.target]?.intentId;
  }
  return scenario;
}

export function invoiceTotalCents(inv: Invoice): number {
  return inv.lines.reduce((sum, line) => sum + Math.round(Number(line.price) * 100) * line.qty, 0);
}
