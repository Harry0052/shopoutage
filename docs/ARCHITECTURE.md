# Architecture

```mermaid
flowchart LR
  CSV[(Online Retail II CSV<br/>sha256 pinned)] -->|scripts/build-real-data.mjs| INV[real invoices JSON]
  INV --> BUILD[invoiceScenario<br/>src/run/invoice.ts]
  BUILD --> SC[parseScenario<br/>boundary + limits]
  SC --> ADP[PosAdapter<br/>reset, submit, poll, export]
  ADP --> REF[ReferencePos<br/>in memory]
  ADP -.optional.-> ODOO[Odoo 18 container<br/>via Toxiproxy]
  REF --> OBS[observeUntilStable]
  OBS --> REC[reconcile<br/>intent log vs orders + stock]
  REC --> REP[DrillReport JSON / text / HTML]
  REP --> DB[(SQLite drill state<br/>normalized tables)]
  REP --> TEL[run id, JSON logs, metrics]
  REC --> WEB[Browser demo<br/>same engine, bundled by Vite]
  REP -->|saved file| REOPEN[reopen without a store]
```

The engine (`src/core`, `src/contracts`, `src/adapters/reference.ts`, `src/run/drill.ts`, `src/report`) has no Node-only imports, so the identical code runs in the CLI, in Vitest and in the browser demo. Node-only code is confined to `src/cli.ts`, `src/run/execute.ts`, `src/store/sqlite.ts` and the Odoo adapter.

## Components

- **Scenario contract** (`src/contracts`): strict parser with bounds. `assertSyntheticBoundary` rejects any endpoint or datastore outside `fixture://` names before any mutation. Optional `injectionTarget` confines a fault to one intent.
- **Adapter** (`src/adapters`): `reset`, `submit`, `poll`, `exportLedgers`. The reference adapter is deterministic and uses no clock or random source.
- **Reconciliation** (`src/core`): each intent is expected exactly once. Findings carry the intent ID and SKU. An unstable ledger is `inconclusive` and keeps its observations.
- **Outbox** (`src/queue/outbox.ts`): bounded queue (backpressure), at-least-once delivery with retries, dead-letter list, plus an idempotent receiver keyed by intent ID.
- **Observability** (`src/obs`): trace-style run id (FNV-1a over scenario id and fixture hash), JSON log lines (`run.log.jsonl`), Prometheus text counters (`metrics.prom`).
- **Drill state** (`src/store/sqlite.ts`): versioned migrations via `PRAGMA user_version`.

## Drill state schema

```mermaid
erDiagram
  report ||--o{ order_effect : has
  report ||--o{ stock_effect : has
  report ||--o{ discrepancy : has
  report {
    text scenario_id PK
    text body "full evidence report JSON"
  }
  run_manifest {
    text scenario_id
    text fixture_sha256
    text report_state
  }
  order_effect {
    text scenario_id PK,FK
    text source_row_id PK
    text intent_id
    text sku
    int quantity "CHECK >= 1"
    int amount_cents "CHECK >= 0"
    text status "CHECK committed|pending|rejected"
  }
  stock_effect {
    text scenario_id PK,FK
    text sku PK
    text intent_id
    int opening_qty
    int expected_qty
    int observed_qty
  }
  discrepancy {
    int id PK
    text scenario_id FK
    text scope "CHECK order|stock"
    text kind
    text intent_id
    text sku
  }
```

Indexes and why:

- `idx_order_effect_intent (scenario_id, intent_id, status)`: reconciliation groups committed orders by intent; a test checks the query plan uses it.
- `idx_discrepancy_intent (scenario_id, intent_id)` and `idx_discrepancy_sku (sku)`: "which intent" and "which SKU" lookups from the evidence report.
- `stock_effect` is `WITHOUT ROWID`, since its natural key `(scenario_id, sku)` is the only access path.

Foreign keys cascade on report deletion. Migration 1 is the original manifest and report body; migration 2 adds the normalized tables.

## Demo

`demo/` is a Vite + TypeScript static site. It imports the engine from `../src`, loads `data/invoices.json` (derived from the real CSV at build time, never hand-edited) and stamps `version.json`. CI publishes `demo/dist` to `gh-pages` from `main` and then runs the Playwright tests against the live URL.
