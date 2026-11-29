// Pocket: the phone layout (Pattern Player + Drums, big touch targets).
import { expect, test } from "@playwright/test";
import { guard, play, step } from "./support/helpers";

test("desktop stays on the full layout", async ({ page }) => {
  guard(page);
  await page.goto("/");
  await expect(page.locator("#app")).toHaveAttribute("data-pocket", "false");
  await expect(page.locator(".pocket-tabs")).toBeHidden();
  await expect(page.locator("#pocket-return")).toBeHidden();
});

test("phones open Pocket: one screen, Patterns first, Drums paged, Full version toggle", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = guard(page);
  await page.goto("/");
  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-pocket", "true");
  await expect(app).toHaveAttribute("data-surface", "traktor");
  await expect(page.locator("#first-run-hint")).toBeHidden();

  const fit = () =>
    page.evaluate(() => ({
      h: document.documentElement.scrollHeight,
      w: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
  let m = await fit();
  expect(m.h, "Patterns tab fits one 390x844 screen").toBeLessThanOrEqual(844);
  expect(m.w).toBeLessThanOrEqual(m.cw);

  // Patterns: tap a pattern, the 4 buildups and Drop are big and visible.
  await page.locator('[data-trk-pattern="9"]').tap();
  await expect(page.locator('[data-trk-pattern="9"]')).toHaveAttribute("aria-pressed", "true");
  for (const id of ["echo_hpf", "noise_filter", "spiral_roll", "sub_reverb"]) {
    await expect(page.locator(`[data-trk-buildup="${id}"]`)).toBeVisible();
  }
  await expect(page.locator("#trk-drop-btn")).toBeVisible();
  await expect(page.locator("#trk-kick-cut")).toBeVisible();
  await expect(page.locator(".trk-seq-footer")).toBeHidden();
  await expect(page.locator("#mode-djs")).toBeHidden();
  await play(page);

  // Drums: 8 steps per page.
  await page.locator("#pocket-tab-drums").tap();
  await expect(app).toHaveAttribute("data-surface", "sequencer");
  await expect(step(page, "kick", 1)).toBeVisible();
  await expect(step(page, "kick", 9)).toBeHidden();
  m = await fit();
  expect(m.h, "Drums tab fits one 390x844 screen").toBeLessThanOrEqual(844);
  await page.locator("#pocket-page-2").tap();
  await expect(step(page, "kick", 9)).toBeVisible();
  await expect(step(page, "kick", 1)).toBeHidden();
  const before = await step(page, "snare", 10).getAttribute("data-state");
  await step(page, "snare", 10).tap();
  await expect(step(page, "snare", 10)).not.toHaveAttribute("data-state", before ?? "off");

  // Full version, remembered across reloads; the Pocket button brings it back.
  await page.locator("#pocket-full").tap();
  await expect(app).toHaveAttribute("data-pocket", "false");
  await expect(page.locator("#mode-djs")).toBeVisible();
  await page.reload();
  await expect(app).toHaveAttribute("data-pocket", "false");
  await page.locator("#pocket-return").tap();
  await expect(app).toHaveAttribute("data-pocket", "true");
  expect(errors).toEqual([]);
  await context.close();
});
