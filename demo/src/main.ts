import "./style.css";
import { h, fmtInt, mountShell, fetchJson } from "./ui";
import { parseScenario } from "../../src/contracts/scenario";
import { parseReport } from "../../src/contracts/report";
import type { DrillReport } from "../../src/contracts/report";
import { runReferenceDrill } from "../../src/run/drill";
import { renderText } from "../../src/report/render";
import { invoiceScenario, invoiceTotalCents } from "../../src/run/invoice";
import type { Invoice, InvoiceDrillOptions } from "../../src/run/invoice";

type Raw = {
  source: { dataset: string; license: string; doi: string; csvSha256: string };
  window: string;
  filterStats: { csvRows: number; invoicesSeen: number; kept: number };
  invoices: { id: string; date: string; lines: [string, string, number, string][] }[];
};

const SCENARIOS = {
  healthy: {
    label: "Healthy outage",
    hint: "Disconnect during the sale, reconnect, queued sale replays once.",
    opts: {} as InvoiceDrillOptions,
    target: false
  },
  restart: {
    label: "Restart after ack",
    hint: "The client restarts after the sale was acknowledged, then retries.",
    opts: { restart: true },
    target: false
  },
  duplicate: {
    label: "Duplicate replay",
    hint: "On reconnect one line is replayed and committed twice.",
    opts: { injection: "duplicate-replay" as const },
    target: true
  },
  missing: {
    label: "Missing stock effect",
    hint: "The order is saved but one line never decrements stock.",
    opts: { injection: "missing-stock" as const },
    target: true
  },
  never: {
    label: "Never converges",
    hint: "The ledger keeps changing after reconnect: result stays inconclusive.",
    opts: { injection: "never-converges" as const },
    target: false
  }
} as const;
type Key = keyof typeof SCENARIOS;

const gbp = (cents: number): string =>
  (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function drill(inv: Invoice, key: Key, target: number): DrillReport {
  const spec = SCENARIOS[key];
  const opts: InvoiceDrillOptions = { ...spec.opts, ...(spec.target ? { target } : {}) };
  return runReferenceDrill(parseScenario(invoiceScenario(inv, opts))).report;
}

const app = mountShell({
  title: "ShopOutage",
  pitch:
    "Rehearse a checkout outage on a real retail invoice and see exactly which sales or stock changes were lost, duplicated or reconciled.",
  repo: "Harry0052/shopoutage",
  datasets: [{ name: "Online Retail II (UCI)", license: "CC BY 4.0", url: "https://doi.org/10.24432/C5CG6D" }],
  notice:
    "Research software, not advice. The drill engine runs in your browser; outage faults are injected by the drill. Amounts are simulated tender (XTS) using real shelf prices; no store, payment or customer data is involved."
});

const state = { invoices: [] as Invoice[], inv: null as Invoice | null, key: "healthy" as Key, target: 0 };
const out = h("div", { id: "out", "aria-live": "polite" });
const board = h("div", { id: "board" });
const dayEl = h("select", { id: "day" });
const invEl = h("select", { id: "invoice" });
const lineEl = h("select", { id: "target" });
const lineField = h("label", {}, "Faulty line", lineEl);
const hint = h("p", { class: "sub", id: "hint" });

function pill(kind: "good" | "warn" | "bad", text: string): HTMLElement {
  const icon = kind === "good" ? "✓ " : kind === "warn" ? "! " : "✕ ";
  return h("span", { class: `pill ${kind}` }, icon + text);
}

function render(): void {
  const inv = state.inv;
  if (!inv) return;
  const spec = SCENARIOS[state.key];
  hint.textContent = spec.hint;
  lineField.hidden = !spec.target;
  const report = drill(inv, state.key, state.target);
  const found = report.discrepancies.orders.length + report.discrepancies.stock.length;
  const intents = inv.lines.map((l, i) => ({ id: `i${inv.id}-${i + 1}`, ...l }));
  const stateKind = report.state === "pass" ? "good" : report.state === "fail" ? "bad" : "warn";
  const observedTotal = report.orders.filter((o) => o.status === "committed").reduce((s, o) => s + o.amountCents, 0);

  const rows = intents.map((it) => {
    const orders = report.orders.filter((o) => o.intentId === it.id && o.status === "committed");
    const od = report.discrepancies.orders.find((d) => d.intentId === it.id);
    const sd = report.discrepancies.stock.find((d) => d.sku === it.sku);
    const stock = report.stock.find((s) => s.sku === it.sku);
    let verdict: HTMLElement;
    if (report.state === "inconclusive") verdict = pill("warn", "inconclusive");
    else if (od?.kind === "duplicate") verdict = pill("bad", `duplicated ×${od.observed}`);
    else if (od) verdict = pill("bad", od.kind);
    else if (sd)
      verdict = pill(
        "bad",
        sd.kind === "missing-decrement" ? `stock not decremented (${sd.units})` : `stock over-decremented (${sd.units})`
      );
    else verdict = pill("good", "reconciled");
    return h(
      "tr",
      { "data-intent": it.id },
      h("td", { class: "mono" }, it.id),
      h("td", { class: "mono" }, it.sku),
      h("td", {}, it.desc),
      h("td", { class: "num" }, it.qty),
      h("td", { class: "num" }, orders.length),
      h("td", { class: "num" }, stock ? `${stock.observedQty} / ${stock.expectedQty}` : "—"),
      h("td", {}, verdict)
    );
  });

  const download = h(
    "a",
    {
      class: "primary",
      role: "button",
      download: `${report.scenarioId}.report.json`,
      href: URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }))
    },
    "Download evidence report (JSON)"
  );
  out.replaceChildren(
    h(
      "div",
      { class: "stats" },
      h(
        "div",
        { class: "stat", id: "st-state" },
        h("div", { class: "label" }, "Drill result"),
        h("div", { class: "value" }, report.state),
        h(
          "div",
          { class: "note" },
          pill(
            stateKind,
            report.state === "pass"
              ? "no discrepancies"
              : report.state === "fail"
                ? "discrepancies found"
                : "observations kept"
          )
        )
      ),
      h(
        "div",
        { class: "stat", id: "st-found" },
        h("div", { class: "label" }, "Discrepancies"),
        h("div", { class: "value" }, fmtInt(found)),
        h(
          "div",
          { class: "note" },
          `${report.discrepancies.orders.length} order, ${report.discrepancies.stock.length} stock`
        )
      ),
      h(
        "div",
        { class: "stat", id: "st-orders" },
        h("div", { class: "label" }, "Orders recorded / intents"),
        h("div", { class: "value" }, `${report.orders.length} / ${intents.length}`)
      ),
      h(
        "div",
        { class: "stat", id: "st-total" },
        h("div", { class: "label" }, "Order total (XTS)"),
        h("div", { class: "value" }, gbp(observedTotal)),
        h("div", { class: "note" }, `real invoice ${inv.id}: ${gbp(invoiceTotalCents(inv))}`)
      )
    ),
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: "data", id: "ledger" },
        h("caption", { class: "sr-only" }, "Checkout intent log against order and stock effects"),
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            ...["Intent ID", "SKU", "Product", "Qty"].map((t, i) => h("th", i === 3 ? { class: "num" } : {}, t)),
            h("th", { class: "num" }, "Orders"),
            h("th", { class: "num" }, "Stock observed / expected"),
            h("th", {}, "Verdict")
          )
        ),
        h("tbody", {}, ...rows)
      )
    ),
    h("p", { class: "callout", hidden: report.limitations.length === 0 }, report.limitations.join(" ")),
    h(
      "p",
      {},
      download,
      " ",
      h(
        "label",
        { class: "field" },
        "Reopen a saved report",
        h("input", { type: "file", id: "reopen", accept: "application/json", onchange: reopen })
      )
    ),
    h(
      "details",
      {},
      h("summary", {}, "Text report"),
      h("pre", { class: "mono", id: "text" }, renderText(report, `real invoice ${inv.id}`))
    )
  );
}

function reopen(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  void file.text().then((text) => {
    try {
      const report = parseReport(JSON.parse(text));
      out.replaceChildren(
        h(
          "p",
          { class: "callout", id: "reopened" },
          `Reopened ${report.scenarioId} without running a store: state ${report.state}, ${report.orders.length} orders, ${report.discrepancies.orders.length + report.discrepancies.stock.length} discrepancies.`
        ),
        h("pre", { class: "mono" }, renderText(report, file.name))
      );
    } catch (e) {
      out.replaceChildren(
        h("p", { class: "callout", role: "alert" }, `Not a valid evidence report: ${(e as Error).message}`)
      );
    }
  });
}

function scoreboard(): void {
  const rows: HTMLElement[] = [];
  for (const key of Object.keys(SCENARIOS) as Key[]) {
    let exact = 0;
    for (const inv of state.invoices) {
      const t = Number(inv.id) % inv.lines.length;
      const r = drill(inv, key, t);
      const tid = `i${inv.id}-${t + 1}`;
      const sku = inv.lines[t]!.sku;
      const o = r.discrepancies.orders,
        s = r.discrepancies.stock;
      const ok =
        key === "healthy" || key === "restart"
          ? r.state === "pass" && !o.length && !s.length
          : key === "duplicate"
            ? o.length === 1 && o[0]!.intentId === tid && o[0]!.sku === sku && s.length === 1 && s[0]!.sku === sku
            : key === "missing"
              ? !o.length && s.length === 1 && s[0]!.sku === sku
              : r.state === "inconclusive";
      if (ok) exact++;
    }
    rows.push(
      h(
        "tr",
        { "data-scenario": key },
        h("td", {}, SCENARIOS[key].label),
        h("td", { class: "num" }, fmtInt(state.invoices.length)),
        h("td", { class: "num exact" }, fmtInt(exact)),
        h("td", {}, exact === state.invoices.length ? pill("good", "all exact") : pill("bad", "mismatch"))
      )
    );
  }
  board.replaceChildren(
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: "data", id: "scoreboard" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("th", {}, "Scenario"),
            h("th", { class: "num" }, "Real invoices drilled"),
            h("th", { class: "num" }, "Outcome exactly as seeded"),
            h("th", {}, "Check")
          )
        ),
        h("tbody", {}, ...rows)
      )
    )
  );
}

function fillInvoices(): void {
  const day = dayEl.value;
  const list = state.invoices.filter((i) => i.date.startsWith(day));
  invEl.replaceChildren(
    ...list.map((i) =>
      h(
        "option",
        { value: i.id },
        `#${i.id} · ${i.date.slice(11)} · ${i.lines.length} lines · ${gbp(invoiceTotalCents(i))}`
      )
    )
  );
  pickInvoice();
}
function pickInvoice(): void {
  state.inv = state.invoices.find((i) => i.id === invEl.value) ?? null;
  lineEl.replaceChildren(
    ...(state.inv?.lines ?? []).map((l, i) => h("option", { value: i }, `${i + 1}. ${l.sku} ${l.desc}`))
  );
  state.target = 0;
  render();
}

const radios = (Object.keys(SCENARIOS) as Key[]).map((k) =>
  h(
    "label",
    {},
    h("input", {
      type: "radio",
      name: "scenario",
      value: k,
      checked: k === "healthy",
      onchange: () => {
        state.key = k;
        render();
      }
    }),
    SCENARIOS[k].label
  )
);

app.append(
  h(
    "section",
    { class: "card" },
    h("h2", {}, "Outage drill"),
    h(
      "p",
      { class: "sub" },
      "Pick a real invoice and an outage scenario. The drill replays the invoice as checkout intents, injects the fault, waits for the ledger to converge and reconciles it."
    ),
    h(
      "div",
      { class: "controls" },
      h("label", {}, "Day", dayEl),
      h("label", {}, "Invoice", invEl),
      lineField,
      h(
        "div",
        { class: "field" },
        "Scenario",
        h("div", { class: "seg", role: "radiogroup", "aria-label": "Scenario" }, ...radios)
      )
    ),
    hint,
    out
  ),
  h(
    "section",
    { class: "card" },
    h("h2", {}, "Every real invoice in the window"),
    h("p", { class: "sub", id: "window" }, "Loading…"),
    h(
      "p",
      {},
      h("button", { class: "primary", type: "button", id: "runall", onclick: scoreboard }, "Drill all invoices")
    ),
    board
  )
);

dayEl.addEventListener("change", fillInvoices);
invEl.addEventListener("change", pickInvoice);
lineEl.addEventListener("change", () => {
  state.target = Number(lineEl.value);
  render();
});

fetchJson<Raw>("./data/invoices.json")
  .then((raw) => {
    state.invoices = raw.invoices.map((i) => ({
      id: i.id,
      date: i.date,
      lines: i.lines.map(([sku, desc, qty, price]) => ({ sku, desc, qty, price }))
    }));
    const days = [...new Set(state.invoices.map((i) => i.date.slice(0, 10)))];
    dayEl.replaceChildren(
      ...days.map((d) =>
        h("option", { value: d }, `${d} (${state.invoices.filter((i) => i.date.startsWith(d)).length} invoices)`)
      )
    );
    document.getElementById("window")!.textContent =
      `${fmtInt(state.invoices.length)} real invoices from ${raw.window} (${raw.source.dataset}, ${raw.source.license}, DOI ${raw.source.doi}); ${fmtInt(raw.filterStats.kept)} of ${fmtInt(raw.filterStats.invoicesSeen)} invoices in the full dataset pass the drill's product-line filters.`;
    fillInvoices();
  })
  .catch((e: Error) => {
    out.replaceChildren(
      h("p", { class: "callout", role: "alert" }, `Could not load the real invoice data: ${e.message}`)
    );
  });
