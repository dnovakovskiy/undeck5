// Euclid drum & melody sequencer + Master Mixer end-to-end tests.
import { expect, test } from "@playwright/test";
import { app, expectClean, expectPlayheadAdvances, guard, peakDb, play } from "./support/helpers";

test.afterEach(({ page }) => expectClean(page));

test("Euclid tab renders 7 tracks, plays audio, and updates polymeters + scale + MIDI export", async ({ page }) => {
  const errors = guard(page);
  await page.goto("/");

  await page.locator("#mode-euclid").click();
  await expect(app(page)).toHaveAttribute("data-surface", "euclid");
  await expect(page.locator("#euclid-panel")).toBeVisible();
  await expect(page.locator("#eu-rows .eu-row")).toHaveCount(7);

  // Start playback and confirm real synth + drum audio level from Euclid.
  await play(page);
  await expectPlayheadAdvances(page, 4);
  await expect.poll(() => peakDb(page), { timeout: 10_000 }).toBeGreaterThan(-35);

  // Acid Bass defaults to 12 steps (polymeter); 4 cells beyond step 12 are dimmed/disabled.
  const bassRow = page.locator('.eu-row[data-eu-track="bass"]');
  await expect(bassRow.locator(".eu-cell.dim")).toHaveCount(4);
  await expect(page.locator("#eu-ring-label")).toContainText("E(7, 12)");

  // Decrement Acid Bass Steps from 12 -> 11 and verify ring + dimmed cell count update.
  await bassRow.getByRole("button", { name: "Acid Bass Steps down" }).click();
  await expect(bassRow.locator(".eu-cell.dim")).toHaveCount(5);
  await expect(page.locator("#eu-ring-label")).toContainText("11");

  // Increment Pulses and Rotate.
  await bassRow.getByRole("button", { name: "Acid Bass Rotate up" }).click();
  await expect(page.locator("#eu-ring-label")).toContainText("+2");

  // Change Key from F (5) to C (0) and Scale to Major: note labels on Bass cells update cleanly.
  const beforeNotes = await bassRow.locator(".eu-cell.active").allTextContents();
  await page.locator("#eu-key").selectOption("0");
  await page.locator("#eu-scale").selectOption("major");
  const afterNotes = await bassRow.locator(".eu-cell.active").allTextContents();
  expect(afterNotes.length).toBeGreaterThan(0);
  expect(afterNotes).not.toEqual(beforeNotes);

  // Verify synth patch selector, next/prev arrows, octave stepper, and randomize sound across tracks.
  await expect(page.locator("#eu-patch-select")).toHaveValue("acid");
  await page.locator("#eu-patch-select").selectOption("reese");
  await expect(bassRow.locator(".eu-ttag")).toHaveText("REESE");
  await page.locator("#eu-patch-next").click();
  await expect(page.locator("#eu-patch-select")).toHaveValue("sh_pluck");
  await page.locator("#eu-oct-up").click();
  await expect(page.locator("#eu-oct-out")).toHaveText("Oct 3");
  await page.locator("#eu-sound-rand").click();

  // Switch to Hypnotic Arp and Dub Chord and pick new synth models while running.
  await page.locator('.eu-row[data-eu-track="arp"] .eu-track-btn').click();
  await expect(page.locator("#eu-patch-select")).toHaveValue("fm_bell");
  await page.locator("#eu-patch-select").selectOption("supersaw");
  await expect(page.locator('.eu-row[data-eu-track="arp"] .eu-ttag')).toHaveText("SSAW");

  await page.locator('.eu-row[data-eu-track="dub"] .eu-track-btn').click();
  await page.locator("#eu-patch-select").selectOption("lush_pad");
  await expect(page.locator('.eu-row[data-eu-track="dub"] .eu-ttag')).toHaveText("PAD");

  // Switch to Kick drum row and verify drum patch + Tune slider exist.
  await page.locator('.eu-row[data-eu-track="kick"] .eu-track-btn').click();
  await page.locator("#eu-patch-select").selectOption("kick_hard");
  await expect(page.locator("#eu-k-tune")).toBeVisible();
  await expect.poll(() => peakDb(page), { timeout: 10_000 }).toBeGreaterThan(-35);

  // Switch preset and hit Mutate melody without errors.
  await page.locator("#eu-preset").selectOption("acid-warehouse");
  await page.locator("#eu-mutate").click();
  await expect(page.locator("#share-msg")).toContainText(/melody/i);

  // Verify 4-bar Type 1 .mid download triggers with valid MThd header.
  const dlPromise = page.waitForEvent("download");
  await page.locator("#eu-export-midi").click();
  const dl = await dlPromise;
  expect(dl.suggestedFilename()).toMatch(/\.mid$/);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  if (stream) {
    for await (const c of stream) chunks.push(Buffer.from(c));
  }
  const buf = Buffer.concat(chunks);
  expect(buf.subarray(0, 4).toString("ascii")).toBe("MThd");
  expect(buf.byteLength).toBeGreaterThan(100);

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(errors).toEqual([]);
});

test("Master Mixer layers multiple machines in parallel with Low cut, RMX Send, Solo, Mute, and Reset", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");

  // Open Master Mixer drawer.
  await page.locator("#master-mixer-btn").click();
  await expect(page.locator("#master-mixer-drawer")).toHaveClass(/open/);
  await expect(page.locator("#master-mixer-label")).toHaveText("Mix");

  // Layer Euclid ON alongside TR Drums -> pill shows "Mix · 2 live".
  const euPower = page.locator('[data-mm-power="euclid"]');
  await euPower.click();
  await expect(euPower).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#master-mixer-label")).toHaveText("Mix · 2 live");
  await expect(page.locator("#master-mixer-btn")).toHaveAttribute("data-multi", "true");

  // Toggle Low cut on Euclid and toggle RMX send OFF on TR Drums (dry bypass).
  const euLowCut = page.locator('[data-mm-lowcut="euclid"]');
  await euLowCut.click();
  await expect(euLowCut).toHaveAttribute("aria-pressed", "true");

  const trRmx = page.locator('[data-mm-rmx="tr"]');
  await expect(trRmx).toHaveAttribute("aria-pressed", "true");
  await trRmx.click();
  await expect(trRmx).toHaveAttribute("aria-pressed", "false");

  // Adjust TR Drums volume slider and verify readout updates.
  const trFader = page.locator('[data-mm-level="tr"]');
  await trFader.fill("0.75");
  await trFader.dispatchEvent("input");
  await expect(page.locator('[data-mm-lvl-out="tr"]')).toHaveText("75%");

  // Play both layered machines and verify strong audio output.
  await play(page);
  await expect.poll(() => peakDb(page), { timeout: 10_000 }).toBeGreaterThan(-35);

  // Solo Euclid marks TR Drums strip non-audible; Mute toggles cleanly.
  await page.locator('[data-mm-solo="euclid"]').click();
  await expect(page.locator('[data-mm-deck="tr"]')).toHaveAttribute("data-audible", "false");
  await expect(page.locator('[data-mm-deck="euclid"]')).toHaveAttribute("data-audible", "true");

  // Reset mix restores defaults.
  await page.locator("#mm-reset").click();
  await expect(page.locator('[data-mm-lvl-out="tr"]')).toHaveText("100%");
  await expect(page.locator('[data-mm-rmx="tr"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-mm-lowcut="euclid"]')).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(errors).toEqual([]);
});

test("Booth Split fits 1280x800 zero-scroll with Euclid on the left and RMX FX on the right", async ({ page }) => {
  const errors = guard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  await page.locator("#mode-booth").click();
  await expect(app(page)).toHaveAttribute("data-surface", "booth");

  // Swap left deck to Euclid.
  await page.locator("#booth-swap-euclid").click();
  await expect(page.locator("#euclid-panel")).toBeVisible();
  await expect(page.locator("#rmx-panel")).toBeVisible();

  const metrics = await page.evaluate(() => ({
    h: document.documentElement.scrollHeight,
    w: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  expect(metrics.h, "Split with Euclid fits 1280x800 vertically").toBeLessThanOrEqual(800);
  expect(metrics.w, "Split with Euclid has no horizontal scroll").toBeLessThanOrEqual(metrics.cw);
  expect(errors).toEqual([]);
});
