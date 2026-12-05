// Euclid: Euclidean drum + melody sequencer panel controller for undeck5.
// Inspired by omniGRID's non-destructive Euclidean rows, scale-locked melodic
// discovery, per-step parameter lanes, hardware shuffle profiles, and .mid export,
// backed by 3 built-in stereo club synths + drum voices right inside EngineHost.

import {
  effectiveTrackHits,
  EUCLID_MAX_STEPS,
  EUCLID_PRESETS,
  EUCLID_SHUFFLES,
  exportEuclidMidi,
  getScale,
  KEY_NAMES,
  midiToName,
  mutateEuclidMelody,
  randomizeTrackLane,
  scaleChordMidiNotes,
  scaleDegreeToMidi,
  SCALES,
  type EuclidDirection,
  type EuclidLaneMode,
  type EuclidShuffleId,
  type EuclidState,
  type EuclidTrack,
  type ScaleId,
} from "../euclid";

export interface EuclidPanelCallbacks {
  onStateChange: (state: EuclidState) => void;
  onPresetBpm: (bpm: number) => void;
  onAudition: (payload: Record<string, unknown>) => void;
  onSay: (msg: string) => void;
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
    this.bind();
    this.render();
  }

  getState(): EuclidState {
    return this.state;
  }

  setState(next: EuclidState, notify = true): void {
    this.state = next;
    this.selectedTrackIdx = Math.min(this.selectedTrackIdx, Math.max(0, next.tracks.length - 1));
    this.render();
    if (notify) this.cb.onStateChange(this.state);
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
        const chordNotes: Array<[number, number, number]> = [];
        for (let i = 0; i < tr.steps; i++) {
          const deg = tr.notes[i] ?? 0;
          const m = scaleDegreeToMidi(deg, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose);
          midiNotes.push(m);
          chordNotes.push(
            tr.kind === "dub"
              ? scaleChordMidiNotes(deg, this.state.key, this.state.scale, tr.baseOctave, this.state.transpose)
              : [m, m + 3, m + 7],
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
          synth: { ...tr.synth },
        };
      }),
    };
  }

  /** Updates polymetric playhead cells on every row and the Euclidean ring dot. */
  setPlayhead(absStep: number): void {
    if (absStep === this.lastAbsStep) return;
    this.lastAbsStep = absStep;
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
      this.state = preset.create();
      this.cb.onPresetBpm(preset.bpm);
      this.emit();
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

  private emit(): void {
    this.render();
    this.cb.onStateChange(this.state);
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
      synth: tr.synth,
    });
  }

  render(): void {
    this.presetEl.value = this.state.presetId;
    this.keyEl.value = String(this.state.key);
    this.scaleEl.value = this.state.scale;
    this.shuffleEl.value = this.state.shuffleId;
    this.transposeOut.textContent = `${this.state.transpose > 0 ? "+" : ""}${this.state.transpose} st`;

    this.renderRows();
    this.renderBottom();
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

      // Left track meta: name + badge + M/S
      const meta = document.createElement("div");
      meta.className = "eu-meta";

      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "eu-track-btn";
      pick.setAttribute("aria-pressed", String(isSel));
      const tag = tr.kind === "drum" ? (isPoly ? `POLY ${tr.steps}` : "DRUM") : tr.kind === "bass" ? "SYNTH" : tr.kind === "arp" ? "ARP" : "STAB";
      pick.innerHTML = `<span class="eu-tname">${tr.name}</span><span class="eu-ttag">${tag}</span>`;
      pick.addEventListener("click", () => {
        this.selectedTrackIdx = tIdx;
        if (tr.kind !== "drum" && this.laneMode === "vel") this.laneMode = "note";
        this.auditionStep(tr, 0);
        this.render();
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

      meta.append(pick, soloBtn, muteBtn);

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

    // 1. Track sound & timing controls card
    const isMel = tr.kind !== "drum";
    const mkRange = (
      id: string,
      label: string,
      val: number,
      min: number,
      max: number,
      step: number,
      fmt: (v: number) => string,
      onChange: (v: number) => void,
    ): HTMLElement => {
      const wrap = document.createElement("label");
      wrap.className = "knob";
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
        this.cb.onStateChange(this.state);
      });
      wrap.append(sp, inp);
      return wrap;
    };

    const synthHead = document.createElement("div");
    synthHead.className = "eu-card-head";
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
    synthHead.innerHTML = `<strong>${tr.name}</strong>`;
    synthHead.appendChild(dirBtn);

    const knobGrid = document.createElement("div");
    knobGrid.className = "eu-knob-grid";
    knobGrid.append(
      mkRange("eu-k-level", "Level", tr.level, 0, 1.2, 0.02, (v) => `${Math.round(v * 100)}%`, (v) => (tr.level = v)),
      mkRange("eu-k-shift", "Shift", tr.shiftMs, -24, 24, 1, (v) => `${v > 0 ? "+" : ""}${Math.round(v)} ms`, (v) => (tr.shiftMs = v)),
    );
    if (isMel) {
      knobGrid.append(
        mkRange("eu-k-cut", "Cutoff", tr.synth.cutoff, 0.05, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.cutoff = v)),
        mkRange("eu-k-res", "Reso", tr.synth.reso, 0, 0.92, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.reso = v)),
        mkRange("eu-k-dec", "Decay", tr.synth.decay, 0.1, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.decay = v)),
        mkRange("eu-k-echo", "Dub echo", tr.synth.echo, 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => (tr.synth.echo = v)),
      );
    }
    const actionsRow = document.createElement("div");
    actionsRow.className = "eu-synth-actions";
    if (tr.kind === "bass") {
      const slideBtn = document.createElement("button");
      slideBtn.type = "button";
      slideBtn.className = "toggle small";
      slideBtn.textContent = tr.synth.slide ? "Acid slide on" : "Acid slide off";
      slideBtn.setAttribute("aria-pressed", String(tr.synth.slide));
      slideBtn.addEventListener("click", () => {
        tr.synth.slide = !tr.synth.slide;
        this.emit();
      });
      actionsRow.appendChild(slideBtn);
    }
    const audBtn = document.createElement("button");
    audBtn.type = "button";
    audBtn.className = "small";
    audBtn.textContent = "Audition";
    audBtn.addEventListener("click", () => this.auditionStep(tr, 0));
    actionsRow.appendChild(audBtn);

    this.synthCardEl.replaceChildren(synthHead, knobGrid, actionsRow);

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
      this.emit();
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
