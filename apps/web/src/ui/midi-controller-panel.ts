// Interactive MIDI Controller Drawer UI for M-Audio Oxygen Pro Mini & universal USB MIDI controllers.
// Mirrors the 8 RGB Pads (Bank A / Bank B), 4 Knobs, 4 Faders, and Transport buttons with
// live MIDI Monitor, 1-click MIDI Learn, 8-step Quick Calibrate, and mouse-testable controls.

import {
  formatMidiNote,
  type MidiActivityEvent,
  type MidiControllerEngine,
  type MidiControllerMapping,
  type MidiControllerPort,
  type MidiControllerPresetId,
  type MidiKeysMode,
  type MidiLearnTarget,
  type MidiPadRole,
} from "../midi-controller";

export interface MidiPanelContextInfo {
  padLabels: readonly string[]; // 16 labels (Bank A 0..7, Bank B 8..15)
  knobLabels: readonly string[]; // 4 labels
  faderLabels: readonly string[]; // 4 labels
  knobValues: readonly number[]; // 4 normalized 0..1 values
  faderValues: readonly number[]; // 4 normalized 0..1 values
}

export interface MidiControllerPanelCallbacks {
  getContextInfo(): MidiPanelContextInfo;
  onSay(msg: string): void;
}

export class MidiControllerPanel {
  private bankB = false;
  private ports: MidiControllerPort[] = [];
  private activeNames: string[] = [];
  private learnTarget: MidiLearnTarget | null = null;
  private wizardRemaining = 0;
  private lastActivity = "Waiting for MIDI input (or click pads/sliders below to test)";
  private padFlashTimers = new Map<number, ReturnType<typeof setTimeout>>();

  private readonly statusPill: HTMLElement;
  private readonly portSelect: HTMLSelectElement;
  private readonly presetSelect: HTMLSelectElement;
  private readonly roleSelect: HTMLSelectElement;
  private readonly keysModeSelect: HTMLSelectElement;
  private readonly scaleLockCheck: HTMLInputElement;
  private readonly ledOutCheck: HTMLInputElement;
  private readonly monitorEl: HTMLElement;
  private readonly monitorCancelBtn: HTMLButtonElement;
  private readonly bankABtn: HTMLButtonElement;
  private readonly bankBBtn: HTMLButtonElement;
  private readonly padsGrid: HTMLElement;
  private readonly knobsList: HTMLElement;
  private readonly fadersList: HTMLElement;
  private readonly transportRow: HTMLElement;
  private readonly triggerBtn: HTMLButtonElement;
  private readonly triggerLabel: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly engine: MidiControllerEngine,
    private readonly cb: MidiControllerPanelCallbacks,
  ) {
    this.statusPill = root.querySelector<HTMLElement>("#mc-status-pill")!;
    this.portSelect = root.querySelector<HTMLSelectElement>("#mc-port")!;
    this.presetSelect = root.querySelector<HTMLSelectElement>("#mc-preset")!;
    this.roleSelect = root.querySelector<HTMLSelectElement>("#mc-pad-role")!;
    this.keysModeSelect = root.querySelector<HTMLSelectElement>("#mc-keys-mode")!;
    this.scaleLockCheck = root.querySelector<HTMLInputElement>("#mc-keys-scale")!;
    this.ledOutCheck = root.querySelector<HTMLInputElement>("#mc-led-out")!;
    this.monitorEl = root.querySelector<HTMLElement>("#mc-monitor-text")!;
    this.monitorCancelBtn = root.querySelector<HTMLButtonElement>("#mc-learn-cancel")!;
    this.bankABtn = root.querySelector<HTMLButtonElement>("#mc-bank-a")!;
    this.bankBBtn = root.querySelector<HTMLButtonElement>("#mc-bank-b")!;
    this.padsGrid = root.querySelector<HTMLElement>("#mc-pads")!;
    this.knobsList = root.querySelector<HTMLElement>("#mc-knobs")!;
    this.fadersList = root.querySelector<HTMLElement>("#mc-faders")!;
    this.transportRow = root.querySelector<HTMLElement>("#mc-transport")!;
    this.triggerBtn = document.querySelector<HTMLButtonElement>("#midi-ctrl-btn")!;
    this.triggerLabel = document.querySelector<HTMLElement>("#midi-ctrl-label")!;

    this.bind();
    this.render();
  }

  private bind(): void {
    this.root.querySelector("#mc-refresh")?.addEventListener("click", () => {
      void this.connectMidi(true);
    });
    this.portSelect.addEventListener("change", () => {
      this.engine.selectPort(this.portSelect.value || "all");
      this.render();
    });
    this.presetSelect.addEventListener("change", () => {
      const val = this.presetSelect.value as MidiControllerPresetId;
      if (val !== "custom") {
        this.engine.setPreset(val);
        this.cb.onSay(`MIDI preset loaded: ${this.presetSelect.selectedOptions[0]?.textContent ?? val}`);
      }
      this.render();
    });
    this.roleSelect.addEventListener("change", () => {
      this.engine.updateOptions({ padRole: (this.roleSelect.value as MidiPadRole) || "dj_live" });
      this.render();
    });
    this.keysModeSelect.addEventListener("change", () => {
      const mode = (this.keysModeSelect.value as MidiKeysMode) || "play";
      this.engine.updateOptions({ keysMode: mode });
      this.cb.onSay(
        mode === "transpose"
          ? "32 Mini-Keys set to Live Transpose (C3 = 0 st, shifts entire Euclid groove)."
          : mode === "play"
            ? "32 Mini-Keys set to Play Euclid Synth."
            : "32 Mini-Keys muted.",
      );
    });
    this.scaleLockCheck.addEventListener("change", () => {
      this.engine.updateOptions({ keysScaleLock: this.scaleLockCheck.checked });
    });
    this.ledOutCheck.addEventListener("change", () => {
      this.engine.updateOptions({ ledFeedback: this.ledOutCheck.checked });
    });
    this.root.querySelector("#mc-calibrate")?.addEventListener("click", () => {
      this.engine.startQuickCalibrate();
    });
    this.root.querySelector("#mc-reset")?.addEventListener("click", () => {
      this.engine.resetToDefaults();
      this.cb.onSay("Reset MIDI controller mapping to M-Audio Oxygen Pro Mini defaults.");
    });
    this.monitorCancelBtn.addEventListener("click", () => {
      this.engine.cancelLearn();
    });
    this.bankABtn.addEventListener("click", () => {
      this.bankB = false;
      this.render();
    });
    this.bankBBtn.addEventListener("click", () => {
      this.bankB = true;
      this.render();
    });
  }

  async connectMidi(announce = false): Promise<void> {
    if (!this.engine.supported) {
      this.statusPill.textContent = "Chrome / Edge required for USB MIDI";
      this.statusPill.dataset.state = "unsupported";
      if (announce) this.cb.onSay("Web MIDI requires Chrome or Edge over HTTPS / localhost.");
      return;
    }
    try {
      const ports = await this.engine.connect();
      if (announce) {
        this.cb.onSay(
          ports.length > 0
            ? `MIDI ready: ${ports.map((p) => p.name).join(", ")}`
            : "No USB MIDI controller found yet. Plug in Oxygen Pro Mini via USB-C and it will auto-connect.",
        );
      }
    } catch {
      this.statusPill.textContent = "MIDI permission denied";
      this.statusPill.dataset.state = "unsupported";
    }
  }

  onPortsChange(ports: MidiControllerPort[], activeNames: string[]): void {
    this.ports = ports;
    this.activeNames = activeNames;
    this.renderPorts();
  }

  onMappingChange(_mapping: MidiControllerMapping): void {
    this.render();
  }

  onLearnChange(target: MidiLearnTarget | null, wizardRemaining: number): void {
    this.learnTarget = target;
    this.wizardRemaining = wizardRemaining;
    this.render();
  }

  onActivity(ev: MidiActivityEvent): void {
    this.lastActivity = ev.mappedLabel ? `${ev.rawLabel} → ${ev.mappedLabel}` : ev.rawLabel;
    if (!this.learnTarget) {
      this.monitorEl.textContent = this.lastActivity;
    }

    // Pulse the devbar button LED on any MIDI traffic
    this.triggerBtn.classList.remove("mc-pulse");
    void this.triggerBtn.offsetWidth;
    this.triggerBtn.classList.add("mc-pulse");

    if (ev.kind === "pad" && typeof ev.index === "number") {
      const btn = this.padsGrid.querySelector<HTMLElement>(`[data-mc-pad="${ev.index}"]`);
      if (btn) {
        const prev = this.padFlashTimers.get(ev.index);
        if (prev) clearTimeout(prev);
        if (ev.pressed) {
          btn.classList.add("hit");
          this.padFlashTimers.set(
            ev.index,
            setTimeout(() => btn.classList.remove("hit"), 220),
          );
        } else {
          btn.classList.remove("hit");
        }
      }
    } else if (ev.kind === "knob" && typeof ev.index === "number" && typeof ev.value === "number") {
      const inp = this.knobsList.querySelector<HTMLInputElement>(`[data-mc-knob="${ev.index}"]`);
      const out = this.knobsList.querySelector<HTMLElement>(`[data-mc-knob-out="${ev.index}"]`);
      if (inp && document.activeElement !== inp) inp.value = String(ev.value);
      if (out) out.textContent = `${Math.round(ev.value * 100)}%`;
    } else if (ev.kind === "fader" && typeof ev.index === "number" && typeof ev.value === "number") {
      const inp = this.fadersList.querySelector<HTMLInputElement>(`[data-mc-fader="${ev.index}"]`);
      const out = this.fadersList.querySelector<HTMLElement>(`[data-mc-fader-out="${ev.index}"]`);
      if (inp && document.activeElement !== inp) inp.value = String(ev.value);
      if (out) out.textContent = `${Math.round(ev.value * 100)}%`;
    }
  }

  private renderPorts(): void {
    const oxygen = this.ports.find((p) => p.isOxygen);
    const hasDevices = this.activeNames.length > 0;
    if (!this.engine.supported) {
      this.statusPill.textContent = "Web MIDI unavailable (use Chrome / Edge)";
      this.statusPill.dataset.state = "unsupported";
    } else if (oxygen) {
      this.statusPill.textContent = `Connected: ${oxygen.name}`;
      this.statusPill.dataset.state = "connected";
    } else if (hasDevices) {
      this.statusPill.textContent = `Connected: ${this.activeNames[0]}${this.activeNames.length > 1 ? ` (+${this.activeNames.length - 1})` : ""}`;
      this.statusPill.dataset.state = "connected";
    } else {
      this.statusPill.textContent = "Waiting for USB MIDI (plug in Oxygen Pro Mini)";
      this.statusPill.dataset.state = "idle";
    }

    this.triggerBtn.dataset.connected = String(hasDevices);
    this.triggerLabel.textContent = oxygen ? "MIDI · Oxygen" : hasDevices ? `MIDI · ${this.activeNames.length}` : "MIDI";

    const cur = this.engine.currentPortId;
    const opts = [
      `<option value="all">Auto: All MIDI inputs (${this.ports.length})</option>`,
      ...this.ports.map((p) => `<option value="${p.id}">${p.name}</option>`),
    ];
    this.portSelect.innerHTML = opts.join("");
    this.portSelect.value = this.ports.some((p) => p.id === cur) ? cur : "all";
  }

  private describeLearnTarget(t: MidiLearnTarget): string {
    const ctx = this.cb.getContextInfo();
    if (t.kind === "pad") return `Hit physical Pad ${t.idx + 1} (${ctx.padLabels[t.idx] ?? `Pad ${t.idx + 1}`}) on your controller…`;
    if (t.kind === "knob") return `Twist Knob ${t.idx + 1} (${ctx.knobLabels[t.idx] ?? `Knob ${t.idx + 1}`}) on your controller…`;
    if (t.kind === "fader") return `Move Fader ${t.idx + 1} (${ctx.faderLabels[t.idx] ?? `Fader ${t.idx + 1}`}) on your controller…`;
    return `Press the ${t.cmd.toUpperCase()} button on your controller…`;
  }

  render(): void {
    const m = this.engine.currentMapping;
    const ctx = this.cb.getContextInfo();

    this.renderPorts();
    this.presetSelect.value = m.presetId;
    this.roleSelect.value = m.padRole;
    this.keysModeSelect.value = this.engine.effectiveKeysMode;
    this.scaleLockCheck.checked = m.keysScaleLock;
    this.ledOutCheck.checked = m.ledFeedback !== false;
    this.bankABtn.setAttribute("aria-pressed", String(!this.bankB));
    this.bankBBtn.setAttribute("aria-pressed", String(this.bankB));

    if (this.learnTarget) {
      const stepInfo = this.wizardRemaining > 0 ? ` (${8 - this.wizardRemaining}/8)` : "";
      this.monitorEl.textContent = `MIDI LEARN${stepInfo}: ${this.describeLearnTarget(this.learnTarget)}`;
      this.monitorEl.dataset.learning = "true";
      this.monitorCancelBtn.hidden = false;
    } else {
      this.monitorEl.textContent = this.lastActivity;
      this.monitorEl.dataset.learning = "false";
      this.monitorCancelBtn.hidden = true;
    }

    // 1. 8 RGB Pads (Bank A: 0..7, Bank B: 8..15)
    // Display top row 5-8 and bottom row 1-4 (matching physical Oxygen Pro Mini 4x2 pad layout!)
    const base = this.bankB ? 8 : 0;
    const order = [base + 4, base + 5, base + 6, base + 7, base + 0, base + 1, base + 2, base + 3];
    const padFrag = document.createDocumentFragment();
    for (const idx of order) {
      const note = m.padNotes[idx] ?? 36 + idx;
      const label = ctx.padLabels[idx] ?? `Pad ${idx + 1}`;
      const learningThis = this.learnTarget?.kind === "pad" && this.learnTarget.idx === idx;
      const cell = document.createElement("div");
      cell.className = `mc-pad${idx >= base + 4 ? " top-row" : " bot-row"}${learningThis ? " learning" : ""}`;
      cell.dataset.mcPad = String(idx);

      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "mc-pad-hit";
      trigger.innerHTML = `<span class="mc-pad-num">P${idx + 1} · ${formatMidiNote(note)}</span><strong class="mc-pad-lbl">${label}</strong>`;
      trigger.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.engine.simulatePad(idx, true, 0.92);
      });
      const release = () => this.engine.simulatePad(idx, false);
      trigger.addEventListener("pointerup", release);
      trigger.addEventListener("pointerleave", release);
      trigger.addEventListener("pointercancel", release);

      const learnBtn = document.createElement("button");
      learnBtn.type = "button";
      learnBtn.className = "mc-learn-mini";
      learnBtn.textContent = learningThis ? "…" : "L";
      learnBtn.title = `MIDI Learn Pad ${idx + 1}`;
      learnBtn.setAttribute("aria-label", `Learn Pad ${idx + 1}`);
      learnBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (learningThis) this.engine.cancelLearn();
        else this.engine.startLearn({ kind: "pad", idx });
      });

      cell.append(trigger, learnBtn);
      padFrag.appendChild(cell);
    }
    this.padsGrid.replaceChildren(padFrag);

    // 2. 4 Knobs
    const knobFrag = document.createDocumentFragment();
    for (let i = 0; i < 4; i++) {
      const cc = m.knobCCs[i] ?? 74;
      const val = ctx.knobValues[i] ?? 0.5;
      const label = ctx.knobLabels[i] ?? `Knob ${i + 1}`;
      const learningThis = this.learnTarget?.kind === "knob" && this.learnTarget.idx === i;
      const row = document.createElement("div");
      row.className = `mc-cc-row${learningThis ? " learning" : ""}`;
      row.innerHTML =
        `<div class="mc-cc-head">` +
        `<span class="mc-cc-name"><strong>K${i + 1}</strong> ${label}</span>` +
        `<span class="mc-cc-tag">CC ${cc}</span>` +
        `<output class="mono-out" data-mc-knob-out="${i}">${Math.round(val * 100)}%</output>` +
        `<button type="button" class="small mc-learn-btn" data-mc-learn-knob="${i}">${learningThis ? "Listening…" : "Learn"}</button>` +
        `</div>` +
        `<input type="range" min="0" max="1" step="0.01" value="${val}" data-mc-knob="${i}" aria-label="Knob ${i + 1} ${label}" />`;
      const inp = row.querySelector<HTMLInputElement>(`[data-mc-knob="${i}"]`)!;
      inp.addEventListener("input", () => this.engine.simulateKnob(i, parseFloat(inp.value)));
      row.querySelector(`[data-mc-learn-knob="${i}"]`)!.addEventListener("click", () => {
        if (learningThis) this.engine.cancelLearn();
        else this.engine.startLearn({ kind: "knob", idx: i });
      });
      knobFrag.appendChild(row);
    }
    this.knobsList.replaceChildren(knobFrag);

    // 3. 4 Faders
    const faderFrag = document.createDocumentFragment();
    for (let i = 0; i < 4; i++) {
      const cc = m.faderCCs[i] ?? 12 + i;
      const val = ctx.faderValues[i] ?? 0.5;
      const label = ctx.faderLabels[i] ?? `Fader ${i + 1}`;
      const learningThis = this.learnTarget?.kind === "fader" && this.learnTarget.idx === i;
      const row = document.createElement("div");
      row.className = `mc-cc-row${learningThis ? " learning" : ""}`;
      row.innerHTML =
        `<div class="mc-cc-head">` +
        `<span class="mc-cc-name"><strong>F${i + 1}</strong> ${label}</span>` +
        `<span class="mc-cc-tag">CC ${cc}</span>` +
        `<output class="mono-out" data-mc-fader-out="${i}">${Math.round(val * 100)}%</output>` +
        `<button type="button" class="small mc-learn-btn" data-mc-learn-fader="${i}">${learningThis ? "Listening…" : "Learn"}</button>` +
        `</div>` +
        `<input type="range" min="0" max="1" step="0.01" value="${val}" data-mc-fader="${i}" aria-label="Fader ${i + 1} ${label}" />`;
      const inp = row.querySelector<HTMLInputElement>(`[data-mc-fader="${i}"]`)!;
      inp.addEventListener("input", () => this.engine.simulateFader(i, parseFloat(inp.value)));
      row.querySelector(`[data-mc-learn-fader="${i}"]`)!.addEventListener("click", () => {
        if (learningThis) this.engine.cancelLearn();
        else this.engine.startLearn({ kind: "fader", idx: i });
      });
      faderFrag.appendChild(row);
    }
    this.fadersList.replaceChildren(faderFrag);

    // 4. Transport & Mod Wheel strip
    const learnPlay = this.learnTarget?.kind === "transport" && this.learnTarget.cmd === "play";
    const learnStop = this.learnTarget?.kind === "transport" && this.learnTarget.cmd === "stop";
    this.transportRow.innerHTML =
      `<span class="mc-tr-item">Play: <code>CC ${m.playCC}</code> / Mackie 94 <button type="button" class="small mc-learn-btn" id="mc-learn-play">${learnPlay ? "Listening…" : "Learn"}</button></span>` +
      `<span class="mc-tr-item">Stop: <code>CC ${m.stopCC}</code> / Mackie 93 <button type="button" class="small mc-learn-btn" id="mc-learn-stop">${learnStop ? "Listening…" : "Learn"}</button></span>` +
      `<span class="mc-tr-item">Mod Wheel (<code>CC ${m.modWheelCC}</code>) → <strong>RMX Scene FX Riser</strong></span>`;
    this.transportRow.querySelector("#mc-learn-play")?.addEventListener("click", () => {
      if (learnPlay) this.engine.cancelLearn();
      else this.engine.startLearn({ kind: "transport", cmd: "play" });
    });
    this.transportRow.querySelector("#mc-learn-stop")?.addEventListener("click", () => {
      if (learnStop) this.engine.cancelLearn();
      else this.engine.startLearn({ kind: "transport", cmd: "stop" });
    });
  }
}
