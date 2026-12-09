// Euclid: Euclidean drum + melody sequencer panel controller for undeck5.
// Inspired by omniGRID's non-destructive Euclidean rows, scale-locked melodic
// discovery, per-step parameter lanes, hardware shuffle profiles, and .mid export,
// backed by 3 built-in stereo club synths + drum voices right inside EngineHost.

import {
  applyEuclidPatch,
  copyEuclidSlotForward,
  effectiveTrackHits,
  ensureEuclidSlots,
  EUCLID_MAX_STEPS,
  EUCLID_PRESETS,
  EUCLID_SHUFFLES,
  EUCLID_SLOTS,
  euclidPatchesForKind,
  euclidPatchMeta,
  exportEuclidMidi,
  getScale,
  KEY_NAMES,
  midiToName,
  mutateEuclidMelody,
  randomizeEuclidTrackSound,
  randomizeTrackLane,
  scaleChordMidiNotes,
  scaleDegreeToMidi,
  SCALES,
  switchEuclidSlot,
  type EuclidDirection,
  type EuclidLaneMode,
  type EuclidShuffleId,
  type EuclidSlotId,
  type EuclidState,
  type EuclidTrack,
  type ScaleId,
} from "../euclid";

export interface EuclidPanelCallbacks {
  onStateChange: (state: EuclidState, prevJson?: string, key?: string) => void;
  onPresetBpm: (bpm: number, presetId?: string) => void;
  onAudition: (payload: Record<string, unknown>) => void;
  onSay: (msg: string) => void;
  isPlaying?: () => boolean;
  getVoiceSample?: (voiceIdx: number) => { pcm: Float32Array; name: string } | null;
}

const DIRECTION_LABELS: Readonly<Record<EuclidDirection, string>> = {
  fwd: "→ Fwd",
  rev: "← Rev",
  pingpong: "⇄ Ping",
  rand: "🎲 Rand",
};

const DIRECTIONS: readonly EuclidDirection[] = ["fwd", "rev", "pingpong", "rand"];

function stepIdxForDirection(absStep: number, len: number, dir: EuclidDirection): number {
  const n = Math.max(1, len);
  if (dir === "fwd") return ((absStep % n) + n) % n;
  if (dir === "rev") return n - 1 - (((absStep % n) + n) % n);
  if (dir === "pingpong") {
    if (n <= 1) return 0;
    const span = 2 * (n - 1);
    const p = ((absStep % span) + span) % span;
    return p < n ? p : span - p;
  }
  return ((absStep * 2654435761) >>> 24) % n;
}

export class EuclidPanelController {
  private state: EuclidState;
  private selectedTrackIdx = 4; // Acid Bass by default so user sees the Note lane immediately
  private laneMode: EuclidLaneMode = "note";
  private lastAbsStep = -1;
  private draggingLane = false;
  private pendingSlot: EuclidSlotId | null = null;

  private readonly presetEl: HTMLSelectElement;
  private readonly keyEl: HTMLSelectElement;
  private readonly scaleEl: HTMLSelectElement;
  private readonly shuffleEl: HTMLSelectElement;
  private readonly transposeOut: HTMLElement;
  private readonly rowsEl: HTMLElement;
  private readonly synthCardEl: HTMLElement;
  private readonly laneTitleEl: HTMLElement;
  private readonly laneTabsEl: HTMLElement;
  private readonly laneBarsEl: HTMLElement;
  private readonly ringTitleEl: HTMLElement;
  private readonly ringSvgEl: SVGSVGElement;
  private readonly ringInfoEl: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    initial: EuclidState,
    private readonly cb: EuclidPanelCallbacks,
  ) {
    this.state = initial;
    this.presetEl = root.querySelector<HTMLSelectElement>("#eu-preset")!;
    this.keyEl = root.querySelector<HTMLSelectElement>("#eu-key")!;
    this.scaleEl = root.querySelector<HTMLSelectElement>("#eu-scale")!;
    this.shuffleEl = root.querySelector<HTMLSelectElement>("#eu-shuffle")!;
    this.transposeOut = root.querySelector<HTMLElement>("#eu-transpose-out")!;
    this.rowsEl = root.querySelector<HTMLElement>("#eu-rows")!;
    this.synthCardEl = root.querySelector<HTMLElement>("#eu-synth-card")!;
    this.laneTitleEl = root.querySelector<HTMLElement>("#eu-lane-title")!;
    this.laneTabsEl = root.querySelector<HTMLElement>("#eu-lane-tabs")!;
    this.laneBarsEl = root.querySelector<HTMLElement>("#eu-lane-bars")!;
    this.ringTitleEl = root.querySelector<HTMLElement>("#eu-ring-label")!;
    this.ringSvgEl = root.querySelector<SVGSVGElement>("#eu-ring-svg")!;
    this.ringInfoEl = root.querySelector<HTMLElement>("#eu-ring-info")!;

    this.populateSelects();
    this.normalize(this.state);
    this.committed = JSON.stringify(this.state);
    this.bind();
    this.render();
  }

  /** Last committed state (JSON) so every edit can hand the previous version to Undo. */
  private committed = "";

  /** Fills in sound fields and A/B/C/D slots that older saved sessions do not have. */
  private normalize(s: EuclidState): void {
    for (const tr of s.tracks) {
      const sy = tr.synth as Partial<EuclidTrack["synth"]>;
      if (!sy.patch) sy.patch = euclidPatchMeta(tr.kind, undefined, tr.drumVoiceIdx).id;
      if (typeof sy.space !== "number") sy.space = tr.kind === "bass" ? 0.18 : tr.kind === "drum" ? 0.08 : 0.56;
      if (typeof sy.tune !== "number") sy.tune = 0;
      if (typeof sy.drive !== "number") sy.drive = 0.5;
      if (typeof sy.attack !== "number") sy.attack = 0.5;
      if (typeof sy.layerMix !== "number") sy.layerMix = 0;
      if (typeof sy.reverse !== "boolean") sy.reverse = false;
    }
    ensureEuclidSlots(s);
  }

  getState(): EuclidState {
    return this.state;
  }

  setState(next: EuclidState, notify = true): void {
    const prev = this.committed;
    this.state = next;
    this.normalize(this.state);
    this.committed = JSON.stringify(this.state);
    this.selectedTrackIdx = Math.min(this.selectedTrackIdx, Math.max(0, next.tracks.length - 1));
    this.render();
    if (notify) this.cb.onStateChange(this.state, prev);
  }

  /** Index and name of the track the Sound card and hotkeys edit. */
  get selected(): { idx: number; name: string } {
    const tr = this.selectedTrack();
    return { idx: this.selectedTrackIdx, name: tr?.name ?? "" };
  }

  // ---- keyboard API (used by the Euclid hotkeys in main.ts) ----

  selectTrack(idx: number, audition = true): string {
    const tr = this.state.tracks[idx];
    if (!tr) return "";
    this.selectedTrackIdx = idx;
    if (tr.kind !== "drum" && this.laneMode === "vel") this.laneMode = "note";
    if (audition) this.auditionStep(tr, 0);
    this.render();
    return tr.name;
  }

  toggleMute(idx: number): string {
    const tr = this.state.tracks[idx];
    if (!tr) return "";
    tr.mute = !tr.mute;
    this.emit("eu-mute");
    return `${tr.name} ${tr.mute ? "muted" : "on"}`;
  }

  nudge(field: "steps" | "pulses" | "rotate", d: number): string {
    const tr = this.selectedTrack();
    if (!tr) return "";
    if (field === "steps") {
      tr.steps = Math.max(1, Math.min(EUCLID_MAX_STEPS, tr.steps + d));
      if (tr.pulses > tr.steps) tr.pulses = tr.steps;
      tr.rotate = tr.rotate % tr.steps;
    } else if (field === "pulses") {
      tr.pulses = Math.max(0, Math.min(tr.steps, tr.pulses + d));
      tr.overrides.fill(0);
    } else {
      tr.rotate = (((tr.rotate + d) % tr.steps) + tr.steps) % tr.steps;
    }
    this.emit(`eu-${field}`);
    return `${tr.name}: ${tr.steps} steps · ${tr.pulses} pulses · rotate ${tr.rotate}`;
  }

  stepSound(d: number): string {
    const tr = this.selectedTrack();
    if (!tr) return "";
    const list = euclidPatchesForKind(tr.kind);
    const cur = Math.max(0, list.findIndex((p) => p.id === tr.synth.patch));
    const next = list[(cur + d + list.length) % list.length]!;
    applyEuclidPatch(tr, next.id);
    this.auditionStep(tr, 0);
    this.emit("eu-patch");
    return `${tr.name} → ${next.name}`;
  }

  randomSound(): string {
    const tr = this.selectedTrack();
    if (!tr) return "";
    const next = randomizeEuclidTrackSound(tr);
    this.auditionStep(tr, 0);
    this.emit("eu-patch");
    return `${tr.name} → ${next.name}`;
  }

  mutate(): string {
    mutateEuclidMelody(this.state);
    this.emit("eu-mutate");
    return "Fresh in-key melody";
  }

  octave(d: number): string {
    const tr = this.selectedTrack();
    if (!tr) return "";
    if (tr.kind === "drum") {
      tr.synth.tune = Math.max(-12, Math.min(12, (tr.synth.tune ?? 0) + d));
      this.auditionStep(tr, 0);
      this.emit("eu-tune");
      return `${tr.name} tune ${tr.synth.tune > 0 ? "+" : ""}${tr.synth.tune} st`;
    }
    tr.baseOctave = Math.max(1, Math.min(5, tr.baseOctave + d));
    this.auditionStep(tr, 0);
    this.emit("eu-oct");
    return `${tr.name} octave ${tr.baseOctave}`;
  }

  clearSelected(): string {
    const tr = this.selectedTrack();
    if (!tr) return "";
    tr.pulses = 0;
    tr.overrides.fill(0);
    this.emit();
    return `Cleared ${tr.name}`;
  }

  transpose(d: number): string {
    this.state.transpose = Math.max(-12, Math.min(12, this.state.transpose + d));
    this.emit("eu-transpose");
    return `Transpose ${this.state.transpose > 0 ? "+" : ""}${this.state.transpose} st`;
  }

  auditionSelected(): void {
    const tr = this.selectedTrack();
    if (tr) this.auditionStep(tr, 0);
  }

  get activeSlot(): EuclidSlotId {
    return this.state.activeSlot ?? "a";
  }

  /** Switches Euclid slot A/B/C/D (bar-quantized when playing; tap armed slot again for instant cut). */
  selectSlot(slot: EuclidSlotId, immediate = false): string {
    if (!EUCLID_SLOTS.includes(slot)) return "";
    const cur = this.state.activeSlot ?? "a";
    if (!immediate && this.cb.isPlaying?.() && slot !== cur) {
      if (this.pendingSlot === slot) {
        this.pendingSlot = null;
        switchEuclidSlot(this.state, slot);
        this.emit("eu-slot");
        return `Euclid Slot ${slot.toUpperCase()} live`;
      }
      this.pendingSlot = slot;
      this.renderSlots();
      const msg = `Slot ${slot.toUpperCase()} armed (switches on Beat 1; click again for instant cut)`;
      this.cb.onSay(msg);
      return `Slot ${slot.toUpperCase()} armed`;
    }
    this.pendingSlot = null;
    if (slot === cur) {
      this.renderSlots();
      return `Euclid Slot ${slot.toUpperCase()}`;
    }
    switchEuclidSlot(this.state, slot);
    this.emit("eu-slot");
    const msg = `Euclid Slot ${slot.toUpperCase()} active`;
    this.cb.onSay(msg);
    return msg;
  }

  copySlotForward(): string {
    this.pendingSlot = null;
    const next = copyEuclidSlotForward(this.state);
    this.emit("eu-slot-copy");
    const msg = `Copied groove to Euclid Slot ${next.toUpperCase()}`;
    this.cb.onSay(msg);
    return msg;
  }

  /** Returns the track synth settings with optional Key-Lock Kick harmonic tuning applied. */
  private effectiveSynth(tr: EuclidTrack): EuclidTrack["synth"] {
    if (
      this.state.keyLockKick &&
      tr.kind === "drum" &&
      (tr.drumVoiceIdx === 0 || tr.drumVoiceIdx === 2 || tr.drumVoiceIdx === 3 || tr.drumVoiceIdx === 4)
    ) {
      let delta = (((this.state.key + this.state.transpose - 5) % 12) + 12) % 12;
      if (delta > 6) delta -= 12;
      return {
        ...tr.synth,
        tune: Math.max(-12, Math.min(12, (tr.synth.tune ?? 0) + delta)),
      };
    }
    return { ...tr.synth };
  }

  /** Serializes current state with pre-resolved MIDI & chord notes for zero-allocation EngineHost playback. */
  buildHostPayload(opts: {
    enabled: boolean;
    gain: number;
    lowCut: boolean;
    rmxSend: boolean;
  }): Record<string, unknown> {
    const shuffle = EUCLID_SHUFFLES.find((s) => s.id === this.state.shuffleId) ?? EUCLID_SHUFFLES[0]!;
    return {
      enabled: opts.enabled,
      gain: opts.gain,
      lowCut: opts.lowCut,
      rmxSend: opts.rmxSend,
      shuffleSwing: shuffle.swing,
      shuffleMicro: [...shuffle.micro],
      shuffleJitterMs: shuffle.jitterMs,
      tracks: this.state.tracks.map((tr) => {
        const hits = effectiveTrackHits(tr);
        const midiNotes: number[] = [];
        const chordNotes: Array<[number, number, number, number]> = [];
        for (let i = 0; i < tr.steps; i++) {
          const deg = tr.notes[i] ?? 0;
          const m = scaleDegreeToMidi(deg, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose);
          midiNotes.push(m);
          chordNotes.push(
            tr.kind === "dub"
              ? scaleChordMidiNotes(deg, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose)
              : [m, m + 3, m + 7, m + 10],
          );
        }
        return {
          id: tr.id,
          kind: tr.kind,
          drumVoiceIdx: tr.drumVoiceIdx,
          steps: tr.steps,
          direction: tr.direction,
          hits,
          midiNotes,
          chordNotes,
          vel: tr.vel.slice(0, tr.steps),
          chance: tr.chance.slice(0, tr.steps),
          ratchet: tr.ratchet.slice(0, tr.steps),
          gate: tr.gate.slice(0, tr.steps),
          shiftMs: tr.shiftMs,
          level: tr.level,
          mute: tr.mute,
          solo: tr.solo,
          synth: this.effectiveSynth(tr),
        };
      }),
    };
  }

  /** Updates polymetric playhead cells on every row and the Euclidean ring dot. */
  setPlayhead(absStep: number): void {
    if (absStep === this.lastAbsStep) return;
    const prevStep = this.lastAbsStep;
    this.lastAbsStep = absStep;
    // Bar-quantized Euclid A/B/C/D slot launch on Beat 1
    if (absStep >= 0 && prevStep >= 0 && this.pendingSlot !== null && absStep % 16 === 0) {
      const next = this.pendingSlot;
      this.pendingSlot = null;
      switchEuclidSlot(this.state, next);
      this.emit("eu-slot");
      this.cb.onSay(`Euclid Slot ${next.toUpperCase()} live`);
    }
    const rows = this.rowsEl.querySelectorAll<HTMLElement>(".eu-row");
    this.state.tracks.forEach((tr, tIdx) => {
      const row = rows[tIdx];
      if (!row) return;
      const cells = row.querySelectorAll<HTMLElement>(".eu-cell");
      const activeIdx = absStep >= 0 ? stepIdxForDirection(absStep, tr.steps, tr.direction) : -1;
      for (let i = 0; i < cells.length; i++) {
        cells[i]!.classList.toggle("head", i === activeIdx);
      }
      if (tIdx === this.selectedTrackIdx) {
        const ringDots = this.ringSvgEl.querySelectorAll<SVGCircleElement>("[data-ring-step]");
        for (let i = 0; i < ringDots.length; i++) {
          ringDots[i]!.classList.toggle("head", i === activeIdx);
        }
      }
    });
  }

  exportMidi(bpm: number): void {
    const bytes = exportEuclidMidi(this.state, bpm, 4);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: "audio/midi" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const keyName = KEY_NAMES[this.state.key] ?? "F";
    a.href = url;
    a.download = `undeck5-euclid-${this.state.presetId || "groove"}-${keyName}-${Math.round(bpm)}bpm.mid`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.cb.onSay(`Exported 4-bar MIDI clip (${a.download}). Drag it straight into your DAW.`);
  }

  clearAll(): void {
    for (const tr of this.state.tracks) {
      tr.pulses = 0;
      tr.overrides.fill(0);
    }
    this.emit();
    this.cb.onSay("Cleared Euclid pulses. Raise Pulses or click squares to build a groove.");
  }

  private populateSelects(): void {
    this.presetEl.innerHTML = EUCLID_PRESETS.map(
      (p) => `<option value="${p.id}" title="${p.blurb}">${p.name} (${p.bpm})</option>`,
    ).join("");
    this.keyEl.innerHTML = KEY_NAMES.map((k, idx) => `<option value="${idx}">Key: ${k}</option>`).join("");
    this.scaleEl.innerHTML = SCALES.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
    this.shuffleEl.innerHTML = EUCLID_SHUFFLES.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
  }

  private bind(): void {
    this.presetEl.addEventListener("change", () => {
      const preset = EUCLID_PRESETS.find((p) => p.id === this.presetEl.value);
      if (!preset) return;
      this.pendingSlot = null;
      this.state = preset.create();
      this.normalize(this.state);
      this.cb.onPresetBpm(preset.bpm, preset.id);
      this.emit();
    });

    for (const btn of this.root.querySelectorAll<HTMLButtonElement>("[data-eu-slot]")) {
      btn.addEventListener("click", () => {
        const s = btn.dataset.euSlot as EuclidSlotId;
        if (s) this.selectSlot(s);
      });
    }
    this.root.querySelector("#eu-slot-copy")?.addEventListener("click", () => {
      this.copySlotForward();
    });

    this.keyEl.addEventListener("change", () => {
      this.state.key = Math.max(0, Math.min(11, parseInt(this.keyEl.value, 10) || 0));
      this.emit();
    });

    this.scaleEl.addEventListener("change", () => {
      this.state.scale = (this.scaleEl.value as ScaleId) || "minor";
      this.emit();
    });

    this.shuffleEl.addEventListener("change", () => {
      this.state.shuffleId = (this.shuffleEl.value as EuclidShuffleId) || "straight";
      this.emit();
    });

    this.root.querySelector("#eu-tr-down")?.addEventListener("click", () => {
      this.state.transpose = Math.max(-12, this.state.transpose - 1);
      this.emit();
    });
    this.root.querySelector("#eu-tr-up")?.addEventListener("click", () => {
      this.state.transpose = Math.min(12, this.state.transpose + 1);
      this.emit();
    });

    this.root.querySelector("#eu-mutate")?.addEventListener("click", () => {
      mutateEuclidMelody(this.state);
      this.emit();
      this.cb.onSay("Generated a fresh in-key melody across Bass, Arp & Dub Chord.");
    });

    this.root.querySelector("#eu-lane-rand")?.addEventListener("click", () => {
      const tr = this.selectedTrack();
      if (!tr) return;
      randomizeTrackLane(tr, this.effectiveLaneMode(tr));
      this.emit();
    });

    for (const btn of this.laneTabsEl.querySelectorAll<HTMLButtonElement>("[data-eu-lane]")) {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.euLane as EuclidLaneMode;
        if (!mode) return;
        this.laneMode = mode;
        this.renderBottom();
      });
    }

    window.addEventListener("pointerup", () => {
      this.draggingLane = false;
    });
  }

  private selectedTrack(): EuclidTrack | undefined {
    return this.state.tracks[this.selectedTrackIdx] ?? this.state.tracks[0];
  }

  private effectiveLaneMode(tr: EuclidTrack): EuclidLaneMode {
    if (tr.kind === "drum" && this.laneMode === "note") return "vel";
    return this.laneMode;
  }

  private emit(key = ""): void {
    this.render();
    this.commitChange(key);
  }

  /** Hands the new state plus the previous committed state to main.ts (Undo, Save, engine). */
  private commitChange(key = ""): void {
    const prev = this.committed;
    this.committed = JSON.stringify(this.state);
    if (prev === this.committed) return;
    this.cb.onStateChange(this.state, prev, key);
  }

  private auditionStep(tr: EuclidTrack, stepIdx: number): void {
    const deg = tr.notes[stepIdx] ?? 0;
    const midi = scaleDegreeToMidi(deg, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose);
    const chord =
      tr.kind === "dub"
        ? scaleChordMidiNotes(deg, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose)
        : undefined;
    this.cb.onAudition({
      kind: tr.kind,
      drumVoiceIdx: tr.drumVoiceIdx,
      midi,
      chord,
      vel: (tr.vel[stepIdx] ?? 0.85) * tr.level,
      synth: this.effectiveSynth(tr),
    });
  }

  render(): void {
    this.presetEl.value = this.state.presetId;
    this.keyEl.value = String(this.state.key);
    this.scaleEl.value = this.state.scale;
    this.shuffleEl.value = this.state.shuffleId;
    this.transposeOut.textContent = `${this.state.transpose > 0 ? "+" : ""}${this.state.transpose} st`;

    this.renderSlots();
    this.renderRows();
    this.renderBottom();
  }

  private renderSlots(): void {
    const active = this.state.activeSlot ?? "a";
    for (const btn of this.root.querySelectorAll<HTMLButtonElement>("[data-eu-slot]")) {
      const s = btn.dataset.euSlot as EuclidSlotId;
      btn.setAttribute("aria-pressed", String(s === active));
      btn.dataset.armed = String(s === this.pendingSlot);
    }
  }

  private drawDrumWaveform(canvas: HTMLCanvasElement, tr: EuclidTrack): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle center line
    ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const isSynthOnly =
      tr.synth.patch === "shaker" || tr.synth.patch === "perc_fm" || tr.synth.patch === "perc_wood";
    const sample = isSynthOnly ? null : (this.cb.getVoiceSample?.(tr.drumVoiceIdx) ?? null);
    const rev = Boolean(tr.synth.reverse);
    const atk = tr.synth.attack ?? 0.5;
    const dec = tr.synth.decay ?? 0.5;
    const layer = tr.synth.layerMix ?? 0;
    const cols = 64;
    const stepW = w / cols;
    const mid = h / 2;
    const maxAmp = h * 0.42;

    const mainColor = rev ? "#c084fc" : "#ff8f3a";
    ctx.fillStyle = rev ? "rgba(192, 132, 252, 0.25)" : "rgba(255, 143, 58, 0.24)";
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 1.6;

    const envMod = (u: number) => {
      let g = 1;
      if (atk > 0.51) g *= 1 + (atk - 0.5) * 1.15 * Math.exp(-u * 14);
      else if (atk < 0.49) g *= Math.min(1, u / Math.max(0.02, (0.5 - atk) * 0.55));
      return Math.min(1.25, g);
    };

    const amps: number[] = [];
    if (sample && sample.pcm.length > 64) {
      const pcm = sample.pcm;
      const usedLen = Math.max(64, Math.min(pcm.length, Math.floor(pcm.length * (0.2 + dec * 0.8))));
      const bucket = Math.max(1, Math.floor(usedLen / cols));
      for (let i = 0; i < cols; i++) {
        const srcIdx = rev ? cols - 1 - i : i;
        const start = srcIdx * bucket;
        let peak = 0;
        for (let j = 0; j < bucket && start + j < usedLen; j += 2) {
          const a = Math.abs(pcm[start + j] ?? 0);
          if (a > peak) peak = a;
        }
        const u = i / cols;
        const tail = u > 0.85 ? (1 - u) / 0.15 : 1;
        amps.push(Math.min(1, peak * envMod(u) * tail));
      }
    } else {
      for (let i = 0; i < cols; i++) {
        const u = i / cols;
        const uS = rev ? 1 - u : u;
        const base =
          tr.synth.patch === "clap_9x9"
            ? (uS < 0.16 ? 0.85 : Math.pow(1 - uS, 1.8) * 0.72)
            : tr.synth.patch === "hat_closed" || tr.synth.patch === "shaker"
              ? Math.pow(1 - uS, 2.8)
              : Math.pow(1 - uS, 1.3 + (1 - dec) * 1.4);
        const ripple = 0.78 + 0.22 * Math.abs(Math.sin(i * 0.85));
        amps.push(Math.min(1, base * ripple * envMod(u)));
      }
    }

    // Draw mirrored waveform silhouette
    ctx.beginPath();
    ctx.moveTo(0, mid);
    for (let i = 0; i < cols; i++) {
      ctx.lineTo((i + 0.5) * stepW, mid - amps[i]! * maxAmp);
    }
    for (let i = cols - 1; i >= 0; i--) {
      ctx.lineTo((i + 0.5) * stepW, mid + amps[i]! * maxAmp);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cyan Dual-Layer transient / body overlay when Layer > 0
    if (layer > 0.02) {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.88)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < cols; i++) {
        const u = i / cols;
        const uS = rev ? 1 - u : u;
        const la = Math.pow(1 - uS, 2.2) * layer * maxAmp * 0.92;
        const y = mid - Math.sin(i * 1.15) * la;
        if (i === 0) ctx.moveTo(0, y);
        else ctx.lineTo((i + 0.5) * stepW, y);
      }
      ctx.stroke();
    }
  }

  private renderRows(): void {
    const frag = document.createDocumentFragment();
    this.state.tracks.forEach((tr, tIdx) => {
      const hits = effectiveTrackHits(tr);
      const isSel = tIdx === this.selectedTrackIdx;
      const isPoly = tr.steps !== 16;

      const row = document.createElement("div");
      row.className = `eu-row eu-kind-${tr.kind}${isSel ? " selected" : ""}${tr.mute ? " muted" : ""}`;
      row.dataset.euTrack = tr.id;

      // Left track meta: name button + inline synth/sound picker + S/M
      const meta = document.createElement("div");
      meta.className = "eu-meta";

      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "eu-track-btn";
      pick.setAttribute("aria-pressed", String(isSel));
      const pMeta = euclidPatchMeta(tr.kind, tr.synth.patch, tr.drumVoiceIdx);
      pick.innerHTML = `<span class="eu-tname">${tr.name}</span><span class="eu-ttag" title="Sound: ${pMeta.name}">${pMeta.short}</span>`;
      pick.addEventListener("click", () => {
        this.selectedTrackIdx = tIdx;
        if (tr.kind !== "drum" && this.laneMode === "vel") this.laneMode = "note";
        this.auditionStep(tr, 0);
        this.render();
      });

      const rowPatchSel = document.createElement("select");
      rowPatchSel.className = "eu-row-patch";
      rowPatchSel.setAttribute("aria-label", `${tr.name} sound`);
      rowPatchSel.title = `Change ${tr.name} synth / sound`;
      const rowPatches = euclidPatchesForKind(tr.kind);
      rowPatchSel.innerHTML = rowPatches.map((p) => `<option value="${p.id}">${p.name}</option>`).join("");
      rowPatchSel.value = pMeta.id;
      rowPatchSel.addEventListener("change", () => {
        this.selectedTrackIdx = tIdx;
        applyEuclidPatch(tr, rowPatchSel.value);
        const chosen = euclidPatchMeta(tr.kind, rowPatchSel.value, tr.drumVoiceIdx);
        this.auditionStep(tr, 0);
        this.emit();
        this.cb.onSay(`${tr.name} sound → ${chosen.name}`);
      });

      const soloBtn = document.createElement("button");
      soloBtn.type = "button";
      soloBtn.className = "solo";
      soloBtn.textContent = "S";
      soloBtn.setAttribute("aria-pressed", String(tr.solo));
      soloBtn.setAttribute("aria-label", `Solo ${tr.name}`);
      soloBtn.addEventListener("click", () => {
        tr.solo = !tr.solo;
        this.emit();
      });

      const muteBtn = document.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = "mute";
      muteBtn.textContent = "M";
      muteBtn.setAttribute("aria-pressed", String(tr.mute));
      muteBtn.setAttribute("aria-label", `Mute ${tr.name}`);
      muteBtn.addEventListener("click", () => {
        tr.mute = !tr.mute;
        this.emit();
      });

      meta.append(pick, rowPatchSel, soloBtn, muteBtn);

      // Center Euclidean controls: Steps, Pulses, Rotate
      const ctrls = document.createElement("div");
      ctrls.className = "eu-ctrls";
      const makeStepper = (
        label: string,
        val: number,
        cls: string,
        onDelta: (d: number) => void,
      ): HTMLElement => {
        const box = document.createElement("div");
        box.className = `eu-stepper${cls ? ` ${cls}` : ""}`;
        box.title = `${tr.name} ${label}`;
        const minus = document.createElement("button");
        minus.type = "button";
        minus.textContent = "−";
        minus.setAttribute("aria-label", `${tr.name} ${label} down`);
        minus.addEventListener("click", () => onDelta(-1));
        const num = document.createElement("span");
        num.textContent = String(val);
        const plus = document.createElement("button");
        plus.type = "button";
        plus.textContent = "+";
        plus.setAttribute("aria-label", `${tr.name} ${label} up`);
        plus.addEventListener("click", () => onDelta(1));
        box.append(minus, num, plus);
        return box;
      };

      ctrls.append(
        makeStepper("Steps", tr.steps, isPoly ? "poly" : "", (d) => {
          tr.steps = Math.max(1, Math.min(EUCLID_MAX_STEPS, tr.steps + d));
          if (tr.pulses > tr.steps) tr.pulses = tr.steps;
          tr.rotate = tr.rotate % tr.steps;
          this.selectedTrackIdx = tIdx;
          this.emit();
        }),
        makeStepper("Pulses", tr.pulses, "", (d) => {
          tr.pulses = Math.max(0, Math.min(tr.steps, tr.pulses + d));
          tr.overrides.fill(0);
          this.selectedTrackIdx = tIdx;
          this.emit();
        }),
        makeStepper("Rotate", tr.rotate, "", (d) => {
          tr.rotate = ((tr.rotate + d) % tr.steps + tr.steps) % tr.steps;
          this.selectedTrackIdx = tIdx;
          this.emit();
        }),
      );

      // Right: 16 step cells
      const cells = document.createElement("div");
      cells.className = "eu-cells";
      for (let i = 0; i < EUCLID_MAX_STEPS; i++) {
        const out = i >= tr.steps;
        const active = !out && Boolean(hits[i]);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `eu-cell${out ? " dim" : ""}${i % 4 === 0 ? " beat" : ""}${active ? " active" : ""}`;
        btn.disabled = out;
        btn.setAttribute("aria-pressed", String(active));
        if (active && tr.kind !== "drum") {
          const midi = scaleDegreeToMidi(tr.notes[i] ?? 0, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose);
          btn.textContent = tr.kind === "dub" ? `${KEY_NAMES[midi % 12]}m` : midiToName(midi);
        }
        const reps = tr.ratchet[i] ?? 1;
        if (active && reps > 1) {
          const badge = document.createElement("small");
          badge.textContent = `${reps}×`;
          btn.appendChild(badge);
        }
        btn.addEventListener("click", () => {
          this.selectedTrackIdx = tIdx;
          const currentlyOn = Boolean(hits[i]);
          tr.overrides[i] = currentlyOn ? -1 : 1;
          if (!currentlyOn) this.auditionStep(tr, i);
          this.emit();
        });
        cells.appendChild(btn);
      }

      row.append(meta, ctrls, cells);
      frag.appendChild(row);
    });
    this.rowsEl.replaceChildren(frag);
  }

  private renderBottom(): void {
    const tr = this.selectedTrack();
    if (!tr) return;
    const mode = this.effectiveLaneMode(tr);

    // 1. Track Sound & Synth Designer card
    const isMel = tr.kind !== "drum";
    const patches = euclidPatchesForKind(tr.kind);
    const activePatch = euclidPatchMeta(tr.kind, tr.synth.patch, tr.drumVoiceIdx);
    const patchIdx = Math.max(0, patches.findIndex((p) => p.id === activePatch.id));
    if (!tr.synth.patch) tr.synth.patch = activePatch.id;
    if (tr.synth.space === undefined) tr.synth.space = tr.kind === "bass" ? 0.18 : tr.kind === "drum" ? 0.08 : 0.56;
    if (tr.synth.tune === undefined) tr.synth.tune = 0;

    const mkRange = (
      id: string,
      label: string,
      val: number,
      min: number,
      max: number,
      step: number,
      fmt: (v: number) => string,
      onChange: (v: number) => void,
      extraClass = "",
    ): HTMLElement => {
      const wrap = document.createElement("label");
      wrap.className = extraClass ? `knob ${extraClass}` : "knob";
      const sp = document.createElement("span");
      sp.className = "knob-label";
      const out = document.createElement("output");
      out.textContent = fmt(val);
      sp.append(`${label} `, out);
      const inp = document.createElement("input");
      inp.id = id;
      inp.type = "range";
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(val);
      inp.addEventListener("input", () => {
        const v = parseFloat(inp.value);
        out.textContent = fmt(v);
        onChange(v);
        this.commitChange(`eu-slider-${id}`);
      });
      wrap.append(sp, inp);
      return wrap;
    };

    const synthHead = document.createElement("div");
    synthHead.className = "eu-card-head";
    const headRight = document.createElement("div");
    headRight.className = "eu-head-mini";
    if (isMel) {
      const octWrap = document.createElement("div");
      octWrap.className = "eu-oct-group";
      octWrap.title = "Base octave";
      const octDown = document.createElement("button");
      octDown.type = "button";
      octDown.id = "eu-oct-down";
      octDown.className = "small";
      octDown.textContent = "−";
      octDown.setAttribute("aria-label", `${tr.name} octave down`);
      octDown.addEventListener("click", () => {
        tr.baseOctave = Math.max(1, tr.baseOctave - 1);
        this.auditionStep(tr, 0);
        this.emit();
      });
      const octLbl = document.createElement("span");
      octLbl.id = "eu-oct-out";
      octLbl.textContent = `Oct ${tr.baseOctave}`;
      const octUp = document.createElement("button");
      octUp.type = "button";
      octUp.id = "eu-oct-up";
      octUp.className = "small";
      octUp.textContent = "+";
      octUp.setAttribute("aria-label", `${tr.name} octave up`);
      octUp.addEventListener("click", () => {
        tr.baseOctave = Math.min(5, tr.baseOctave + 1);
        this.auditionStep(tr, 0);
        this.emit();
      });
      octWrap.append(octDown, octLbl, octUp);
      headRight.appendChild(octWrap);
    }
    const dirBtn = document.createElement("button");
    dirBtn.type = "button";
    dirBtn.className = "small";
    dirBtn.textContent = DIRECTION_LABELS[tr.direction];
    dirBtn.title = "Step playback direction";
    dirBtn.addEventListener("click", () => {
      const idx = DIRECTIONS.indexOf(tr.direction);
      tr.direction = DIRECTIONS[(idx + 1) % DIRECTIONS.length]!;
      this.emit();
    });
    headRight.appendChild(dirBtn);
    synthHead.innerHTML = `<strong>Sound · ${tr.name}</strong>`;
    synthHead.appendChild(headRight);

    // Prominent Synth / Sound Patch picker bar: ◀ [ Patch Select ] ▶
    const patchBar = document.createElement("div");
    patchBar.className = `eu-patch-bar eu-kind-${tr.kind}`;
    const prevPatch = document.createElement("button");
    prevPatch.type = "button";
    prevPatch.id = "eu-patch-prev";
    prevPatch.className = "small";
    prevPatch.textContent = "◀";
    prevPatch.title = "Previous synth / sound";
    prevPatch.setAttribute("aria-label", "Previous sound");
    prevPatch.addEventListener("click", () => {
      const next = patches[(patchIdx - 1 + patches.length) % patches.length]!;
      applyEuclidPatch(tr, next.id);
      this.auditionStep(tr, 0);
      this.emit();
      this.cb.onSay(`${tr.name} sound → ${next.name}`);
    });

    const patchSel = document.createElement("select");
    patchSel.id = "eu-patch-select";
    patchSel.setAttribute("aria-label", `${tr.name} synth sound`);
    patchSel.innerHTML = patches.map((p) => `<option value="${p.id}">${p.name}</option>`).join("");
    patchSel.value = activePatch.id;
    patchSel.addEventListener("change", () => {
      applyEuclidPatch(tr, patchSel.value);
      const chosen = euclidPatchMeta(tr.kind, patchSel.value, tr.drumVoiceIdx);
      this.auditionStep(tr, 0);
      this.emit();
      this.cb.onSay(`${tr.name} sound → ${chosen.name}`);
    });

    const nextPatch = document.createElement("button");
    nextPatch.type = "button";
    nextPatch.id = "eu-patch-next";
    nextPatch.className = "small";
    nextPatch.textContent = "▶";
    nextPatch.title = "Next synth / sound";
    nextPatch.setAttribute("aria-label", "Next sound");
    nextPatch.addEventListener("click", () => {
      const next = patches[(patchIdx + 1) % patches.length]!;
      applyEuclidPatch(tr, next.id);
      this.auditionStep(tr, 0);
      this.emit();
      this.cb.onSay(`${tr.name} sound → ${next.name}`);
    });
    patchBar.append(prevPatch, patchSel, nextPatch);

    let waveWrap: HTMLElement | null = null;
    let waveCanvas: HTMLCanvasElement | null = null;
    const redrawWave = () => {
      if (waveCanvas && tr.kind === "drum") this.drawDrumWaveform(waveCanvas, tr);
    };

    if (!isMel) {
      waveWrap = document.createElement("div");
      waveWrap.className = "eu-wave-wrap eu-booth-hide";
      waveCanvas = document.createElement("canvas");
      waveCanvas.id = "eu-wave-canvas";
      waveCanvas.className = "eu-wave-canvas";
      waveCanvas.width = 256;
      waveCanvas.height = 36;
      const isSynthOnly =
      tr.synth.patch === "shaker" || tr.synth.patch === "perc_fm" || tr.synth.patch === "perc_wood";
    const sample = isSynthOnly ? null : (this.cb.getVoiceSample?.(tr.drumVoiceIdx) ?? null);
      const tags: string[] = [sample ? "CC0/WAV" : "SYNTH"];
      if (tr.synth.reverse) tags.push("REV");
      if ((tr.synth.layerMix ?? 0) > 0.02) tags.push(`+LAYER ${Math.round((tr.synth.layerMix ?? 0) * 100)}%`);
      const badge = document.createElement("span");
      badge.className = "eu-wave-tag";
      badge.id = "eu-wave-tag";
      badge.textContent = tags.join(" · ");
      waveWrap.append(waveCanvas, badge);
      waveWrap.addEventListener("click", () => this.auditionStep(tr, 0));
      waveWrap.title = "Drum waveform preview (click to audition)";
    }

    const knobGrid = document.createElement("div");
    knobGrid.className = "eu-knob-grid";
    if (isMel) {
      const driveLabel =
        activePatch.id === "fm_bass" || activePatch.id === "fm_bell" || activePatch.id === "fm_glass"
          ? "FM depth"
          : "Drive";
      knobGrid.append(
        mkRange("eu-k-cut", "Cutoff", tr.synth.cutoff, 0.05, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.cutoff = v)),
        mkRange("eu-k-res", "Reso", tr.synth.reso, 0, 0.92, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.reso = v)),
        mkRange("eu-k-dec", "Decay", tr.synth.decay, 0.1, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.decay = v)),
        mkRange("eu-k-drv", driveLabel, tr.synth.drive, 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.drive = v)),
        mkRange("eu-k-space", "Space", tr.synth.space, 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.space = v)),
        mkRange("eu-k-echo", "Dub echo", tr.synth.echo, 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.echo = v)),
        mkRange("eu-k-level", "Level", tr.level, 0, 1.2, 0.02, (v) => `${Math.round(v * 100)}%`, (v) => (tr.level = v), "eu-booth-hide"),
        mkRange("eu-k-shift", "Shift", tr.shiftMs, -24, 24, 1, (v) => `${v > 0 ? "+" : ""}${Math.round(v)} ms`, (v) => (tr.shiftMs = v), "eu-booth-hide"),
      );
    } else {
      const atkVal = tr.synth.attack ?? 0.5;
      const layerVal = tr.synth.layerMix ?? 0;
      knobGrid.append(
        mkRange("eu-k-tune", "Tune", tr.synth.tune, -12, 12, 1, (v) => `${v > 0 ? "+" : ""}${Math.round(v)} st`, (v) => (tr.synth.tune = v)),
        mkRange("eu-k-dec", "Decay", tr.synth.decay, 0.1, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => {
          tr.synth.decay = v;
          redrawWave();
        }),
        mkRange("eu-k-atk", "Attack", atkVal, 0, 1, 0.01, (v) => `${v >= 0.5 ? "+" : ""}${Math.round((v - 0.5) * 200)}%`, (v) => {
          tr.synth.attack = v;
          redrawWave();
        }),
        mkRange("eu-k-layer", "Layer", layerVal, 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => {
          tr.synth.layerMix = v;
          const tag = waveWrap?.querySelector("#eu-wave-tag");
          if (tag) {
            const isSynthOnly =
      tr.synth.patch === "shaker" || tr.synth.patch === "perc_fm" || tr.synth.patch === "perc_wood";
    const sample = isSynthOnly ? null : (this.cb.getVoiceSample?.(tr.drumVoiceIdx) ?? null);
            const tags: string[] = [sample ? "CC0/WAV" : "SYNTH"];
            if (tr.synth.reverse) tags.push("REV");
            if (v > 0.02) tags.push(`+LAYER ${Math.round(v * 100)}%`);
            tag.textContent = tags.join(" · ");
          }
          redrawWave();
        }),
        mkRange("eu-k-drv", "Punch", tr.synth.drive, 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.drive = v), "eu-booth-hide"),
        mkRange("eu-k-echo", "Dub echo", tr.synth.echo, 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.echo = v), "eu-booth-hide"),
        mkRange("eu-k-level", "Level", tr.level, 0, 1.2, 0.02, (v) => `${Math.round(v * 100)}%`, (v) => (tr.level = v), "eu-booth-hide"),
        mkRange("eu-k-shift", "Shift", tr.shiftMs, -24, 24, 1, (v) => `${v > 0 ? "+" : ""}${Math.round(v)} ms`, (v) => (tr.shiftMs = v), "eu-booth-hide"),
      );
    }
    const actionsRow = document.createElement("div");
    actionsRow.className = "eu-synth-actions";
    if (tr.kind === "bass") {
      const slideBtn = document.createElement("button");
      slideBtn.type = "button";
      slideBtn.className = "toggle small";
      slideBtn.textContent = tr.synth.slide ? "Slide on" : "Slide off";
      slideBtn.setAttribute("aria-pressed", String(tr.synth.slide));
      slideBtn.addEventListener("click", () => {
        tr.synth.slide = !tr.synth.slide;
        this.emit();
      });
      actionsRow.appendChild(slideBtn);
    } else if (tr.kind === "drum") {
      const revBtn = document.createElement("button");
      revBtn.type = "button";
      revBtn.id = "eu-drum-rev";
      revBtn.className = "toggle small eu-rev-btn";
      revBtn.textContent = "REV";
      revBtn.title = "Play this drum hit in reverse (great for reverse claps & open hats)";
      revBtn.setAttribute("aria-pressed", String(Boolean(tr.synth.reverse)));
      revBtn.addEventListener("click", () => {
        tr.synth.reverse = !tr.synth.reverse;
        this.auditionStep(tr, 0);
        this.emit();
        this.cb.onSay(`${tr.name} reverse ${tr.synth.reverse ? "ON" : "OFF"}`);
      });

      const rootName = KEY_NAMES[(((this.state.key + this.state.transpose) % 12) + 12) % 12] ?? "F";
      const keyLockBtn = document.createElement("button");
      keyLockBtn.type = "button";
      keyLockBtn.id = "eu-keylock-kick";
      keyLockBtn.className = "toggle small";
      keyLockBtn.textContent = this.state.keyLockKick ? `Key ${rootName}` : "Key off";
      keyLockBtn.title = "Tune kick and tom drums automatically to match the active scale key";
      keyLockBtn.setAttribute("aria-pressed", String(Boolean(this.state.keyLockKick)));
      keyLockBtn.addEventListener("click", () => {
        this.state.keyLockKick = !this.state.keyLockKick;
        this.auditionStep(tr, 0);
        this.emit();
        this.cb.onSay(
          this.state.keyLockKick
            ? `Key-lock Kick ON (${rootName} fundamental)`
            : "Key-lock Kick OFF (free drum tuning)",
        );
      });
      actionsRow.append(revBtn, keyLockBtn);
    }
    const randSoundBtn = document.createElement("button");
    randSoundBtn.type = "button";
    randSoundBtn.id = "eu-sound-rand";
    randSoundBtn.className = "small eu-sound-rand-btn";
    randSoundBtn.textContent = "🎲 Sound";
    randSoundBtn.title = "Try a different synth or drum sound for this track";
    randSoundBtn.addEventListener("click", () => {
      const next = randomizeEuclidTrackSound(tr);
      this.auditionStep(tr, 0);
      this.emit();
      this.cb.onSay(`${tr.name} → ${next.name}`);
    });
    const audBtn = document.createElement("button");
    audBtn.type = "button";
    audBtn.className = "small";
    audBtn.textContent = "Audition";
    audBtn.addEventListener("click", () => this.auditionStep(tr, 0));
    actionsRow.append(randSoundBtn, audBtn);

    if (waveWrap) {
      this.synthCardEl.replaceChildren(synthHead, patchBar, waveWrap, knobGrid, actionsRow);
      redrawWave();
    } else {
      this.synthCardEl.replaceChildren(synthHead, patchBar, knobGrid, actionsRow);
    }

    // 2. Per-Step Lane Editor
    this.laneTitleEl.textContent = `${tr.name} · ${tr.steps} steps`;
    for (const btn of this.laneTabsEl.querySelectorAll<HTMLButtonElement>("[data-eu-lane]")) {
      const lm = btn.dataset.euLane as EuclidLaneMode;
      btn.hidden = lm === "note" && tr.kind === "drum";
      btn.setAttribute("aria-pressed", String(lm === mode));
    }

    const hits = effectiveTrackHits(tr);
    const barFrag = document.createDocumentFragment();
    this.laneBarsEl.style.gridTemplateColumns = `repeat(${tr.steps}, minmax(0, 1fr))`;

    const applyBarPointer = (idx: number, colEl: HTMLElement, clientY: number, audition: boolean) => {
      const r = colEl.getBoundingClientRect();
      const norm = Math.max(0, Math.min(1, 1 - (clientY - r.top) / Math.max(1, r.height)));
      if (mode === "note") {
        const deg = Math.round(norm * 10);
        if (tr.notes[idx] !== deg) {
          tr.notes[idx] = deg;
          if (audition) this.auditionStep(tr, idx);
        }
      } else if (mode === "vel") {
        tr.vel[idx] = Math.round((0.15 + norm * 0.85) * 100) / 100;
      } else if (mode === "chance") {
        tr.chance[idx] = Math.round(norm * 20) / 20;
      } else if (mode === "ratchet") {
        tr.ratchet[idx] = Math.max(1, Math.min(4, Math.round(1 + norm * 3)));
      } else if (mode === "gate") {
        tr.gate[idx] = Math.round((0.15 + norm * 1.45) * 100) / 100;
      }
      this.emit("eu-lane");
    };

    for (let i = 0; i < tr.steps; i++) {
      const on = Boolean(hits[i]);
      let frac = 0;
      let valLabel = "";
      if (mode === "note") {
        const deg = tr.notes[i] ?? 0;
        frac = Math.min(1, (deg + 2) / 12);
        const midi = scaleDegreeToMidi(deg, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose);
        valLabel = on ? (tr.kind === "dub" ? `${KEY_NAMES[midi % 12]}m` : midiToName(midi)) : "·";
      } else if (mode === "vel") {
        const v = tr.vel[i] ?? 0.85;
        frac = v;
        valLabel = on ? `${Math.round(v * 100)}` : "·";
      } else if (mode === "chance") {
        const c = tr.chance[i] ?? 1;
        frac = c;
        valLabel = on ? `${Math.round(c * 100)}%` : "·";
      } else if (mode === "ratchet") {
        const r = tr.ratchet[i] ?? 1;
        frac = r / 4;
        valLabel = on ? `${r}×` : "·";
      } else {
        const g = tr.gate[i] ?? 0.6;
        frac = Math.min(1, g / 1.6);
        valLabel = on ? `${Math.round(g * 100)}%` : "·";
      }

      const col = document.createElement("div");
      col.className = `eu-bar-col eu-kind-${tr.kind}${on ? " on" : ""}`;
      const track = document.createElement("div");
      track.className = "eu-bar-track";
      const fill = document.createElement("div");
      fill.className = "eu-bar-fill";
      fill.style.height = `${Math.max(8, Math.round(frac * 100))}%`;
      track.appendChild(fill);
      const lbl = document.createElement("span");
      lbl.textContent = valLabel;
      col.append(track, lbl);

      track.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.draggingLane = true;
        applyBarPointer(i, track, e.clientY, true);
      });
      track.addEventListener("pointerenter", (e) => {
        if (this.draggingLane) applyBarPointer(i, track, e.clientY, false);
      });

      barFrag.appendChild(col);
    }
    this.laneBarsEl.replaceChildren(barFrag);

    // 3. Euclidean Ring SVG
    this.ringTitleEl.textContent = `E(${tr.pulses}, ${tr.steps})${tr.rotate ? ` +${tr.rotate}` : ""}`;
    const n = tr.steps;
    const accentColor =
      tr.kind === "bass" ? "#a3e635" : tr.kind === "arp" ? "#38bdf8" : tr.kind === "dub" ? "#c084fc" : "#ff7a1a";
    const pts: string[] = [];
    let dots = `<circle cx="50" cy="50" r="37" fill="none" stroke="#2a2f3a" stroke-width="1.5"/>`;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const x = 50 + Math.cos(a) * 37;
      const y = 50 + Math.sin(a) * 37;
      const h = Boolean(hits[i]);
      if (h) pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      dots += `<circle data-ring-step="${i}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${h ? 4.3 : 2.1}" fill="${h ? accentColor : "#475569"}"/>`;
    }
    const poly =
      pts.length >= 2
        ? `<polygon points="${pts.join(" ")}" fill="${accentColor}22" stroke="${accentColor}" stroke-width="1.8"/>`
        : "";
    this.ringSvgEl.innerHTML = poly + dots;

    const scale = getScale(this.state.scale);
    const scaleNotes = scale.intervals
      .slice(0, 7)
      .map((iv) => KEY_NAMES[(this.state.key + iv) % 12])
      .join(" ");
    const polyLine =
      tr.steps !== 16
        ? `Polymeter: ${tr.steps} steps over 16 shifts accents every bar.`
        : `16-step grid locked to the bar. Lower Steps for polymeters.`;
    this.ringInfoEl.innerHTML = `<div><strong>${polyLine}</strong></div><div class="eu-scale-readout">${KEY_NAMES[this.state.key]} ${scale.name}: ${scaleNotes}</div>`;
  }
}
