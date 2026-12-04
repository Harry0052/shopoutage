# ShopOutage

[![Live demo](https://img.shields.io/badge/live%20demo-open-1f5fd1)](https://harry0052.github.io/shopoutage/)
[![ci](https://github.com/Harry0052/shopoutage/actions/workflows/ci.yml/badge.svg)](https://github.com/Harry0052/shopoutage/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![release](https://img.shields.io/github/v/release/Harry0052/shopoutage)](https://github.com/Harry0052/shopoutage/releases)
[![coverage](https://img.shields.io/endpoint?url=https://harry0052.github.io/shopoutage/badges/coverage.json)](https://harry0052.github.io/shopoutage/)

**Live demo: https://harry0052.github.io/shopoutage/**

Rehearse checkout outages on real retail invoices and verify exactly which sales or stock changes were lost, duplicated or reconciled.

[![ShopOutage demo: a seeded duplicate replay pinned to its intent ID and SKU](docs/assets/demo.png)](https://harry0052.github.io/shopoutage/)

## Features

- Drill runner with a deterministic reference adapter (disconnect, restart after acknowledgement, reconnect with duplicate replay, missing stock effect, a reconnect that never converges) and an adapter contract (`reset`, `submit`, `poll`, `export`) with an optional pinned Odoo Community POS adapter whose coverage is reported separately.
- Reconciliation of the checkout intent log against order and stock effects after convergence. Findings name the intent ID and SKU. A ledger that never settles is `inconclusive` with observations kept.
- Evidence reports (JSON, text, HTML, JSONL orders, SQLite) that reopen without a running store.
- Browser demo running the same engine on 851 real invoices from the UCI Online Retail II dataset (CC BY 4.0); the real data check over all 28,292 eligible invoices is in [docs/validation.md](docs/validation.md).
- Safety boundary: only `fixture://` endpoints and datastores, dummy-SKU style disposable state, simulated tender. Anything else is rejected before any mutation.
- Distributed-systems building blocks: idempotent receiver and an outbox with backpressure and a dead-letter list; structured logs, Prometheus-style metrics and run IDs; versioned SQLite migrations with justified indexes.

```mermaid
flowchart LR
  CSV[(Online Retail II)] --> INV[real invoices] --> SC[scenario + boundary check]
  SC --> ADP[adapter: reference or Odoo] --> OBS[observe until stable]
  OBS --> REC[reconcile] --> REP[evidence report]
  REC --> WEB[browser demo]
```

More detail and the ER diagram: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quickstart

```bash
git clone https://github.com/Harry0052/shopoutage && cd shopoutage
make install demo     # fetches and checksums the real data, builds, serves http://127.0.0.1:4173
```

Needs Node.js 22.13 or newer. Set `DEMO_PORT` to change the port.

## Observability sample

Every `run` writes `run.log.jsonl` and `metrics.prom` next to the report (output of the duplicate-sale fixture):

```text
{"ts":"2026-12-04T00:09:50.884Z","level":"info","runId":"193a817f2aa6423f","event":"drill.finished","scenarioId":"duplicate-s001","adapter":"reference","state":"fail","virtualElapsedMs":1000,"orderDiscrepancies":1,"stockDiscrepancies":1}
shopoutage_order_discrepancies_total{run_id="193a817f2aa6423f"} 1
shopoutage_orders_observed_total{run_id="193a817f2aa6423f"} 2
```

## Tests

```bash
npm test                  # typecheck + 35 unit tests
npm run test:coverage     # with v8 coverage
npm run lint
make e2e                  # Playwright against the built demo (BASE_URL=... targets a deployed site)
npm run build && npm run validate-real   # engine vs every eligible real invoice
```

## Tech stack

TypeScript, Node.js `node:sqlite`, Vitest, Playwright, Vite, ESLint, Prettier, Docker (multi-stage, non-root, digest-pinned base), GitHub Actions. Dependency licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Data: [docs/data-sources.md](docs/data-sources.md). Foundation choices: [docs/foundation.md](docs/foundation.md).

## Docker

```bash
docker compose run --rm drill        # writes the baseline evidence report to ./out/baseline
```

## Roadmap

- Execute and publish the Odoo Community POS smoke (not yet run in CI; its last recorded result is inconclusive, see `docs/evidence/`).
- More adapters behind the same four-call contract.
- Drill a stream of consecutive invoices as one session, not one invoice at a time.

## Command-line usage

### Prerequisites

- Node.js 22.13 or newer and npm 10. Developed on Linux x86_64 with Node.js 22.23.4. The same commands are what CI runs on `ubuntu-latest`.
- No database server. Drill state uses the built-in `node:sqlite` module. On Node 22 that module is still marked experimental; the drill suppresses that single warning.
- Optional smoke only: Docker, the images in `deploy/fixture/compose.yml`, and `npx playwright install chromium`.

The CLI fixtures under `fixtures/scenarios` are small hand-authored dummy-SKU drills for the contract; the demo and the validation use real invoices. The generation seed is `shopoutage-fixture-seed-v1`. Checksums, image licenses, and the Odoo and Toxiproxy pins are in `fixtures/manifest.json`. You can redistribute the fixtures with this MIT repository. They are not a merchant dataset.

### Install

```bash
npm ci
npm run build
```

### Test

```bash
npm test
```

### Validate a fixture

Accept the labeled valid scenario:

```bash
node dist/cli.js validate fixtures/scenarios/baseline.json
```

Reject a configuration that points outside the synthetic drill. The process exits 2 and does not mutate anything:

```bash
node dist/cli.js validate fixtures/scenarios/invalid-outside-network.json
```

Help:

```bash
node dist/cli.js --help
```

Exit codes: `0` valid fixture or a passing run, `1` usage error, `2` fixture rejected, `3` discrepancies found, `4` inconclusive, incomplete, or unavailable.

### Run the reference drill

Healthy case. Expect one committed order, stock on hand 8, and zero discrepancies:

```bash
node dist/cli.js run fixtures/scenarios/baseline.json --out fixtures/out/baseline-s001
```

Duplicate replay. The report names intent `intent-001`, SKU `S-001`, and a two-unit excess decrement. Exit code 3:

```bash
node dist/cli.js run fixtures/scenarios/duplicate-sale.json --out fixtures/out/duplicate-s001
```

The report is `report.json` in the output directory. `orders.jsonl` is the order export. `drill.sqlite` stores the same report so it can be reopened after the process exits. The reference adapter uses a virtual clock, so the run does not wait on the wall clock.

Odoo Community is a separate adapter. Without `--smoke` the command does not start containers:

```bash
node dist/cli.js run fixtures/scenarios/odoo-baseline.json --out fixtures/out/odoo-baseline-s001
```

The opt-in smoke needs Docker, the images named in `deploy/fixture/compose.yml`, and a Chromium build (`npx playwright install chromium`). It records whatever Odoo actually exported and does not invent a duplicate:

```bash
node dist/cli.js run fixtures/scenarios/odoo-baseline.json --out fixtures/out/odoo-baseline-s001 --smoke
```

## Layout

- `fixtures/scenarios/` — baseline, duplicate sale, missing stock, and one invalid network config.
- `fixtures/oracle/` — hand calculation for each valid scenario.
- `fixtures/expected/` — order JSONL and report JSON the core must match.
- `docs/data-contract.md` — versioned shapes, units, bounds, and error categories.
- `docs/project-contract.md` — user task and acceptance case.
- `docs/overlap.md` — why this repository is separate from Odoo, Toxiproxy, and nearby tools.

The healthy report is written to `fixtures/out/baseline-s001/report.json`, with `report.txt` and `report.html` beside it. Expect `state pass`, one committed order, stock on hand 8, and zero discrepancies. A second fresh run produces the same report. `timeOrigin` stays `2026-01-01T00:00:00.000Z`.

There is no separate hardware or live-store demo. The Odoo command above is the only optional integration, and its last observed result was inconclusive. See `docs/evidence/odoo-baseline-s001.json`.

## Contributing

See `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md`. Security reports: `SECURITY.md`.

## Project files

- `CHANGELOG.md` — version notes.
- `CONTRIBUTING.md` — how to test a change.
- `SECURITY.md` — how to report a vulnerability.
- `docs/validation.md` — acceptance evidence and the two-second demo budget.
- `docs/data-contract.md` — shapes, units, and error categories.

## License

MIT. See `LICENSE`. Third-party images used only by the optional smoke are cited in `fixtures/manifest.json` and are not vendored in this repository.
