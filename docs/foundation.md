# Foundation research

Searched 2026-12-04. Star counts, last-push dates and licenses come from `gh api search/repositories` run that day. "Fit" is the judgement of this project.

| Candidate | Stars | Last push | License (GitHub) | Decision |
|---|---|---|---|---|
| [Shopify/toxiproxy](https://github.com/Shopify/toxiproxy) | 12,570 | 2026-11-24 | MIT | Used for the optional Odoo smoke (connectivity loss between client and POS), pinned to 2.13.0. Not needed by the reference drill or the browser demo. |
| [odoo/odoo](https://github.com/odoo/odoo) | 56,307 | 2026-12-04 | NOASSERTION in GitHub metadata; recorded as LGPL-3.0 in `fixtures/manifest.json` (not re-verified here) | Used only as an optional separate container (pinned image in `deploy/fixture/compose.yml`). Never vendored or linked. Coverage is published separately from the reference adapter. |
| [vitest-dev/vitest](https://github.com/vitest-dev/vitest) | 17,634 | 2026-12-02 | MIT | Test runner and v8 coverage (`@vitest/coverage-v8`). |
| [microsoft/playwright](https://github.com/microsoft/playwright) | 101,710 | 2026-12-04 | Apache-2.0 | Browser end-to-end tests of the demo, local and against the live site; also the Odoo smoke driver. |
| [WiseLibs/better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | 7,562 | 2026-11-14 | MIT | Rejected. A native addon adds a build step for no gain: Node 22's built-in `node:sqlite` is enough for drill state. The cost is the experimental warning, which the store suppresses. |
| Docker Compose | not searched | | | Used for local dev (`compose.yml`) and the optional Odoo fixture. |

## Data foundation

The real order stream is the UCI Online Retail II dataset (CC BY 4.0). Alternatives considered: Open Food Facts (ODbL) has product catalogs but no orders or timing, and its dump host is not reachable from the build environment; UCI Online Retail (the 2010-2011 original) is a subset of the same retailer's data with a smaller window. See `data-sources.md`.

## Build rather than adopt

No open-source library does "intent log versus order and stock effects after convergence", so the reconciliation engine, scenario contract and evidence report are project code. Everything around it (test runner, browser tests, fault proxy, POS under test) is adopted.
