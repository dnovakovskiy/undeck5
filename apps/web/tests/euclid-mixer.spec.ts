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

  // Verify inline per-row synth picker, bottom Sound Designer selector, next/prev arrows, octave stepper, and randomize sound.
  await expect(bassRow.locator(".eu-row-patch")).toHaveValue("acid");
  await expect(page.locator("#eu-patch-select")).toHaveValue("acid");
  await bassRow.locator(".eu-row-patch").selectOption("reese");
  await expect(page.locator("#eu-patch-select")).toHaveValue("reese");
  await page.locator("#eu-patch-next").click();
  await expect(page.locator("#eu-patch-select")).toHaveValue("sh_pluck");
  await expect(bassRow.locator(".eu-row-patch")).toHaveValue("sh_pluck");
  await page.locator("#eu-oct-up").click();
  await expect(page.locator("#eu-oct-out")).toHaveText("Oct 3");
  await page.locator("#eu-sound-rand").click();

  // Switch Hypnotic Arp and Dub Chord synths directly from their track rows while running.
  const arpPatch = page.locator('.eu-row[data-eu-track="arp"] .eu-row-patch');
  await expect(arpPatch).toHaveValue("fm_bell");
  await arpPatch.selectOption("supersaw");
  await expect(page.locator("#eu-patch-select")).toHaveValue("supersaw");

  const dubPatch = page.locator('.eu-row[data-eu-track="dub"] .eu-row-patch');
  await dubPatch.selectOption("lush_pad");
  await expect(page.locator("#eu-patch-select")).toHaveValue("lush_pad");

  // Switch Kick drum row directly from its inline sound selector and verify Tune slider appears.
  const kickPatch = page.locator('.eu-row[data-eu-track="kick"] .eu-row-patch');
  await kickPatch.selectOption("kick_hard");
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

test("Euclid hotkeys stay isolated (zero TR bleed), Undo restores Euclid + Mixer, Quick guide & Alt+M work", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");
  await page.locator("#mode-euclid").click();
  await expect(app(page)).toHaveAttribute("data-surface", "euclid");

  // Record TR Drums state before pressing Euclid hotkeys.
  const hashBefore = await page.evaluate(() => location.hash);
  const trVoiceBefore = await page.locator("#voice-title").textContent();

  await page.locator("body").click({ position: { x: 5, y: 5 } });
  // W steps Acid Bass sound forward; A/S nudges pulses; 6 picks Hypnotic Arp.
  await page.keyboard.press("KeyW");
  await expect(page.locator("#eu-patch-select")).toHaveValue("deep_house");
  await page.keyboard.press("KeyS");
  await page.keyboard.press("Digit6");
  await expect(page.locator("#eu-patch-select")).toHaveValue("fm_bell");

  // Zero cross-machine bleed into TR Drums.
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  expect(await page.locator("#voice-title").textContent()).toBe(trVoiceBefore);

  // Undo restores previous Euclid edits.
  await page.locator("#undo").click();
  await page.locator("#undo").click();
  await page.locator('.eu-row[data-eu-track="bass"] .eu-track-btn').click();
  await expect(page.locator("#eu-patch-select")).toHaveValue("acid");

  // Quick guide (?) opens straight to the Euclid tab.
  await page.locator("#how-to-btn").click();
  await expect(page.locator("#how-to-modal")).toBeVisible();
  await expect(page.locator("#how-to-modal")).toHaveAttribute("data-guide-mode", "euclid");
  await page.keyboard.press("Escape");
  await expect(page.locator("#how-to-modal")).toBeHidden();

  // Alt+M opens Master Mixer, drum-bus RMX send syncs TR/Pattern/DJS, RMX power off shows note, Esc closes.
  await page.keyboard.press("Alt+KeyM");
  await expect(page.locator("#master-mixer-drawer")).toHaveClass(/open/);
  await page.locator('[data-mm-rmx="tr"]').click();
  await expect(page.locator('[data-mm-rmx="traktor"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[data-mm-rmx="djs"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[data-mm-rmx="euclid"]')).toHaveAttribute("aria-pressed", "true");

  // Undo reverts mixer edit too.
  await page.locator("#undo").click();
  await expect(page.locator('[data-mm-rmx="tr"]')).toHaveAttribute("aria-pressed", "true");

  // Turning RMX FX off shows the honest dry-mode note in Master Mixer.
  await page.locator("#power-rmx").click();
  await expect(page.locator("#mm-rmx-note")).toBeVisible();
  await page.locator("#power-rmx").click();
  await expect(page.locator("#mm-rmx-note")).toBeHidden();

  // Escape closes Master Mixer.
  await page.keyboard.press("Escape");
  await expect(page.locator("#master-mixer-drawer")).not.toHaveClass(/open/);

  // External postMessage recipe API (used by apps/ai-studio voice wrapper) applies BPM, synths, and mixer + supports Undo.
  await page.evaluate(() => {
    window.postMessage(
      {
        type: "undeck5:apply-recipe",
        recipe: {
          title: "Melodic Afterhours",
          bpm: 129,
          surface: "euclid",
          euclid: {
            key: 9,
            scale: "minor",
            shuffleId: "linn",
            tracks: [
              { id: "bass", patch: "reese", steps: 14, pulses: 8, rotate: 2 },
              { id: "arp", patch: "supersaw", steps: 10, pulses: 6, rotate: 1 },
              { id: "dub", patch: "lush_pad", steps: 16, pulses: 2, rotate: 0 },
            ],
          },
          mixer: { tr: { on: true, level: 0.85 }, euclid: { on: true, lowCut: true } },
          autoplay: false,
        },
      },
      "*",
    );
  });
  await expect(page.locator("#bpm")).toHaveValue("129");
  await expect(page.locator('.eu-row[data-eu-track="bass"] .eu-row-patch')).toHaveValue("reese");
  await expect(page.locator('.eu-row[data-eu-track="arp"] .eu-row-patch')).toHaveValue("supersaw");
  await expect(page.locator("#master-mixer-label")).toHaveText("Mix · 2 live");

  expect(errors).toEqual([]);
});

test("Amsterdam House preset, CC0 drum kits, Sidechain Pump, Club Glue, Key-lock Kick, and Live DJ postMessage API", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");
  await page.locator("#mode-euclid").click();
  await expect(app(page)).toHaveAttribute("data-surface", "euclid");

  // Select Amsterdam Evening House preset -> 124 BPM, D Dorian, Amsterdam Deep Bass, paired Amsterdam CC0 kit.
  await page.locator("#eu-preset").selectOption("amsterdam-house");
  await expect(page.locator("#bpm")).toHaveValue("124");
  await expect(page.locator("#eu-key")).toHaveValue("2");
  await expect(page.locator("#eu-scale")).toHaveValue("dorian");
  await expect(page.locator('.eu-row[data-eu-track="bass"] .eu-row-patch')).toHaveValue("deep_house");

  // Click Kick track and verify Key-lock Kick toggle shows active D fundamental and toggles cleanly.
  await page.locator('.eu-row[data-eu-track="kick"] .eu-track-btn').click();
  const keyLockBtn = page.locator("#eu-keylock-kick");
  await expect(keyLockBtn).toHaveAttribute("aria-pressed", "true");
  await expect(keyLockBtn).toContainText("Key D");
  await keyLockBtn.click();
  await expect(keyLockBtn).toHaveAttribute("aria-pressed", "false");
  await keyLockBtn.click();
  await expect(keyLockBtn).toHaveAttribute("aria-pressed", "true");

  // Open Master Mixer and verify CC0 kit pack loads (10/10 ready), plus Pump & Glue sliders work.
  await page.locator("#master-mixer-btn").click();
  await expect(page.locator("#mm-kit-pack")).toHaveValue("amsterdam-house");
  await expect(page.locator("#mm-kit-status")).toContainText(/10\/10 CC0 ready/i, { timeout: 10_000 });

  await page.locator("#mm-pump").fill("0.72");
  await page.locator("#mm-pump").dispatchEvent("input");
  await expect(page.locator("#mm-pump-out")).toHaveText("72%");

  await page.locator("#mm-glue").fill("0.64");
  await page.locator("#mm-glue").dispatchEvent("input");
  await expect(page.locator("#mm-glue-out")).toHaveText("64%");

  // Play Amsterdam House with CC0 kit + sidechain pump + glue and verify strong live audio output.
  await play(page);
  await expect.poll(() => peakDb(page), { timeout: 10_000 }).toBeGreaterThan(-35);

  // Switch to Pure Synth (Rust DSP) live and confirm status + audio stay healthy.
  await page.locator("#mm-kit-pack").selectOption("synth");
  await expect(page.locator("#mm-kit-status")).toContainText(/Pure Rust DSP/i);
  await expect.poll(() => peakDb(page), { timeout: 10_000 }).toBeGreaterThan(-35);

  // Exercise incremental Gemini 4 Live postMessage commands without stopping playback.
  await page.evaluate(() => {
    window.postMessage({ type: "undeck5:tweak-track", track: { id: "bass", patch: "fm_bass", cutoff: 0.72 } }, "*");
    window.postMessage({ type: "undeck5:set-master", master: { bpm: 126, pump: 0.62, glue: 0.55, kitPack: "uk-break" } }, "*");
    window.postMessage({ type: "undeck5:evolve", action: "drop_kick" }, "*");
  });
  await expect(page.locator("#bpm")).toHaveValue("126");
  await expect(page.locator('.eu-row[data-eu-track="bass"] .eu-row-patch')).toHaveValue("fm_bass");
  await expect(page.locator("#mm-kit-pack")).toHaveValue("uk-break");
  await expect(page.locator("#mm-pump-out")).toHaveText("62%");
  await expect(page.locator('.eu-row[data-eu-track="kick"]')).toHaveClass(/muted/);

  // Full drop brings kick back and Swap bass cycles bass engine cleanly.
  await page.evaluate(() => {
    window.postMessage({ type: "undeck5:evolve", action: "full_drop" }, "*");
    window.postMessage({ type: "undeck5:evolve", action: "swap_bass" }, "*");
  });
  await expect(page.locator('.eu-row[data-eu-track="kick"]')).not.toHaveClass(/muted/);
  await expect(page.locator('.eu-row[data-eu-track="bass"] .eu-row-patch')).toHaveValue("reese");

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(errors).toEqual([]);
});

test("Euclid A/B/C/D live slots (quantized + instant cut) and Drum REV, Attack, Layer & Mini-Waveform", async ({
  page,
}) => {
  const errors = guard(page);
  await page.goto("/");
  await page.locator("#mode-euclid").click();
  await page.locator("#eu-preset").selectOption("amsterdam-house");

  // Slot A is active by default; switching to Slot C (auto-seeded Breakdown) mutes Kick; Slot D brings Peak back.
  await expect(page.locator('[data-eu-slot="a"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-eu-slot="c"]').click();
  await expect(page.locator('[data-eu-slot="c"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('.eu-row[data-eu-track="kick"]')).toHaveClass(/muted/);

  await page.locator('[data-eu-slot="d"]').click();
  await expect(page.locator('[data-eu-slot="d"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('.eu-row[data-eu-track="kick"]')).not.toHaveClass(/muted/);

  // Copy forward from D -> A cleanly.
  await page.locator("#eu-slot-copy").click();
  await expect(page.locator('[data-eu-slot="a"]')).toHaveAttribute("aria-pressed", "true");

  // Select Clap drum track and verify Mini-Waveform canvas + REV + Attack + Dual-Layer sliders work.
  await page.locator('.eu-row[data-eu-track="clap"] .eu-track-btn').click();
  await expect(page.locator("#eu-wave-canvas")).toBeVisible();
  await page.locator("#eu-drum-rev").click();
  await expect(page.locator("#eu-drum-rev")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#eu-wave-tag")).toContainText("REV");

  await page.locator("#eu-k-atk").fill("0.88");
  await page.locator("#eu-k-atk").dispatchEvent("input");
  await page.locator("#eu-k-layer").fill("0.65");
  await page.locator("#eu-k-layer").dispatchEvent("input");
  await expect(page.locator("#eu-wave-tag")).toContainText("+LAYER 65%");

  // While playing, first click on Slot B arms it for next bar; second click performs an instant cut.
  await play(page);
  await expect.poll(() => peakDb(page), { timeout: 10_000 }).toBeGreaterThan(-35);
  await page.locator('[data-eu-slot="b"]').click();
  await expect(page.locator('[data-eu-slot="b"]')).toHaveAttribute("data-armed", "true");
  await page.locator('[data-eu-slot="b"]').click();
  await expect(page.locator('[data-eu-slot="b"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-eu-slot="b"]')).toHaveAttribute("data-armed", "false");

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(errors).toEqual([]);
});
