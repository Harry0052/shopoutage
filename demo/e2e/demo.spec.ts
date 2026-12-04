import { expect, test } from "@playwright/test";

test("loads cleanly, self-contained, with a build stamp and provenance", async ({ page, baseURL }) => {
  const errors: string[] = [];
  const foreign: string[] = [];
  const origin = new URL(baseURL ?? "").origin;
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("requestfailed", (request) => errors.push(`request failed: ${request.url()}`));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== origin) foreign.push(request.url());
  });

  await page.goto("./");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator("footer")).toContainText(/commit [0-9a-f]{7}/);
  await expect(page.locator("footer")).toContainText("License");

  const version = await (await page.request.get("./version.json")).json();
  expect(version.commit).toMatch(/^[0-9a-f]{40}$/);

  await expect(page.locator("body")).not.toContainText("TODO");
  expect(errors, "console errors and failed requests").toEqual([]);
  expect(foreign, "requests to other origins").toEqual([]);
});

test("core feature works on the real data", async ({ page }) => {
  await page.goto("./");
  // Real invoice 536365 (2010-12-01 08:26, 7 lines, total 278.24 at dataset prices).
  await expect(page.locator("#invoice")).toHaveValue("536365");
  await expect(page.locator("#st-state .value")).toHaveText("pass");
  await expect(page.locator("#st-found .value")).toHaveText("0");
  await expect(page.locator("#st-orders .value")).toHaveText("7 / 7");
  await expect(page.locator("#st-total .value")).toHaveText("278.24");
  await expect(page.locator("#ledger tbody tr")).toHaveCount(7);
  await expect(page.locator('tr[data-intent="i536365-1"]')).toContainText("85123A");

  // Seeded duplicate on line 2: pinned to its intent id and SKU.
  await page.locator(".seg label", { hasText: "Duplicate replay" }).click();
  await page.locator("#target").selectOption("1");
  await expect(page.locator("#st-state .value")).toHaveText("fail");
  await expect(page.locator("#st-found .value")).toHaveText("2");
  await expect(page.locator('tr[data-intent="i536365-2"]')).toContainText("duplicated ×2");
  await expect(page.locator('tr[data-intent="i536365-2"]')).toContainText("71053");
  await expect(page.locator('tr[data-intent="i536365-1"]')).toContainText("reconciled");

  // Seeded missing stock effect on line 3 (84406B, quantity 16).
  await page.locator(".seg label", { hasText: "Missing stock effect" }).click();
  await page.locator("#target").selectOption("2");
  await expect(page.locator("#st-found .value")).toHaveText("1");
  await expect(page.locator('tr[data-intent="i536365-3"]')).toContainText("stock not decremented (16)");

  await page.locator(".seg label", { hasText: "Never converges" }).click();
  await expect(page.locator("#st-state .value")).toHaveText("inconclusive");

  // Evidence report: save it, then reopen it without any store.
  await page.locator(".seg label", { hasText: "Duplicate replay" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Download evidence report/ }).click()
  ]);
  const path = await download.path();
  await page.locator("#reopen").setInputFiles(path);
  await expect(page.locator("#reopened")).toContainText("state fail");

  // Every real invoice in the window drills exactly as seeded.
  await page.goto("./");
  await page.locator("#runall").click();
  const rows = page.locator("#scoreboard tbody tr");
  await expect(rows).toHaveCount(5);
  for (let i = 0; i < 5; i++) await expect(rows.nth(i).locator("td").nth(1)).toHaveText("851");
  for (let i = 0; i < 5; i++) await expect(rows.nth(i).locator("td.exact")).toHaveText("851");
});

test("usable at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await expect(page.locator("#ledger")).toBeVisible(); // measure with the real data rendered
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(1);
});

test("still renders when the browser blocks storage", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Access is denied for this document.", "SecurityError");
      }
    });
  });
  await page.goto("./");
  await expect(page.locator("h1")).toBeVisible();
  await page.getByRole("button", { name: /theme/i }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", /^(light|dark)$/);
});
