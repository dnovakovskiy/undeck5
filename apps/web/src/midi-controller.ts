// Web MIDI Performance Controller Engine for undeck5.
// Built out-of-the-box for M-Audio Oxygen Pro Mini (8 RGB Pads x 2 Banks,
// 4 Knobs, 4 Faders, 32 Mini-Keys, Mod Wheel, Pitch Bend, Transport) plus
// universal 1-click MIDI Learn & 8-step Quick Calibrate for any USB MIDI controller.
//
// Uses addEventListener("midimessage", ...) on all matching inputs so it runs
// cleanly alongside MidiClockInput without ever clobbering MIDI clock sync.

import { getScale, type ScaleId } from "./euclid";
import { loadString, saveString } from "./storage";

export type MidiControllerPresetId = "oxygen-pro-mini" | "oxygen-pro-daw" | "generic-gm" | "custom";
export type MidiPadRole = "dj_live" | "euclid_scenes" | "drums" | "mutes";
export type MidiKeysMode = "play" | "transpose" | "off";
export type MidiPadLedState = "off" | "dim" | "active" | "armed" | "accent" | "muted";

export type MidiLearnTarget =
  | { kind: "pad"; idx: number }
  | { kind: "knob"; idx: number }
  | { kind: "fader"; idx: number }
  | { kind: "transport"; cmd: "play" | "stop" };

export interface MidiControllerMapping {
  presetId: MidiControllerPresetId;
  padRole: MidiPadRole;
  keysEnabled: boolean;
  /** What the 32 mini-keys do: live play Euclid synth, live transpose the whole groove, or off. */
  keysMode?: MidiKeysMode;
  keysScaleLock: boolean;
  /** Send pad status/color feedback over MIDI Out to connected hardware RGB pads. */
  ledFeedback?: boolean;
  /** "auto": Ch 10 is always pads, plus notes in padNotes (<48) on any ch; or specific 0..15 / "any". */
  padChannel: "auto" | "any" | number;
  /** 16 pad note numbers (Bank A: 0..7, Bank B: 8..15). */
  padNotes: number[];
  /** 4 rotary knob CC numbers. */
  knobCCs: [number, number, number, number];
  /** 4 fader CC numbers. */
  faderCCs: [number, number, number, number];
  /** Mod wheel CC (default 1). */
  modWheelCC: number;
  /** Transport CC bindings (Preset mode). */
  playCC: number;
  stopCC: number;
  /** Mackie / DAW mode note bindings (e.g. Play=94, Stop=93, Rec=95, Loop=86). */
  mackieTransport: boolean;
  /** Enable relative 2's-complement / offset knob decoding (for Mackie/DAW encoders). */
  relativeKnobs: boolean;
}

export interface MidiControllerPort {
  id: string;
  name: string;
  isOxygen: boolean;
  isMackie: boolean;
}

export interface MidiActivityEvent {
  rawLabel: string;
  mappedLabel: string;
  kind: "pad" | "knob" | "fader" | "key" | "mod" | "bend" | "transport" | "learn" | "unmapped";
  index?: number;
  value?: number;
  pressed?: boolean;
}

export interface MidiControllerCallbacks {
  onPadDown(padIdx: number, velocity: number, timeStamp: number): string;
  onPadUp(padIdx: number): void;
  onKnob(knobIdx: number, value01: number): string;
  onFader(faderIdx: number, value01: number): string;
  onModWheel(value01: number): string;
  onPitchBend(norm: number): string;
  onKeyNote(midiNote: number, velocity: number): string;
  onKeyTranspose?(semitones: number, midiNote: number): string;
  onTransport(cmd: "play" | "stop" | "toggle" | "rec" | "mutate"): string;
  onActivity(ev: MidiActivityEvent): void;
  onPortsChange(ports: MidiControllerPort[], activeNames: string[]): void;
  onMappingChange(mapping: MidiControllerMapping): void;
  onLearnChange(target: MidiLearnTarget | null, wizardRemaining: number): void;
}

interface WebMidiInputLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state?: string;
  addEventListener?(type: "midimessage", fn: (e: { data: Uint8Array | null; timeStamp: number }) => void): void;
  removeEventListener?(type: "midimessage", fn: (e: { data: Uint8Array | null; timeStamp: number }) => void): void;
  onmidimessage?: ((e: { data: Uint8Array | null; timeStamp: number }) => void) | null;
}

interface WebMidiOutputLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state?: string;
  send?(data: number[] | Uint8Array): void;
}

interface WebMidiAccessLike {
  inputs: { forEach(cb: (input: WebMidiInputLike) => void): void };
  outputs?: { forEach(cb: (output: WebMidiOutputLike) => void): void };
  addEventListener?(type: "statechange", fn: () => void): void;
  onstatechange?: (() => void) | null;
}

const STORAGE_KEY = "midi-controller-map-v1";

export const DEFAULT_PAD_NOTES: readonly number[] = [
  36, 37, 38, 39, 40, 41, 42, 43, // Bank A (Pads 1-8, C1..G1)
  44, 45, 46, 47, 48, 49, 50, 51, // Bank B (Pads 9-16, G#1..D#2)
];

export function presetMapping(id: Exclude<MidiControllerPresetId, "custom">): MidiControllerMapping {
  if (id === "oxygen-pro-daw") {
    return {
      presetId: "oxygen-pro-daw",
      padRole: "dj_live",
      keysEnabled: true,
      keysScaleLock: true,
      padChannel: "auto",
      padNotes: [...DEFAULT_PAD_NOTES],
      knobCCs: [16, 17, 18, 19],
      faderCCs: [7, 11, 20, 21],
      modWheelCC: 1,
      playCC: 115,
      stopCC: 116,
      mackieTransport: true,
      relativeKnobs: true,
    };
  }
  if (id === "generic-gm") {
    return {
      presetId: "generic-gm",
      padRole: "dj_live",
      keysEnabled: true,
      keysScaleLock: true,
      padChannel: "auto",
      padNotes: [...DEFAULT_PAD_NOTES],
      knobCCs: [14, 15, 16, 17],
      faderCCs: [22, 23, 24, 25],
      modWheelCC: 1,
      playCC: 115,
      stopCC: 116,
      mackieTransport: true,
      relativeKnobs: false,
    };
  }
  return {
    presetId: "oxygen-pro-mini",
    padRole: "dj_live",
    keysEnabled: true,
    keysScaleLock: true,
    padChannel: "auto",
    padNotes: [...DEFAULT_PAD_NOTES],
    knobCCs: [74, 71, 73, 72],
    faderCCs: [12, 13, 14, 15],
    modWheelCC: 1,
    playCC: 115,
    stopCC: 116,
    mackieTransport: true,
    relativeKnobs: false,
  };
}

/** Snaps any played MIDI note to the nearest pitch inside the active Euclid key & scale. */
export function quantizeMidiToScale(midi: number, key: number, scaleId: ScaleId): number {
  const scale = getScale(scaleId);
  const clamped = Math.max(24, Math.min(108, Math.round(midi)));
  const rel = ((clamped - key) % 12 + 12) % 12;
  let bestDiff = 99;
  for (const iv of scale.intervals) {
    let diff = iv - rel;
    if (diff > 6) diff -= 12;
    if (diff < -6) diff += 12;
    if (Math.abs(diff) < Math.abs(bestDiff)) bestDiff = diff;
  }
  return Math.max(24, Math.min(108, clamped + bestDiff));
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
export function formatMidiNote(n: number): string {
  const oct = Math.floor(n / 12) - 1;
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${oct}`;
}

export function loadSavedMidiMapping(): MidiControllerMapping {
  const def = presetMapping("oxygen-pro-mini");
  try {
    const raw = loadString(STORAGE_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) as Partial<MidiControllerMapping>;
    return {
      ...def,
      ...p,
      padNotes: Array.isArray(p.padNotes) && p.padNotes.length === 16 ? p.padNotes.map(Number) : def.padNotes,
      knobCCs:
        Array.isArray(p.knobCCs) && p.knobCCs.length === 4
          ? ([Number(p.knobCCs[0]), Number(p.knobCCs[1]), Number(p.knobCCs[2]), Number(p.knobCCs[3])] as [
              number,
              number,
              number,
              number,
            ])
          : def.knobCCs,
      faderCCs:
        Array.isArray(p.faderCCs) && p.faderCCs.length === 4
          ? ([Number(p.faderCCs[0]), Number(p.faderCCs[1]), Number(p.faderCCs[2]), Number(p.faderCCs[3])] as [
              number,
              number,
              number,
              number,
            ])
          : def.faderCCs,
    };
  } catch {
    return def;
  }
}

export class MidiControllerEngine {
  private access: WebMidiAccessLike | null = null;
  private attached = new Map<string, { input: WebMidiInputLike; fn: (e: { data: Uint8Array | null; timeStamp: number }) => void }>();
  private outputs: WebMidiOutputLike[] = [];
  private selectedPortId: "all" | string = "all";
  private mapping: MidiControllerMapping;
  private learnTarget: MidiLearnTarget | null = null;
  private wizardQueue: MidiLearnTarget[] = [];
  private knobValues: [number, number, number, number] = [0.5, 0.35, 0.35, 0.25];
  private faderValues: [number, number, number, number] = [0.48, 0.45, 0.74, 0.8];
  private activePadNotes = new Map<string, number>();

  constructor(private readonly cb: MidiControllerCallbacks) {
    this.mapping = loadSavedMidiMapping();
  }

  get currentMapping(): MidiControllerMapping {
    return this.mapping;
  }

  get effectiveKeysMode(): MidiKeysMode {
    if (this.mapping.keysMode) return this.mapping.keysMode;
    return this.mapping.keysEnabled ? "play" : "off";
  }

  get outputCount(): number {
    return this.outputs.length;
  }

  get currentPortId(): "all" | string {
    return this.selectedPortId;
  }

  get currentLearnTarget(): MidiLearnTarget | null {
    return this.learnTarget;
  }

  get supported(): boolean {
    return !__P5_SINGLE__ && typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function";
  }

  private persist(): void {
    saveString(STORAGE_KEY, JSON.stringify(this.mapping));
    this.cb.onMappingChange(this.mapping);
  }

  setPreset(id: Exclude<MidiControllerPresetId, "custom">): void {
    const keepRole = this.mapping.padRole;
    const keepKeys = this.mapping.keysEnabled;
    const keepMode = this.effectiveKeysMode;
    const keepLock = this.mapping.keysScaleLock;
    const keepLed = this.mapping.ledFeedback !== false;
    this.mapping = {
      ...presetMapping(id),
      padRole: keepRole,
      keysEnabled: keepKeys,
      keysMode: keepMode,
      keysScaleLock: keepLock,
      ledFeedback: keepLed,
    };
    this.cancelLearn();
    this.persist();
  }

  updateOptions(
    patch: Partial<
      Pick<
        MidiControllerMapping,
        "padRole" | "keysEnabled" | "keysMode" | "keysScaleLock" | "ledFeedback" | "padChannel" | "relativeKnobs" | "mackieTransport"
      >
    >,
  ): void {
    const next = { ...this.mapping, ...patch };
    if (patch.keysMode) next.keysEnabled = patch.keysMode !== "off";
    this.mapping = next;
    this.persist();
  }

  resetToDefaults(): void {
    this.mapping = presetMapping("oxygen-pro-mini");
    this.cancelLearn();
    this.persist();
  }

  startLearn(target: MidiLearnTarget): void {
    this.wizardQueue = [];
    this.learnTarget = target;
    this.cb.onLearnChange(target, 0);
  }

  /** 8-step guided calibration for Oxygen Pro Mini Knobs 1-4 + Faders 1-4. */
  startQuickCalibrate(): void {
    this.wizardQueue = [
      { kind: "knob", idx: 1 },
      { kind: "knob", idx: 2 },
      { kind: "knob", idx: 3 },
      { kind: "fader", idx: 0 },
      { kind: "fader", idx: 1 },
      { kind: "fader", idx: 2 },
      { kind: "fader", idx: 3 },
    ];
    this.learnTarget = { kind: "knob", idx: 0 };
    this.cb.onLearnChange(this.learnTarget, this.wizardQueue.length);
  }

  cancelLearn(): void {
    this.wizardQueue = [];
    if (this.learnTarget !== null) {
      this.learnTarget = null;
      this.cb.onLearnChange(null, 0);
    }
  }

  async connect(): Promise<MidiControllerPort[]> {
    if (!this.supported) return [];
    if (!this.access) {
      this.access = (await navigator.requestMIDIAccess({ sysex: false })) as unknown as WebMidiAccessLike;
      const onState = () => this.refreshPorts();
      if (this.access.addEventListener) this.access.addEventListener("statechange", onState);
      else this.access.onstatechange = onState;
    }
    return this.refreshPorts();
  }

  selectPort(portId: "all" | string): void {
    this.selectedPortId = portId;
    this.refreshPorts();
  }

  refreshPorts(): MidiControllerPort[] {
    if (!this.access) return [];
    const ports: MidiControllerPort[] = [];
    const available = new Map<string, WebMidiInputLike>();
    this.access.inputs.forEach((input) => {
      if (input.state === "disconnected") return;
      const name = [input.manufacturer, input.name].filter(Boolean).join(" ").trim() || input.id;
      const lower = name.toLowerCase();
      ports.push({
        id: input.id,
        name,
        isOxygen: /oxygen|m-audio/.test(lower),
        isMackie: /mackie|hui|midiin3|daw/.test(lower),
      });
      available.set(input.id, input);
    });

    // Detach stale or unselected ports
    for (const [id, entry] of this.attached.entries()) {
      const keep = available.has(id) && (this.selectedPortId === "all" || this.selectedPortId === id);
      if (!keep) {
        if (entry.input.removeEventListener) entry.input.removeEventListener("midimessage", entry.fn);
        this.attached.delete(id);
      }
    }

    // Attach selected ports via addEventListener (never overwrites MidiClockInput's onmidimessage)
    const activeNames: string[] = [];
    for (const p of ports) {
      const want = this.selectedPortId === "all" || this.selectedPortId === p.id;
      if (!want) continue;
      activeNames.push(p.name);
      if (this.attached.has(p.id)) continue;
      const input = available.get(p.id)!;
      const fn = (e: { data: Uint8Array | null; timeStamp: number }) => {
        if (e.data && e.data.length >= 2) {
          this.handleRawBytes(e.data, e.timeStamp || performance.now(), p.isMackie);
        }
      };
      if (input.addEventListener) {
        input.addEventListener("midimessage", fn);
        this.attached.set(p.id, { input, fn });
      }
    }

    // Refresh MIDI Out ports (for RGB pad LED feedback on Oxygen Pro Mini / pad controllers)
    const foundOuts: WebMidiOutputLike[] = [];
    this.access.outputs?.forEach((out) => {
      if (out.state === "disconnected" || typeof out.send !== "function") return;
      foundOuts.push(out);
    });
    const oxyOuts = foundOuts.filter((o) => /oxygen|m-audio/i.test(`${o.manufacturer ?? ""} ${o.name ?? ""}`));
    this.outputs = oxyOuts.length > 0 ? oxyOuts : foundOuts;

    this.cb.onPortsChange(ports, activeNames);
    return ports;
  }

  /** Sends RGB / velocity LED feedback over MIDI Out to connected hardware pads (best-effort). */
  sendPadLeds(states: readonly MidiPadLedState[]): void {
    if (this.mapping.ledFeedback === false || !this.outputs.length) return;
    const velFor: Readonly<Record<MidiPadLedState, number>> = {
      off: 0,
      dim: 16,
      muted: 5,
      active: 21,
      armed: 13,
      accent: 45,
    };
    const count = Math.min(states.length, this.mapping.padNotes.length);
    for (const out of this.outputs) {
      for (let i = 0; i < count; i++) {
        const note = this.mapping.padNotes[i];
        const vel = velFor[states[i] ?? "off"];
        if (note === undefined) continue;
        try {
          out.send?.([0x99, note & 0x7f, vel & 0x7f]);
        } catch {
          /* ignore unsupported output port errors */
        }
      }
    }
  }

  /** Inject raw MIDI bytes (used by tests and virtual hardware controls). */
  injectRawMidi(bytes: ArrayLike<number>, timeStamp = performance.now(), isMackiePort = false): void {
    const arr = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    if (arr.length >= 2) this.handleRawBytes(arr, timeStamp, isMackiePort);
  }

  simulatePad(padIdx: number, down: boolean, velocity = 0.9): void {
    if (padIdx < 0 || padIdx >= 16) return;
    if (down) {
      const mappedLabel = this.cb.onPadDown(padIdx, velocity, performance.now());
      this.cb.onActivity({
        rawLabel: `Pad ${padIdx + 1} (${formatMidiNote(this.mapping.padNotes[padIdx] ?? 36)})`,
        mappedLabel,
        kind: "pad",
        index: padIdx,
        value: velocity,
        pressed: true,
      });
    } else {
      this.cb.onPadUp(padIdx);
      this.cb.onActivity({
        rawLabel: `Pad ${padIdx + 1} off`,
        mappedLabel: "",
        kind: "pad",
        index: padIdx,
        pressed: false,
      });
    }
  }

  simulateKnob(knobIdx: number, value01: number): void {
    if (knobIdx < 0 || knobIdx >= 4) return;
    const v = Math.max(0, Math.min(1, value01));
    this.knobValues[knobIdx] = v;
    const mappedLabel = this.cb.onKnob(knobIdx, v);
    this.cb.onActivity({
      rawLabel: `Knob ${knobIdx + 1} (CC ${this.mapping.knobCCs[knobIdx]}) = ${Math.round(v * 127)}`,
      mappedLabel,
      kind: "knob",
      index: knobIdx,
      value: v,
    });
  }

  simulateFader(faderIdx: number, value01: number): void {
    if (faderIdx < 0 || faderIdx >= 4) return;
    const v = Math.max(0, Math.min(1, value01));
    this.faderValues[faderIdx] = v;
    const mappedLabel = this.cb.onFader(faderIdx, v);
    this.cb.onActivity({
      rawLabel: `Fader ${faderIdx + 1} (CC ${this.mapping.faderCCs[faderIdx]}) = ${Math.round(v * 127)}`,
      mappedLabel,
      kind: "fader",
      index: faderIdx,
      value: v,
    });
  }

  private completeLearn(mappedLabel: string, rawLabel: string): void {
    this.mapping.presetId = "custom";
    this.persist();
    this.cb.onActivity({ rawLabel, mappedLabel: `Learned: ${mappedLabel}`, kind: "learn" });
    const next = this.wizardQueue.shift() ?? null;
    this.learnTarget = next;
    this.cb.onLearnChange(next, this.wizardQueue.length);
  }

  private handleRawBytes(data: Uint8Array, timeStamp: number, isMackiePort: boolean): void {
    const status = data[0] ?? 0;
    // Ignore System Real-Time clock bytes (0xF8..0xFF); MidiClockInput owns those.
    if (status >= 0xf8) return;

    const msgType = status & 0xf0;
    const ch = status & 0x0f;
    const d1 = data[1] ?? 0;
    const d2 = data[2] ?? 0;

    // 1. MIDI Learn capture takes top priority!
    if (this.learnTarget) {
      if (this.learnTarget.kind === "pad" && msgType === 0x90 && d2 > 0) {
        this.mapping.padNotes[this.learnTarget.idx] = d1;
        this.completeLearn(`Pad ${this.learnTarget.idx + 1} = ${formatMidiNote(d1)} (${d1})`, `Ch ${ch + 1} · Note ${d1}`);
        return;
      }
      if (this.learnTarget.kind === "knob" && msgType === 0xb0) {
        this.mapping.knobCCs[this.learnTarget.idx] = d1;
        this.completeLearn(`Knob ${this.learnTarget.idx + 1} = CC ${d1}`, `Ch ${ch + 1} · CC ${d1}`);
        return;
      }
      if (this.learnTarget.kind === "fader" && msgType === 0xb0) {
        this.mapping.faderCCs[this.learnTarget.idx] = d1;
        this.completeLearn(`Fader ${this.learnTarget.idx + 1} = CC ${d1}`, `Ch ${ch + 1} · CC ${d1}`);
        return;
      }
      if (this.learnTarget.kind === "transport" && msgType === 0xb0 && d2 > 0) {
        if (this.learnTarget.cmd === "play") this.mapping.playCC = d1;
        else this.mapping.stopCC = d1;
        this.completeLearn(`${this.learnTarget.cmd.toUpperCase()} = CC ${d1}`, `Ch ${ch + 1} · CC ${d1}`);
        return;
      }
      return;
    }

    // 2. Note On / Note Off (Pads, Mackie Transport, or 32 Mini-Keys)
    if (msgType === 0x90 || msgType === 0x80) {
      const isDown = msgType === 0x90 && d2 > 0;
      const vel = Math.max(0.12, Math.min(1, d2 / 127));
      const raw = `Ch ${ch + 1} · ${formatMidiNote(d1)} (${d1}) vel ${d2}`;

      // Mackie / DAW transport notes (Play=94, Stop=93, Rec=95, Loop=86)
      if (this.mapping.mackieTransport && (isMackiePort || ch === 0) && (d1 === 94 || d1 === 93 || d1 === 95 || d1 === 86)) {
        if (isDown && (isMackiePort || d1 >= 93)) {
          const cmd = d1 === 94 ? "play" : d1 === 93 ? "stop" : d1 === 95 ? "rec" : "mutate";
          const mappedLabel = this.cb.onTransport(cmd);
          this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "transport" });
          return;
        }
        if (isMackiePort) return;
      }

      const padIdx = this.mapping.padNotes.indexOf(d1);
      const isPadChannel =
        this.mapping.padChannel === "any" ||
        (typeof this.mapping.padChannel === "number" && ch === this.mapping.padChannel) ||
        (this.mapping.padChannel === "auto" && (ch === 9 || (padIdx >= 0 && d1 < 48)));

      const noteKey = `${ch}:${d1}`;
      if (!isDown) {
        const heldPad = this.activePadNotes.get(noteKey);
        if (heldPad !== undefined) {
          this.activePadNotes.delete(noteKey);
          this.cb.onPadUp(heldPad);
          this.cb.onActivity({ rawLabel: raw, mappedLabel: "", kind: "pad", index: heldPad, pressed: false });
        }
        return;
      }

      if (padIdx >= 0 && isPadChannel) {
        this.activePadNotes.set(noteKey, padIdx);
        const mappedLabel = this.cb.onPadDown(padIdx, vel, timeStamp);
        this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "pad", index: padIdx, value: vel, pressed: true });
        return;
      }

      const kMode = this.effectiveKeysMode;
      if (kMode === "play") {
        const mappedLabel = this.cb.onKeyNote(d1, vel);
        this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "key", index: d1, value: vel });
        return;
      }
      if (kMode === "transpose" && this.cb.onKeyTranspose) {
        // Transpose relative to C3 (60), clamped to -12..+12 semitones
        const rawDelta = d1 - 60;
        const semi = Math.max(-12, Math.min(12, rawDelta));
        const mappedLabel = this.cb.onKeyTranspose(semi, d1);
        this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "key", index: d1, value: vel });
        return;
      }

      this.cb.onActivity({ rawLabel: raw, mappedLabel: "Unmapped note", kind: "unmapped" });
      return;
    }

    // 3. Control Change (Knobs 1-4, Faders 1-4, Mod Wheel, Transport CCs)
    if (msgType === 0xb0) {
      const raw = `Ch ${ch + 1} · CC ${d1} = ${d2}`;
      const norm = d2 / 127;

      const knobIdx = this.mapping.knobCCs.indexOf(d1);
      if (knobIdx >= 0) {
        let nextVal = norm;
        if (this.mapping.relativeKnobs && isMackiePort) {
          // Mackie V-Pot relative encoding: 1..63 = CW (+delta), 65..127 = CCW (-delta)
          const delta = d2 < 64 ? d2 * 0.025 : -((d2 - 64) * 0.025);
          nextVal = Math.max(0, Math.min(1, this.knobValues[knobIdx]! + delta));
        }
        this.knobValues[knobIdx] = nextVal;
        const mappedLabel = this.cb.onKnob(knobIdx, nextVal);
        this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "knob", index: knobIdx, value: nextVal });
        return;
      }

      const faderIdx = this.mapping.faderCCs.indexOf(d1);
      if (faderIdx >= 0) {
        this.faderValues[faderIdx] = norm;
        const mappedLabel = this.cb.onFader(faderIdx, norm);
        this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "fader", index: faderIdx, value: norm });
        return;
      }

      if (d1 === this.mapping.modWheelCC) {
        const mappedLabel = this.cb.onModWheel(norm);
        this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "mod", value: norm });
        return;
      }

      if (d2 >= 64) {
        if (d1 === this.mapping.playCC || d1 === 117) {
          const mappedLabel = this.cb.onTransport(d1 === 117 ? "toggle" : "play");
          this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "transport" });
          return;
        }
        if (d1 === this.mapping.stopCC || d1 === 118) {
          const mappedLabel = this.cb.onTransport("stop");
          this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "transport" });
          return;
        }
        if (d1 === 119) {
          const mappedLabel = this.cb.onTransport("rec");
          this.cb.onActivity({ rawLabel: raw, mappedLabel, kind: "transport" });
          return;
        }
      }

      this.cb.onActivity({ rawLabel: raw, mappedLabel: "Unmapped CC (click Learn)", kind: "unmapped" });
      return;
    }

    // 4. Pitch Bend (Mackie Faders on Ch 1-4 OR live Pitch Bend wheel on Ch 1)
    if (msgType === 0xe0) {
      const val14 = (d2 << 7) | d1;
      const norm01 = val14 / 16383;
      if (isMackiePort && ch < 4) {
        this.faderValues[ch] = norm01;
        const mappedLabel = this.cb.onFader(ch, norm01);
        this.cb.onActivity({ rawLabel: `Mackie Fader ${ch + 1}`, mappedLabel, kind: "fader", index: ch, value: norm01 });
        return;
      }
      const bipolar = (val14 - 8192) / 8192;
      const mappedLabel = this.cb.onPitchBend(bipolar);
      this.cb.onActivity({ rawLabel: `Ch ${ch + 1} · Pitch Bend`, mappedLabel, kind: "bend", value: bipolar });
    }
  }

  close(): void {
    for (const entry of this.attached.values()) {
      if (entry.input.removeEventListener) entry.input.removeEventListener("midimessage", entry.fn);
    }
    this.attached.clear();
  }
}
