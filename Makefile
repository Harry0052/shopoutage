.PHONY: install lint test build fetch-data demo-build demo e2e screenshot notices validate-real
install:
	npm ci && npm --prefix demo ci
lint:
	npm run lint
test:
	npm run test:coverage
build:
	npm run build
fetch-data:
	node scripts/fetch_data.mjs
# Builds the engine, derives the real-data JSON, builds the static site into demo/dist.
demo-build: fetch-data build
	node scripts/build-real-data.mjs
	npm --prefix demo run build
# One command from a clean clone: make install demo  (serves on DEMO_PORT, default 4173)
demo: demo-build
	npm --prefix demo run preview
e2e: demo-build
	npm --prefix demo run e2e -- --trace off
screenshot: demo-build
	npm --prefix demo run screenshot
validate-real: fetch-data build
	node scripts/validate-real.mjs
notices:
	node scripts/gen-notices.mjs
