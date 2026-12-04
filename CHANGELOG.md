# Changelog

## 0.2.0 - 2026-12-04

- Browser demo on GitHub Pages running the real drill engine on real Online Retail II invoices (CC BY 4.0), deployed from `main` and verified by Playwright against the live URL.
- Real-data pipeline: `scripts/fetch_data.mjs` (SHA-256 verified), `scripts/build-real-data.mjs`, `scripts/validate-real.mjs`; results in `docs/validation.md`.
- Optional `injectionTarget` to confine a seeded fault to one intent; in-memory `runReferenceDrill` shared by CLI, tests and browser.
- Outbox with backpressure and dead-letter list, idempotent receiver, telemetry (run IDs, JSON logs, Prometheus counters), versioned SQLite migrations with a normalized schema and indexes.
- Dockerfile (multi-stage, non-root, digest-pinned base) and `compose.yml`; ESLint, Prettier, coverage, pre-commit, Dependabot, issue and PR templates, code of conduct, third-party notices, foundation and data-source docs.
- Build log moved to `docs/history/`.

## 0.1.0

- Reference drill for a seeded checkout: healthy sale, duplicate replay, missing stock, restart after acknowledge, and a reconnect that does not converge.
- Reports in JSON, plain text, and HTML. Orders are also exported as JSONL.
- Scenarios that point outside the synthetic fixture are rejected before any write.
- Optional Odoo 18 Community smoke. It records the exported orders and stock and does not invent a duplicate. It is not part of the default test run.
