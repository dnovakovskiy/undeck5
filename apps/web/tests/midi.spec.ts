import { expect, test } from "@playwright/test";
import { chooseSource, engineTempo, expectClean, expectPlayheadAdvances, guard, peakDb, play } from "./support/helpers";

test.afterEach(({ page }) => expectClean(page));

// A fake Web MIDI input that sends Start, then Timing Clock at 125 BPM
// (24 ppqn = one pulse every 20 ms). Each message carries its ideal
// timestamp on the performance clock, like a real MIDIMessageEvent.
test("MIDI clock at 125 BPM: engine follows and locks", async ({ page }) => {
  const errors = guard(page);
  await page.addInitScript(() => {
    const BPM = 125;
    const period = 60_000 / BPM / 24;
    type Handler = ((e: { data: Uint8Array; timeStamp: number }) => void) | null;
    const input: { id: string; name: string; manufacturer: string; state: string; type: string; onmidimessage: Handler } = {
      id: "fake-clock",
      name: "Fake Clock",
      manufacturer: "Test",
      state: "connected",
      type: "input",
      onmidimessage: null,
    };
    let t0: number | null = null;
    let k = 0;
    setInterval(() => {
      const send = input.onmidimessage;
      if (!send) return;
      const now = performance.now();
      if (t0 === null) {
        t0 = now;
        (window as unknown as { __midiStart: number }).__midiStart = t0;
        send({ data: new Uint8Array([0xfa]), timeStamp: now });
      }
      while (t0 + k * period <= now) {
        send({ data: new Uint8Array([0xf8]), timeStamp: t0 + k * period });
        k++;
      }
    }, 5);
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async () => ({
        inputs: new Map([[input.id, input]]),
        outputs: new Map(),
        sysexEnabled: false,
        onstatechange: null,
      }),
    });
  });
  await page.goto("/");
  await play(page);
  await chooseSource(page, "MIDI");
  await expect(page.locator("#midi-input")).toHaveValue("fake-clock");
  await expect(page.locator("#source-status")).toContainText("Fake Clock");
  // The pulse counter ticks outside the polite live region.
  await expect(page.locator("#source-detail")).toContainText(/\d+ clocks/);
  await expect(page.locator("#source-status")).not.toContainText("clocks");
  await expect
    .poll(async () => Math.abs((await engineTempo(page)) - 125), { timeout: 20_000 })
    .toBeLessThan(0.5);
  await expect(page.locator("#clock")).toHaveAttribute("data-lock", "locked");
  await expect(page.locator("#clock-lock")).toHaveText("locked");
  // While following, the tempo field shows the source and is read-only.
  await expect(page.locator("#bpm")).toBeDisabled();
  await expect.poll(async () => Number(await page.locator("#bpm").inputValue())).toBeCloseTo(125, 0);
  // In phase: Start, then the first Clock is the first pulse of beat 0, so
  // the source's beat at time t is (t - start) / beat length. The engine's
  // beat as heard (data-beat at data-beat-at, extrapolated) must match it.
  await expect
    .poll(
      async () => {
        const d = await page.evaluate(() => {
          const el = document.getElementById("clock")!;
          const now = performance.now();
          const beatMs = 60_000 / 125;
          const ours = Number(el.dataset.beat) + (now - Number(el.dataset.beatAt)) / beatMs;
          const theirs = (now - (window as unknown as { __midiStart: number }).__midiStart) / beatMs;
          return ours - theirs;
        });
        let m = d % 4;
        if (m > 2) m -= 4;
        if (m < -2) m += 4;
        return Math.abs(m);
      },
      { timeout: 20_000 },
    )
    .toBeLessThan(0.1);
  await expectPlayheadAdvances(page, 4);
  // Back to internal: the followed tempo is kept.
  await chooseSource(page, "Internal");
  await expect(page.locator("#clock")).toHaveAttribute("data-lock", "internal");
  await expect(page.locator("#bpm")).toBeEnabled();
  expect(Math.abs(Number(await page.locator("#bpm").inputValue()) - 125)).toBeLessThan(0.5);
  expect(errors).toEqual([]);
});

test("M-Audio Oxygen Pro Mini: dual-port auto-detect, RGB pads, knobs, faders, mod wheel, scale-locked keys, transport, and MIDI Learn persistence", async ({
  page,
}) => {
  const errors = guard(page);
  await page.addInitScript(() => {
    type MidiFn = (e: { data: Uint8Array; timeStamp: number }) => void;
    const makePort = (id: string, name: string, manufacturer: string) => {
      const listeners = new Set<MidiFn>();
      return {
        id,
        name,
        manufacturer,
        state: "connected",
        type: "input",
        onmidimessage: null as MidiFn | null,
        addEventListener(type: string, fn: MidiFn) {
          if (type === "midimessage") listeners.add(fn);
        },
        removeEventListener(type: string, fn: MidiFn) {
          if (type === "midimessage") listeners.delete(fn);
        },
        emit(bytes: number[]) {
          const ev = { data: Uint8Array.from(bytes), timeStamp: performance.now() };
          for (const fn of listeners) fn(ev);
          this.onmidimessage?.(ev);
        },
      };
    };
    const usbPort = makePort("oxy-usb", "Oxygen Pro Mini USB MIDI", "M-Audio");
    const mackiePort = makePort("oxy-mackie", "Oxygen Pro Mini Mackie/HUI", "M-Audio");
    const ledLog: number[][] = [];
    const outPort = {
      id: "oxy-out",
      name: "Oxygen Pro Mini USB MIDI",
      manufacturer: "M-Audio",
      state: "connected",
      type: "output",
      send(bytes: number[] | Uint8Array) {
        ledLog.push(Array.from(bytes));
      },
    };
    (window as unknown as { __oxySend: (port: "usb" | "mackie", bytes: number[]) => void; __oxyLeds: number[][] }).__oxySend = (
      port,
      bytes,
    ) => {
      (port === "mackie" ? mackiePort : usbPort).emit(bytes);
    };
    (window as unknown as { __oxyLeds: number[][] }).__oxyLeds = ledLog;
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async () => ({
        inputs: new Map([
          [usbPort.id, usbPort],
          [mackiePort.id, mackiePort],
        ]),
        outputs: new Map([[outPort.id, outPort]]),
        sysexEnabled: false,
        addEventListener() {},
        onstatechange: null,
      }),
    });
  });

  await page.goto("/");
  await page.locator("#mode-euclid").click();
  await page.locator("#eu-preset").selectOption("amsterdam-house");

  // Open MIDI Controller drawer via button -> auto-detects Oxygen Pro Mini
  await page.locator("#midi-ctrl-btn").click();
  await expect(page.locator("#midi-controller-drawer")).toHaveClass(/open/);
  await expect(page.locator("#midi-ctrl-label")).toHaveText("MIDI · Oxygen");
  await expect(page.locator("#midi-ctrl-btn")).toHaveAttribute("data-connected", "true");
  await expect(page.locator("#mc-status-pill")).toContainText(/M-Audio Oxygen Pro Mini/i);

  const send = (port: "usb" | "mackie", bytes: number[]) =>
    page.evaluate(([p, b]) => (window as unknown as { __oxySend: (p: string, b: number[]) => void }).__oxySend(p, b), [
      port,
      bytes,
    ] as const);

  // 1. Mackie Transport Play starts playback
  await send("mackie", [0x90, 94, 127]);
  await expect(page.locator("#play")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => peakDb(page), { timeout: 10_000 }).toBeGreaterThan(-35);

  // 2. Bank A RGB Pads on Ch 10 (0x99): Pad 5 (Note 40) drops Kick, Pad 8 (Note 43) brings Full Drop, Pad 7 (Note 42) swaps bass
  await send("usb", [0x99, 40, 112]);
  await expect(page.locator('.eu-row[data-eu-track="kick"]')).toHaveClass(/muted/);
  await expect(page.locator("#mc-monitor-text")).toContainText(/Kick dropped/i);

  await send("usb", [0x99, 43, 120]);
  await expect(page.locator('.eu-row[data-eu-track="kick"]')).not.toHaveClass(/muted/);

  await send("usb", [0x99, 42, 108]);
  await expect(page.locator('.eu-row[data-eu-track="bass"] .eu-row-patch')).toHaveValue("sub_rumble");

  // 3. Faders 1 & 2 (CC 12, CC 13) drive Master Sidechain Pump & Club Glue; Mod Wheel (CC 1) drives RMX Scene FX
  await send("usb", [0xb0, 12, 102]);
  await expect(page.locator("#mm-pump-out")).toHaveText("80%");
  await send("usb", [0xb0, 13, 89]);
  await expect(page.locator("#mm-glue-out")).toHaveText("70%");
  await send("usb", [0xb0, 1, 96]);
  await expect(page.locator("#mc-monitor-text")).toContainText(/RMX Scene Riser 76%/i);

  // 4. 32 Mini-Keys on Ch 1 (C#4 = 61) snap to D Dorian (D or C) with Scale-Lock ON
  await send("usb", [0x90, 61, 104]);
  await expect(page.locator("#mc-monitor-text")).toContainText(/Acid Bass/i);

  // 5. 1-Click MIDI Learn on Knob 1 -> bind custom CC 28 and verify persistence across reload
  await page.locator('[data-mc-learn-knob="0"]').click();
  await expect(page.locator("#mc-monitor-text")).toHaveAttribute("data-learning", "true");
  await send("usb", [0xb0, 28, 84]);
  await expect(page.locator("#mc-monitor-text")).toHaveAttribute("data-learning", "false");
  await expect(page.locator("#mc-knobs")).toContainText("CC 28");

  // 6. Switch to Pattern Player -> pad labels update contextually to Buildups & DROP
  await page.locator("#mode-traktor").click();
  await expect(page.locator("#mc-pads")).toContainText("Echo Riser");
  await expect(page.locator("#mc-pads")).toContainText("DROP!");

  // 7. Mackie Stop halts playback
  await send("mackie", [0x90, 93, 127]);
  await expect(page.locator("#play")).toHaveAttribute("aria-pressed", "false");

  // 8. Euclid Scenes A/B/C/D pad role + 32 Mini-Keys Live Transpose mode + MIDI Out RGB LED feedback
  await page.locator("#mode-euclid").click();
  await page.locator("#mc-pad-role").selectOption("euclid_scenes");
  await expect(page.locator("#mc-pads")).toContainText("Slot C · Break");
  await send("usb", [0x99, 38, 115]); // Pad 3 -> Slot C (Breakdown, Kick muted)
  await expect(page.locator('[data-eu-slot="c"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('.eu-row[data-eu-track="kick"]')).toHaveClass(/muted/);

  await page.locator("#mc-keys-mode").selectOption("transpose");
  await send("usb", [0x90, 64, 100]); // E3 = +4 semitones above C3 (60)
  await expect(page.locator("#eu-transpose-out")).toHaveText("+4 st");

  const ledCount = await page.evaluate(() => (window as unknown as { __oxyLeds: number[][] }).__oxyLeds.length);
  expect(ledCount, "MIDI Out RGB pad LED packets sent to Oxygen Pro Mini").toBeGreaterThan(0);

  // Reload and confirm learned CC 28 persisted in localStorage
  await page.reload();
  await page.locator("#midi-ctrl-btn").click();
  await expect(page.locator("#mc-knobs")).toContainText("CC 28");

  expect(errors).toEqual([]);
});
