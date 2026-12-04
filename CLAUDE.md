# ShopOutage

TypeScript drill and reconciliation engine for checkout outages. Node >= 22.13. Engine in `src/`, browser demo in `demo/`.

## Commands

- install: `npm ci && npm --prefix demo ci`
- lint: `npm run lint` (eslint + prettier check); format: `npm run format`
- test: `npm test` (typecheck + vitest); with coverage: `npm run test:coverage`
- build engine: `npm run build` (output `dist/`)
- fetch data: `npm run fetch-data` (verifies SHA-256, writes `data/raw/`, git-ignored)
- derive demo data: `npm run build-data`
- real-data validation: `npm run build && npm run validate-real`
- demo build: `make demo-build` (fetch, build, derive data, `demo/dist`)
- demo serve: `export DEMO_PORT=4173; make demo`
- e2e: `export DEMO_PORT=4173; make e2e` (always `--trace off`; Playwright pinned to 1.63.0)
- screenshot: `make screenshot` (writes `docs/assets/demo.png`)
- notices: `npm run notices` regenerates `THIRD_PARTY_NOTICES.md`
- CLI: `node dist/cli.js validate|run <fixture.json> [--out dir]`

## Conventions

- Engine code in `src/core`, `src/contracts`, `src/run/drill.ts`, `src/report` must stay free of Node-only imports; the browser bundles it.
- Real data only: demo and fixtures derive from Online Retail II. No placeholder numbers. Fixture files record a source and SHA-256. Inline test vectors are fine for edge cases but are not data.
- Simulated outputs (injected faults, simulated tender XTS) are labelled as such in the UI and docs.
- Boundary: scenarios may only use `fixture://` endpoints and `fixture:` datastores. Never add arbitrary URLs, credentials or real transactions.
- Determinism: no wall clock or random source in the reference adapter or reports.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `ci:`, `build:`). Never force-push. No secrets; `.env.example` holds placeholders only.
- Pin GitHub Actions to full commit SHAs with a `# vX.Y.Z` comment.
