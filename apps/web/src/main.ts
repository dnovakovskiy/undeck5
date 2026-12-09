import "./style.css";
import "./ui-v2.css";
import { midiSupported } from "./clock/midi";
import { AudioEngine, type AudioState, type EngineMode, type EngineStatus } from "./engine/audio-engine";
import {
  applyAutoFill,
  clearAllVoiceFx,
  cloneVoiceFxMap,
  defaultVoiceFxMap,
  GROOVE_TEMPLATES,
  humanizePattern,
  isGroupEchoActive,
  mutatePattern,
  toggleGroupFx,
  type VoiceFxKind,
  type VoiceFxMap,
} from "./groove";
import { applyKitToSpec, DEFAULT_PRESET, KITS, PRESETS } from "./presets";
import { setupPwa } from "./pwa";
import {
  BAR_IDS,
  BPM_MAX,
  BPM_MIN,
  cloneSpec,
  cycleStep,
  decodeCode,
  decodeHash,
  EMPTY_STEPS,
  encodeCode,
  normalizeSteps,
  parsePatternInput,
  sanitize,
  setStep,
  setStepsForBar,
  specBytes,
  STEP_COUNT,
  stepsForBar,
  toggleAccent,
  toggleFlam,
  type BarId,
  type PatternSpec,
  type StepChar,
  type VariationCode,
  type VoiceSpec,
} from "./spec";
import { loadString, saveString } from "./storage";
import { ClockPanel, type SourceKind } from "./ui/clock-panel";
import { defaultDjsSpec, DjsPanel } from "./ui/djs-panel";
import { Grid } from "./ui/grid";
import { HowToExplainer } from "./ui/how-to";
import { formatDb, Meter } from "./ui/meter";
import { RmxPanel } from "./ui/rmx-panel";
import { SampleBankController } from "./ui/sample-bank";
import { EuclidPanelController } from "./ui/euclid-panel";
import {
  formatMidiNote,
  MidiControllerEngine,
  quantizeMidiToScale,
  type MidiPadLedState,
} from "./midi-controller";
import { MidiControllerPanel, type MidiPanelContextInfo } from "./ui/midi-controller-panel";
import {
  applyEuclidPatch,
  CC0_KITS,
  defaultEuclidState,
  defaultMasterBusFeel,
  defaultMasterMixer,
  EUCLID_PRESETS,
  EUCLID_SHUFFLES,
  euclidPatchesForKind,
  mutateEuclidMelody,
  SCALES,
  type Cc0KitId,
  type EuclidDirection,
  type EuclidShuffleId,
  type EuclidState,
  type EuclidTrack,
  type MasterBusFeel,
  type MasterDeckChannel,
  type MasterMixerState,
  type ScaleId,
} from "./euclid";
import { template } from "./ui/template";
import {
  defaultTraktorSpec,
  TraktorPanel,
  type BuildupMacroId,
  type TraktorStemId,
} from "./ui/traktor-panel";
import { CONTROL_LABELS, DRUM_LABELS, VOICES, voiceInfo, type ControlId, type VoiceId } from "./voices";

// ---- environment ----

const SINGLE = __P5_SINGLE__;
const bridgeOk = !SINGLE && typeof WebSocket === "function";
const midiOk = !SINGLE && midiSupported();

// ---- state ----

// Purge legacy auto-persisted pattern key so opening a fresh build never loads unsaved edits.
saveString("pattern", null);

interface SavedSession {
  v: 1;
  trCode: string;
  trkCode?: string;
  djsCode: string;
  presetId: string;
  kitId: string;
  voiceFxLevel: number;
  powerTr: boolean;
  powerTraktor?: boolean;
  powerEuclid?: boolean;
  powerDjs: boolean;
  powerRmx: boolean;
  euclidState?: EuclidState;
  masterMixer?: MasterMixerState;
  masterBusFeel?: MasterBusFeel;
  manualDeckMix: boolean;
}

interface HistoryEntry {
  spec: PatternSpec;
  traktorSpec?: PatternSpec;
  djsSpec?: PatternSpec;
  djsEditBank?: BarId;
  presetId: string;
  kitId: string;
  grooveId?: string;
  humanize?: number;
  voiceFx?: VoiceFxMap;
  voiceFxLevel?: number;
  powerTr?: boolean;
  powerTraktor?: boolean;
  powerEuclid?: boolean;
  powerDjs?: boolean;
  powerRmx?: boolean;
  manualDeckMix?: boolean;
  euclidJson?: string;
  masterMixer?: MasterMixerState;
  masterBusFeel?: MasterBusFeel;
}

function findMatchingPresetId(s: PatternSpec): string {
  const code = encodeCode(s);
  return PRESETS.find((p) => encodeCode(p.spec()) === code)?.id ?? "";
}

function initialEditBar(s: PatternSpec): BarId {
  if (s.variation === 1) return "b";
  if (s.variation === 3) return "c";
  if (s.variation === 4) return "d";
  return "a";
}

function loadInitialSession(): {
  tr: PatternSpec;
  trk: PatternSpec;
  djs: PatternSpec;
  presetId?: string;
  kitId?: string;
  vfxLevel: number;
  pTr: boolean;
  pTrk: boolean;
  pDjs: boolean;
  pRmx: boolean;
  manualMix: boolean;
  saved: boolean;
} {
  let rawHash = "";
  try {
    rawHash = location.hash;
  } catch {
    /* no usable location */
  }
  const hadInitialHash = rawHash.length > 1;
  const fromHash = hadInitialHash ? decodeHash(rawHash) : null;
  if (fromHash) {
    const trk = defaultTraktorSpec();
    trk.bpm = fromHash.bpm;
    trk.render = { ...fromHash.render };
    const djs = defaultDjsSpec();
    djs.bpm = fromHash.bpm;
    djs.render = { ...fromHash.render };
    return {
      tr: fromHash,
      trk,
      djs,
      vfxLevel: 0.72,
      pTr: true,
      pTrk: false,
      pDjs: false,
      pRmx: true,
      manualMix: false,
      saved: false,
    };
  }
  if (!hadInitialHash) {
    const rawSaved = loadString("saved-session");
    if (rawSaved) {
      try {
        const parsed = JSON.parse(rawSaved) as Partial<SavedSession>;
        const tr = parsed.trCode ? decodeCode(parsed.trCode) : null;
        if (tr) {
          const trk = (parsed.trkCode ? decodeCode(parsed.trkCode) : null) ?? defaultTraktorSpec();
          trk.bpm = tr.bpm;
          trk.render = { ...tr.render };
          const djs = (parsed.djsCode ? decodeCode(parsed.djsCode) : null) ?? defaultDjsSpec();
          djs.bpm = tr.bpm;
          djs.render = { ...tr.render };
          return {
            tr,
            trk,
            djs,
            presetId: typeof parsed.presetId === "string" ? parsed.presetId : undefined,
            kitId: typeof parsed.kitId === "string" ? parsed.kitId : undefined,
            vfxLevel: typeof parsed.voiceFxLevel === "number" ? parsed.voiceFxLevel : 0.72,
            pTr: parsed.powerTr !== false,
            pTrk: Boolean(parsed.powerTraktor),
            pDjs: Boolean(parsed.powerDjs),
            pRmx: parsed.powerRmx !== false,
            manualMix: Boolean(parsed.manualDeckMix),
            saved: true,
          };
        }
      } catch {
        saveString("saved-session", null);
      }
    }
  }
  const tr = DEFAULT_PRESET.spec();
  const trk = defaultTraktorSpec();
  trk.bpm = tr.bpm;
  trk.render = { ...tr.render };
  const djs = defaultDjsSpec();
  djs.bpm = tr.bpm;
  djs.render = { ...tr.render };
  return {
    tr,
    trk,
    djs,
    vfxLevel: 0.72,
    pTr: true,
    pTrk: false,
    pDjs: false,
    pRmx: true,
    manualMix: false,
    saved: false,
  };
}

const startup = loadInitialSession();
let spec: PatternSpec = startup.tr;
let traktorSpec: PatternSpec = startup.trk;
let djsSpec: PatternSpec = startup.djs;
let activePresetId = startup.presetId ?? findMatchingPresetId(spec);
let activeKitId = startup.kitId ?? PRESETS.find((p) => p.id === activePresetId)?.kitId ?? "";
let activeGrooveId = "";
let humanizeAmount = spec.humanize;
let voiceFx: VoiceFxMap = defaultVoiceFxMap();
let voiceFxLevel = startup.vfxLevel;
let selected: VoiceId = "kick";
let flamMode = false;
let editBank: BarId = initialEditBar(spec);
let djsEditBank: BarId = initialEditBar(djsSpec);
let followBars = false;
let mixerOpen = false;
let powerTr = startup.pTr;
let powerTraktor = startup.pTrk;
let powerEuclid = false;
let powerDjs = startup.pDjs;
let powerRmx = startup.pRmx;
let masterMixer: MasterMixerState = defaultMasterMixer();
let masterBusFeel: MasterBusFeel = defaultMasterBusFeel();
if (SINGLE) masterBusFeel.kitPack = "synth";
let savedEuclidInit: EuclidState | null = null;
try {
  const rawSaved = loadString("saved-session");
  if (rawSaved) {
    const p = JSON.parse(rawSaved) as Partial<SavedSession>;
    if (typeof p.powerEuclid === "boolean") powerEuclid = p.powerEuclid;
    if (p.euclidState && Array.isArray(p.euclidState.tracks)) savedEuclidInit = p.euclidState;
    if (p.masterMixer && p.masterMixer.tr && p.masterMixer.euclid) masterMixer = p.masterMixer;
    if (p.masterBusFeel && typeof p.masterBusFeel.pump === "number") {
      masterBusFeel = {
        kitPack: SINGLE
          ? "synth"
          : CC0_KITS.some((k) => k.id === p.masterBusFeel!.kitPack)
            ? p.masterBusFeel.kitPack
            : defaultMasterBusFeel().kitPack,
        pump: Math.max(0, Math.min(1, p.masterBusFeel.pump)),
        glue: Math.max(0, Math.min(1, typeof p.masterBusFeel.glue === "number" ? p.masterBusFeel.glue : 0.45)),
      };
    }
  }
} catch { /* ignore */ }
let manualDeckMix = startup.manualMix;
let hasSavedSession = startup.saved;
let isDirty = false;
let justSavedFlash = false;
let saveFlashTimer: ReturnType<typeof setTimeout> | undefined;
let booting = true;
/** Step being heard (the playhead). */
let playingStep = -1;
let playingBar: BarId = "a";
let djsPlayingBar: BarId = "a";

function syncFxFromSpec(s: PatternSpec): void {
  humanizeAmount = s.humanize;
  for (const v of VOICES) {
    const sv = s.voices[v.id];
    voiceFx[v.id] = {
      echo: sv.echo_send > 0.05,
      reverb: sv.reverb_send > 0.05,
      filter: sv.filter_send > 0.05,
    };
  }
  editBank = initialEditBar(s);
}

function syncFxIntoSpec(s: PatternSpec): void {
  s.humanize = humanizeAmount;
  for (const v of VOICES) {
    const f = voiceFx[v.id];
    const sv = s.voices[v.id];
    sv.echo_send = f.echo ? 0.85 : 0;
    sv.reverb_send = f.reverb ? 0.85 : 0;
    sv.filter_send = f.filter ? 0.85 : 0;
  }
}

syncFxFromSpec(spec);
/** Step at the engine's render position, as posted by the audio runtime. */
let renderedStep = -1;
let playheadFrame = 0;
const undoStack: string[] = [];
const redoStack: string[] = [];
let lastCheckpoint = { key: "", at: 0 };
/** While the user is typing a tempo, renders leave the BPM field alone. */
let bpmEditing = false;

// ---- DOM ----

const app = document.getElementById("app")!;
const secure = typeof isSecureContext === "boolean" ? isSecureContext : true;
app.innerHTML = template({ single: SINGLE, bridge: bridgeOk, midi: midiOk, secure });
if (SINGLE) app.dataset.build = "single";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const themeSelect = $<HTMLSelectElement>("theme-select");
const playBtn = $<HTMLButtonElement>("play");
const bpmInput = $<HTMLInputElement>("bpm");
const tapBtn = $<HTMLButtonElement>("tap");
const bpmButtons = [...app.querySelectorAll<HTMLButtonElement>("[data-bpm]")];
const shuffle = $<HTMLInputElement>("shuffle");
const accent = $<HTMLInputElement>("accent");
const flam = $<HTMLInputElement>("flam");
const flamModeBtn = $<HTMLButtonElement>("flam-mode");
const presetSelect = $<HTMLSelectElement>("preset");
const kitSelect = $<HTMLSelectElement>("kit");
const grooveSelect = $<HTMLSelectElement>("groove-template");
const humanizeInput = $<HTMLInputElement>("humanize");
const vfxLevelInput = $<HTMLInputElement>("vfx-level");
const vfxReadout = $<HTMLOutputElement>("vfx-readout");
const undoBtn = $<HTMLButtonElement>("undo");
const saveBtn = $<HTMLButtonElement>("save-btn");
const resetBtn = $<HTMLButtonElement>("reset-btn");
const powerTrBtn = $<HTMLButtonElement>("power-tr");
const powerTrkBtn = $<HTMLButtonElement>("power-traktor");
const powerEuBtn = $<HTMLButtonElement>("power-euclid");
const powerDjsBtn = $<HTMLButtonElement>("power-djs");
const powerRmxBtn = $<HTMLButtonElement>("power-rmx");
const panelPowerTrBtn = $<HTMLButtonElement>("panel-power-tr");
const panelPowerTrkBtn = $<HTMLButtonElement>("panel-power-traktor");
const panelPowerEuBtn = $<HTMLButtonElement>("panel-power-euclid");
const panelPowerDjsBtn = $<HTMLButtonElement>("panel-power-djs");
const panelPowerRmxBtn = $<HTMLButtonElement>("panel-power-rmx");
const gain = $<HTMLInputElement>("gain");
const limiter = $<HTMLInputElement>("limiter");
const voiceControls = $<HTMLDivElement>("voice-controls");
const voiceExtra = $<HTMLDivElement>("voice-extra");
const mixerDrawer = $<HTMLDivElement>("mixer-drawer");
const lastStepSelect = $<HTMLSelectElement>("last-step");
const autoFillSelect = $<HTMLSelectElement>("auto-fill-bars");
const fillHoldBtn = $<HTMLButtonElement>("fill-hold");
const shareLink = $<HTMLInputElement>("share-link");
const shareCode = $<HTMLInputElement>("share-code");
const importInput = $<HTMLInputElement>("import");
const shareMsg = $<HTMLParagraphElement>("share-msg");

// ---- hardware visual / color schemes ----

type ThemeId = "default" | "tr-classic" | "tr-silver" | "tr-neon" | "pioneer" | "maschine";
const THEME_IDS: readonly ThemeId[] = [
  "default",
  "tr-classic",
  "tr-silver",
  "tr-neon",
  "pioneer",
  "maschine",
];
const THEME_BG: Readonly<Record<ThemeId, string>> = {
  default: "#0f1115",
  "tr-classic": "#141311",
  "tr-silver": "#cfd3da",
  "tr-neon": "#07080c",
  pioneer: "#0c0e13",
  maschine: "#12151c",
};

function applyTheme(theme: ThemeId): void {
  if (theme === "default") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme;
  }
  app.dataset.theme = theme;
  themeSelect.value = theme;
  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = THEME_BG[theme];
  const metaScheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (metaScheme) metaScheme.content = theme === "tr-silver" ? "light" : "dark";
}

const savedTheme = loadString("theme") as ThemeId | null;
applyTheme(savedTheme && THEME_IDS.includes(savedTheme) ? savedTheme : "default");
themeSelect.addEventListener("change", () => {
  const next = THEME_IDS.includes(themeSelect.value as ThemeId)
    ? (themeSelect.value as ThemeId)
    : "default";
  applyTheme(next);
  saveString("theme", next);
});

const audio = new AudioEngine({
  onState: (state, detail) => renderStatus(state, detail),
  onStep: (step) => {
    renderedStep = audio.playing ? step : -1;
    if (renderedStep < 0) playingStep = -1;
    renderPlayhead();
    if (renderedStep >= 0 && !playheadFrame) playheadFrame = requestAnimationFrame(followPlayhead);
  },
  onStatus: (status) => onEngineStatus(status),
});

type SurfaceMode = "sequencer" | "traktor" | "euclid" | "djs" | "rmx" | "booth";
type MachineId = "tr" | "traktor" | "euclid" | "djs" | "rmx";

const MACHINE_LABELS: Readonly<Record<MachineId, string>> = {
  tr: "TR DRUMS",
  traktor: "PATTERN PLAYER",
  euclid: "EUCLID",
  djs: "DJS-1000",
  rmx: "RMX-1000",
};

let surfaceMode: SurfaceMode = "sequencer";
let boothLeftDeck: "sequencer" | "traktor" | "euclid" | "djs" = "sequencer";
let boothHotkeyFocus: "left" | "rmx" = "left";
app.dataset.surface = surfaceMode;
app.dataset.boothDeck = boothLeftDeck;

function leftDeckMachine(): "tr" | "traktor" | "euclid" | "djs" {
  return boothLeftDeck === "traktor"
    ? "traktor"
    : boothLeftDeck === "euclid"
      ? "euclid"
      : boothLeftDeck === "djs"
        ? "djs"
        : "tr";
}

function viewedMachine(): MachineId {
  if (surfaceMode === "traktor") return "traktor";
  if (surfaceMode === "euclid") return "euclid";
  if (surfaceMode === "djs") return "djs";
  if (surfaceMode === "rmx") return "rmx";
  if (surfaceMode === "booth") return boothHotkeyFocus === "rmx" ? "rmx" : leftDeckMachine();
  return "tr";
}

function isMachineActive(m: MachineId): boolean {
  if (m === "tr") return powerTr;
  if (m === "traktor") return powerTraktor;
  if (m === "euclid") return powerEuclid;
  if (m === "djs") return powerDjs;
  return powerRmx;
}

function isEuclidFocused(): boolean {
  return surfaceMode === "euclid" || (surfaceMode === "booth" && boothLeftDeck === "euclid");
}

function howToMode(m: SurfaceMode): "sequencer" | "traktor" | "euclid" | "djs" | "rmx" | "booth" {
  return m;
}

/**
 * Returns the SINGLE active machine that owns keyboard hotkeys right now,
 * or `null` if the viewed machine (and, in Booth Split, both visible panels) is PASSIVE.
 * Guarantees hotkeys NEVER hit two machines at once or mutate passive/hidden machines.
 */
function resolveHotkeyMachine(): MachineId | null {
  const primary = viewedMachine();
  if (isMachineActive(primary)) return primary;
  if (surfaceMode === "booth") {
    const alt: MachineId = boothHotkeyFocus === "rmx" ? leftDeckMachine() : "rmx";
    if (isMachineActive(alt)) return alt;
  }
  return null;
}

function isDjsFocused(): boolean {
  return surfaceMode === "djs" || (surfaceMode === "booth" && boothLeftDeck === "djs");
}

function isTraktorFocused(): boolean {
  return surfaceMode === "traktor" || (surfaceMode === "booth" && boothLeftDeck === "traktor");
}

function focusedSpec(): PatternSpec {
  if (isDjsFocused()) return djsSpec;
  if (isTraktorFocused()) return traktorSpec;
  return spec;
}

function toggleVoiceFx(voice: VoiceId, fx: VoiceFxKind): void {
  checkpoint(`vfx-${voice}-${fx}`);
  voiceFx[voice][fx] = !voiceFx[voice][fx];
  commit();
}

function editVoiceSteps(voice: VoiceId, fn: (steps: string) => string): void {
  const v = spec.voices[voice];
  setStepsForBar(v, editBank, fn(stepsForBar(v, editBank)));
}

function editDjsVoiceSteps(voice: VoiceId, fn: (steps: string) => string): void {
  const v = djsSpec.voices[voice];
  setStepsForBar(v, djsEditBank, fn(stepsForBar(v, djsEditBank)));
}

function ensureSpecBarsPopulated(targetSpec: PatternSpec, upToBar: BarId): void {
  for (const voice of VOICES) {
    const sv = targetSpec.voices[voice.id];
    if (upToBar === "b" || upToBar === "c" || upToBar === "d") {
      sv.steps_b ??= normalizeSteps(sv.steps);
    }
    if (upToBar === "c" || upToBar === "d") {
      sv.steps_c ??= normalizeSteps(sv.steps);
    }
    if (upToBar === "d") {
      sv.steps_d ??= normalizeSteps(sv.steps_b ?? sv.steps);
    }
  }
}

function ensureBarsPopulated(upToBar: BarId): void {
  ensureSpecBarsPopulated(spec, upToBar);
}

function singleBarVariation(bar: BarId): VariationCode {
  return bar === "b" ? 1 : bar === "c" ? 3 : bar === "d" ? 4 : 0;
}

function selectBar(bar: BarId): void {
  checkpoint("variation-bank");
  ensureBarsPopulated(bar);
  editBank = bar;
  if (spec.variation === 5) {
    // Keep 64-step A–D chain running while inspecting/editing any bar page
  } else if (spec.variation === 2 && (bar === "a" || bar === "b")) {
    // Keep 32-step A+B chain running while inspecting/editing Bar A or Bar B
  } else {
    spec.variation = singleBarVariation(bar);
  }
  commit();
}

function selectChainVariation(target: VariationCode): void {
  checkpoint("variation-bank");
  if (target === 5) {
    ensureBarsPopulated("d");
    spec.variation = spec.variation === 5 ? singleBarVariation(editBank) : 5;
  } else if (target === 2) {
    ensureBarsPopulated("b");
    if (spec.variation === 2) {
      spec.variation = singleBarVariation(editBank === "b" ? "b" : "a");
    } else {
      if (editBank === "c" || editBank === "d") editBank = "a";
      spec.variation = 2;
    }
  } else {
    spec.variation = target;
    editBank = initialEditBar(spec);
  }
  commit();
}

function selectDjsBar(bar: BarId): void {
  checkpoint("djs-variation-bank");
  ensureSpecBarsPopulated(djsSpec, bar);
  djsEditBank = bar;
  if (djsSpec.variation === 5) {
    // Keep 64-step A–D chain running while inspecting/editing any bar page
  } else if (djsSpec.variation === 2 && (bar === "a" || bar === "b")) {
    // Keep 32-step A+B chain running while inspecting/editing Bar A or Bar B
  } else {
    djsSpec.variation = singleBarVariation(bar);
  }
  commit();
}

function selectDjsChainVariation(target: VariationCode): void {
  checkpoint("djs-variation-bank");
  if (target === 5) {
    ensureSpecBarsPopulated(djsSpec, "d");
    djsSpec.variation = djsSpec.variation === 5 ? singleBarVariation(djsEditBank) : 5;
  } else if (target === 2) {
    ensureSpecBarsPopulated(djsSpec, "b");
    if (djsSpec.variation === 2) {
      djsSpec.variation = singleBarVariation(djsEditBank === "b" ? "b" : "a");
    } else {
      if (djsEditBank === "c" || djsEditBank === "d") djsEditBank = "a";
      djsSpec.variation = 2;
    }
  } else {
    djsSpec.variation = target;
    djsEditBank = initialEditBar(djsSpec);
  }
  commit();
}

function overdubStepIntoSpec(
  targetSpec: PatternSpec,
  targetEditBar: BarId,
  targetPlayBar: BarId,
  voice: VoiceId,
  stepIdx: number,
  isAccent: boolean,
  tuneOffset: number,
): void {
  checkpoint(`overdub-${voice}`);
  const v = targetSpec.voices[voice];
  const targetBar: BarId =
    playingStep >= 0 && (targetSpec.variation === 2 || targetSpec.variation === 5)
      ? targetPlayBar
      : targetEditBar;
  ensureSpecBarsPopulated(targetSpec, targetBar);
  const chars = [...normalizeSteps(stepsForBar(v, targetBar))];
  const index = Math.max(0, Math.min(STEP_COUNT - 1, stepIdx));
  chars[index] = isAccent ? "X" : "x";
  setStepsForBar(v, targetBar, chars.join(""));
  if (Math.abs(tuneOffset) > 0.01) {
    v.tune = Math.max(0, Math.min(1, Math.round((0.5 + tuneOffset * 0.45) * 100) / 100));
  }
  commit();
}

const grid = new Grid($("grid"), {
  onStep(voice, step) {
    checkpoint();
    editVoiceSteps(voice, (s) => (flamMode ? toggleFlam(s, step) : cycleStep(s, step)));
    commit();
  },
  onPaintStep(voice, step, ch: StepChar) {
    checkpoint("paint-steps");
    editVoiceSteps(voice, (s) => setStep(s, step, ch));
    commit();
  },
  onAccentStep(voice, step) {
    checkpoint();
    editVoiceSteps(voice, (s) => toggleAccent(s, step));
    commit();
  },
  onSelect(voice) {
    selected = voice;
    renderVoicePanel();
    renderGrid();
    renderGrooveAndFxControls();
    renderMixerDrawer();
    djs.render();
  },
  onMute(voice) {
    checkpoint();
    spec.voices[voice].mute = !spec.voices[voice].mute;
    commit();
  },
  onSolo(voice) {
    checkpoint();
    spec.voices[voice].solo = !spec.voices[voice].solo;
    commit();
  },
  onToggleFx(voice, fx) {
    toggleVoiceFx(voice, fx);
  },
});

const meter = new Meter($("meter"), $("meter-fill"), $("meter-out"));

const clock = new ClockPanel(
  $("clock"),
  {
    audio,
    tap: (ms) => tap(ms),
    onSourceChange: (source, previous) => onSourceChange(source, previous),
    getPatternBpm: () => spec.bpm,
    onExternalTransport: (wantPlaying) => {
      if (wantPlaying !== audio.playing) void togglePlay(true);
    },
    onLiveBpm: (bpm) => {
      if (clock.following && !bpmEditing) bpmInput.value = bpm.toFixed(2);
    },
  },
  { bridge: bridgeOk, midi: midiOk },
);

const rmx = new RmxPanel($("rmx-panel"), {
  audio,
  getBpm: () => (clock.following && audio.lastStatus ? audio.lastStatus.tempo : spec.bpm),
  getStep: () => playingStep,
  onOverdubHit(voice, stepIdx, isAccent, tuneOffset) {
    if (!powerTr && powerDjs) {
      overdubStepIntoSpec(djsSpec, djsEditBank, djsPlayingBar, voice, stepIdx, isAccent, tuneOffset);
    } else {
      overdubStepIntoSpec(spec, editBank, playingBar, voice, stepIdx, isAccent, tuneOffset);
    }
  },
  onToggleVoiceMute(voice) {
    checkpoint();
    const target = !powerTr && powerDjs ? djsSpec : spec;
    target.voices[voice].mute = !target.voices[voice].mute;
    commit();
  },
  onClearVoice(voice) {
    checkpoint();
    if (!powerTr && powerDjs) {
      setStepsForBar(djsSpec.voices[voice], djsEditBank, EMPTY_STEPS);
    } else {
      setStepsForBar(spec.voices[voice], editBank, EMPTY_STEPS);
    }
    commit();
  },
  isVoiceMuted: (voice) => (!powerTr && powerDjs ? djsSpec : spec).voices[voice].mute,
});

const djs = new DjsPanel($("djs-panel"), {
  audio,
  getRmxState: () => rmx.effectiveState,
  getSpec: () => djsSpec,
  getSelectedVoice: () => selected,
  onSelectVoice(voice) {
    selected = voice;
    renderVoicePanel();
    renderGrid();
    renderGrooveAndFxControls();
    renderMixerDrawer();
    djs.render();
  },
  getEditBar: () => djsEditBank,
  getPlayingBar: () => djsPlayingBar,
  getPlayingStep: () => playingStep,
  onSelectBar: (bar) => selectDjsBar(bar),
  onSelectVariation: (v) => selectDjsChainVariation(v),
  onToggleStep(voice, step, accentOnly) {
    checkpoint();
    editDjsVoiceSteps(voice, (s) =>
      accentOnly ? toggleAccent(s, step) : flamMode ? toggleFlam(s, step) : cycleStep(s, step),
    );
    commit();
  },
  onOverdubStep(voice, stepIdx, accentHit, tuneOffset) {
    overdubStepIntoSpec(djsSpec, djsEditBank, djsPlayingBar, voice, stepIdx, accentHit, tuneOffset);
  },
  onToggleMute(voice, soloInstead) {
    checkpoint();
    if (soloInstead) djsSpec.voices[voice].solo = !djsSpec.voices[voice].solo;
    else djsSpec.voices[voice].mute = !djsSpec.voices[voice].mute;
    commit();
  },
  onGroupMute(group) {
    checkpoint(`djs-grp-${group}`);
    if (group === "unmute_all") {
      for (const v of VOICES) {
        djsSpec.voices[v.id].mute = false;
        djsSpec.voices[v.id].solo = false;
      }
    } else if (group === "solo_bd") {
      const already =
        djsSpec.voices.kick.solo &&
        VOICES.every((v) => v.id === "kick" || !djsSpec.voices[v.id].solo);
      for (const v of VOICES) djsSpec.voices[v.id].solo = !already && v.id === "kick";
    } else if (group === "solo_perc") {
      const perc: VoiceId[] = ["snare", "clap", "rim", "low_tom", "mid_tom", "high_tom"];
      const already = perc.every((id) => djsSpec.voices[id].solo);
      for (const v of VOICES) djsSpec.voices[v.id].solo = !already && perc.includes(v.id);
    } else if (group === "kick") {
      djsSpec.voices.kick.mute = !djsSpec.voices.kick.mute;
    } else if (group === "tops") {
      const tops: VoiceId[] = ["closed_hat", "open_hat", "clap"];
      const nextMute = !tops.every((id) => djsSpec.voices[id].mute);
      for (const id of tops) djsSpec.voices[id].mute = nextMute;
    } else if (group === "toms") {
      const toms: VoiceId[] = ["low_tom", "mid_tom", "high_tom", "cowbell"];
      const nextMute = !toms.every((id) => djsSpec.voices[id].mute);
      for (const id of toms) djsSpec.voices[id].mute = nextMute;
    }
    commit();
  },
  onTriggerMacro(macro, eventTimeMs) {
    switch (macro) {
      case "bd_accent":
        void audio.triggerRmxPad("kick", -0.15, 1.0, eventTimeMs);
        break;
      case "sd_flam":
        void audio.triggerRmxPad("snare", 0, 0.72, eventTimeMs);
        setTimeout(() => void audio.triggerRmxPad("snare", 0.05, 0.98), 26);
        break;
      case "cp_dub":
        checkpoint("djs-cp-echo");
        djsSpec.voices.clap.echo_send = 0.85;
        commit();
        void audio.triggerVoice("clap", 0.96).catch(() => {});
        break;
      case "ride_toggle":
        checkpoint("djs-cymbal-mode");
        djsSpec.cymbal_mode ^= 1;
        commit();
        void audio.triggerVoice("open_hat", 0.92).catch(() => {});
        break;
      case "crash_toggle":
        checkpoint("djs-cymbal-mode");
        djsSpec.cymbal_mode ^= 2;
        commit();
        void audio.triggerVoice("cowbell", 0.95).catch(() => {});
        break;
    }
  },
  onTogglePlay: () => void togglePlay(),
  onCueReset() {
    audio.resync();
    if (!audio.playing) {
      playingStep = -1;
      playingBar = editBank;
      djsPlayingBar = djsEditBank;
      renderPlayhead();
    }
  },
  onBeatSync() {
    if (clock.following) {
      clock.setSource("internal");
    } else if (bridgeOk) {
      clock.setSource("link");
    } else {
      audio.resync();
    }
  },
  onNudge: (deltaMs) => clock.adjustNudge(deltaMs),
  onTempoFader: (bpm) => setBpm(bpm, "djs-tempo"),
  getClockReadout: () => ({
    following: clock.following,
    source: clock.source,
    locked: $("clock").dataset.lock === "locked",
    bpm: clock.following && audio.lastStatus ? audio.lastStatus.tempo : spec.bpm,
    playing: audio.playing,
  }),
  onLoadScene(sceneSpec, sceneName) {
    checkpoint(`djs-scene-${sceneName}`);
    const next = sceneSpec;
    next.render = { ...spec.render };
    djsSpec = next;
    spec.bpm = djsSpec.bpm;
    djsEditBank = initialEditBar(djsSpec);
    commit();
    say(`Loaded ${sceneName} on DJS-1000`);
  },
});

const traktor = new TraktorPanel($("traktor-panel"), {
  audio,
  getSpec: () => traktorSpec,
  getPlayingStep: () => playingStep,
  isPlaying: () => audio.playing,
  onCommitSpec(next, reason) {
    checkpoint(reason ?? "trk-edit");
    traktorSpec = next;
    commit();
  },
  getBaseRmxState: () => rmx.current,
  isRmxBypassed: () => rmx.isBypassed,
  onSay: (msg) => say(msg),
});

const howTo = new HowToExplainer(app);

const cc0LoadedMask: boolean[] = new Array(VOICES.length).fill(false);
const cc0KitCache = new Map<string, Array<Float32Array | null>>();
let cc0LoadToken = 0;
let cc0Loading = false;

async function fetchCc0KitBuffers(kitId: Cc0KitId): Promise<Array<Float32Array | null>> {
  if (__P5_SINGLE__ || kitId === "synth") return new Array(VOICES.length).fill(null);
  const cached = cc0KitCache.get(kitId);
  if (cached) return cached;
  const out: Array<Float32Array | null> = new Array(VOICES.length).fill(null);
  await Promise.all(
    VOICES.map(async (v, idx) => {
      try {
        const res = await fetch(`kits/${kitId}/${v.id}.wav`);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        out[idx] = await audio.decodeSampleBytes(buf);
      } catch {
        /* fallback cleanly to Rust DSP for this voice */
      }
    }),
  );
  if (out.some(Boolean)) cc0KitCache.set(kitId, out);
  return out;
}

async function applyCc0Kit(kitId: Cc0KitId, silent = false): Promise<void> {
  const effective: Cc0KitId = __P5_SINGLE__ ? "synth" : kitId;
  masterBusFeel.kitPack = effective;
  const token = ++cc0LoadToken;
  if (effective === "synth") {
    cc0Loading = false;
    for (let i = 0; i < VOICES.length; i++) {
      if (!sampleBank.getLoaded(VOICES[i]!.id)) {
        audio.clearVoiceSample(i);
        cc0LoadedMask[i] = false;
      }
    }
    renderVoicePanel();
    pushEnginePattern();
    renderMasterMixer();
    if (!$("euclid-panel").hidden) euclid.render();
    if (!silent) say("Switched drum bus to Pure Synth (Rust DSP).");
    return;
  }
  cc0Loading = true;
  renderMasterMixer();
  const bufs = await fetchCc0KitBuffers(effective);
  if (token !== cc0LoadToken) return;
  cc0Loading = false;
  const meta = CC0_KITS.find((k) => k.id === effective);
  let loaded = 0;
  for (let i = 0; i < VOICES.length; i++) {
    const v = VOICES[i]!;
    if (sampleBank.getLoaded(v.id)) {
      cc0LoadedMask[i] = false;
      continue;
    }
    const pcm = bufs[i];
    if (pcm) {
      audio.setVoiceSample(i, pcm, `${meta?.name ?? effective} ${v.short}`);
      cc0LoadedMask[i] = true;
      loaded++;
    } else {
      audio.clearVoiceSample(i);
      cc0LoadedMask[i] = false;
    }
  }
  renderVoicePanel();
  pushEnginePattern();
  renderMasterMixer();
  if (!$("euclid-panel").hidden) euclid.render();
  if (!silent && loaded > 0 && meta) {
    say(`Loaded ${meta.name} (${loaded}/10 CC0 club drum samples).`);
  }
}

const sampleBank = new SampleBankController(app, {
  audio,
  onChange() {
    for (let i = 0; i < VOICES.length; i++) {
      const v = VOICES[i]!;
      if (sampleBank.getLoaded(v.id)) {
        cc0LoadedMask[i] = false;
      } else if (!__P5_SINGLE__ && masterBusFeel.kitPack !== "synth") {
        const cached = cc0KitCache.get(masterBusFeel.kitPack)?.[i];
        if (cached && !cc0LoadedMask[i]) {
          const meta = CC0_KITS.find((k) => k.id === masterBusFeel.kitPack);
          audio.setVoiceSample(i, cached, `${meta?.name ?? masterBusFeel.kitPack} ${v.short}`);
          cc0LoadedMask[i] = true;
        }
      }
    }
    renderVoicePanel();
    pushEnginePattern();
    renderSampleButtons();
    renderMasterMixer();
  },
  onSay: (msg) => say(msg),
});

function renderSampleButtons(): void {
  const n = sampleBank.loadedCount;
  const btn = $<HTMLButtonElement>("samples-open-btn");
  btn.textContent = n > 0 ? `My sounds · ${n}/10` : "My sounds";
  btn.dataset.hasWav = String(n > 0);
}

// ---- drawers (Settings, Clock & sync, Share, Feel), keyboard-hint overlay & first-run tip ----

type DrawerId = "settings" | "clock" | "share" | "mixer" | "midiCtrl";
const DRAWERS: Readonly<Record<DrawerId, { panel: string; trigger: string }>> = {
  settings: { panel: "settings-drawer", trigger: "settings-btn" },
  clock: { panel: "clock", trigger: "sync-pill" },
  share: { panel: "share-panel", trigger: "share" },
  mixer: { panel: "master-mixer-drawer", trigger: "master-mixer-btn" },
  midiCtrl: { panel: "midi-controller-drawer", trigger: "midi-ctrl-btn" },
};

const euclid = new EuclidPanelController($("euclid-panel"), savedEuclidInit ?? defaultEuclidState(), {
  onStateChange: (_state, prevJson, key) => {
    if (!booting) {
      if (prevJson) checkpoint(key ?? "", prevJson);
      markSessionDirty();
    }
    pushEuclidToEngine();
    if (!booting) syncMidiPadLeds();
  },
  onPresetBpm: (bpm, presetId) => {
    if (!clock.following) setBpm(bpm, "euclid-preset");
    if (presetId === "amsterdam-house") {
      masterBusFeel.pump = 0.56;
      masterBusFeel.glue = 0.48;
      if (!SINGLE && masterBusFeel.kitPack !== "synth") void applyCc0Kit("amsterdam-house", true);
    } else if (presetId === "polymetric-break") {
      masterBusFeel.pump = 0.34;
      masterBusFeel.glue = 0.42;
      if (!SINGLE && masterBusFeel.kitPack !== "synth") void applyCc0Kit("uk-break", true);
    } else if (
      presetId === "berlin-hypnotic" ||
      presetId === "acid-warehouse" ||
      presetId === "basic-dub" ||
      presetId === "melodic-afterhours"
    ) {
      masterBusFeel.pump = 0.5;
      masterBusFeel.glue = 0.48;
      if (!SINGLE && masterBusFeel.kitPack !== "synth") void applyCc0Kit("berlin-warehouse", true);
    }
    pushMasterMixerRouting();
    renderMasterMixer();
  },
  onAudition: (payload) => {
    void audio.auditionEuclid(payload).catch(() => {});
  },
  onSay: (msg) => say(msg),
  isPlaying: () => audio.playing,
  getVoiceSample: (voiceIdx) => audio.getVoiceSample(voiceIdx),
});

$("eu-export-midi").addEventListener("click", () => euclid.exportMidi(spec.bpm));

type MixDeckId = keyof MasterMixerState;
const MIX_DECKS: readonly MixDeckId[] = ["tr", "traktor", "euclid", "djs"];

function isDeckAudibleInMix(id: MixDeckId): boolean {
  const powered = id === "tr" ? powerTr : id === "traktor" ? powerTraktor : id === "euclid" ? powerEuclid : powerDjs;
  if (!powered) return false;
  const ch = masterMixer[id];
  if (ch.mute) return false;
  const anySolo = MIX_DECKS.some((d) => {
    const p = d === "tr" ? powerTr : d === "traktor" ? powerTraktor : d === "euclid" ? powerEuclid : powerDjs;
    return p && masterMixer[d].solo;
  });
  return !anySolo || ch.solo;
}

function pushEuclidToEngine(): void {
  const audible = isDeckAudibleInMix("euclid");
  const ch = masterMixer.euclid;
  audio.setEuclidState(
    euclid.buildHostPayload({
      enabled: audible,
      gain: ch.level,
      lowCut: ch.lowCut,
      rmxSend: ch.rmxSend,
    }),
  );
}

function pushMasterMixerRouting(): void {
  const activeDrums = (["tr", "traktor", "djs"] as const).filter((id) => isDeckAudibleInMix(id));
  const drumsRmxSend = activeDrums.length === 0 || activeDrums.some((id) => masterMixer[id].rmxSend);
  const drumsLowCut = activeDrums.length > 0 && activeDrums.every((id) => masterMixer[id].lowCut);
  audio.setMixerRouting(drumsRmxSend, drumsLowCut, masterBusFeel.pump, masterBusFeel.glue);
  pushEuclidToEngine();
}

function renderMasterMixer(): void {
  const activeCount = MIX_DECKS.filter((id) => isDeckAudibleInMix(id)).length;
  const lbl = $("master-mixer-label");
  lbl.textContent = activeCount > 1 ? `Mix · ${activeCount} live` : "Mix";
  $("master-mixer-btn").dataset.multi = String(activeCount > 1);
  const drawer = $("master-mixer-drawer");
  drawer.dataset.rmxOff = String(!powerRmx);
  $("mm-rmx-note").hidden = powerRmx;
  const kitSel = document.querySelector<HTMLSelectElement>("#mm-kit-pack");
  if (kitSel && kitSel.value !== masterBusFeel.kitPack) kitSel.value = masterBusFeel.kitPack;
  const pumpInp = document.querySelector<HTMLInputElement>("#mm-pump");
  if (pumpInp && document.activeElement !== pumpInp) pumpInp.value = String(masterBusFeel.pump);
  const pumpOut = document.querySelector<HTMLElement>("#mm-pump-out");
  if (pumpOut) pumpOut.textContent = `${Math.round(masterBusFeel.pump * 100)}%`;
  const glueInp = document.querySelector<HTMLInputElement>("#mm-glue");
  if (glueInp && document.activeElement !== glueInp) glueInp.value = String(masterBusFeel.glue);
  const glueOut = document.querySelector<HTMLElement>("#mm-glue-out");
  if (glueOut) glueOut.textContent = `${Math.round(masterBusFeel.glue * 100)}%`;
  const kitStatus = document.querySelector<HTMLElement>("#mm-kit-status");
  if (kitStatus) {
    const userCnt = sampleBank.loadedCount;
    const cc0Cnt = cc0LoadedMask.filter(Boolean).length;
    if (cc0Loading) kitStatus.textContent = "Loading CC0 kit…";
    else if (userCnt > 0 && cc0Cnt > 0) kitStatus.textContent = `${userCnt} NI WAV + ${cc0Cnt} CC0`;
    else if (userCnt > 0) kitStatus.textContent = `${userCnt}/10 NI WAV`;
    else if (masterBusFeel.kitPack === "synth" || SINGLE) kitStatus.textContent = "Pure Rust DSP";
    else if (cc0Cnt > 0) kitStatus.textContent = `${cc0Cnt}/10 CC0 ready`;
    else kitStatus.textContent = "Rust DSP fallback";
  }
  for (const id of MIX_DECKS) {
    const ch: MasterDeckChannel = masterMixer[id];
    const powered = id === "tr" ? powerTr : id === "traktor" ? powerTraktor : id === "euclid" ? powerEuclid : powerDjs;
    const strip = app.querySelector<HTMLElement>(`.mm-strip[data-mm-deck="${id}"]`);
    if (!strip) continue;
    const audible = isDeckAudibleInMix(id);
    strip.dataset.powered = String(powered);
    strip.dataset.audible = String(audible);
    strip.dataset.viewing = String(viewedMachine() === id || (surfaceMode === "booth" && leftDeckMachine() === id));
    strip.querySelector<HTMLButtonElement>(`[data-mm-power="${id}"]`)?.setAttribute("aria-pressed", String(powered));
    const fader = strip.querySelector<HTMLInputElement>(`[data-mm-level="${id}"]`);
    if (fader && document.activeElement !== fader) fader.value = String(ch.level);
    const out = strip.querySelector<HTMLElement>(`[data-mm-lvl-out="${id}"]`);
    if (out) out.textContent = `${Math.round(ch.level * 100)}%`;
    const state = strip.querySelector<HTMLElement>(`[data-mm-state="${id}"]`);
    if (state) {
      state.textContent = !powered
        ? "Off"
        : ch.mute
          ? "Muted"
          : !audible
            ? "Silenced by solo"
            : `Live${ch.rmxSend && powerRmx ? " · through RMX" : " · dry"}`;
    }
    strip.querySelector<HTMLButtonElement>(`[data-mm-lowcut="${id}"]`)?.setAttribute("aria-pressed", String(ch.lowCut));
    strip.querySelector<HTMLButtonElement>(`[data-mm-rmx="${id}"]`)?.setAttribute("aria-pressed", String(ch.rmxSend));
    strip.querySelector<HTMLButtonElement>(`[data-mm-solo="${id}"]`)?.setAttribute("aria-pressed", String(ch.solo));
    strip.querySelector<HTMLButtonElement>(`[data-mm-mute="${id}"]`)?.setAttribute("aria-pressed", String(ch.mute));
  }
}

function markSessionDirty(): void {
  if (booting) return;
  isDirty = true;
  justSavedFlash = false;
  renderSessionButtons();
}

/** Applies a Master mixer edit: undo checkpoint, re-render, engine push, Save dot. */
function mixerEdit(key: string, mutate: () => void): void {
  checkpoint(key);
  mutate();
  renderMasterMixer();
  pushEnginePattern();
  pushMasterMixerRouting();
  markSessionDirty();
}

const MIX_VIEW: Readonly<Record<MixDeckId, SurfaceMode>> = {
  tr: "sequencer",
  traktor: "traktor",
  euclid: "euclid",
  djs: "djs",
};
const DRUM_BUS: readonly MixDeckId[] = ["tr", "traktor", "djs"];

for (const id of MIX_DECKS) {
  app.querySelector(`[data-mm-power="${id}"]`)?.addEventListener("click", () => {
    toggleMachineActive(id);
  });
  app.querySelector(`[data-mm-view="${id}"]`)?.addEventListener("click", () => {
    setSurfaceMode(MIX_VIEW[id]);
  });
  app.querySelector<HTMLInputElement>(`[data-mm-level="${id}"]`)?.addEventListener("input", (e) => {
    const v = parseFloat((e.currentTarget as HTMLInputElement).value);
    mixerEdit(`mm-level-${id}`, () => (masterMixer[id].level = v));
  });
  app.querySelector<HTMLInputElement>(`[data-mm-level="${id}"]`)?.addEventListener("dblclick", () => {
    mixerEdit(`mm-level-${id}-reset`, () => (masterMixer[id].level = defaultMasterMixer()[id].level));
  });
  app.querySelector(`[data-mm-lowcut="${id}"]`)?.addEventListener("click", () => {
    mixerEdit("", () => (masterMixer[id].lowCut = !masterMixer[id].lowCut));
  });
  app.querySelector(`[data-mm-rmx="${id}"]`)?.addEventListener("click", () => {
    const next = !masterMixer[id].rmxSend;
    mixerEdit("", () => {
      // The three drum machines share one engine bus, so their RMX send moves together.
      const group = DRUM_BUS.includes(id) ? DRUM_BUS : [id];
      for (const d of group) masterMixer[d].rmxSend = next;
    });
    if (DRUM_BUS.includes(id)) say(`Drum bus (TR Drums, Pattern Player, DJS-1000) ${next ? "goes through RMX FX" : "stays dry"}.`);
  });
  app.querySelector(`[data-mm-solo="${id}"]`)?.addEventListener("click", () => {
    mixerEdit("", () => (masterMixer[id].solo = !masterMixer[id].solo));
  });
  app.querySelector(`[data-mm-mute="${id}"]`)?.addEventListener("click", () => {
    mixerEdit("", () => (masterMixer[id].mute = !masterMixer[id].mute));
  });
}
$("mm-kit-pack").addEventListener("change", (e) => {
  const next = (e.currentTarget as HTMLSelectElement).value as Cc0KitId;
  checkpoint("mm-kit-pack");
  void applyCc0Kit(next);
  markSessionDirty();
});
$("mm-pump").addEventListener("input", (e) => {
  const v = parseFloat((e.currentTarget as HTMLInputElement).value);
  mixerEdit("mm-pump", () => (masterBusFeel.pump = Math.max(0, Math.min(1, v))));
});
$("mm-glue").addEventListener("input", (e) => {
  const v = parseFloat((e.currentTarget as HTMLInputElement).value);
  mixerEdit("mm-glue", () => (masterBusFeel.glue = Math.max(0, Math.min(1, v))));
});
$("mm-reset").addEventListener("click", () => {
  const defBus = defaultMasterBusFeel();
  if (SINGLE) defBus.kitPack = "synth";
  mixerEdit("", () => {
    masterMixer = defaultMasterMixer();
    masterBusFeel = defBus;
  });
  void applyCc0Kit(masterBusFeel.kitPack, true);
  say("Reset Master mixer levels, low cuts, pump, glue and RMX FX sends.");
});

function setDrawer(id: DrawerId, open: boolean): void {
  const d = DRAWERS[id];
  $(d.panel).classList.toggle("open", open);
  $(d.trigger).setAttribute("aria-expanded", String(open));
}

function isDrawerOpen(id: DrawerId): boolean {
  return $(DRAWERS[id].panel).classList.contains("open");
}

$("settings-btn").addEventListener("click", () => setDrawer("settings", !isDrawerOpen("settings")));
$("settings-close").addEventListener("click", () => setDrawer("settings", false));
$("sync-pill").addEventListener("click", () => setDrawer("clock", !isDrawerOpen("clock")));
$("clock-close").addEventListener("click", () => setDrawer("clock", false));
$("share-close").addEventListener("click", () => setDrawer("share", false));
$("master-mixer-btn").addEventListener("click", () => setDrawer("mixer", !isDrawerOpen("mixer")));
$("mm-close").addEventListener("click", () => setDrawer("mixer", false));
$("midi-ctrl-btn").addEventListener("click", () => {
  const open = !isDrawerOpen("midiCtrl");
  setDrawer("midiCtrl", open);
  if (open) {
    midiCtrlPanel.render();
    void midiCtrlPanel.connectMidi(false);
  }
});
$("mc-close").addEventListener("click", () => {
  midiCtrl.cancelLearn();
  setDrawer("midiCtrl", false);
});

// ---- M-Audio Oxygen Pro Mini & Universal Web MIDI Controller ----

const MIDI_DRUM_VOICES_8: readonly VoiceId[] = [
  "kick",
  "snare",
  "clap",
  "closed_hat",
  "open_hat",
  "rim",
  "low_tom",
  "cowbell",
];
const MIDI_DRUM_LABELS_8 = ["Kick", "Snare", "Clap", "Closed Hat", "Open Hat", "Rimshot", "Low Tom", "Cowbell"] as const;
const MIDI_BUILDUPS_4: readonly BuildupMacroId[] = ["echo_hpf", "noise_filter", "spiral_roll", "sub_reverb"];
let midiTrkPatCursor = 0;

function activeMidiSurface(): "euclid" | "traktor" | "djs" | "rmx" | "sequencer" {
  if (surfaceMode === "booth") {
    return boothHotkeyFocus === "rmx" ? "rmx" : boothLeftDeck;
  }
  return surfaceMode;
}

function getMidiContextInfo(): MidiPanelContextInfo {
  const surf = activeMidiSurface();
  const role = midiCtrl.currentMapping.padRole;
  const euSt = euclid.getState();
  const selTr = euSt.tracks[euclid.selected.idx] ?? euSt.tracks[4] ?? euSt.tracks[0];
  const rmxSt = rmx.current;

  let padLabels: string[];
  if (role === "euclid_scenes") {
    padLabels = [
      "Slot A · Main",
      "Slot B · Intro",
      "Slot C · Break",
      "Slot D · Peak",
      "Drop Kick",
      "Mutate",
      "Swap Bass",
      "Full Drop",
      "Mute Kick",
      "Mute Clap",
      "Mute Hat",
      "Mute Perc",
      "Mute Bass",
      "Mute Arp",
      "Mute Dub",
      "Copy Slot →",
    ];
  } else if (role === "drums") {
    padLabels = [
      ...MIDI_DRUM_LABELS_8,
      "Mid Tom",
      "High Tom",
      "Drop Kick",
      "Mutate",
      "Swap Bass",
      "Full Drop",
      "Kill Lows",
      "Play/Stop",
    ];
  } else if (role === "mutes") {
    padLabels = [
      "Mute Kick",
      "Mute Clap",
      "Mute Hat",
      "Mute Perc",
      "Mute Bass",
      "Mute Arp",
      "Mute Dub",
      "Full Drop",
      "Kick Hit",
      "Clap Hit",
      "Hat Hit",
      "Perc Hit",
      "Drop Kick",
      "Mutate",
      "Swap Bass",
      "Key-Lock",
    ];
  } else if (surf === "euclid") {
    padLabels = [
      "Kick",
      "Clap",
      "Closed Hat",
      "Rim / Perc",
      "Drop Kick",
      "Mutate",
      "Swap Bass",
      "Full Drop",
      "Mute Kick",
      "Mute Clap",
      "Mute Hat",
      "Mute Perc",
      "Mute Bass",
      "Mute Arp",
      "Mute Dub",
      "Key-Lock",
    ];
  } else if (surf === "traktor") {
    padLabels = [
      "Echo Riser",
      "Noise Sweep",
      "Snare Roll",
      "Reverb Wash",
      "DROP!",
      "Kick Off",
      "Ducking",
      "Next Pattern",
      "Pattern 1",
      "Pattern 2",
      "Pattern 3",
      "Pattern 4",
      "Pattern 5",
      "Pattern 6",
      "Pattern 7",
      "Pattern 8",
    ];
  } else if (surf === "djs") {
    padLabels = Array.from({ length: 16 }, (_, i) => `DJS Pad ${i + 1}`);
  } else if (surf === "rmx") {
    padLabels = [
      "Kill Lows",
      "Kill Mids",
      "Kill Highs",
      "Release FX",
      "X-Pad Kick",
      "X-Pad Snare",
      "X-Pad Clap",
      "X-Pad Hat",
      "Reset RMX",
      "Drop Kick",
      "Mutate",
      "Swap Bass",
      "Full Drop",
      "Low Cut EU",
      "RMX Bypass",
      "Play/Stop",
    ];
  } else {
    padLabels = [
      ...MIDI_DRUM_LABELS_8,
      "Mid Tom",
      "High Tom",
      "Hold Fill",
      "Auto-Fill",
      "Variation",
      "Humanize",
      "Drop Kick",
      "Full Drop",
    ];
  }

  const knobLabels =
    surf === "rmx"
      ? ["Scene Main", "Scene Sub", "Iso Low", "Iso High"]
      : selTr?.kind === "drum"
        ? [`${selTr.name} Tune`, "Decay", "Punch", "Dub Echo"]
        : [`${selTr?.name ?? "Bass"} Cutoff`, "Resonance", "Space", "Dub Echo"];

  const knobValues =
    surf === "rmx"
      ? [
          rmxSt.sceneAmount,
          rmxSt.sceneSub,
          Math.max(0, Math.min(1, (rmxSt.isoLow + 48) / 54)),
          Math.max(0, Math.min(1, (rmxSt.isoHigh + 48) / 54)),
        ]
      : selTr?.kind === "drum"
        ? [((selTr.synth.tune ?? 0) + 12) / 24, selTr.synth.decay, selTr.synth.drive, selTr.synth.echo]
        : [selTr?.synth.cutoff ?? 0.5, selTr?.synth.reso ?? 0.35, selTr?.synth.space ?? 0.3, selTr?.synth.echo ?? 0.2];

  const faderLabels = ["Sidechain Pump", "Club Glue", "Euclid Vol", "Drums Vol"];
  const faderValues = [
    masterBusFeel.pump,
    masterBusFeel.glue,
    Math.min(1, masterMixer.euclid.level / 1.25),
    Math.min(1, masterMixer.tr.level / 1.25),
  ];

  return { padLabels, knobLabels, faderLabels, knobValues, faderValues };
}

const midiCtrl = new MidiControllerEngine({
  onPadDown(padIdx, velocity, timeStamp) {
    const role = midiCtrl.currentMapping.padRole;
    const surf = activeMidiSurface();
    const fireDrum = (v: VoiceId, lbl: string) => {
      void audio.triggerVoice(v, velocity).catch(() => {});
      return lbl;
    };

    if (role === "euclid_scenes") {
      if (padIdx < 4) {
        const slot = (["a", "b", "c", "d"] as const)[padIdx]!;
        const out = euclid.selectSlot(slot);
        syncMidiPadLeds();
        return out;
      }
      if (padIdx === 4) {
        const out = evolveExternalGroove("drop_kick");
        syncMidiPadLeds();
        return out;
      }
      if (padIdx === 5) return evolveExternalGroove("mutate");
      if (padIdx === 6) return evolveExternalGroove("swap_bass");
      if (padIdx === 7) {
        const out = evolveExternalGroove("full_drop");
        syncMidiPadLeds();
        return out;
      }
      if (padIdx >= 8 && padIdx < 15) {
        const out = euclid.toggleMute(padIdx - 8);
        syncMidiPadLeds();
        return out;
      }
      const out = euclid.copySlotForward();
      syncMidiPadLeds();
      return out;
    }

    if (role === "drums") {
      if (padIdx < 8) return fireDrum(MIDI_DRUM_VOICES_8[padIdx]!, MIDI_DRUM_LABELS_8[padIdx]!);
      if (padIdx === 8) return fireDrum("mid_tom", "Mid Tom");
      if (padIdx === 9) return fireDrum("high_tom", "High Tom");
      if (padIdx === 10) return evolveExternalGroove("drop_kick");
      if (padIdx === 11) return evolveExternalGroove("mutate");
      if (padIdx === 12) return evolveExternalGroove("swap_bass");
      if (padIdx === 13) return evolveExternalGroove("full_drop");
      if (padIdx === 14) {
        const next = !rmx.current.killLow;
        rmx.patchState({ killLow: next });
        return next ? "Kill Lows ON" : "Lows Back";
      }
      void togglePlay();
      return "Play / Stop";
    }

    if (role === "mutes") {
      if (padIdx < 7) return euclid.toggleMute(padIdx);
      if (padIdx === 7) return evolveExternalGroove("full_drop");
      if (padIdx === 8) return fireDrum("kick", "Kick");
      if (padIdx === 9) return fireDrum("clap", "Clap");
      if (padIdx === 10) return fireDrum("closed_hat", "Closed Hat");
      if (padIdx === 11) return fireDrum("rim", "Rim / Perc");
      if (padIdx === 12) return evolveExternalGroove("drop_kick");
      if (padIdx === 13) return evolveExternalGroove("mutate");
      if (padIdx === 14) return evolveExternalGroove("swap_bass");
      const st = JSON.parse(JSON.stringify(euclid.getState())) as EuclidState;
      st.keyLockKick = !st.keyLockKick;
      euclid.setState(st, true);
      return st.keyLockKick ? "Key-lock Kick ON" : "Key-lock Kick OFF";
    }

    // DJ Live (Context-Aware)
    if (surf === "euclid") {
      if (padIdx === 0) return fireDrum("kick", "Kick");
      if (padIdx === 1) return fireDrum("clap", "Clap");
      if (padIdx === 2) return fireDrum("closed_hat", "Closed Hat");
      if (padIdx === 3) return fireDrum("rim", "Rim / Perc");
      if (padIdx === 4) return evolveExternalGroove("drop_kick");
      if (padIdx === 5) return evolveExternalGroove("mutate");
      if (padIdx === 6) return evolveExternalGroove("swap_bass");
      if (padIdx === 7) return evolveExternalGroove("full_drop");
      if (padIdx >= 8 && padIdx < 15) return euclid.toggleMute(padIdx - 8);
      const st = JSON.parse(JSON.stringify(euclid.getState())) as EuclidState;
      st.keyLockKick = !st.keyLockKick;
      euclid.setState(st, true);
      return st.keyLockKick ? "Key-lock Kick ON" : "Key-lock Kick OFF";
    }

    if (surf === "traktor") {
      if (padIdx < 4) {
        const m = MIDI_BUILDUPS_4[padIdx]!;
        traktor.engageBuildup(m, true);
        return `Buildup: ${m}`;
      }
      if (padIdx === 4) {
        traktor.releaseIntoDrop();
        return "DROP!";
      }
      if (padIdx === 5) return traktor.toggleKickCut() ? "Kick Off" : "Kick On";
      if (padIdx === 6) return traktor.toggleDucking() ? "Ducking On" : "Ducking Off";
      if (padIdx === 7) {
        midiTrkPatCursor = (midiTrkPatCursor + 1) % 12;
        return traktor.selectPattern(midiTrkPatCursor);
      }
      return traktor.selectPattern(padIdx - 8);
    }

    if (surf === "djs") {
      return djs.triggerPadFromKey(padIdx, false, timeStamp);
    }

    if (surf === "rmx") {
      if (padIdx === 0) {
        const next = !rmx.current.killLow;
        rmx.patchState({ killLow: next });
        return next ? "Kill Lows" : "Lows On";
      }
      if (padIdx === 1) {
        const next = !rmx.current.killMid;
        rmx.patchState({ killMid: next });
        return next ? "Kill Mids" : "Mids On";
      }
      if (padIdx === 2) {
        const next = !rmx.current.killHigh;
        rmx.patchState({ killHigh: next });
        return next ? "Kill Highs" : "Highs On";
      }
      if (padIdx === 3) {
        rmx.setReleaseLever(true);
        return "Release FX Hold";
      }
      if (padIdx >= 4 && padIdx < 8) {
        const v = (["kick", "snare", "clap", "closed_hat"] as const)[padIdx - 4]!;
        void audio.triggerRmxPad(v, rmx.current.xpadPitch, velocity, timeStamp).catch(() => {});
        return `X-Pad ${v}`;
      }
      if (padIdx === 8) {
        rmx.reset();
        return "Reset RMX";
      }
      if (padIdx === 9) return evolveExternalGroove("drop_kick");
      if (padIdx === 10) return evolveExternalGroove("mutate");
      if (padIdx === 11) return evolveExternalGroove("swap_bass");
      if (padIdx === 12) return evolveExternalGroove("full_drop");
      if (padIdx === 13) {
        mixerEdit("mc-lowcut", () => (masterMixer.euclid.lowCut = !masterMixer.euclid.lowCut));
        return masterMixer.euclid.lowCut ? "Euclid Low Cut ON" : "Euclid Low Cut OFF";
      }
      if (padIdx === 14) {
        toggleRmxPower();
        return powerRmx ? "RMX ON" : "RMX Bypassed";
      }
      void togglePlay();
      return "Play / Stop";
    }

    // TR Drums
    if (padIdx < 8) return fireDrum(MIDI_DRUM_VOICES_8[padIdx]!, MIDI_DRUM_LABELS_8[padIdx]!);
    if (padIdx === 8) return fireDrum("mid_tom", "Mid Tom");
    if (padIdx === 9) return fireDrum("high_tom", "High Tom");
    if (padIdx === 10) {
      spec.fill = true;
      commit({ skipUrlHash: true, markModified: false });
      return "Hold Fill";
    }
    if (padIdx === 11) {
      triggerAutoFillAction();
      return "Auto-Fill";
    }
    if (padIdx === 12) {
      triggerMutateAction();
      return "Variation";
    }
    if (padIdx === 13) {
      triggerHumanizeAction();
      return "Humanize";
    }
    if (padIdx === 14) return evolveExternalGroove("drop_kick");
    return evolveExternalGroove("full_drop");
  },

  onPadUp(padIdx) {
    const role = midiCtrl.currentMapping.padRole;
    if (role !== "dj_live") return;
    const surf = activeMidiSurface();
    if (surf === "traktor" && padIdx < 4) {
      traktor.onBuildupInputUp(MIDI_BUILDUPS_4[padIdx]!);
    } else if (surf === "rmx" && padIdx === 3) {
      rmx.setReleaseLever(false);
    } else if (surf === "djs") {
      djs.releaseKeyHold();
    } else if (surf === "sequencer" && padIdx === 10 && spec.fill) {
      spec.fill = false;
      commit({ skipUrlHash: true, markModified: false });
    }
  },

  onKnob(knobIdx, value01) {
    const surf = activeMidiSurface();
    if (surf === "rmx") {
      if (knobIdx === 0) {
        rmx.patchState({ sceneAmount: value01 });
        return `RMX Scene ${Math.round(value01 * 100)}%`;
      }
      if (knobIdx === 1) {
        rmx.patchState({ sceneSub: value01 });
        return `RMX Sub ${Math.round(value01 * 100)}%`;
      }
      if (knobIdx === 2) {
        const db = Math.round(-48 + value01 * 54);
        rmx.patchState({ isoLow: db });
        return `Iso Low ${db} dB`;
      }
      const db = Math.round(-48 + value01 * 54);
      rmx.patchState({ isoHigh: db });
      return `Iso High ${db} dB`;
    }

    const st = JSON.parse(JSON.stringify(euclid.getState())) as EuclidState;
    const tr = st.tracks[euclid.selected.idx] ?? st.tracks[4] ?? st.tracks[0];
    if (!tr) return "";
    let label = "";
    if (tr.kind === "drum") {
      if (knobIdx === 0) {
        tr.synth.tune = Math.round(-12 + value01 * 24);
        label = `${tr.name} Tune ${tr.synth.tune > 0 ? "+" : ""}${tr.synth.tune} st`;
      } else if (knobIdx === 1) {
        tr.synth.decay = Math.max(0.1, value01);
        label = `${tr.name} Decay ${Math.round(value01 * 100)}%`;
      } else if (knobIdx === 2) {
        tr.synth.drive = value01;
        label = `${tr.name} Punch ${Math.round(value01 * 100)}%`;
      } else {
        tr.synth.echo = value01;
        label = `${tr.name} Echo ${Math.round(value01 * 100)}%`;
      }
    } else {
      if (knobIdx === 0) {
        tr.synth.cutoff = 0.05 + value01 * 0.95;
        label = `${tr.name} Cutoff ${Math.round(tr.synth.cutoff * 100)}%`;
      } else if (knobIdx === 1) {
        tr.synth.reso = value01 * 0.92;
        label = `${tr.name} Reso ${Math.round(tr.synth.reso * 100)}%`;
      } else if (knobIdx === 2) {
        tr.synth.space = value01;
        label = `${tr.name} Space ${Math.round(value01 * 100)}%`;
      } else {
        tr.synth.echo = value01;
        label = `${tr.name} Echo ${Math.round(value01 * 100)}%`;
      }
    }
    euclid.setState(st, false);
    pushEuclidToEngine();
    return label;
  },

  onFader(faderIdx, value01) {
    if (faderIdx === 0) {
      masterBusFeel.pump = value01;
      renderMasterMixer();
      pushMasterMixerRouting();
      return `Sidechain Pump ${Math.round(value01 * 100)}%`;
    }
    if (faderIdx === 1) {
      masterBusFeel.glue = value01;
      renderMasterMixer();
      pushMasterMixerRouting();
      return `Club Glue ${Math.round(value01 * 100)}%`;
    }
    if (faderIdx === 2) {
      masterMixer.euclid.level = Math.round(value01 * 125) / 100;
      renderMasterMixer();
      pushMasterMixerRouting();
      return `Euclid Vol ${Math.round(masterMixer.euclid.level * 100)}%`;
    }
    const lvl = Math.round(value01 * 125) / 100;
    masterMixer.tr.level = lvl;
    masterMixer.traktor.level = lvl;
    masterMixer.djs.level = lvl;
    renderMasterMixer();
    pushEnginePattern();
    return `Drums Vol ${Math.round(lvl * 100)}%`;
  },

  onModWheel(value01) {
    rmx.patchState({ sceneAmount: value01 });
    return `RMX Scene Riser ${Math.round(value01 * 100)}%`;
  },

  onPitchBend(bipolar) {
    rmx.patchState({ xpadPitch: Math.max(-1, Math.min(1, bipolar)) });
    return `X-Pad Pitch ${Math.round(bipolar * 12)} st`;
  },

  onKeyNote(midiNote, velocity) {
    const st = euclid.getState();
    const sel = st.tracks[euclid.selected.idx];
    const target =
      sel && sel.kind !== "drum"
        ? sel
        : (st.tracks.find((t) => t.id === "bass") ?? st.tracks.find((t) => t.kind !== "drum"));
    if (!target) return "";
    let playMidi = midiNote;
    if (target.kind === "bass" && playMidi >= 52) playMidi -= 12;
    if (midiCtrl.currentMapping.keysScaleLock) {
      playMidi = quantizeMidiToScale(playMidi, st.key, st.scale);
    }
    const chord =
      target.kind === "dub"
        ? ([
            playMidi,
            quantizeMidiToScale(playMidi + 3, st.key, st.scale),
            quantizeMidiToScale(playMidi + 7, st.key, st.scale),
            quantizeMidiToScale(playMidi + 10, st.key, st.scale),
          ] as [number, number, number, number])
        : undefined;
    void audio
      .auditionEuclid({
        kind: target.kind,
        drumVoiceIdx: target.drumVoiceIdx,
        midi: playMidi,
        chord,
        vel: velocity * target.level,
        synth: target.synth,
      })
      .catch(() => {});
    return `${target.name} ${formatMidiNote(playMidi)}`;
  },

  onKeyTranspose(semitones, midiNote) {
    const st = JSON.parse(JSON.stringify(euclid.getState())) as EuclidState;
    st.transpose = Math.max(-12, Math.min(12, Math.round(semitones)));
    euclid.setState(st, false);
    pushEuclidToEngine();
    markSessionDirty();
    const label = `Transpose ${st.transpose > 0 ? "+" : ""}${st.transpose} st (${formatMidiNote(midiNote)})`;
    say(label);
    return label;
  },

  onTransport(cmd) {
    if (cmd === "play") {
      if (!audio.playing) void togglePlay();
      return "Transport Play";
    }
    if (cmd === "stop") {
      if (audio.playing) void togglePlay();
      return "Transport Stop";
    }
    if (cmd === "toggle") {
      void togglePlay();
      return audio.playing ? "Transport Stop" : "Transport Play";
    }
    if (cmd === "rec") {
      if (surfaceMode === "djs") {
        djs.toggleLiveRec();
        return "DJS Live Rec";
      }
      return evolveExternalGroove("swap_bass");
    }
    return evolveExternalGroove("mutate");
  },

  onActivity(ev) {
    midiCtrlPanel.onActivity(ev);
  },

  onPortsChange(ports, activeNames) {
    midiCtrlPanel.onPortsChange(ports, activeNames);
    syncMidiPadLeds();
  },

  onMappingChange(mapping) {
    midiCtrlPanel.onMappingChange(mapping);
    syncMidiPadLeds();
  },

  onLearnChange(target, rem) {
    midiCtrlPanel.onLearnChange(target, rem);
  },
});

function syncMidiPadLeds(): void {
  const euSt = euclid.getState();
  const role = midiCtrl.currentMapping.padRole;
  const activeSlot = euSt.activeSlot ?? "a";
  const leds: MidiPadLedState[] = new Array(16).fill("dim");
  if (role === "euclid_scenes") {
    const slots = ["a", "b", "c", "d"] as const;
    for (let i = 0; i < 4; i++) {
      leds[i] = slots[i] === activeSlot ? "active" : "dim";
    }
    leds[4] = euSt.tracks[0]?.mute ? "muted" : "accent";
    leds[5] = "accent";
    leds[6] = "accent";
    leds[7] = "active";
    for (let i = 0; i < 7; i++) {
      leds[8 + i] = euSt.tracks[i]?.mute ? "muted" : "active";
    }
    leds[15] = "accent";
  } else if (role === "mutes") {
    for (let i = 0; i < 7; i++) {
      leds[i] = euSt.tracks[i]?.mute ? "muted" : "active";
    }
    leds[7] = "accent";
  } else {
    for (let i = 0; i < 4; i++) leds[i] = "active";
    leds[4] = euSt.tracks[0]?.mute ? "muted" : "accent";
    leds[5] = "accent";
    leds[6] = "accent";
    leds[7] = "active";
    for (let i = 0; i < 7; i++) {
      leds[8 + i] = euSt.tracks[i]?.mute ? "muted" : "active";
    }
    leds[15] = euSt.keyLockKick ? "active" : "dim";
  }
  midiCtrl.sendPadLeds(leds);
}

const midiCtrlPanel = new MidiControllerPanel($("midi-controller-drawer"), midiCtrl, {
  getContextInfo: getMidiContextInfo,
  onSay: (msg) => say(msg),
});
$("feel-btn").addEventListener("click", () => {
  const open = !$("feel-drawer").classList.contains("open");
  $("feel-drawer").classList.toggle("open", open);
  $("feel-btn").setAttribute("aria-pressed", String(open));
});

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  internal: "Internal clock",
  tap: "Tap tempo",
  link: "Ableton Link",
  bridge: "CDJ / bridge",
  midi: "MIDI clock",
};

function renderSyncPill(): void {
  const src = clock.source;
  const lock = $("clock").dataset.lock ?? "off";
  const label = SOURCE_LABELS[src] ?? "Clock";
  const following = src === "link" || src === "bridge" || src === "midi";
  $("sync-pill-label").textContent =
    following && lock === "locked" ? `${label} · locked` : following && lock === "searching" ? `${label} · searching` : label;
  $("sync-pill").dataset.source = src;
  $("sync-pill").dataset.lock = lock;
}

let showKeysPinned = loadString("show-keys") === "true";
let metaHeld = false;
const showKeysInput = $<HTMLInputElement>("show-keys");
showKeysInput.checked = showKeysPinned;
function renderShowKeys(): void {
  app.dataset.showKeys = String(showKeysPinned || metaHeld);
}
showKeysInput.addEventListener("change", () => {
  showKeysPinned = showKeysInput.checked;
  saveString("show-keys", String(showKeysPinned));
  renderShowKeys();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Meta" && !metaHeld) {
    metaHeld = true;
    renderShowKeys();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.key === "Meta" && metaHeld) {
    metaHeld = false;
    renderShowKeys();
  }
});
window.addEventListener("blur", () => {
  if (metaHeld) {
    metaHeld = false;
    renderShowKeys();
  }
});
renderShowKeys();

const FIRST_RUN_TEXT: Readonly<Record<SurfaceMode, string>> = {
  sequencer: "New here? Click squares to add drum hits · <kbd>Space</kbd> plays · hold <kbd>⌘</kbd> to see shortcuts · <kbd>?</kbd> for a 30-second guide",
  traktor: "Tap a pattern to layer it over the DJ's track · hold a buildup through the breakdown, let go on the 1 · <kbd>?</kbd> for a 30-second guide",
  euclid: "Click any track to switch its synth or drum sound (◀ ▶) and sculpt Cutoff, Space & Drive · tweak Steps/Pulses/Rotate for polymeters · hit 🎲 Mutate for fresh hooks",
  djs: "Hit the 16 pads with your mouse or the left side of your keyboard · scenes switch whole patterns · <kbd>?</kbd> for a 30-second guide",
  rmx: "Kill the lows, mids or highs with the three big buttons · hold the lever to drop · <kbd>?</kbd> for a 30-second guide",
  booth: "Left: your drum machine · right: the effects · <kbd>⌥~</kbd> moves the keyboard between them",
};
let firstRunDone = loadString("first-run-done") === "true";
function dismissFirstRun(): void {
  if (firstRunDone) return;
  firstRunDone = true;
  saveString("first-run-done", "true");
  $("first-run-hint").hidden = true;
}
function renderFirstRun(): void {
  if (firstRunDone || app.dataset.pocket === "true") {
    $("first-run-hint").hidden = true;
    return;
  }
  $("first-run-text").innerHTML = FIRST_RUN_TEXT[surfaceMode];
  $("first-run-hint").hidden = false;
}
$("first-run-close").addEventListener("click", dismissFirstRun);

// ---- surface mode & individual machine power switches ----

function flashButtonEl(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.remove("kb-flash");
  void el.offsetWidth;
  el.classList.add("kb-flash");
  setTimeout(() => el.classList.remove("kb-flash"), 190);
}

function renderMachinePowerControls(): void {
  powerTrBtn.setAttribute("aria-pressed", String(powerTr));
  powerTrkBtn.setAttribute("aria-pressed", String(powerTraktor));
  powerEuBtn.setAttribute("aria-pressed", String(powerEuclid));
  powerDjsBtn.setAttribute("aria-pressed", String(powerDjs));
  powerRmxBtn.setAttribute("aria-pressed", String(powerRmx));

  $("power-tr-state").textContent = powerTr ? "ACTIVE" : "PASSIVE";
  $("power-trk-state").textContent = powerTraktor ? "ACTIVE" : "PASSIVE";
  $("power-eu-state").textContent = powerEuclid ? "ACTIVE" : "PASSIVE";
  $("power-djs-state").textContent = powerDjs ? "ACTIVE" : "PASSIVE";
  $("power-rmx-state").textContent = powerRmx ? "ACTIVE" : "PASSIVE";

  panelPowerTrBtn.setAttribute("aria-pressed", String(powerTr));
  $("panel-power-tr-label").textContent = powerTr ? "On" : "TR Drums is off — click to turn on";
  $("grid-panel").dataset.machineOff = String(!powerTr);

  panelPowerTrkBtn.setAttribute("aria-pressed", String(powerTraktor));
  $("panel-power-trk-label").textContent = powerTraktor ? "On" : "Pattern Player is off — click to turn on";
  traktor.setPowered(powerTraktor);

  panelPowerEuBtn.setAttribute("aria-pressed", String(powerEuclid));
  $("panel-power-eu-label").textContent = powerEuclid ? "On" : "Euclid is off — click to turn on";
  $("euclid-panel").dataset.machineOff = String(!powerEuclid);

  panelPowerDjsBtn.setAttribute("aria-pressed", String(powerDjs));
  $("panel-power-djs-label").textContent = powerDjs ? "On" : "DJS-1000 is off — click to turn on";
  djs.setPowered(powerDjs);

  panelPowerRmxBtn.setAttribute("aria-pressed", String(powerRmx));
  $("panel-power-rmx-label").textContent = powerRmx ? "On" : "Effects are bypassed — click to turn on";
  if (rmx.isBypassed !== !powerRmx) {
    rmx.setBypassed(!powerRmx);
  } else {
    $("rmx-panel").dataset.machineOff = String(!powerRmx);
  }

  const hkTarget = resolveHotkeyMachine();
  const kbPill = $("kb-target-pill");
  if (hkTarget) {
    kbPill.textContent = `⌨ KEYS → ${MACHINE_LABELS[hkTarget]}`;
    kbPill.dataset.passive = "false";
    kbPill.dataset.target = hkTarget;
  } else {
    kbPill.textContent = `⌨ ${MACHINE_LABELS[viewedMachine()]} is off`;
    kbPill.dataset.passive = "true";
    kbPill.dataset.target = "none";
  }

  $("booth-focus-rmx").setAttribute("aria-pressed", String(hkTarget === "rmx"));
  $("grid-panel").dataset.kbFocused = String(hkTarget === "tr");
  $("traktor-panel").dataset.kbFocused = String(hkTarget === "traktor");
  $("euclid-panel").dataset.kbFocused = String(hkTarget === "euclid");
  $("djs-panel").dataset.kbFocused = String(hkTarget === "djs");
  $("rmx-panel").dataset.kbFocused = String(hkTarget === "rmx");

  app.dataset.powerTr = String(powerTr);
  app.dataset.powerTraktor = String(powerTraktor);
  app.dataset.powerEuclid = String(powerEuclid);
  app.dataset.powerDjs = String(powerDjs);
  app.dataset.powerRmx = String(powerRmx);
  renderMasterMixer();
}

function renderSessionButtons(): void {
  if (justSavedFlash) {
    saveBtn.textContent = "Saved ✓";
    saveBtn.dataset.saveState = "saved";
  } else if (isDirty) {
    saveBtn.textContent = "Save ●";
    saveBtn.dataset.saveState = "dirty";
  } else if (hasSavedSession) {
    saveBtn.textContent = "Saved";
    saveBtn.dataset.saveState = "saved";
  } else {
    saveBtn.textContent = "Save";
    saveBtn.dataset.saveState = "clean";
  }
}

function setSurfaceMode(mode: SurfaceMode): void {
  surfaceMode = mode;
  app.dataset.surface = mode;
  app.dataset.boothDeck = boothLeftDeck;
  $("mode-seq").setAttribute("aria-pressed", String(mode === "sequencer"));
  $("mode-traktor").setAttribute("aria-pressed", String(mode === "traktor"));
  $("mode-euclid").setAttribute("aria-pressed", String(mode === "euclid"));
  $("mode-djs").setAttribute("aria-pressed", String(mode === "djs"));
  $("mode-rmx").setAttribute("aria-pressed", String(mode === "rmx"));
  $("mode-booth").setAttribute("aria-pressed", String(mode === "booth"));
  $("pocket-tab-patterns").setAttribute("aria-pressed", String(mode === "traktor"));
  $("pocket-tab-drums").setAttribute("aria-pressed", String(mode === "sequencer"));
  $("rmx-panel").hidden = mode !== "rmx" && mode !== "booth";
  $("traktor-panel").hidden = !(mode === "traktor" || (mode === "booth" && boothLeftDeck === "traktor"));
  $("euclid-panel").hidden = !(mode === "euclid" || (mode === "booth" && boothLeftDeck === "euclid"));
  $("djs-panel").hidden = !(mode === "djs" || (mode === "booth" && boothLeftDeck === "djs"));
  const trVisible = mode === "sequencer" || (mode === "booth" && boothLeftDeck === "sequencer");
  $("grid-panel").hidden = !trVisible;
  flamModeBtn.hidden = !trVisible;
  presetSelect.hidden = !trVisible;
  kitSelect.hidden = !trVisible;
  $("voice-panel").hidden =
    mode === "rmx" ||
    mode === "traktor" ||
    mode === "euclid" ||
    (mode === "booth" && (boothLeftDeck === "traktor" || boothLeftDeck === "euclid"));
  if (mode !== "booth") {
    $("share-panel").classList.remove("open-in-booth");
    boothHotkeyFocus = "left";
  }
  const DEVBAR_TITLES: Readonly<Record<SurfaceMode, string>> = {
    sequencer: "TR Drums",
    traktor: "Pattern Player",
    euclid: "Euclid",
    djs: "DJS-1000",
    rmx: "RMX FX",
    booth: "Split",
  };
  $("devbar-title").textContent = DEVBAR_TITLES[mode];
  renderFirstRun();

  // Auto-solo the active drum deck unless the user manually toggled machine switches to mix/mute them
  if (!manualDeckMix) {
    if (mode === "traktor" || (mode === "booth" && boothLeftDeck === "traktor")) {
      if (powerTr || powerDjs || powerEuclid || !powerTraktor) {
        powerTraktor = true;
        powerTr = false;
        powerDjs = false;
        powerEuclid = false;
        pushEnginePattern();
      }
    } else if (mode === "euclid" || (mode === "booth" && boothLeftDeck === "euclid")) {
      if (powerTr || powerTraktor || powerDjs || !powerEuclid) {
        powerEuclid = true;
        powerTr = false;
        powerTraktor = false;
        powerDjs = false;
        pushEnginePattern();
      }
    } else if (mode === "djs" || (mode === "booth" && boothLeftDeck === "djs")) {
      if (powerTr || powerTraktor || powerEuclid || !powerDjs) {
        powerDjs = true;
        powerTr = false;
        powerTraktor = false;
        powerEuclid = false;
        pushEnginePattern();
      }
    } else if (mode === "sequencer" || (mode === "booth" && boothLeftDeck === "sequencer")) {
      if (!powerTr || powerDjs || powerTraktor || powerEuclid) {
        powerTr = true;
        powerTraktor = false;
        powerDjs = false;
        powerEuclid = false;
        pushEnginePattern();
      }
    }
  }
  renderMachinePowerControls();
  renderVoicePanel();
  renderTransportFeel();
  howTo.setGuideMode(howToMode(mode), boothLeftDeck);
  djs.render();
  traktor.render();
  if (!$("euclid-panel").hidden) euclid.render();
  if (isDrawerOpen("midiCtrl")) midiCtrlPanel.render();
}

const blurOnPointerClick = (fn: () => void) => (e: MouseEvent) => {
  fn();
  if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
    e.currentTarget.blur();
  }
};

$("mode-seq").addEventListener("click", blurOnPointerClick(() => setSurfaceMode("sequencer")));
$("mode-traktor").addEventListener("click", blurOnPointerClick(() => setSurfaceMode("traktor")));
$("mode-euclid").addEventListener("click", blurOnPointerClick(() => setSurfaceMode("euclid")));
$("mode-djs").addEventListener("click", blurOnPointerClick(() => setSurfaceMode("djs")));
$("mode-rmx").addEventListener("click", blurOnPointerClick(() => setSurfaceMode("rmx")));
$("mode-booth").addEventListener("click", blurOnPointerClick(() => setSurfaceMode("booth")));
$("booth-swap-trk").addEventListener("click", blurOnPointerClick(() => {
  boothLeftDeck = "traktor";
  boothHotkeyFocus = "left";
  setSurfaceMode("booth");
}));
$("booth-swap-tr-from-trk").addEventListener("click", blurOnPointerClick(() => {
  boothLeftDeck = "sequencer";
  boothHotkeyFocus = "left";
  setSurfaceMode("booth");
}));
$("booth-swap-euclid").addEventListener("click", blurOnPointerClick(() => {
  boothLeftDeck = "euclid";
  boothHotkeyFocus = "left";
  setSurfaceMode("booth");
}));
$("booth-swap-tr-from-eu").addEventListener("click", blurOnPointerClick(() => {
  boothLeftDeck = "sequencer";
  boothHotkeyFocus = "left";
  setSurfaceMode("booth");
}));
$("booth-swap-djs").addEventListener("click", blurOnPointerClick(() => {
  boothLeftDeck = "djs";
  boothHotkeyFocus = "left";
  setSurfaceMode("booth");
}));
$("booth-swap-tr").addEventListener("click", blurOnPointerClick(() => {
  boothLeftDeck = "sequencer";
  boothHotkeyFocus = "left";
  setSurfaceMode("booth");
}));
$("booth-focus-rmx").addEventListener("click", blurOnPointerClick(() => {
  boothHotkeyFocus = boothHotkeyFocus === "rmx" ? "left" : "rmx";
  renderMachinePowerControls();
}));
$("rmx-panel").addEventListener("pointerdown", () => {
  if (surfaceMode === "booth" && boothHotkeyFocus !== "rmx") {
    boothHotkeyFocus = "rmx";
    renderMachinePowerControls();
  }
});
for (const leftId of ["grid-panel", "traktor-panel", "euclid-panel", "djs-panel"] as const) {
  $(leftId).addEventListener("pointerdown", () => {
    if (surfaceMode === "booth" && boothHotkeyFocus !== "left") {
      boothHotkeyFocus = "left";
      renderMachinePowerControls();
    }
  });
}

function toggleTrPower(): void {
  checkpoint("power-tr");
  powerTr = !powerTr;
  manualDeckMix = true;
  commit();
}

function toggleTraktorPower(): void {
  checkpoint("power-traktor");
  powerTraktor = !powerTraktor;
  manualDeckMix = true;
  commit();
}

function toggleEuclidPower(): void {
  checkpoint("power-euclid");
  powerEuclid = !powerEuclid;
  manualDeckMix = true;
  commit();
}

function toggleDjsPower(): void {
  checkpoint("power-djs");
  powerDjs = !powerDjs;
  manualDeckMix = true;
  commit();
}

function toggleRmxPower(): void {
  checkpoint("power-rmx");
  powerRmx = !powerRmx;
  rmx.setBypassed(!powerRmx);
  commit();
}

function toggleMachineActive(m: MachineId): boolean {
  if (m === "tr") toggleTrPower();
  else if (m === "traktor") toggleTraktorPower();
  else if (m === "euclid") toggleEuclidPower();
  else if (m === "djs") toggleDjsPower();
  else toggleRmxPower();
  return isMachineActive(m);
}

function soloMachineActive(m: MachineId): void {
  checkpoint(`solo-${m}`);
  if (m === "rmx") {
    powerRmx = true;
    rmx.setBypassed(false);
  } else {
    powerTr = m === "tr";
    powerTraktor = m === "traktor";
    powerEuclid = m === "euclid";
    powerDjs = m === "djs";
    manualDeckMix = true;
  }
  commit();
}

powerTrBtn.addEventListener("click", blurOnPointerClick(toggleTrPower));
panelPowerTrBtn.addEventListener("click", blurOnPointerClick(toggleTrPower));
powerTrkBtn.addEventListener("click", blurOnPointerClick(toggleTraktorPower));
panelPowerTrkBtn.addEventListener("click", blurOnPointerClick(toggleTraktorPower));
powerEuBtn.addEventListener("click", blurOnPointerClick(toggleEuclidPower));
panelPowerEuBtn.addEventListener("click", blurOnPointerClick(toggleEuclidPower));
powerDjsBtn.addEventListener("click", blurOnPointerClick(toggleDjsPower));
panelPowerDjsBtn.addEventListener("click", blurOnPointerClick(toggleDjsPower));
powerRmxBtn.addEventListener("click", blurOnPointerClick(toggleRmxPower));
panelPowerRmxBtn.addEventListener("click", blurOnPointerClick(toggleRmxPower));

// ---- rendering ----

const pct = (v: number) => `${Math.round(v * 100)}%`;
const gainDb = (g: number) => (g > 0 ? 20 * Math.log10(g) : -Infinity);

function renderGrid(): void {
  grid.render(spec, selected, voiceFx, editBank);
}

function formatVoicePhys(voice: VoiceId, v: VoiceSpec, cymbalMode = spec.cymbal_mode): string {
  const lvlDb = v.level > 0.001 ? `${(20 * Math.log10(v.level)).toFixed(1)} dB` : "−∞ dB";
  switch (voice) {
    case "kick":
      return `${Math.round(36 + v.tune * 59)} Hz · ${Math.round(120 + v.decay * 860)} ms · ${lvlDb}`;
    case "snare":
      return `${Math.round(135 + v.tune * 130)} Hz · ${Math.round(80 + v.decay * 340)} ms · ${lvlDb}`;
    case "low_tom":
      return `${Math.round(68 + v.tune * 57)} Hz · ${Math.round(130 + v.decay * 490)} ms · ${lvlDb}`;
    case "mid_tom":
      return `${Math.round(105 + v.tune * 80)} Hz · ${Math.round(115 + v.decay * 440)} ms · ${lvlDb}`;
    case "high_tom":
      return `${Math.round(155 + v.tune * 120)} Hz · ${Math.round(100 + v.decay * 390)} ms · ${lvlDb}`;
    case "rim":
      return `${Math.round(420 + v.tune * 920)} Hz · 38 ms · ${lvlDb}`;
    case "clap":
      return `4-burst · ${Math.round(90 + v.decay * 370)} ms · ${lvlDb}`;
    case "closed_hat":
      return `${Math.round(320 + v.tune * 360)} Hz · ${Math.round(28 + v.decay * 87)} ms · ${lvlDb}`;
    case "open_hat":
      return `${(cymbalMode & 1) !== 0 ? "9O9 Ride" : "6-Osc Hat"} · ${Math.round(140 + v.decay * 680)} ms · ${lvlDb}`;
    case "cowbell":
      return `${(cymbalMode & 2) !== 0 ? "9O9 Crash" : `${Math.round(510 + v.tune * 85)} Hz`} · ${lvlDb}`;
  }
}

function renderMixerDrawer(): void {
  $("mixer-toggle").setAttribute("aria-pressed", String(mixerOpen));
  mixerDrawer.hidden = !mixerOpen;
  if (!mixerOpen) return;
  if (!mixerDrawer.children.length) {
    mixerDrawer.replaceChildren(
      ...VOICES.map((voice) => {
        const strip = document.createElement("div");
        strip.className = "mixer-strip";
        strip.dataset.mixerVoice = voice.id;
        strip.innerHTML =
          `<button type="button" class="mixer-sel" data-msel="${voice.id}">${voice.short}</button>` +
          `<input type="range" class="mixer-fader" min="0" max="1" step="0.01" data-mlevel="${voice.id}" aria-label="${voice.name} mixer level" />` +
          `<output class="mixer-out" data-mout="${voice.id}"></output>` +
          `<div class="mixer-btns">` +
          `<button type="button" class="solo" data-msolo="${voice.id}" aria-label="Solo ${voice.name}">S</button>` +
          `<button type="button" class="mute" data-mmute="${voice.id}" aria-label="Mute ${voice.name}">M</button>` +
          `</div>`;
        strip.querySelector<HTMLButtonElement>("[data-msel]")!.addEventListener("click", () => {
          selected = voice.id;
          renderControls();
        });
        const fader = strip.querySelector<HTMLInputElement>("[data-mlevel]")!;
        fader.addEventListener("input", () => {
          checkpoint(`${voice.id}.level`);
          spec.voices[voice.id].level = Number(fader.value);
          commit();
        });
        strip.querySelector<HTMLButtonElement>("[data-msolo]")!.addEventListener("click", () => {
          checkpoint();
          spec.voices[voice.id].solo = !spec.voices[voice.id].solo;
          commit();
        });
        strip.querySelector<HTMLButtonElement>("[data-mmute]")!.addEventListener("click", () => {
          checkpoint();
          spec.voices[voice.id].mute = !spec.voices[voice.id].mute;
          commit();
        });
        return strip;
      }),
    );
  }
  for (const voice of VOICES) {
    const v = spec.voices[voice.id];
    const strip = mixerDrawer.querySelector<HTMLElement>(`[data-mixer-voice="${voice.id}"]`);
    if (!strip) continue;
    strip.classList.toggle("selected", voice.id === selected);
    const fader = strip.querySelector<HTMLInputElement>("[data-mlevel]")!;
    if (fader.value !== String(v.level)) fader.value = String(v.level);
    strip.querySelector<HTMLElement>("[data-mout]")!.textContent = pct(v.level);
    strip.querySelector<HTMLButtonElement>("[data-msolo]")!.setAttribute("aria-pressed", String(v.solo));
    strip.querySelector<HTMLButtonElement>("[data-mmute]")!.setAttribute("aria-pressed", String(v.mute));
  }
}

function renderVariationBar(): void {
  const isChained = spec.variation === 2 || spec.variation === 5;
  $("var-bank-a").setAttribute(
    "aria-pressed",
    String(spec.variation === 0 || (isChained && editBank === "a")),
  );
  $("var-bank-b").setAttribute(
    "aria-pressed",
    String(spec.variation === 1 || (isChained && editBank === "b")),
  );
  $("var-bank-c").setAttribute(
    "aria-pressed",
    String(spec.variation === 3 || (spec.variation === 5 && editBank === "c")),
  );
  $("var-bank-d").setAttribute(
    "aria-pressed",
    String(spec.variation === 4 || (spec.variation === 5 && editBank === "d")),
  );
  $("var-bank-ab").setAttribute("aria-pressed", String(spec.variation === 2));
  $("var-bank-abcd").setAttribute("aria-pressed", String(spec.variation === 5));
  $("var-follow").setAttribute("aria-pressed", String(followBars));
  for (const bar of BAR_IDS) {
    $(`var-bank-${bar}`).classList.toggle(
      "chain-active",
      isChained && playingBar === bar && playingStep >= 0,
    );
  }
  lastStepSelect.value = String(spec.last_step);
  autoFillSelect.value = String(spec.auto_fill_bars);
  fillHoldBtn.setAttribute("aria-pressed", String(spec.fill));
}

function renderGrooveAndFxControls(): void {
  grooveSelect.value = activeGrooveId;
  humanizeInput.value = String(humanizeAmount);
  $("humanize-out").textContent = pct(humanizeAmount);
  vfxLevelInput.value = String(voiceFxLevel);
  $("vfx-level-out").textContent = pct(voiceFxLevel);

  const selFx = voiceFx[selected];
  const selInfo = voiceInfo(selected);
  $("vfx-echo").setAttribute("aria-pressed", String(selFx.echo));
  $("vfx-echo").textContent = "Echo";
  $("vfx-reverb").setAttribute("aria-pressed", String(selFx.reverb));
  $("vfx-reverb").textContent = "Reverb";
  $("vfx-filter").setAttribute("aria-pressed", String(selFx.filter));
  $("vfx-filter").textContent = "Filter";
  const vfxHead = document.querySelector<HTMLElement>(".vfx-col .tr-perf-head .label");
  if (vfxHead) vfxHead.textContent = `Effects on ${(DRUM_LABELS[selected] ?? selInfo.name).toLowerCase()}`;

  $("grp-fx-snare").setAttribute("aria-pressed", String(isGroupEchoActive(voiceFx, "snare_clap")));
  $("grp-fx-hats").setAttribute("aria-pressed", String(isGroupEchoActive(voiceFx, "hats")));
  $("grp-fx-toms").setAttribute("aria-pressed", String(isGroupEchoActive(voiceFx, "toms")));

  // Build concise readout of active per-voice FX
  const activeSummaries: string[] = [];
  for (const v of VOICES) {
    const f = voiceFx[v.id];
    const tags: string[] = [];
    if (f.echo) tags.push("EC");
    if (f.reverb) tags.push("RV");
    if (f.filter) tags.push("FL");
    if (tags.length > 0) activeSummaries.push(`${v.short}:${tags.join("+")}`);
  }
  vfxReadout.textContent =
    activeSummaries.length > 0
      ? `FX ON (${pct(voiceFxLevel)}) · ${activeSummaries.join(" ")}`
      : "DRY · NO VOICE FX";
}

function renderVoicePanel(): void {
  const info = voiceInfo(selected);
  const target = focusedSpec();
  const loadedWav = sampleBank.getLoaded(selected);
  const selIdx = VOICES.findIndex((v) => v.id === selected);
  const hasCc0 = !loadedWav && selIdx >= 0 && Boolean(cc0LoadedMask[selIdx]);
  const cc0Name = CC0_KITS.find((k) => k.id === masterBusFeel.kitPack)?.name ?? "CC0 Kit";
  const drumName = DRUM_LABELS[selected] ?? info.name;
  $("voice-title").innerHTML = loadedWav
    ? `${drumName} <small class="vb-code">${info.short}</small> <span class="src-badge wav">WAV: ${loadedWav.name}</span>`
    : hasCc0
      ? `${drumName} <small class="vb-code">${info.short}</small> <span class="src-badge cc0">CC0: ${cc0Name}</span>`
      : `${drumName} <small class="vb-code">${info.short}</small> <span class="src-badge synth">Synth</span>`;
  for (let i = 0; i < VOICES.length; i++) {
    const v = VOICES[i]!;
    const rowEl = document.querySelector<HTMLElement>(`.row[data-voice="${v.id}"]`);
    if (rowEl) {
      const wav = sampleBank.getLoaded(v.id);
      rowEl.dataset.hasWav = String(Boolean(wav));
      const lbl = rowEl.querySelector<HTMLElement>(".voice-btn");
      if (lbl) {
        lbl.title = wav
          ? `WAV Sample: ${wav.name} (${wav.source})`
          : cc0LoadedMask[i]
            ? `${v.name} (${cc0Name} CC0 Sample)`
            : `${v.name} (Synthesized DSP)`;
      }
    }
  }
  const v = target.voices[selected];
  const existing = voiceControls.dataset.voice === selected;
  if (!existing) {
    voiceControls.dataset.voice = selected;
    voiceControls.replaceChildren(
      ...info.controls.map((c) => {
        const id = `vc-${c}`;
        const label = document.createElement("label");
        label.className = "knob";
        label.htmlFor = id;
        const head = document.createElement("span");
        head.className = "knob-label";
        head.textContent = `${CONTROL_LABELS[c]} `;
        const out = document.createElement("output");
        out.id = `${id}-out`;
        head.append(out);
        const input = document.createElement("input");
        input.id = id;
        input.type = "range";
        input.min = "0";
        input.max = "1";
        input.step = "0.01";
        input.dataset.control = c;
        input.setAttribute("aria-label", `${info.name} ${CONTROL_LABELS[c].toLowerCase()}`);
        input.addEventListener("input", () => {
          checkpoint(`${selected}.${c}`);
          focusedSpec().voices[selected][c as ControlId] = Number(input.value);
          commit();
        });
        label.append(head, input);
        return label;
      }),
    );
    const mute = document.createElement("button");
    mute.type = "button";
    mute.className = "toggle voice-mute";
    mute.id = "voice-mute";
    mute.textContent = "Mute";
    mute.addEventListener("click", () => {
      checkpoint();
      const s = focusedSpec();
      s.voices[selected].mute = !s.voices[selected].mute;
      commit();
    });
    voiceControls.append(mute);
  }
  for (const input of voiceControls.querySelectorAll<HTMLInputElement>("input[data-control]")) {
    const c = input.dataset.control as ControlId;
    if (input.value !== String(v[c])) input.value = String(v[c]);
    $(`${input.id}-out`).textContent = pct(v[c]);
  }
  const mute = $("voice-mute");
  mute.setAttribute("aria-pressed", String(v.mute));
  mute.setAttribute("aria-label", `Mute ${info.name}`);

  // Extra hardware controls & physical parameter telemetry (#voice-extra)
  if (voiceExtra.dataset.voice !== selected) {
    voiceExtra.dataset.voice = selected;
    const nodes: HTMLElement[] = [];

    const soloBtn = document.createElement("button");
    soloBtn.type = "button";
    soloBtn.id = "voice-solo";
    soloBtn.className = "toggle small voice-solo";
    soloBtn.textContent = "Solo";
    soloBtn.addEventListener("click", () => {
      checkpoint();
      const s = focusedSpec();
      s.voices[selected].solo = !s.voices[selected].solo;
      commit();
    });
    nodes.push(soloBtn);

    if (selected === "kick") {
      const wrap = document.createElement("label");
      wrap.className = "knob extra-knob";
      wrap.htmlFor = "vc-kick-attack";
      wrap.innerHTML =
        `<span class="knob-label">Attack <output id="vc-kick-attack-out"></output></span>` +
        `<input id="vc-kick-attack" type="range" min="0" max="1" step="0.01" aria-label="Bass drum click attack" />`;
      const atk = wrap.querySelector<HTMLInputElement>("input")!;
      atk.addEventListener("input", () => {
        checkpoint("kick.tone");
        focusedSpec().voices.kick.tone = Number(atk.value);
        commit();
      });
      nodes.push(wrap);
    } else if (selected === "open_hat") {
      const rideBtn = document.createElement("button");
      rideBtn.type = "button";
      rideBtn.id = "vc-oh-ride";
      rideBtn.className = "toggle small";
      rideBtn.addEventListener("click", () => {
        checkpoint("cymbal-mode");
        focusedSpec().cymbal_mode ^= 1;
        commit();
      });
      nodes.push(rideBtn);
    } else if (selected === "cowbell") {
      const crashBtn = document.createElement("button");
      crashBtn.type = "button";
      crashBtn.id = "vc-cb-crash";
      crashBtn.className = "toggle small";
      crashBtn.addEventListener("click", () => {
        checkpoint("cymbal-mode");
        focusedSpec().cymbal_mode ^= 2;
        commit();
      });
      nodes.push(crashBtn);
    }

    const phys = document.createElement("output");
    phys.id = "voice-phys";
    phys.className = "voice-phys";
    nodes.push(phys);
    voiceExtra.replaceChildren(...nodes);
  }

  const soloBtn = $<HTMLButtonElement>("voice-solo");
  soloBtn.setAttribute("aria-pressed", String(v.solo));
  soloBtn.setAttribute("aria-label", `Solo ${info.name}`);
  if (selected === "kick") {
    const atk = $<HTMLInputElement>("vc-kick-attack");
    if (atk.value !== String(v.tone)) atk.value = String(v.tone);
    $("vc-kick-attack-out").textContent = pct(v.tone);
  } else if (selected === "open_hat") {
    const isRide = (target.cymbal_mode & 1) !== 0;
    const rideBtn = $<HTMLButtonElement>("vc-oh-ride");
    rideBtn.setAttribute("aria-pressed", String(isRide));
    rideBtn.textContent = isRide ? "9O9 Ride" : "Open Hat";
  } else if (selected === "cowbell") {
    const isCrash = (target.cymbal_mode & 2) !== 0;
    const crashBtn = $<HTMLButtonElement>("vc-cb-crash");
    crashBtn.setAttribute("aria-pressed", String(isCrash));
    crashBtn.textContent = isCrash ? "9O9 Crash" : "8O8 Bell";
  }
  $("voice-phys").textContent = formatVoicePhys(selected, v, target.cymbal_mode);
}

function renderTransportFeel(): void {
  const active = focusedSpec();
  shuffle.value = String(active.shuffle);
  accent.value = String(active.accent);
  flam.value = String(active.flam);
  $("shuffle-out").textContent = pct(active.shuffle);
  $("accent-out").textContent = pct(active.accent);
  $("flam-out").textContent = pct(active.flam);
}

function renderControls(): void {
  renderGrid();
  renderVoicePanel();
  renderGrooveAndFxControls();
  renderVariationBar();
  renderMixerDrawer();
  renderMachinePowerControls();
  renderSessionButtons();
  rmx.render();
  djs.syncBaseBpm(spec.bpm);
  djs.render();
  traktor.render();
  if (!clock.following && !bpmEditing) bpmInput.value = String(spec.bpm);
  renderTransportFeel();
  const db = gainDb(spec.render.output_gain);
  gain.value = String(Number.isFinite(db) ? Math.max(-24, Math.min(12, db)) : -24);
  $("gain-out").textContent = formatDb(Math.round(db * 10) / 10, "dB");
  limiter.checked = spec.render.limiter;
  flamModeBtn.setAttribute("aria-pressed", String(flamMode));
  app.dataset.flamMode = String(flamMode);
  presetSelect.value = activePresetId;
  kitSelect.value = activeKitId;
  if (activePresetId) app.dataset.preset = activePresetId;
  else delete app.dataset.preset;
  if (activeKitId) app.dataset.kit = activeKitId;
  else delete app.dataset.kit;
  $("grid-hint").textContent = flamMode
    ? "flam edit: tap toggles a flam"
    : "tap a step: off → hit → accent · EC/RV/FL: per-voice FX";
  undoBtn.disabled = undoStack.length === 0;
}

/** Steps per beat in the core (sequencer::BEATS_PER_STEP = 0.25). */
const STEPS_PER_BEAT = 4;

function barAtTotalSteps(s: PatternSpec, totalSteps: number, loopLen: number): BarId {
  const barCount = Math.floor(totalSteps / loopLen);
  if (s.variation === 5) return BAR_IDS[barCount % 4]!;
  if (s.variation === 2) return barCount % 2 === 1 ? "b" : "a";
  return initialEditBar(s);
}

function followPlayhead(): void {
  playheadFrame = 0;
  if (!audio.playing || renderedStep < 0) {
    playingStep = -1;
    playingBar = editBank;
    djsPlayingBar = djsEditBank;
    renderPlayhead();
    return;
  }
  const activeDeck = !powerTr && powerDjs ? djsSpec : spec;
  const loopLen = powerTr && powerDjs ? STEP_COUNT : Math.max(1, activeDeck.last_step || STEP_COUNT);
  const beat = audio.beatHeardAt(performance.now());
  let step: number;
  let bar: BarId = initialEditBar(spec);
  let dBar: BarId = initialEditBar(djsSpec);
  if (beat === null) {
    step = renderedStep % loopLen;
  } else if (beat < 0) {
    step = -1;
  } else {
    const totalSteps = Math.floor(beat * STEPS_PER_BEAT);
    step = totalSteps % loopLen;
    bar = barAtTotalSteps(spec, totalSteps, Math.max(1, spec.last_step || STEP_COUNT));
    dBar = barAtTotalSteps(djsSpec, totalSteps, Math.max(1, djsSpec.last_step || STEP_COUNT));
  }
  if (step !== playingStep || bar !== playingBar || dBar !== djsPlayingBar) {
    playingStep = step;
    playingBar = bar;
    djsPlayingBar = dBar;
    if (followBars && (spec.variation === 2 || spec.variation === 5) && step >= 0 && editBank !== bar) {
      editBank = bar;
      renderGrid();
      renderVariationBar();
    }
    renderPlayhead();
  }
  playheadFrame = requestAnimationFrame(followPlayhead);
}

function renderPlayhead(): void {
  const isChained = spec.variation === 2 || spec.variation === 5;
  const gridHead = !isChained || playingBar === editBank ? playingStep : -1;
  grid.setPlayhead(gridHead);
  if (app.dataset.playingStep !== String(playingStep)) app.dataset.playingStep = String(playingStep);
  if (app.dataset.playingBar !== playingBar) app.dataset.playingBar = playingBar;
  const playing = audio.playing;
  playBtn.textContent = playing ? "Stop" : "Play";
  playBtn.setAttribute("aria-pressed", String(playing));
  if (audio.armed) playBtn.dataset.armed = "true";
  else delete playBtn.dataset.armed;
  for (const bar of BAR_IDS) {
    $(`var-bank-${bar}`).classList.toggle(
      "chain-active",
      isChained && playingBar === bar && playingStep >= 0,
    );
  }
  if (!($("djs-panel").hidden)) djs.render();
  if (!($("traktor-panel").hidden)) traktor.render();
  if (!audio.playing && !$("euclid-panel").hidden) euclid.setPlayhead(-1);
}

const MODE_LABEL: Record<EngineMode, string> = {
  worklet: "wasm · AudioWorklet",
  script: "wasm · ScriptProcessor",
  js: "JS core · ScriptProcessor",
};

function renderStatus(state: AudioState, detail?: string): void {
  const el = $("status");
  const sr = audio.sampleRate;
  el.dataset.state = state;
  el.textContent =
    state === "idle"
      ? "audio off — press Play"
      : state === "starting"
        ? "starting audio…"
        : state === "running"
          ? `running${sr ? ` · ${sr / 1000} kHz` : ""}`
          : `audio failed: ${detail ?? "unknown"}`;
  if (audio.mode) {
    app.dataset.engine = audio.mode;
    $("engine-mode").textContent = MODE_LABEL[audio.mode];
  }
  app.removeAttribute("aria-busy");
  clock.onAudioState(state);
  if (state !== "running") renderPlayhead();
}

function onEngineStatus(status: EngineStatus): void {
  meter.set(status.peak);
  clock.onStatus(status);
  renderSyncPill();
  if (clock.following) bpmInput.value = status.tempo.toFixed(2);
  if (audio.armed) playBtn.dataset.armed = "true";
  else delete playBtn.dataset.armed;
  if (!$("djs-panel").hidden) djs.render();
  if (!$("euclid-panel").hidden) {
    const abs = audio.playing && status.beat >= 0 ? Math.floor(status.beat * 4 + 1e-4) : -1;
    euclid.setPlayhead(abs);
  }
}

// ---- multi-machine audio engine routing (TR Drums vs Pioneer DJS-1000) ----

function stepRank(ch: string): number {
  return ch === "F" ? 4 : ch === "X" ? 3 : ch === "f" ? 2 : ch === "x" ? 1 : 0;
}

function mergeStepChar(a: string, b: string): StepChar {
  if (a === "-") return (b as StepChar) || "-";
  if (b === "-") return (a as StepChar) || "-";
  if ((a === "X" && b === "f") || (a === "f" && b === "X")) return "F";
  return stepRank(a) >= stepRank(b) ? (a as StepChar) : (b as StepChar);
}

function audibleStepsForFourBarSlot(
  s: PatternSpec,
  voice: VoiceId,
  slot: BarId,
  anySolo: boolean,
): string {
  const sv = s.voices[voice];
  if (sv.mute || (anySolo && !sv.solo)) return EMPTY_STEPS;
  let srcBar: BarId = slot;
  if (s.variation === 0) srcBar = "a";
  else if (s.variation === 1) srcBar = "b";
  else if (s.variation === 3) srcBar = "c";
  else if (s.variation === 4) srcBar = "d";
  else if (s.variation === 2) srcBar = slot === "b" || slot === "d" ? "b" : "a";
  const raw = normalizeSteps(stepsForBar(sv, srcBar));
  const loop = Math.max(1, Math.min(STEP_COUNT, s.last_step || STEP_COUNT));
  if (loop === STEP_COUNT) return raw;
  let out = "";
  for (let i = 0; i < STEP_COUNT; i++) out += raw[i % loop] ?? "-";
  return out;
}

function shapeDeckForMix(src: PatternSpec, ch: MasterDeckChannel): PatternSpec {
  if (Math.abs(ch.level - 1) < 0.005 && !ch.lowCut) return src;
  const out = cloneSpec(src);
  for (const v of VOICES) {
    const sv = out.voices[v.id];
    let g = ch.level;
    if (ch.lowCut && (v.id === "kick" || v.id === "low_tom")) g *= v.id === "kick" ? 0 : 0.25;
    sv.level = Math.max(0, Math.min(1.5, sv.level * g));
  }
  return out;
}

function buildEngineSpec(): PatternSpec {
  const candidates: Array<{ id: "tr" | "traktor" | "djs"; spec: PatternSpec }> = [];
  if (isDeckAudibleInMix("tr")) candidates.push({ id: "tr", spec: shapeDeckForMix(spec, masterMixer.tr) });
  if (isDeckAudibleInMix("traktor")) candidates.push({ id: "traktor", spec: shapeDeckForMix(traktorSpec, masterMixer.traktor) });
  if (isDeckAudibleInMix("djs")) candidates.push({ id: "djs", spec: shapeDeckForMix(djsSpec, masterMixer.djs) });

  // Place the focused active drum deck FIRST so its voice shaping & kit model win on shared voices
  const focusDrum = isTraktorFocused() ? "traktor" : isDjsFocused() ? "djs" : "tr";
  candidates.sort((a, b) => (a.id === focusDrum ? -1 : b.id === focusDrum ? 1 : 0));
  const activeDecks = candidates.map((c) => c.spec);

  if (activeDecks.length === 0) {
    const silent = cloneSpec(spec);
    silent.variation = 0;
    silent.fill = false;
    silent.auto_fill_bars = 0;
    for (const v of VOICES) {
      const sv = silent.voices[v.id];
      sv.steps = EMPTY_STEPS;
      delete sv.steps_b;
      delete sv.steps_c;
      delete sv.steps_d;
      sv.mute = false;
      sv.solo = false;
    }
    return silent;
  }

  if (activeDecks.length === 1) {
    return activeDecks[0]!;
  }

  // Multiple drum machines are ACTIVE: merge all active 4-bar streams sample-accurately
  const merged = cloneSpec(activeDecks[0]!);
  merged.variation = 5;
  merged.last_step = STEP_COUNT;
  const soloFlags = activeDecks.map((d) => VOICES.some((v) => d.voices[v.id].solo));

  for (const v of VOICES) {
    const deckBars = activeDecks.map((d, dIdx) =>
      BAR_IDS.map((b) => audibleStepsForFourBarSlot(d, v.id, b, soloFlags[dIdx]!)),
    );
    const combinedBars = BAR_IDS.map((_, bIdx) => {
      let s = "";
      for (let i = 0; i < STEP_COUNT; i++) {
        let ch: StepChar = "-";
        for (let dIdx = 0; dIdx < deckBars.length; dIdx++) {
          ch = mergeStepChar(ch, deckBars[dIdx]![bIdx]![i] ?? "-");
        }
        s += ch;
      }
      return s;
    });
    const mv = merged.voices[v.id];
    mv.steps = combinedBars[0]!;
    mv.steps_b = combinedBars[1]!;
    mv.steps_c = combinedBars[2]!;
    mv.steps_d = combinedBars[3]!;
    mv.mute = false;
    mv.solo = false;

    const firstWithHits = deckBars.findIndex((bars) => bars.some((b) => b !== EMPTY_STEPS));
    if (firstWithHits > 0) {
      const src = activeDecks[firstWithHits]!.voices[v.id];
      mv.tune = src.tune;
      mv.decay = src.decay;
      mv.tone = src.tone;
      mv.snappy = src.snappy;
      mv.level = src.level;
      mv.echo_send = src.echo_send;
      mv.reverb_send = src.reverb_send;
      mv.filter_send = src.filter_send;
    }
  }
  return sanitize(merged);
}

function pushEnginePattern(): void {
  const engineSpec = buildEngineSpec();
  // Forward full voice metadata to Host WAV Sampler, then silence Wasm synth on WAV-backed voices
  audio.setSampleMeta({
    variation: engineSpec.variation,
    lastStep: engineSpec.last_step,
    accent: engineSpec.accent,
    flam: engineSpec.flam,
    voices: VOICES.map((v) => engineSpec.voices[v.id]),
  });
  const anySample = sampleBank.hasAnyLoaded() || cc0LoadedMask.some(Boolean);
  const synthSpec = anySample ? cloneSpec(engineSpec) : engineSpec;
  if (anySample) {
    for (let i = 0; i < VOICES.length; i++) {
      const v = VOICES[i]!;
      if (sampleBank.getLoaded(v.id) || cc0LoadedMask[i]) {
        synthSpec.voices[v.id].level = 0;
      }
    }
  }
  audio.setPattern(specBytes(synthSpec));
  const trIsPrimary =
    powerTr && (!isTraktorFocused() || !powerTraktor) && (!isDjsFocused() || !powerDjs);
  audio.setKit(trIsPrimary ? activeKitId : "", synthSpec);
  pushMasterMixerRouting();
}

function buildShareUrl(code: string): string {
  try {
    return `${location.origin}${location.pathname}${location.search}#p=${code}`;
  } catch {
    return `#p=${code}`;
  }
}

interface CommitOptions {
  skipUrlHash?: boolean;
  markModified?: boolean;
}

/** Apply a change everywhere: DOM, audio engine, share fields, and URL hash (never auto-persisting to localStorage). */
function commit(opts?: CommitOptions): void {
  syncFxIntoSpec(spec);
  spec = sanitize(spec);
  traktorSpec.bpm = spec.bpm;
  traktorSpec.render = { ...spec.render };
  traktorSpec = sanitize(traktorSpec);
  djsSpec.bpm = spec.bpm;
  djsSpec.render = { ...spec.render };
  djsSpec = sanitize(djsSpec);
  if (!booting && opts?.markModified !== false) {
    isDirty = true;
    justSavedFlash = false;
  }
  renderControls();
  pushEnginePattern();
  audio.setVoiceFxLevel(voiceFxLevel);
  const code = encodeCode(
    !powerTr && powerTraktor && !powerDjs
      ? traktorSpec
      : !powerTr && powerDjs
        ? djsSpec
        : spec,
  );
  shareCode.value = code;
  if (opts?.skipUrlHash) {
    clearTimeout(urlTimer);
    urlTimer = undefined;
    if (!SINGLE) shareLink.value = buildShareUrl(code);
  } else {
    scheduleUrlWrite();
  }
}

const URL_WRITE_MS = 120;
let urlTimer: ReturnType<typeof setTimeout> | undefined;
let lastUrlWrite = -Infinity;

function scheduleUrlWrite(): void {
  const wait = URL_WRITE_MS - (performance.now() - lastUrlWrite);
  if (wait <= 0) writeUrl();
  else urlTimer ??= setTimeout(writeUrl, wait);
}

function writeUrl(): void {
  clearTimeout(urlTimer);
  urlTimer = undefined;
  lastUrlWrite = performance.now();
  const code = shareCode.value;
  if (!SINGLE) {
    try {
      if (location.hash !== "#p=" + code) history.replaceState(null, "", "#p=" + code);
    } catch {
      /* sandboxed: the share panel still has the code */
    }
    shareLink.value = location.href;
  }
}

// ---- undo ----

function snapshotState(euclidPrevJson?: string): string {
  const entry: HistoryEntry = {
    spec,
    traktorSpec,
    djsSpec,
    djsEditBank,
    presetId: activePresetId,
    kitId: activeKitId,
    grooveId: activeGrooveId,
    humanize: humanizeAmount,
    voiceFx: cloneVoiceFxMap(voiceFx),
    voiceFxLevel,
    powerTr,
    powerTraktor,
    powerEuclid,
    powerDjs,
    powerRmx,
    manualDeckMix,
    euclidJson: euclidPrevJson ?? JSON.stringify(euclid.getState()),
    masterMixer: JSON.parse(JSON.stringify(masterMixer)) as MasterMixerState,
    masterBusFeel: { ...masterBusFeel },
  };
  return JSON.stringify(entry);
}

function restoreSnapshot(raw: string): void {
  const parsed = JSON.parse(raw) as HistoryEntry | PatternSpec;
  if (parsed && typeof parsed === "object" && "spec" in parsed) {
    spec = sanitize(parsed.spec);
    if (parsed.traktorSpec) {
      traktorSpec = sanitize(parsed.traktorSpec);
    }
    if (parsed.djsSpec) {
      djsSpec = sanitize(parsed.djsSpec);
      djsEditBank = parsed.djsEditBank ?? initialEditBar(djsSpec);
    }
    activePresetId = parsed.presetId ?? "";
    activeKitId = parsed.kitId ?? "";
    activeGrooveId = parsed.grooveId ?? "";
    humanizeAmount = typeof parsed.humanize === "number" ? parsed.humanize : spec.humanize;
    voiceFx = parsed.voiceFx ? cloneVoiceFxMap(parsed.voiceFx) : defaultVoiceFxMap();
    voiceFxLevel = typeof parsed.voiceFxLevel === "number" ? parsed.voiceFxLevel : 0.72;
    if (typeof parsed.powerTr === "boolean") powerTr = parsed.powerTr;
    if (typeof parsed.powerTraktor === "boolean") powerTraktor = parsed.powerTraktor;
    if (typeof parsed.powerEuclid === "boolean") powerEuclid = parsed.powerEuclid;
    if (typeof parsed.powerDjs === "boolean") powerDjs = parsed.powerDjs;
    if (typeof parsed.powerRmx === "boolean") {
      powerRmx = parsed.powerRmx;
      rmx.setBypassed(!powerRmx);
    }
    if (typeof parsed.manualDeckMix === "boolean") manualDeckMix = parsed.manualDeckMix;
    if (parsed.euclidJson) {
      try {
        euclid.setState(JSON.parse(parsed.euclidJson) as EuclidState, false);
      } catch {
        /* keep the current Euclid state */
      }
    }
    if (parsed.masterMixer && parsed.masterMixer.tr && parsed.masterMixer.euclid) masterMixer = parsed.masterMixer;
    if (parsed.masterBusFeel && typeof parsed.masterBusFeel.pump === "number") {
      const prevKit = masterBusFeel.kitPack;
      masterBusFeel = { ...parsed.masterBusFeel };
      if (SINGLE) masterBusFeel.kitPack = "synth";
      if (masterBusFeel.kitPack !== prevKit) void applyCc0Kit(masterBusFeel.kitPack, true);
    }
    editBank = initialEditBar(spec);
  } else {
    spec = sanitize(parsed);
    syncFxFromSpec(spec);
  }
}

/** Saves the current pattern for undo. Same-key changes within 1.5 s (a slider drag) coalesce. */
function checkpoint(key = "", euclidPrevJson?: string): void {
  const now = performance.now();
  if (key && key === lastCheckpoint.key && now - lastCheckpoint.at < 1500) {
    lastCheckpoint.at = now;
    return;
  }
  lastCheckpoint = { key, at: now };
  undoStack.push(snapshotState(euclidPrevJson));
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  undoBtn.disabled = undoStack.length === 0;
}

function undo(): void {
  const prev = undoStack.pop();
  if (prev === undefined) return;
  redoStack.push(snapshotState());
  restoreSnapshot(prev);
  lastCheckpoint = { key: "", at: 0 };
  commit();
}

function redo(): void {
  const next = redoStack.pop();
  if (next === undefined) return;
  undoStack.push(snapshotState());
  restoreSnapshot(next);
  lastCheckpoint = { key: "", at: 0 };
  commit();
}

// ---- transport ----

async function togglePlay(fromExternal = false): Promise<void> {
  if (audio.playing) {
    audio.stop();
  } else {
    try {
      await audio.play();
      if (!SINGLE && masterBusFeel.kitPack !== "synth" && !cc0LoadedMask.some(Boolean) && !cc0Loading) {
        void applyCc0Kit(masterBusFeel.kitPack, true);
      }
    } catch {
      /* the status line shows the failure */
    }
  }
  if (!fromExternal) clock.notifyTransport(audio.playing);
  if (audio.playing) dismissFirstRun();
  renderPlayhead();
  void syncWakeLock();
}

playBtn.addEventListener("click", () => void togglePlay());

function setBpm(bpm: number, key: string): void {
  if (!Number.isFinite(bpm)) return;
  checkpoint(key);
  spec.bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(bpm * 100) / 100));
  commit();
}

bpmInput.addEventListener("input", () => (bpmEditing = true));
bpmInput.addEventListener("blur", () => {
  bpmEditing = false;
  bpmInput.value = String(spec.bpm);
});
bpmInput.addEventListener("change", () => {
  bpmEditing = false;
  setBpm(Number(bpmInput.value), "bpm");
});
for (const b of bpmButtons) {
  b.addEventListener("click", (e) => {
    const dir = Number(b.dataset.bpm);
    setBpm(e.shiftKey ? spec.bpm + dir * 0.1 : Math.round(spec.bpm) + dir, "bpm");
  });
}

// Tap tempo. The tempo is estimated here (and stored in the pattern); the
// tap's time also goes to the engine, which pulls the beat grid onto it.
const taps: number[] = [];
function tap(ms: number): void {
  if (clock.following) return;
  const last = taps[taps.length - 1];
  if (last !== undefined && (ms - last > 2000 || ms <= last)) taps.length = 0;
  taps.push(ms);
  if (taps.length > 8) taps.shift();
  audio.tap(ms);
  if (taps.length >= 2) {
    const span = taps[taps.length - 1]! - taps[0]!;
    setBpm(60_000 / (span / (taps.length - 1)), "tap");
  }
}
tapBtn.addEventListener("pointerdown", (e) => tap(e.timeStamp));
tapBtn.addEventListener("click", (e) => {
  if (e.detail === 0) tap(performance.now());
});

function onSourceChange(source: SourceKind, previous: SourceKind): void {
  const following = source === "link" || source === "bridge" || source === "midi";
  for (const b of [bpmInput, tapBtn, ...bpmButtons]) b.disabled = following;
  bpmInput.title = following
    ? `Tempo follows ${source === "midi" ? "MIDI clock" : source === "link" ? "Ableton Link" : "the bridge"}`
    : "";
  const wasFollowing = previous === "link" || previous === "bridge" || previous === "midi";
  if (wasFollowing && !following && audio.running && audio.lastStatus) {
    // Keep playing at the tempo we were following instead of jumping back.
    setBpm(audio.lastStatus.tempo, "adopt");
  } else {
    bpmInput.value = String(spec.bpm);
  }
  queueMicrotask(renderSyncPill);
}

const bindUnit = (el: HTMLInputElement, key: string, apply: (v: number) => void) =>
  el.addEventListener("input", () => {
    checkpoint(key);
    apply(Number(el.value));
    commit();
  });
bindUnit(shuffle, "shuffle", (v) => (focusedSpec().shuffle = v));
bindUnit(accent, "accent", (v) => (focusedSpec().accent = v));
bindUnit(flam, "flam", (v) => (focusedSpec().flam = v));
bindUnit(gain, "gain", (db) => (spec.render.output_gain = Math.round(10 ** (db / 20) * 10_000) / 10_000));
limiter.addEventListener("change", () => {
  checkpoint();
  spec.render.limiter = limiter.checked;
  commit();
});

// ---- Groove, Humanize, Variation & Per-Sample FX bindings ----

grooveSelect.addEventListener("change", () => {
  const groove = GROOVE_TEMPLATES.find((g) => g.id === grooveSelect.value);
  if (!groove) {
    grooveSelect.value = activeGrooveId;
    return;
  }
  checkpoint("groove-template");
  activeGrooveId = groove.id;
  spec.shuffle = groove.shuffle;
  spec.accent = groove.accent;
  spec.flam = groove.flam;
  humanizeAmount = groove.humanize;
  commit();
});

bindUnit(humanizeInput, "humanize", (v) => {
  humanizeAmount = v;
});

bindUnit(vfxLevelInput, "vfx-level", (v) => {
  voiceFxLevel = v;
});

function triggerHumanizeAction(): void {
  checkpoint("var-humanize");
  if (humanizeAmount < 0.25) humanizeAmount = 0.35;
  spec = humanizePattern(spec, "all", Math.max(0.45, humanizeAmount), editBank);
  commit();
}

function triggerMutateAction(): void {
  checkpoint("var-mutate");
  spec = mutatePattern(spec, "all", 0.55, editBank);
  commit();
}

function triggerAutoFillAction(): void {
  checkpoint("var-fill");
  spec = applyAutoFill(spec, editBank);
  commit();
}

$("var-humanize").addEventListener("click", triggerHumanizeAction);
$("var-mutate").addEventListener("click", triggerMutateAction);
$("var-fill").addEventListener("click", triggerAutoFillAction);

// TR-8S A/B/C/D & 32/64-Step Variations, Polymetric Last Step, Momentary Fill & 10-Ch Mixer
$("var-bank-a").addEventListener("click", () => selectBar("a"));
$("var-bank-b").addEventListener("click", () => selectBar("b"));
$("var-bank-c").addEventListener("click", () => selectBar("c"));
$("var-bank-d").addEventListener("click", () => selectBar("d"));
$("var-bank-ab").addEventListener("click", () => selectChainVariation(2));
$("var-bank-abcd").addEventListener("click", () => selectChainVariation(5));
$("var-copy-ab").addEventListener("click", () => {
  checkpoint("copy-bar");
  const nextBar: BarId =
    editBank === "a" ? "b" : editBank === "b" ? "c" : editBank === "c" ? "d" : "a";
  ensureBarsPopulated(nextBar);
  for (const voice of VOICES) {
    const sv = spec.voices[voice.id];
    setStepsForBar(sv, nextBar, normalizeSteps(stepsForBar(sv, editBank)));
  }
  editBank = nextBar;
  if (spec.variation === 2) {
    if (nextBar === "c" || nextBar === "d") spec.variation = 5;
  } else if (spec.variation !== 5) {
    spec.variation = singleBarVariation(nextBar);
  }
  commit();
});
$("var-follow").addEventListener("click", () => {
  followBars = !followBars;
  renderVariationBar();
});

lastStepSelect.addEventListener("change", () => {
  checkpoint("last-step");
  spec.last_step = Math.max(1, Math.min(STEP_COUNT, Number(lastStepSelect.value) || STEP_COUNT));
  commit();
});

autoFillSelect.addEventListener("change", () => {
  checkpoint("auto-fill-bars");
  spec.auto_fill_bars = Number(autoFillSelect.value) || 0;
  commit();
});

const setFillHold = (held: boolean) => {
  if (spec.fill === held) return;
  spec.fill = held;
  fillHoldBtn.setAttribute("aria-pressed", String(held));
  pushEnginePattern();
};
fillHoldBtn.addEventListener("pointerdown", (e) => {
  if (e.button === 0) {
    e.preventDefault();
    setFillHold(true);
  }
});
window.addEventListener("pointerup", () => setFillHold(false));
window.addEventListener("pointercancel", () => setFillHold(false));

$("mixer-toggle").addEventListener("click", () => {
  mixerOpen = !mixerOpen;
  renderMixerDrawer();
});

$("vfx-echo").addEventListener("click", () => toggleVoiceFx(selected, "echo"));
$("vfx-reverb").addEventListener("click", () => toggleVoiceFx(selected, "reverb"));
$("vfx-filter").addEventListener("click", () => toggleVoiceFx(selected, "filter"));

function triggerGroupEcho(groupId: "snare_clap" | "hats" | "toms"): boolean {
  checkpoint(`grp-fx-${groupId}`);
  const on = toggleGroupFx(voiceFx, groupId, "echo");
  commit();
  return on;
}

$("grp-fx-snare").addEventListener("click", () => triggerGroupEcho("snare_clap"));
$("grp-fx-hats").addEventListener("click", () => triggerGroupEcho("hats"));
$("grp-fx-toms").addEventListener("click", () => triggerGroupEcho("toms"));
$("vfx-clear").addEventListener("click", () => {
  checkpoint("vfx-clear");
  clearAllVoiceFx(voiceFx);
  commit();
});

flamModeBtn.addEventListener("click", () => {
  flamMode = !flamMode;
  renderControls();
});

presetSelect.addEventListener("change", () => {
  const preset = PRESETS.find((p) => p.id === presetSelect.value);
  if (!preset) {
    presetSelect.value = activePresetId;
    return;
  }
  checkpoint();
  const next = preset.spec();
  next.render = { ...spec.render }; // the booth's master settings stay
  if (isDjsFocused()) {
    djsSpec = next;
    spec.bpm = djsSpec.bpm;
    djsEditBank = initialEditBar(djsSpec);
  } else {
    spec = next;
    editBank = initialEditBar(spec);
    activePresetId = preset.id;
    if (preset.kitId) activeKitId = preset.kitId;
  }
  commit();
});

kitSelect.addEventListener("change", () => {
  const kit = KITS.find((k) => k.id === kitSelect.value);
  if (!kit) {
    kitSelect.value = activeKitId;
    return;
  }
  checkpoint();
  if (isDjsFocused()) {
    djsSpec = applyKitToSpec(djsSpec, kit);
  } else {
    spec = applyKitToSpec(spec, kit);
  }
  activeKitId = kit.id;
  commit();
});

$("clear").addEventListener("click", () => {
  checkpoint();
  if (isDjsFocused()) {
    ensureSpecBarsPopulated(djsSpec, djsEditBank);
    for (const v of VOICES) {
      setStepsForBar(djsSpec.voices[v.id], djsEditBank, EMPTY_STEPS);
    }
  } else if (isTraktorFocused()) {
    for (const v of VOICES) {
      traktorSpec.voices[v.id].steps = EMPTY_STEPS;
    }
  } else if (isEuclidFocused()) {
    lastCheckpoint = { key: "", at: 0 };
    undoStack.pop();
    euclid.clearAll();
    return;
  } else {
    ensureBarsPopulated(editBank);
    for (const v of VOICES) {
      setStepsForBar(spec.voices[v.id], editBank, EMPTY_STEPS);
    }
  }
  commit();
});

undoBtn.addEventListener("click", undo);

function saveSession(): void {
  syncFxIntoSpec(spec);
  spec = sanitize(spec);
  traktorSpec.bpm = spec.bpm;
  traktorSpec.render = { ...spec.render };
  traktorSpec = sanitize(traktorSpec);
  djsSpec.bpm = spec.bpm;
  djsSpec.render = { ...spec.render };
  djsSpec = sanitize(djsSpec);
  const payload: SavedSession = {
    v: 1,
    trCode: encodeCode(spec),
    trkCode: encodeCode(traktorSpec),
    djsCode: encodeCode(djsSpec),
    presetId: activePresetId,
    kitId: activeKitId,
    voiceFxLevel,
    powerTr,
    powerTraktor,
    powerEuclid,
    powerDjs,
    powerRmx,
    euclidState: euclid.getState(),
    masterMixer,
    masterBusFeel,
    manualDeckMix,
  };
  saveString("saved-session", JSON.stringify(payload));
  saveString("pattern", null);
  hasSavedSession = true;
  isDirty = false;
  justSavedFlash = true;
  clearTimeout(saveFlashTimer);
  saveFlashTimer = setTimeout(() => {
    justSavedFlash = false;
    renderSessionButtons();
  }, 2200);
  writeUrl();
  renderSessionButtons();
  say("Saved startup session — this setup will reload next time you open undeck5.");
}

function resetAllMachines(): void {
  checkpoint("factory-reset");
  spec = DEFAULT_PRESET.spec();
  activePresetId = DEFAULT_PRESET.id;
  activeKitId = DEFAULT_PRESET.kitId ?? "";
  activeGrooveId = "";
  clearAllVoiceFx(voiceFx);
  syncFxFromSpec(spec);
  voiceFxLevel = 0.72;
  flamMode = false;
  editBank = "a";

  traktorSpec = traktor.reset();
  traktorSpec.bpm = spec.bpm;
  traktorSpec.render = { ...spec.render };

  djsSpec = djs.reset();
  djsSpec.bpm = spec.bpm;
  djsSpec.render = { ...spec.render };
  djsEditBank = initialEditBar(djsSpec);

  rmx.reset();
  powerRmx = true;
  rmx.setBypassed(false);

  euclid.setState(defaultEuclidState(), false);
  masterMixer = defaultMasterMixer();
  masterBusFeel = defaultMasterBusFeel();
  if (SINGLE) masterBusFeel.kitPack = "synth";
  void applyCc0Kit(masterBusFeel.kitPack, true);

  manualDeckMix = false;
  if (isDjsFocused()) {
    powerDjs = true;
    powerTr = false;
    powerTraktor = false;
    powerEuclid = false;
  } else if (isTraktorFocused()) {
    powerTraktor = true;
    powerTr = false;
    powerDjs = false;
    powerEuclid = false;
  } else if (isEuclidFocused()) {
    powerEuclid = true;
    powerTr = false;
    powerTraktor = false;
    powerDjs = false;
  } else {
    powerTr = true;
    powerTraktor = false;
    powerDjs = false;
    powerEuclid = false;
  }

  saveString("saved-session", null);
  saveString("pattern", null);
  hasSavedSession = false;
  isDirty = false;
  justSavedFlash = false;
  clearTimeout(saveFlashTimer);
  clearTimeout(urlTimer);
  urlTimer = undefined;
  if (!SINGLE) {
    try {
      if (location.hash) {
        history.replaceState(null, "", location.pathname + location.search);
      }
    } catch {
      /* sandboxed */
    }
  }
  commit({ skipUrlHash: true, markModified: false });
  say("Reset all machines to factory default and cleared saved startup state.");
}

saveBtn.addEventListener("click", saveSession);
resetBtn.addEventListener("click", resetAllMachines);

// ---- share & import ----

let msgTimer: ReturnType<typeof setTimeout> | undefined;
function say(text: string): void {
  shareMsg.textContent = text;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => (shareMsg.textContent = ""), 6000);
}

/** Copies via the Clipboard API; otherwise leaves the text selected in its field. */
async function copyField(field: HTMLInputElement, what: string): Promise<void> {
  const text = field.value;
  try {
    if (!navigator.clipboard || window.origin === "null") throw new Error("no clipboard");
    await Promise.race([
      navigator.clipboard.writeText(text),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("clipboard timeout")), 250)),
    ]);
    say(`${what} copied to the clipboard.`);
    return;
  } catch {
    /* fall through: show it selected */
  }
  field.focus();
  field.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  say(copied ? `${what} copied.` : `${what} selected: copy it with Ctrl/Cmd+C.`);
}

$("share").addEventListener("click", () => {
  if (surfaceMode === "booth") {
    $("share-panel").classList.toggle("open-in-booth");
  }
  setDrawer("share", true);
  $("share-panel").scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  writeUrl();
  void (SINGLE ? copyField(shareCode, "Pattern code") : copyField(shareLink, "Link"));
});
$("copy-link").addEventListener("click", () => {
  writeUrl();
  void copyField(shareLink, "Link");
});
$("copy-code").addEventListener("click", () => void copyField(shareCode, "Pattern code"));
for (const field of [shareLink, shareCode]) field.addEventListener("focus", () => field.select());

function importText(text: string): boolean {
  const next = parsePatternInput(text);
  if (!next) {
    say("That is not an undeck5 pattern code or link.");
    return false;
  }
  checkpoint();
  if (isDjsFocused()) {
    djsSpec = next;
    spec.bpm = djsSpec.bpm;
    djsEditBank = initialEditBar(djsSpec);
  } else {
    spec = next;
    syncFxFromSpec(spec);
  }
  commit();
  importInput.value = "";
  say("Pattern loaded.");
  return true;
}

importInput.addEventListener("paste", (e) => {
  const text = e.clipboardData?.getData("text") ?? "";
  if (text && importText(text)) e.preventDefault();
});
importInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") importText(importInput.value);
});
$("import-btn").addEventListener("click", () => importText(importInput.value));

if (!SINGLE) {
  window.addEventListener("hashchange", () => {
    const next = decodeHash(location.hash);
    if (next && encodeCode(next) !== encodeCode(spec)) {
      checkpoint();
      spec = next;
      syncFxFromSpec(spec);
      commit();
    }
  });
}

// ---- keyboard ----

// The skip link moves focus into the grid without touching location.hash
// (a "#grid" fragment would replace the #p= pattern in the address bar).
app.querySelector<HTMLAnchorElement>(".skip")?.addEventListener("click", (e) => {
  e.preventDefault();
  app.querySelector<HTMLButtonElement>('#grid .step[tabindex="0"]')?.focus();
});

function isTextEntry(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return !["range", "button", "submit", "reset"].includes(t.type);
  return false;
}

const VOICE_DIGIT_CODES = [
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
  "Digit0",
] as const;

const STEP_KEY_CODES = [
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyF",
  "KeyG",
  "KeyH",
  "KeyJ",
  "KeyK",
  "KeyZ",
  "KeyX",
  "KeyC",
  "KeyV",
  "KeyB",
  "KeyN",
  "KeyM",
  "Comma",
] as const;

const KIT_KEY_CODES = ["KeyY", "KeyU", "KeyI", "KeyO", "KeyP"] as const;
const RMX_ROLL_DIVS = [1, 2, 4, 8, 16, 32] as const;
const DJS_PAD_CODES = [
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "KeyQ",
  "KeyW",
  "KeyE",
  "KeyR",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyF",
  "KeyZ",
  "KeyX",
  "KeyC",
  "KeyV",
] as const;
const TRAKTOR_PAT_CODES = [
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
  "Digit0",
  "Minus",
  "Equal",
] as const;
const TRAKTOR_STEM_ORDER: readonly TraktorStemId[] = ["sub", "snare", "hats", "perc"];
let activeTrkStemIdx = 0;

function applyPresetByIndex(idx: number): void {
  const wrapped = ((idx % PRESETS.length) + PRESETS.length) % PRESETS.length;
  const preset = PRESETS[wrapped];
  if (!preset) return;
  checkpoint();
  const next = preset.spec();
  next.render = { ...spec.render };
  spec = next;
  editBank = initialEditBar(spec);
  activePresetId = preset.id;
  if (preset.kitId) activeKitId = preset.kitId;
  commit();
}

window.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === "Escape") {
    if (!$("samples-modal").hidden) {
      e.preventDefault();
      sampleBank.close();
      return;
    }
    if (howTo.isOpen) {
      e.preventDefault();
      howTo.close();
      return;
    }
    if (traktor.isBuildupActive) {
      traktor.releaseIntoDrop();
      return;
    }
    if (midiCtrl.currentLearnTarget) {
      e.preventDefault();
      midiCtrl.cancelLearn();
      return;
    }
    if (isDrawerOpen("midiCtrl")) {
      e.preventDefault();
      setDrawer("midiCtrl", false);
      return;
    }
    if (isDrawerOpen("mixer")) {
      e.preventDefault();
      setDrawer("mixer", false);
      return;
    }
    rmx.setReleaseLever(false);
    if (spec.fill) {
      spec.fill = false;
      commit({ skipUrlHash: true, markModified: false });
    }
    return;
  }
  if (isTextEntry(e.target)) return;

  if (e.code === "Slash" && !mod && !e.altKey) {
    e.preventDefault();
    if (!e.repeat) howTo.toggle(howToMode(surfaceMode), boothLeftDeck);
    return;
  }
  if (e.code === "Space" && !mod && !e.altKey) {
    e.preventDefault();
    if (!e.repeat) {
      howTo.notifyKeyDown("Space", "Space → Play / Stop Transport");
      void togglePlay();
    }
    return;
  }
  if (mod && !e.altKey && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && !e.altKey && e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
    return;
  }

  const vIdx = VOICE_DIGIT_CODES.indexOf(e.code as (typeof VOICE_DIGIT_CODES)[number]);

  // =========================================================================
  // GLOBAL MACHINE SWITCHING (⌥1–5, `, ⇧~, ⌥~) & ACTIVE/PASSIVE TOGGLES (\, ⇧\, ⌥⇧1–4)
  // =========================================================================
  if (!mod && e.altKey && !e.repeat) {
    // Option + M -> open / close the Master mixer
    if (e.code === "KeyM" && !e.shiftKey) {
      e.preventDefault();
      const open = !isDrawerOpen("mixer");
      setDrawer("mixer", open);
      if (open) renderMasterMixer();
      howTo.notifyKeyDown(e.code, `⌥M → Master mixer ${open ? "open" : "closed"}`);
      return;
    }
    // Option + K -> open / close the MIDI Controller drawer (Oxygen Pro Mini)
    if (e.code === "KeyK" && !e.shiftKey && !SINGLE) {
      e.preventDefault();
      const open = !isDrawerOpen("midiCtrl");
      setDrawer("midiCtrl", open);
      if (open) {
        midiCtrlPanel.render();
        void midiCtrlPanel.connectMidi(false);
      }
      howTo.notifyKeyDown(e.code, `⌥K → MIDI Controller ${open ? "open" : "closed"}`);
      return;
    }
    // Option + Shift + 1..4 -> Toggle ACTIVE / PASSIVE on any of the 4 machines
    if (e.shiftKey && ((vIdx >= 0 && vIdx < 4) || vIdx === 5)) {
      e.preventDefault();
      const target: MachineId = vIdx === 5 ? "euclid" : (["tr", "traktor", "djs", "rmx"] as const)[vIdx]!;
      const nowActive = toggleMachineActive(target);
      const btnMap: Readonly<Record<MachineId, HTMLElement>> = {
        tr: powerTrBtn,
        traktor: powerTrkBtn,
        euclid: powerEuBtn,
        djs: powerDjsBtn,
        rmx: powerRmxBtn,
      };
      flashButtonEl(btnMap[target]);
      const msg = `${MACHINE_LABELS[target]} → ${nowActive ? "ACTIVE" : "PASSIVE"}`;
      say(msg);
      howTo.notifyKeyDown(e.code, `⌥⇧${vIdx + 1} → ${msg}`);
      return;
    }

    // Option + 1..6 -> Switch directly between machines / views
    if (!e.shiftKey && vIdx >= 0 && vIdx < 6) {
      e.preventDefault();
      const modes: readonly SurfaceMode[] = ["sequencer", "traktor", "djs", "rmx", "booth", "euclid"];
      const next = modes[vIdx]!;
      setSurfaceMode(next);
      const tabIds = ["mode-seq", "mode-traktor", "mode-djs", "mode-rmx", "mode-booth", "mode-euclid"] as const;
      flashButtonEl($(tabIds[vIdx]!));
      howTo.notifyKeyDown(e.code, `⌥${vIdx + 1} → View: ${$(tabIds[vIdx]!).textContent}`);
      return;
    }

    // Option + ` -> Swap keyboard focus in Booth Split OR jump to next ACTIVE machine
    if (e.code === "Backquote") {
      e.preventDefault();
      if (surfaceMode === "booth") {
        boothHotkeyFocus = boothHotkeyFocus === "rmx" ? "left" : "rmx";
        renderMachinePowerControls();
        const activeTarget = resolveHotkeyMachine();
        const msg = activeTarget
          ? `Booth Keyboard Focus → ${MACHINE_LABELS[activeTarget]}`
          : "Booth machines PASSIVE — press \\ to activate";
        say(msg);
        howTo.notifyKeyDown(e.code, `⌥~ → ${msg}`);
      } else {
        const activeOrder: Array<{ m: MachineId; mode: SurfaceMode }> = [];
        if (powerTr) activeOrder.push({ m: "tr", mode: "sequencer" });
        if (powerTraktor) activeOrder.push({ m: "traktor", mode: "traktor" });
        if (powerEuclid) activeOrder.push({ m: "euclid", mode: "euclid" });
        if (powerDjs) activeOrder.push({ m: "djs", mode: "djs" });
        if (powerRmx) activeOrder.push({ m: "rmx", mode: "rmx" });
        if (activeOrder.length > 0) {
          const curIdx = activeOrder.findIndex((x) => x.mode === surfaceMode);
          const nextEntry = activeOrder[(curIdx + 1) % activeOrder.length]!;
          setSurfaceMode(nextEntry.mode);
          howTo.notifyKeyDown(e.code, `⌥~ → Active Machine: ${MACHINE_LABELS[nextEntry.m]}`);
        } else {
          say("All machines are PASSIVE — press \\ to activate current machine.");
        }
      }
      return;
    }
  }

  // Backslash (\): Toggle ACTIVE <-> PASSIVE on focused machine (Shift+\ solos focused machine)
  if (!mod && !e.altKey && e.code === "Backslash" && !e.repeat) {
    e.preventDefault();
    const m = viewedMachine();
    if (e.shiftKey) {
      soloMachineActive(m);
      const msg = `Solo ACTIVE → ${MACHINE_LABELS[m]}`;
      say(msg);
      howTo.notifyKeyDown(e.code, `⇧\\ → ${msg}`);
    } else {
      const nowActive = toggleMachineActive(m);
      const msg = `${MACHINE_LABELS[m]} → ${nowActive ? "ACTIVE" : "PASSIVE"}`;
      say(msg);
      howTo.notifyKeyDown(e.code, `\\ → ${msg}`);
    }
    const panelBtnMap: Readonly<Record<MachineId, HTMLElement>> = {
      tr: panelPowerTrBtn,
      traktor: panelPowerTrkBtn,
      euclid: panelPowerEuBtn,
      djs: panelPowerDjsBtn,
      rmx: panelPowerRmxBtn,
    };
    flashButtonEl(panelBtnMap[m]);
    return;
  }

  // Global Surface Cycle (` / Shift+`), Tempo ([ / ]), Phase Nudge (; / '), and Re-sync (L)
  if (!mod && !e.altKey && e.code === "Backquote" && !e.repeat) {
    e.preventDefault();
    if (e.shiftKey) {
      setSurfaceMode(surfaceMode === "booth" ? "sequencer" : "booth");
    } else {
      const nextMode: SurfaceMode =
        surfaceMode === "sequencer"
          ? "traktor"
          : surfaceMode === "traktor"
            ? "euclid"
            : surfaceMode === "euclid"
              ? "djs"
              : surfaceMode === "djs"
                ? "rmx"
                : "sequencer";
      setSurfaceMode(nextMode);
    }
    const label =
      surfaceMode === "booth"
        ? "Booth Split"
        : surfaceMode === "traktor"
          ? "Pattern Player"
          : surfaceMode === "djs"
            ? "DJS-1000 Deck"
            : surfaceMode === "rmx"
              ? "RMX-1000 Station"
              : "Step Sequencer";
    howTo.notifyKeyDown(e.code, `Surface → ${label}`);
    return;
  }
  if (!mod && e.code === "BracketLeft" && !e.altKey) {
    if (!clock.following) {
      e.preventDefault();
      setBpm(e.shiftKey ? spec.bpm - 0.1 : Math.round(spec.bpm) - 1, "bpm");
      howTo.notifyKeyDown(e.code, `[ → BPM ${spec.bpm}`);
    }
    return;
  }
  if (!mod && e.code === "BracketRight" && !e.altKey) {
    if (!clock.following) {
      e.preventDefault();
      setBpm(e.shiftKey ? spec.bpm + 0.1 : Math.round(spec.bpm) + 1, "bpm");
      howTo.notifyKeyDown(e.code, `] → BPM ${spec.bpm}`);
    }
    return;
  }
  if (!mod && e.code === "Semicolon" && !e.altKey) {
    e.preventDefault();
    $<HTMLButtonElement>("nudge-down").dispatchEvent(
      new MouseEvent("click", { shiftKey: e.shiftKey }),
    );
    howTo.notifyKeyDown(e.code, "; → Phase Nudge Earlier");
    return;
  }
  if (!mod && e.code === "Quote" && !e.altKey) {
    e.preventDefault();
    $<HTMLButtonElement>("nudge-up").dispatchEvent(
      new MouseEvent("click", { shiftKey: e.shiftKey }),
    );
    howTo.notifyKeyDown(e.code, "' → Phase Nudge Later");
    return;
  }
  if (!mod && e.code === "KeyL" && !e.altKey && !e.repeat) {
    e.preventDefault();
    $<HTMLButtonElement>("resync").click();
    howTo.notifyKeyDown(e.code, "L → Re-sync Bar Phase");
    return;
  }

  // Resolve the SINGLE ACTIVE machine that receives device hotkeys (strictly zero cross-machine bleed)
  const targetMachine = resolveHotkeyMachine();
  if (!targetMachine) {
    if (!mod && !e.repeat && (e.code.startsWith("Key") || e.code.startsWith("Digit") || ["Minus", "Equal", "Comma", "Period", "Backspace"].includes(e.code))) {
      e.preventDefault();
      const vm = viewedMachine();
      const panelBtnMap: Readonly<Record<MachineId, HTMLElement>> = {
        tr: panelPowerTrBtn,
        traktor: panelPowerTrkBtn,
        euclid: panelPowerEuBtn,
        djs: panelPowerDjsBtn,
        rmx: panelPowerRmxBtn,
      };
      flashButtonEl(panelBtnMap[vm]);
      flashButtonEl($("kb-target-pill"));
      const msg = `${MACHINE_LABELS[vm]} is PASSIVE — press \\ to activate`;
      say(msg);
      howTo.notifyKeyDown(e.code, msg);
    }
    return;
  }

  // TR-Drums-only Ctrl+1..0 per-voice Dub Echo shortcut (never bleeds into Pattern Player, DJS, or RMX)
  if (targetMachine === "tr" && e.ctrlKey && !e.metaKey && !e.altKey && vIdx >= 0 && !e.repeat) {
    const vInfo = VOICES[vIdx]!;
    e.preventDefault();
    toggleVoiceFx(vInfo.id, "echo");
    const on = voiceFx[vInfo.id].echo;
    howTo.notifyKeyDown(
      e.code,
      `Ctrl+${vIdx === 9 ? 0 : vIdx + 1} → ${vInfo.short} Dub Echo ${on ? "ON" : "OFF"}`,
    );
    return;
  }

  if (mod) return;

  // =========================================================================
  // DEVICE E: EUCLID HOTKEYS (ACTIVE ONLY, ZERO BLEED INTO TR DRUMS)
  // =========================================================================
  if (targetMachine === "euclid") {
    if (e.altKey) return;
    const digit = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7"].indexOf(e.code);
    let msg = "";
    if (digit >= 0 && !e.repeat) {
      msg = e.shiftKey ? euclid.toggleMute(digit) : `Edit ${euclid.selectTrack(digit)}`;
    } else {
      switch (e.code) {
        case "KeyQ":
          msg = euclid.stepSound(-1);
          break;
        case "KeyW":
          msg = euclid.stepSound(1);
          break;
        case "KeyE":
          if (!e.repeat) msg = euclid.randomSound();
          break;
        case "KeyR":
          if (!e.repeat) msg = euclid.mutate();
          break;
        case "KeyA":
          msg = euclid.nudge("pulses", -1);
          break;
        case "KeyS":
          msg = euclid.nudge("pulses", 1);
          break;
        case "KeyZ":
          msg = euclid.nudge("steps", -1);
          break;
        case "KeyX":
          msg = euclid.nudge("steps", 1);
          break;
        case "KeyD":
          msg = euclid.nudge("rotate", -1);
          break;
        case "KeyF":
          msg = euclid.nudge("rotate", 1);
          break;
        case "Comma":
          msg = euclid.octave(-1);
          break;
        case "Period":
          msg = euclid.octave(1);
          break;
        case "Enter":
          euclid.auditionSelected();
          msg = `Audition ${euclid.selected.name}`;
          break;
        case "Backspace":
          if (!e.repeat) msg = euclid.clearSelected();
          break;
        case "KeyT":
          if (!e.repeat) {
            tap(e.timeStamp);
            msg = "Tap tempo";
          }
          break;
        case "Minus":
        case "Equal":
          if (!clock.following) {
            const up = e.code === "Equal";
            setBpm(e.shiftKey ? spec.bpm + (up ? 0.1 : -0.1) : Math.round(spec.bpm) + (up ? 1 : -1), "bpm");
            msg = `BPM ${spec.bpm}`;
          }
          break;
        default:
          return; // unknown key: do nothing (never falls through to TR Drums)
      }
    }
    e.preventDefault();
    if (msg) {
      say(msg);
      howTo.notifyKeyDown(e.code, msg);
    }
    return;
  }

  // =========================================================================
  // DEVICE A: PIONEER DJS-1000 DECK HOTKEYS (ACTIVE ONLY)
  // =========================================================================
  if (targetMachine === "djs") {
    if (e.repeat) return;
    if (e.altKey) return;

    // Left-hand 4x4 Performance Pad Matrix: 1..4 / Q..R / A..F / Z..V -> Pads 1..16
    const padIdx = DJS_PAD_CODES.indexOf(e.code as (typeof DJS_PAD_CODES)[number]);
    if (padIdx >= 0) {
      e.preventDefault();
      const desc = djs.triggerPadFromKey(padIdx, e.shiftKey, e.timeStamp);
      howTo.notifyKeyDown(e.code, desc);
      return;
    }

    switch (e.code) {
      case "Digit5":
        e.preventDefault();
        djs.setPadMode("track");
        howTo.notifyKeyDown(e.code, "5 → DJS Mode: TRACK PLAY");
        return;
      case "Digit6":
        e.preventDefault();
        djs.setPadMode("mute");
        howTo.notifyKeyDown(e.code, "6 → DJS Mode: MUTE / SOLO");
        return;
      case "Digit7":
        e.preventDefault();
        djs.setPadMode("scale");
        howTo.notifyKeyDown(e.code, "7 → DJS Mode: 16-PAD PITCH");
        return;
      case "Digit8":
        e.preventDefault();
        djs.setPadMode("slice");
        howTo.notifyKeyDown(e.code, "8 → DJS Mode: HOT ROLL");
        return;
      case "Digit9": {
        e.preventDefault();
        const sName = djs.stepScene(-1);
        howTo.notifyKeyDown(e.code, `9 → Prev Scene (${sName})`);
        return;
      }
      case "Digit0": {
        e.preventDefault();
        const sName = djs.stepScene(1);
        howTo.notifyKeyDown(e.code, `0 → Next Scene (${sName})`);
        return;
      }
      case "KeyG":
        e.preventDefault();
        howTo.notifyKeyDown(e.code, djs.holdStripDivFromKey(4, e.timeStamp));
        return;
      case "KeyH":
        e.preventDefault();
        howTo.notifyKeyDown(e.code, djs.holdStripDivFromKey(8, e.timeStamp));
        return;
      case "KeyJ":
        e.preventDefault();
        howTo.notifyKeyDown(e.code, djs.holdStripDivFromKey(16, e.timeStamp));
        return;
      case "KeyK":
        e.preventDefault();
        howTo.notifyKeyDown(e.code, djs.holdStripDivFromKey(32, e.timeStamp));
        return;
      case "KeyT": {
        e.preventDefault();
        const sm = djs.toggleStripMode();
        howTo.notifyKeyDown(e.code, `T → Touch Strip Mode: ${sm.toUpperCase()}`);
        return;
      }
      case "KeyY": {
        e.preventDefault();
        const q = djs.toggleQuantize();
        howTo.notifyKeyDown(e.code, `Y → DJS Quantize ${q ? "ON" : "OFF"}`);
        return;
      }
      case "KeyU": {
        e.preventDefault();
        const rec = djs.toggleLiveRec();
        howTo.notifyKeyDown(e.code, `U → DJS Live Rec ${rec ? "ARMED" : "OFF"}`);
        return;
      }
      case "KeyI": {
        e.preventDefault();
        checkpoint("djs-bar");
        const nextIdx = (BAR_IDS.indexOf(djsEditBank) + 1) % BAR_IDS.length;
        djsEditBank = BAR_IDS[nextIdx]!;
        if (djsSpec.variation !== 2 && djsSpec.variation !== 5) {
          djsSpec.variation = (
            djsEditBank === "a" ? 0 : djsEditBank === "b" ? 1 : djsEditBank === "c" ? 3 : 4
          ) as VariationCode;
        }
        commit();
        howTo.notifyKeyDown(e.code, `I → DJS Bar ${djsEditBank.toUpperCase()}`);
        return;
      }
      case "KeyO": {
        e.preventDefault();
        checkpoint("djs-chain");
        djsSpec.variation = djsSpec.variation === 5 ? 0 : djsSpec.variation === 2 ? 5 : 2;
        if (djsSpec.variation !== 0) ensureSpecBarsPopulated(djsSpec, "d");
        commit();
        const modeTxt =
          djsSpec.variation === 5 ? "A–D (64 Steps)" : djsSpec.variation === 2 ? "A+B (32 Steps)" : "1-Bar Loop";
        howTo.notifyKeyDown(e.code, `O → DJS Chain: ${modeTxt}`);
        return;
      }
      case "KeyP": {
        e.preventDefault();
        const cap = djs.captureScene();
        say(`Captured ${cap} on DJS-1000.`);
        howTo.notifyKeyDown(e.code, `P → Captured ${cap}`);
        return;
      }
      case "KeyB":
        e.preventDefault();
        $<HTMLButtonElement>("djs-beat-sync").click();
        howTo.notifyKeyDown(e.code, "B → DJS Beat Sync");
        return;
      case "KeyN":
        e.preventDefault();
        $<HTMLButtonElement>("djs-cue").click();
        howTo.notifyKeyDown(e.code, "N → DJS Cue (Beat 1.1)");
        return;
      case "KeyM":
        e.preventDefault();
        checkpoint();
        djsSpec.voices[selected].mute = !djsSpec.voices[selected].mute;
        commit();
        howTo.notifyKeyDown(
          e.code,
          `M → DJS ${selected.toUpperCase()} ${djsSpec.voices[selected].mute ? "MUTED" : "ON"}`,
        );
        return;
      case "Comma": {
        e.preventDefault();
        checkpoint();
        const nextSolo = !djsSpec.voices[selected].solo;
        for (const v of VOICES) djsSpec.voices[v.id].solo = false;
        djsSpec.voices[selected].solo = nextSolo;
        commit();
        howTo.notifyKeyDown(e.code, `, → DJS ${selected.toUpperCase()} Solo ${nextSolo ? "ON" : "OFF"}`);
        return;
      }
      case "Minus":
        if (!clock.following) {
          e.preventDefault();
          setBpm(e.shiftKey ? spec.bpm - 0.1 : Math.round(spec.bpm) - 1, "bpm");
          howTo.notifyKeyDown(e.code, `- → BPM ${spec.bpm}`);
        }
        return;
      case "Equal":
        if (!clock.following) {
          e.preventDefault();
          setBpm(e.shiftKey ? spec.bpm + 0.1 : Math.round(spec.bpm) + 1, "bpm");
          howTo.notifyKeyDown(e.code, `= → BPM ${spec.bpm}`);
        }
        return;
      case "Backspace":
        e.preventDefault();
        checkpoint();
        ensureSpecBarsPopulated(djsSpec, djsEditBank);
        if (e.shiftKey) {
          for (const v of VOICES) setStepsForBar(djsSpec.voices[v.id], djsEditBank, EMPTY_STEPS);
          howTo.notifyKeyDown(e.code, "Shift+Delete → Clear All DJS Tracks");
        } else {
          setStepsForBar(djsSpec.voices[selected], djsEditBank, EMPTY_STEPS);
          howTo.notifyKeyDown(e.code, `Delete → Clear DJS ${selected.toUpperCase()}`);
        }
        commit();
        return;
    }
    return;
  }

  // =========================================================================
  // DEVICE B: PIONEER RMX-1000 REMIX STATION HOTKEYS (ACTIVE ONLY)
  // =========================================================================
  if (targetMachine === "rmx") {
    if (e.repeat) return;
    if (e.altKey) return;

    // 1..4 -> X-Pad Slots 1..4, 5..0 -> Hold Touch Roll Ribbon (1/1..1/32), Shift+1..0 -> Direct 10 Voices
    if (vIdx >= 0) {
      e.preventDefault();
      if (e.shiftKey) {
        const vInfo = VOICES[vIdx]!;
        rmx.triggerVoicePad(vInfo.id, true, e.timeStamp);
        howTo.notifyKeyDown(e.code, `Shift+${vIdx === 9 ? 0 : vIdx + 1} → RMX Trigger ${vInfo.short}`);
        return;
      }
      if (vIdx < 4) {
        rmx.triggerPadSlot(vIdx, e.timeStamp);
        howTo.notifyKeyDown(e.code, `${vIdx + 1} → RMX X-Pad Slot ${vIdx + 1}`);
      } else {
        const div = RMX_ROLL_DIVS[vIdx - 4] ?? 8;
        rmx.holdRoll(div, e.timeStamp);
        howTo.notifyKeyDown(e.code, `Hold ${vIdx === 9 ? 0 : vIdx + 1} → RMX Roll 1/${div}`);
      }
      return;
    }

    switch (e.code) {
      case "KeyQ":
        e.preventDefault();
        if (e.shiftKey) {
          rmx.setIsoMode("isolator");
          howTo.notifyKeyDown(e.code, "Shift+Q → RMX Isolator Mode: ISOLATOR");
        } else {
          const on = rmx.toggleKill("low");
          howTo.notifyKeyDown(e.code, `Q → RMX KILL LOW ${on ? "ON" : "OFF"}`);
        }
        return;
      case "KeyW":
        e.preventDefault();
        if (e.shiftKey) {
          rmx.setIsoMode("cut_add");
          howTo.notifyKeyDown(e.code, "Shift+W → RMX Isolator Mode: CUT/ADD");
        } else {
          const on = rmx.toggleKill("mid");
          howTo.notifyKeyDown(e.code, `W → RMX KILL MID ${on ? "ON" : "OFF"}`);
        }
        return;
      case "KeyE":
        e.preventDefault();
        if (e.shiftKey) {
          rmx.setIsoMode("trans_roll");
          howTo.notifyKeyDown(e.code, "Shift+E → RMX Isolator Mode: TRANS/ROLL");
        } else {
          const on = rmx.toggleKill("high");
          howTo.notifyKeyDown(e.code, `E → RMX KILL HIGH ${on ? "ON" : "OFF"}`);
        }
        return;
      case "KeyR":
        e.preventDefault();
        if (e.shiftKey) {
          rmx.setIsoMode("gate_drive");
          howTo.notifyKeyDown(e.code, "Shift+R → RMX Isolator Mode: GATE/DRIVE");
        } else {
          rmx.setReleaseLever(true);
          howTo.notifyKeyDown(e.code, "Hold R → RMX Release FX Lever Engaged");
        }
        return;
      case "KeyT": {
        e.preventDefault();
        const rm = rmx.cycleReleaseMode();
        howTo.notifyKeyDown(e.code, `T → Release FX Mode: ${rm.replace("_", " ").toUpperCase()}`);
        return;
      }
      case "KeyY": {
        e.preventDefault();
        const res = rmx.selectSceneFx("bpf_echo");
        howTo.notifyKeyDown(e.code, `Y → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyU": {
        e.preventDefault();
        const res = rmx.selectSceneFx("echo");
        howTo.notifyKeyDown(e.code, `U → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyI": {
        e.preventDefault();
        const res = rmx.selectSceneFx("noise");
        howTo.notifyKeyDown(e.code, `I → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyO": {
        e.preventDefault();
        const res = rmx.selectSceneFx("spiral_up");
        howTo.notifyKeyDown(e.code, `O → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyP": {
        e.preventDefault();
        const res = rmx.selectSceneFx("reverb_up");
        howTo.notifyKeyDown(e.code, `P → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyA": {
        e.preventDefault();
        const res = rmx.selectSceneFx("hpf_echo");
        howTo.notifyKeyDown(e.code, `A → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyS": {
        e.preventDefault();
        const res = rmx.selectSceneFx("lpf_echo");
        howTo.notifyKeyDown(e.code, `S → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyD": {
        e.preventDefault();
        const res = rmx.selectSceneFx("crush_echo");
        howTo.notifyKeyDown(e.code, `D → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyF": {
        e.preventDefault();
        const res = rmx.selectSceneFx("spiral_down");
        howTo.notifyKeyDown(e.code, `F → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyG": {
        e.preventDefault();
        const res = rmx.selectSceneFx("reverb_down");
        howTo.notifyKeyDown(e.code, `G → Scene FX: ${res.label} (${res.pct}%)`);
        return;
      }
      case "KeyH": {
        e.preventDefault();
        const p = e.shiftKey ? rmx.setSceneAmount(0) : rmx.adjustSceneAmount(-0.1);
        howTo.notifyKeyDown(e.code, `H → Scene FX Level ${p}%`);
        return;
      }
      case "KeyJ": {
        e.preventDefault();
        const p = e.shiftKey ? rmx.setSceneAmount(1) : rmx.adjustSceneAmount(0.1);
        howTo.notifyKeyDown(e.code, `J → Scene FX Level ${p}%`);
        return;
      }
      case "KeyK": {
        e.preventDefault();
        const isB = rmx.toggleBank();
        howTo.notifyKeyDown(e.code, `K → X-Pad ${isB ? "Bank B (LT/RS/OH/CB)" : "Bank A (BD/SD/CP/CH)"}`);
        return;
      }
      case "KeyZ": {
        e.preventDefault();
        const q = rmx.toggleQuantize();
        howTo.notifyKeyDown(e.code, `Z → X-Pad Quantize ${q ? "ON" : "OFF"}`);
        return;
      }
      case "KeyX": {
        e.preventDefault();
        const l = rmx.toggleLatchRoll(e.timeStamp);
        howTo.notifyKeyDown(e.code, `X → Latch Roll ${l ? "ON" : "OFF"}`);
        return;
      }
      case "KeyC": {
        e.preventDefault();
        const od = rmx.toggleOverdub();
        howTo.notifyKeyDown(e.code, `C → X-Pad Overdub ${od ? "ARMED" : "OFF"}`);
        return;
      }
      case "KeyV": {
        e.preventDefault();
        const m = rmx.togglePadMute();
        howTo.notifyKeyDown(e.code, `V → X-Pad Voice ${m ? "MUTED" : "UNMUTED"}`);
        return;
      }
      case "KeyB": {
        e.preventDefault();
        if (e.shiftKey) {
          rmx.resetPitch();
          howTo.notifyKeyDown(e.code, "Shift+B → X-Pad Pitch 0 st");
        } else {
          const st = rmx.adjustPitchSemitones(-1);
          howTo.notifyKeyDown(e.code, `B → X-Pad Pitch ${st > 0 ? "+" : ""}${st} st`);
        }
        return;
      }
      case "KeyN": {
        e.preventDefault();
        const st = rmx.adjustPitchSemitones(1);
        howTo.notifyKeyDown(e.code, `N → X-Pad Pitch ${st > 0 ? "+" : ""}${st} st`);
        return;
      }
      case "KeyM": {
        e.preventDefault();
        const im = rmx.cycleIsoMode();
        howTo.notifyKeyDown(e.code, `M → Isolator Mode: ${im.replace("_", "/").toUpperCase()}`);
        return;
      }
      case "Period":
        e.preventDefault();
        rmx.reset();
        howTo.notifyKeyDown(e.code, ". → RMX-1000 Reset FX");
        return;
      case "Minus":
        if (!clock.following) {
          e.preventDefault();
          setBpm(e.shiftKey ? spec.bpm - 0.1 : Math.round(spec.bpm) - 1, "bpm");
          howTo.notifyKeyDown(e.code, `- → BPM ${spec.bpm}`);
        }
        return;
      case "Equal":
        if (!clock.following) {
          e.preventDefault();
          setBpm(e.shiftKey ? spec.bpm + 0.1 : Math.round(spec.bpm) + 1, "bpm");
          howTo.notifyKeyDown(e.code, `= → BPM ${spec.bpm}`);
        }
        return;
      case "Backspace":
        e.preventDefault();
        rmx.clearPadVoice();
        howTo.notifyKeyDown(e.code, "Delete → Erase Active X-Pad Voice Steps");
        return;
    }
    return;
  }

  // =========================================================================
  // DEVICE C: TRAKTOR PRO 4+ PATTERN PLAYER HOTKEYS (ACTIVE ONLY, ZERO BLEED)
  // =========================================================================
  if (targetMachine === "traktor") {
    if (e.repeat) return;

    if (e.altKey) {
      if (e.code === "KeyB") {
        e.preventDefault();
        const st = traktor.adjustPitch(-1);
        howTo.notifyKeyDown(e.code, `⌥+B → Pattern Player Pitch ${st > 0 ? "+" : ""}${st} st`);
      } else if (e.code === "KeyN") {
        e.preventDefault();
        const st = traktor.adjustPitch(1);
        howTo.notifyKeyDown(e.code, `⌥+N → Pattern Player Pitch ${st > 0 ? "+" : ""}${st} st`);
      }
      return;
    }

    // 1..0, -, = -> Launch 12 Pre-baked Layer Patterns
    const patIdx = TRAKTOR_PAT_CODES.indexOf(e.code as (typeof TRAKTOR_PAT_CODES)[number]);
    if (patIdx >= 0) {
      e.preventDefault();
      const pName = traktor.selectPattern(patIdx);
      howTo.notifyKeyDown(e.code, `Pattern ${patIdx + 1} → ${pName}`);
      return;
    }

    // Home Row (A..K) + Bottom Row (Z..,) -> Toggle Steps 1..16 on active stem
    const trkStepIdx = STEP_KEY_CODES.indexOf(e.code as (typeof STEP_KEY_CODES)[number]);
    if (trkStepIdx >= 0) {
      e.preventDefault();
      traktor.toggleStep(trkStepIdx, e.shiftKey);
      howTo.notifyKeyDown(e.code, `Step ${trkStepIdx + 1} toggled on Pattern Player`);
      return;
    }

    switch (e.code) {
      case "KeyQ":
        e.preventDefault();
        traktor.engageBuildup("echo_hpf", true);
        howTo.notifyKeyDown(e.code, "Q → Buildup: ECHO + HPF FILTER");
        return;
      case "KeyW":
        e.preventDefault();
        traktor.engageBuildup("noise_filter", true);
        howTo.notifyKeyDown(e.code, "W → Buildup: NOISE + FILTER SWEEP");
        return;
      case "KeyE":
        e.preventDefault();
        traktor.engageBuildup("spiral_roll", true);
        howTo.notifyKeyDown(e.code, "E → Buildup: SPIRAL + SNARE ROLL");
        return;
      case "KeyT":
        e.preventDefault();
        traktor.engageBuildup("sub_reverb", true);
        howTo.notifyKeyDown(e.code, "T → Buildup: SUB KILL + REVERB");
        return;
      case "KeyR":
        e.preventDefault();
        traktor.releaseIntoDrop();
        howTo.notifyKeyDown(e.code, "R → Pattern Player RELEASE INTO DROP!");
        return;
      case "KeyY": {
        e.preventDefault();
        const kName = traktor.cycleKit(-1);
        howTo.notifyKeyDown(e.code, `Y → Kit: ${kName}`);
        return;
      }
      case "KeyI": {
        e.preventDefault();
        const kName = traktor.cycleKit(1);
        howTo.notifyKeyDown(e.code, `I → Kit: ${kName}`);
        return;
      }
      case "KeyU": {
        e.preventDefault();
        const d = traktor.toggleDucking();
        howTo.notifyKeyDown(e.code, `U → Ducking ${d ? "ON" : "OFF"}`);
        return;
      }
      case "KeyO": {
        e.preventDefault();
        activeTrkStemIdx = (activeTrkStemIdx + 1) % TRAKTOR_STEM_ORDER.length;
        const st = TRAKTOR_STEM_ORDER[activeTrkStemIdx]!;
        traktor.selectStem(st);
        howTo.notifyKeyDown(e.code, `O → Edit Stem: ${st.toUpperCase()}`);
        return;
      }
      case "KeyP":
        e.preventDefault();
        traktor.resetActivePattern();
        howTo.notifyKeyDown(e.code, "P → Reset Pattern Player Steps");
        return;
      case "Period": {
        e.preventDefault();
        const kc = traktor.toggleKickCut();
        howTo.notifyKeyDown(e.code, `. → Kick Cut ${kc ? "ON (No 4/4 Kick)" : "OFF (Full Kick)"}`);
        return;
      }
      case "Backspace":
        e.preventDefault();
        checkpoint();
        for (const v of VOICES) traktorSpec.voices[v.id].steps = EMPTY_STEPS;
        commit();
        howTo.notifyKeyDown(e.code, "Delete → Clear Pattern Player Steps");
        return;
    }
    return;
  }

  // =========================================================================
  // DEVICE D: TR-REC 64-STEP DRUM SEQUENCER HOTKEYS (ACTIVE ONLY)
  // =========================================================================

  // 1. Number Row 1..0: Select Voice, Shift+1..0 Live Drum Trigger
  if (vIdx >= 0 && !e.repeat && !e.altKey) {
    const vInfo = VOICES[vIdx]!;
    e.preventDefault();
    if (e.shiftKey) {
      selected = vInfo.id;
      void audio.triggerVoice(vInfo.id, 0.95).catch(() => {});
      renderVoicePanel();
      renderGrid();
      renderGrooveAndFxControls();
      renderMixerDrawer();
      howTo.notifyKeyDown(e.code, `Shift+${vIdx === 9 ? 0 : vIdx + 1} → Trigger ${vInfo.short}`);
      return;
    }
    selected = vInfo.id;
    grid.setFocus(vIdx, 0, false);
    renderVoicePanel();
    renderGrid();
    renderGrooveAndFxControls();
    renderMixerDrawer();
    djs.render();
    howTo.notifyKeyDown(e.code, `${vIdx === 9 ? 0 : vIdx + 1} → Select ${vInfo.short} (${vInfo.name})`);
    return;
  }

  // Option (Alt) shortcuts for Groove / Variation & Selected-Voice FX
  if (e.altKey && !e.repeat) {
    switch (e.code) {
      case "KeyG":
        e.preventDefault();
        triggerHumanizeAction();
        howTo.notifyKeyDown(e.code, `⌥+G → Humanize Pattern (${pct(humanizeAmount)})`);
        return;
      case "KeyV":
        e.preventDefault();
        triggerMutateAction();
        howTo.notifyKeyDown(e.code, "⌥+V → Pattern Variation");
        return;
      case "KeyF":
        e.preventDefault();
        triggerAutoFillAction();
        howTo.notifyKeyDown(e.code, "⌥+F → 1-Bar Auto-Fill (Steps 13–16)");
        return;
      case "KeyE":
        e.preventDefault();
        toggleVoiceFx(selected, "echo");
        howTo.notifyKeyDown(
          e.code,
          `⌥+E → ${selected.toUpperCase()} Dub Echo ${voiceFx[selected].echo ? "ON" : "OFF"}`,
        );
        return;
      case "KeyR":
        e.preventDefault();
        toggleVoiceFx(selected, "reverb");
        howTo.notifyKeyDown(
          e.code,
          `⌥+R → ${selected.toUpperCase()} Space Reverb ${voiceFx[selected].reverb ? "ON" : "OFF"}`,
        );
        return;
      case "KeyD":
        e.preventDefault();
        toggleVoiceFx(selected, "filter");
        howTo.notifyKeyDown(
          e.code,
          `⌥+D → ${selected.toUpperCase()} Acid Filter ${voiceFx[selected].filter ? "ON" : "OFF"}`,
        );
        return;
      case "KeyX":
        e.preventDefault();
        checkpoint("vfx-clear");
        clearAllVoiceFx(voiceFx);
        commit();
        howTo.notifyKeyDown(e.code, "⌥+X → All Per-Voice FX Cleared (Dry)");
        return;
    }
    return;
  }

  // 2. Home Row (A..K) + Bottom Row (Z..,) -> Steps 1..16
  const stepIdx = STEP_KEY_CODES.indexOf(e.code as (typeof STEP_KEY_CODES)[number]);
  if (stepIdx >= 0 && !e.repeat) {
    e.preventDefault();
    checkpoint();
    editVoiceSteps(selected, (s) =>
      e.shiftKey || flamMode ? toggleFlam(s, stepIdx) : cycleStep(s, stepIdx),
    );
    const rIdx = Math.max(
      0,
      VOICES.findIndex((item) => item.id === selected),
    );
    grid.setFocus(rIdx, stepIdx, false);
    commit();
    howTo.notifyKeyDown(
      e.code,
      `${e.shiftKey ? "Shift+" : ""}Step ${stepIdx + 1} (${selected.toUpperCase()})`,
    );
    return;
  }

  // 3. Kit Voicing Keys Y U I O P -> 5 Analog Drum Machine Kits
  const kitIdx = KIT_KEY_CODES.indexOf(e.code as (typeof KIT_KEY_CODES)[number]);
  if (kitIdx >= 0 && !e.repeat) {
    const kit = KITS[kitIdx];
    if (kit) {
      e.preventDefault();
      checkpoint();
      spec = applyKitToSpec(spec, kit);
      activeKitId = kit.id;
      commit();
      howTo.notifyKeyDown(e.code, `Kit → ${kit.name}`);
    }
    return;
  }

  // 4. Presets, Group FX (Shift+Q/W/E), Flam, Momentary TR Fill (Hold R), Tempo & Clear
  switch (e.code) {
    case "KeyQ":
      if (!e.repeat) {
        e.preventDefault();
        if (e.shiftKey) {
          const on = triggerGroupEcho("snare_clap");
          howTo.notifyKeyDown(e.code, `Shift+Q → Snare+Clap+Rim Echo ${on ? "ON" : "OFF"}`);
        } else {
          const cur = PRESETS.findIndex((p) => p.id === app.dataset.preset);
          applyPresetByIndex(cur <= 0 ? PRESETS.length - 1 : cur - 1);
          howTo.notifyKeyDown(e.code, `Q → Preset: ${app.dataset.preset}`);
        }
      }
      break;
    case "KeyW":
      if (!e.repeat) {
        e.preventDefault();
        if (e.shiftKey) {
          const on = triggerGroupEcho("hats");
          howTo.notifyKeyDown(e.code, `Shift+W → Hi-Hats Echo ${on ? "ON" : "OFF"}`);
        } else {
          const cur = PRESETS.findIndex((p) => p.id === app.dataset.preset);
          applyPresetByIndex(cur < 0 ? 1 : cur + 1);
          howTo.notifyKeyDown(e.code, `W → Preset: ${app.dataset.preset}`);
        }
      }
      break;
    case "KeyE":
      if (!e.repeat) {
        e.preventDefault();
        if (e.shiftKey) {
          const on = triggerGroupEcho("toms");
          howTo.notifyKeyDown(e.code, `Shift+E → Toms+Cowbell Echo ${on ? "ON" : "OFF"}`);
        } else {
          flamMode = !flamMode;
          renderControls();
          howTo.notifyKeyDown(e.code, `E → Flam Edit ${flamMode ? "ON" : "OFF"}`);
        }
      }
      break;
    case "KeyR":
      if (!e.repeat) {
        e.preventDefault();
        spec.fill = true;
        commit({ skipUrlHash: true, markModified: false });
        howTo.notifyKeyDown(e.code, "Hold R → TR-8S Momentary Fill Engaged");
      }
      break;
    case "KeyT":
      if (!e.repeat) {
        tap(e.timeStamp);
        howTo.notifyKeyDown(e.code, "T → Tap Tempo");
      }
      break;
    case "Minus":
      if (!clock.following) {
        e.preventDefault();
        setBpm(e.shiftKey ? spec.bpm - 0.1 : Math.round(spec.bpm) - 1, "bpm");
        howTo.notifyKeyDown(e.code, `- → BPM ${spec.bpm}`);
      }
      break;
    case "Equal":
      if (!clock.following) {
        e.preventDefault();
        setBpm(e.shiftKey ? spec.bpm + 0.1 : Math.round(spec.bpm) + 1, "bpm");
        howTo.notifyKeyDown(e.code, `= → BPM ${spec.bpm}`);
      }
      break;
    case "Period":
      if (!e.repeat) {
        e.preventDefault();
        checkpoint();
        spec.voices[selected].mute = !spec.voices[selected].mute;
        commit();
        howTo.notifyKeyDown(e.code, `. → Mute ${selected.toUpperCase()}`);
      }
      break;
    case "Backspace":
      if (!e.repeat) {
        e.preventDefault();
        checkpoint();
        ensureBarsPopulated(editBank);
        if (e.shiftKey) {
          for (const v of VOICES) {
            setStepsForBar(spec.voices[v.id], editBank, EMPTY_STEPS);
          }
          howTo.notifyKeyDown(e.code, "Shift+Delete → Clear All Voices");
        } else {
          setStepsForBar(spec.voices[selected], editBank, EMPTY_STEPS);
          howTo.notifyKeyDown(e.code, `Delete → Clear ${selected.toUpperCase()}`);
        }
        commit();
      }
      break;
  }
});
window.addEventListener("pagehide", () => {
  if (urlTimer !== undefined) writeUrl();
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" && e.target instanceof HTMLButtonElement) e.preventDefault();
  const hk = resolveHotkeyMachine();
  if (e.code === "KeyR") {
    if (hk === "rmx") rmx.setReleaseLever(false);
    if (spec.fill) {
      spec.fill = false;
      commit({ skipUrlHash: true, markModified: false });
    }
  }
  if (hk === "djs") {
    djs.releaseKeyHold();
  }
  if (hk === "traktor") {
    const map: Partial<Record<string, BuildupMacroId>> = {
      KeyQ: "echo_hpf",
      KeyW: "noise_filter",
      KeyE: "spiral_roll",
      KeyT: "sub_reverb",
    };
    const macro = map[e.code];
    if (macro) traktor.onBuildupInputUp(macro);
  }
  if (
    ["Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"].includes(e.code) &&
    hk === "rmx"
  ) {
    rmx.releaseRoll();
  }
  howTo.notifyKeyUp(e.code);
});

// ---- Pocket: phone-friendly layout (Pattern Player + Drums, big touch targets) ----

const POCKET_QUERY = "(max-width: 700px) and (pointer: coarse)";
const pocketParam = new URLSearchParams(location.search).get("pocket");
function pocketEligible(): boolean {
  return pocketParam === "1" || (typeof matchMedia === "function" && matchMedia(POCKET_QUERY).matches);
}
function pocketWanted(): boolean {
  if (pocketParam === "1") return true;
  if (pocketParam === "0") return false;
  const pref = loadString("ui-mode");
  if (pref === "full") return false;
  if (pref === "pocket") return true;
  return pocketEligible();
}
function setPocketPage(page: 1 | 2): void {
  app.dataset.pocketPage = String(page);
  $("pocket-page-1").setAttribute("aria-pressed", String(page === 1));
  $("pocket-page-2").setAttribute("aria-pressed", String(page === 2));
}
function applyPocket(on: boolean, persist: boolean): void {
  app.dataset.pocket = String(on);
  app.dataset.pocketEligible = String(pocketEligible());
  $("pocket-return").hidden = on || !pocketEligible();
  $("ui-mode-toggle").textContent = on ? "Switch to full desktop version" : "Switch to pocket version";
  if (persist) saveString("ui-mode", on ? "pocket" : "full");
  if (on) {
    setDrawer("settings", false);
    setSurfaceMode(surfaceMode === "sequencer" && persist ? "sequencer" : "traktor");
  } else {
    renderFirstRun();
  }
}
$("pocket-tab-patterns").addEventListener("click", () => setSurfaceMode("traktor"));
$("pocket-tab-drums").addEventListener("click", () => setSurfaceMode("sequencer"));
$("pocket-page-1").addEventListener("click", () => setPocketPage(1));
$("pocket-page-2").addEventListener("click", () => setPocketPage(2));
$("pocket-full").addEventListener("click", () => applyPocket(false, true));
$("pocket-return").addEventListener("click", () => applyPocket(true, true));
$("ui-mode-toggle").addEventListener("click", () => applyPocket(app.dataset.pocket !== "true", true));
// A light tap of haptic feedback on Android (iOS has no web vibration).
app.addEventListener("pointerdown", (e) => {
  if (app.dataset.pocket !== "true" || !("vibrate" in navigator)) return;
  const t = e.target as HTMLElement | null;
  if (t?.closest(".trk-pat-btn, .trk-build-btn, .trk-drop-btn, .step, .pocket-tab")) navigator.vibrate(8);
});

// iPhone: let Web Audio play even with the ringer / silent switch off (Safari 17+).
try {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
} catch {
  /* older browsers */
}

// Keep the screen awake while the groove is running.
type WakeLockHandle = { release(): Promise<void> };
let wakeLock: WakeLockHandle | null = null;
async function syncWakeLock(): Promise<void> {
  const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<WakeLockHandle> } }).wakeLock;
  if (!wl) return;
  try {
    if (audio.playing && !wakeLock && document.visibilityState === "visible") {
      wakeLock = await wl.request("screen");
    } else if (!audio.playing && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    wakeLock = null;
    void syncWakeLock();
  }
});

// ---- External host bridge (postMessage API for AI Studio / voice wrappers) ----

interface ExternalTrackRecipe {
  id: string;
  steps?: number;
  pulses?: number;
  rotate?: number;
  direction?: EuclidDirection;
  patch?: string;
  baseOctave?: number;
  notes?: number[];
  vel?: number[];
  chance?: number[];
  ratchet?: number[];
  cutoff?: number;
  reso?: number;
  decay?: number;
  drive?: number;
  space?: number;
  echo?: number;
  tune?: number;
  slide?: boolean;
  level?: number;
  mute?: boolean;
}

interface ExternalMixerDeck {
  on?: boolean;
  level?: number;
  lowCut?: boolean;
  rmxSend?: boolean;
}

interface ExternalGrooveRecipe {
  title?: string;
  bpm?: number;
  surface?: SurfaceMode;
  euclid?: {
    presetId?: string;
    key?: number;
    scale?: ScaleId;
    transpose?: number;
    shuffleId?: EuclidShuffleId;
    keyLockKick?: boolean;
    tracks?: ExternalTrackRecipe[];
  };
  tr?: {
    presetId?: string;
    kitId?: string;
  };
  mixer?: {
    tr?: ExternalMixerDeck;
    traktor?: ExternalMixerDeck;
    euclid?: ExternalMixerDeck;
    djs?: ExternalMixerDeck;
    rmxOn?: boolean;
    openDrawer?: boolean;
    kitPack?: Cc0KitId;
    pump?: number;
    glue?: number;
  };
  autoplay?: boolean;
}

interface ExternalMasterTweak {
  bpm?: number;
  pump?: number;
  glue?: number;
  kitPack?: Cc0KitId;
  key?: number;
  scale?: ScaleId;
  transpose?: number;
  shuffleId?: EuclidShuffleId;
  keyLockKick?: boolean;
  rmxKillLow?: boolean;
  rmxKillMid?: boolean;
  rmxKillHigh?: boolean;
  rmxSceneAmt?: number;
}

type ExternalEvolveAction = "mutate" | "more_energy" | "darker" | "swap_bass" | "drop_kick" | "full_drop";

function clampExt(v: unknown, lo: number, hi: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined;
}

function applyTrackRecipeToTarget(target: EuclidTrack, patchTrack: ExternalTrackRecipe): void {
  if (typeof patchTrack.patch === "string" && patchTrack.patch) {
    applyEuclidPatch(target, patchTrack.patch);
  }
  const st = clampExt(patchTrack.steps, 1, 16);
  if (st !== undefined) target.steps = Math.round(st);
  const pu = clampExt(patchTrack.pulses, 0, target.steps);
  if (pu !== undefined) {
    target.pulses = Math.round(pu);
    target.overrides.fill(0);
  }
  const ro = clampExt(patchTrack.rotate, 0, Math.max(0, target.steps - 1));
  if (ro !== undefined) target.rotate = Math.round(ro);
  if (
    patchTrack.direction === "fwd" ||
    patchTrack.direction === "rev" ||
    patchTrack.direction === "pingpong" ||
    patchTrack.direction === "rand"
  ) {
    target.direction = patchTrack.direction;
  }
  const oct = clampExt(patchTrack.baseOctave, 1, 5);
  if (oct !== undefined) target.baseOctave = Math.round(oct);
  if (Array.isArray(patchTrack.notes) && patchTrack.notes.length > 0) {
    for (let i = 0; i < 16; i++) {
      const v = patchTrack.notes[i % patchTrack.notes.length];
      if (typeof v === "number" && Number.isFinite(v)) target.notes[i] = Math.max(0, Math.min(14, Math.round(v)));
    }
  }
  if (Array.isArray(patchTrack.vel) && patchTrack.vel.length > 0) {
    for (let i = 0; i < 16; i++) {
      const v = patchTrack.vel[i % patchTrack.vel.length];
      if (typeof v === "number" && Number.isFinite(v)) target.vel[i] = Math.max(0.15, Math.min(1, v));
    }
  }
  if (Array.isArray(patchTrack.chance) && patchTrack.chance.length > 0) {
    for (let i = 0; i < 16; i++) {
      const v = patchTrack.chance[i % patchTrack.chance.length];
      if (typeof v === "number" && Number.isFinite(v)) target.chance[i] = Math.max(0, Math.min(1, v));
    }
  }
  if (Array.isArray(patchTrack.ratchet) && patchTrack.ratchet.length > 0) {
    for (let i = 0; i < 16; i++) {
      const v = patchTrack.ratchet[i % patchTrack.ratchet.length];
      if (typeof v === "number" && Number.isFinite(v)) target.ratchet[i] = Math.max(1, Math.min(4, Math.round(v)));
    }
  }
  const cut = clampExt(patchTrack.cutoff, 0.05, 1);
  if (cut !== undefined) target.synth.cutoff = cut;
  const res = clampExt(patchTrack.reso, 0, 0.92);
  if (res !== undefined) target.synth.reso = res;
  const dec = clampExt(patchTrack.decay, 0.1, 1);
  if (dec !== undefined) target.synth.decay = dec;
  const drv = clampExt(patchTrack.drive, 0, 1);
  if (drv !== undefined) target.synth.drive = drv;
  const spc = clampExt(patchTrack.space, 0, 1);
  if (spc !== undefined) target.synth.space = spc;
  const ech = clampExt(patchTrack.echo, 0, 1);
  if (ech !== undefined) target.synth.echo = ech;
  const tun = clampExt(patchTrack.tune, -12, 12);
  if (tun !== undefined) target.synth.tune = Math.round(tun);
  if (typeof patchTrack.slide === "boolean") target.synth.slide = patchTrack.slide;
  const lvl = clampExt(patchTrack.level, 0, 1.2);
  if (lvl !== undefined) target.level = lvl;
  if (typeof patchTrack.mute === "boolean") target.mute = patchTrack.mute;
}

function applyExternalRecipe(recipe: ExternalGrooveRecipe): void {
  if (!recipe || typeof recipe !== "object") return;
  checkpoint("ai-recipe");

  // 1. Optional TR Drums preset & kit
  if (recipe.tr) {
    if (recipe.tr.presetId) {
      const p = PRESETS.find((x) => x.id === recipe.tr!.presetId);
      if (p) {
        spec = p.spec();
        activePresetId = p.id;
        syncFxFromSpec(spec);
      }
    }
    if (recipe.tr.kitId) {
      const k = KITS.find((x) => x.id === recipe.tr!.kitId);
      if (k) {
        spec = applyKitToSpec(spec, k);
        activeKitId = k.id;
      }
    }
  }

  // 2. Euclid state (preset base + per-track patch, rhythm, notes, synth sculpting)
  if (recipe.euclid) {
    const basePreset = recipe.euclid.presetId
      ? EUCLID_PRESETS.find((p) => p.id === recipe.euclid!.presetId)
      : undefined;
    const nextEu: EuclidState = basePreset
      ? basePreset.create()
      : (JSON.parse(JSON.stringify(euclid.getState())) as EuclidState);

    const kVal = clampExt(recipe.euclid.key, 0, 11);
    if (kVal !== undefined) nextEu.key = Math.round(kVal);
    if (recipe.euclid.scale && SCALES.some((s) => s.id === recipe.euclid!.scale)) {
      nextEu.scale = recipe.euclid.scale;
    }
    const trVal = clampExt(recipe.euclid.transpose, -12, 12);
    if (trVal !== undefined) nextEu.transpose = Math.round(trVal);
    if (recipe.euclid.shuffleId && EUCLID_SHUFFLES.some((s) => s.id === recipe.euclid!.shuffleId)) {
      nextEu.shuffleId = recipe.euclid.shuffleId;
    }
    if (typeof recipe.euclid.keyLockKick === "boolean") {
      nextEu.keyLockKick = recipe.euclid.keyLockKick;
    }

    if (Array.isArray(recipe.euclid.tracks)) {
      for (const patchTrack of recipe.euclid.tracks) {
        const target = nextEu.tracks.find((t) => t.id === patchTrack.id);
        if (target) applyTrackRecipeToTarget(target, patchTrack);
      }
    }
    euclid.setState(nextEu, false);
  }

  // 3. Master mixer, club bus feel & parallel deck layering
  if (recipe.mixer) {
    const applyDeck = (id: MixDeckId, cfg?: ExternalMixerDeck) => {
      if (!cfg) return;
      if (typeof cfg.on === "boolean") {
        if (id === "tr") powerTr = cfg.on;
        else if (id === "traktor") powerTraktor = cfg.on;
        else if (id === "euclid") powerEuclid = cfg.on;
        else powerDjs = cfg.on;
      }
      const lvl = clampExt(cfg.level, 0, 1.25);
      if (lvl !== undefined) masterMixer[id].level = lvl;
      if (typeof cfg.lowCut === "boolean") masterMixer[id].lowCut = cfg.lowCut;
      if (typeof cfg.rmxSend === "boolean") masterMixer[id].rmxSend = cfg.rmxSend;
      masterMixer[id].mute = false;
      masterMixer[id].solo = false;
    };
    applyDeck("tr", recipe.mixer.tr);
    applyDeck("traktor", recipe.mixer.traktor);
    applyDeck("euclid", recipe.mixer.euclid);
    applyDeck("djs", recipe.mixer.djs);
    if (typeof recipe.mixer.rmxOn === "boolean") {
      powerRmx = recipe.mixer.rmxOn;
      rmx.setBypassed(!powerRmx);
    }
    const pumpVal = clampExt(recipe.mixer.pump, 0, 1);
    if (pumpVal !== undefined) masterBusFeel.pump = pumpVal;
    const glueVal = clampExt(recipe.mixer.glue, 0, 1);
    if (glueVal !== undefined) masterBusFeel.glue = glueVal;
    if (recipe.mixer.kitPack && CC0_KITS.some((k) => k.id === recipe.mixer!.kitPack)) {
      void applyCc0Kit(recipe.mixer.kitPack, true);
    }
    const explicitlySet = [recipe.mixer.tr, recipe.mixer.traktor, recipe.mixer.euclid, recipe.mixer.djs].some(
      (d) => typeof d?.on === "boolean",
    );
    if (explicitlySet) manualDeckMix = true;
    if (typeof recipe.mixer.openDrawer === "boolean") {
      setDrawer("mixer", recipe.mixer.openDrawer);
    }
  }

  // 4. BPM & surface mode
  const bpmVal = clampExt(recipe.bpm, 60, 200);
  if (bpmVal !== undefined && !clock.following) {
    setBpm(bpmVal, "ai-recipe");
  }
  const nextSurface: SurfaceMode =
    recipe.surface && ["sequencer", "traktor", "euclid", "djs", "rmx", "booth"].includes(recipe.surface)
      ? recipe.surface
      : "euclid";
  setSurfaceMode(nextSurface);
  renderMachinePowerControls();
  commit();
  pushMasterMixerRouting();

  if (recipe.title) say(`Loaded: ${recipe.title}`);
  if (recipe.autoplay && !audio.playing) {
    void togglePlay().catch(() => {});
  }
}

function tweakExternalTrack(patchTrack: ExternalTrackRecipe): string {
  if (!patchTrack || typeof patchTrack.id !== "string") return "";
  const st = JSON.parse(JSON.stringify(euclid.getState())) as EuclidState;
  const target = st.tracks.find((t) => t.id === patchTrack.id);
  if (!target) return "";
  checkpoint(`ai-tweak-${target.id}`);
  applyTrackRecipeToTarget(target, patchTrack);
  euclid.setState(st, false);
  pushEuclidToEngine();
  markSessionDirty();
  const detail = patchTrack.patch
    ? `${target.name} → ${patchTrack.patch}`
    : typeof patchTrack.mute === "boolean"
      ? `${target.name} ${patchTrack.mute ? "muted" : "back in"}`
      : `Tweaked ${target.name}`;
  say(detail);
  return detail;
}

function tweakExternalMaster(cfg: ExternalMasterTweak): string {
  if (!cfg || typeof cfg !== "object") return "";
  checkpoint("ai-master");
  const notes: string[] = [];
  const bpmVal = clampExt(cfg.bpm, 60, 200);
  if (bpmVal !== undefined && !clock.following) {
    setBpm(bpmVal, "ai-master");
    notes.push(`${Math.round(bpmVal)} BPM`);
  }
  const pumpVal = clampExt(cfg.pump, 0, 1);
  if (pumpVal !== undefined) {
    masterBusFeel.pump = pumpVal;
    notes.push(`Pump ${Math.round(pumpVal * 100)}%`);
  }
  const glueVal = clampExt(cfg.glue, 0, 1);
  if (glueVal !== undefined) {
    masterBusFeel.glue = glueVal;
    notes.push(`Glue ${Math.round(glueVal * 100)}%`);
  }
  if (cfg.kitPack && CC0_KITS.some((k) => k.id === cfg.kitPack)) {
    void applyCc0Kit(cfg.kitPack, true);
    notes.push(CC0_KITS.find((k) => k.id === cfg.kitPack)?.name ?? cfg.kitPack);
  }
  const euDirty =
    cfg.key !== undefined ||
    cfg.scale !== undefined ||
    cfg.transpose !== undefined ||
    cfg.shuffleId !== undefined ||
    cfg.keyLockKick !== undefined;
  if (euDirty) {
    const st = JSON.parse(JSON.stringify(euclid.getState())) as EuclidState;
    const kVal = clampExt(cfg.key, 0, 11);
    if (kVal !== undefined) st.key = Math.round(kVal);
    if (cfg.scale && SCALES.some((s) => s.id === cfg.scale)) st.scale = cfg.scale;
    const trVal = clampExt(cfg.transpose, -12, 12);
    if (trVal !== undefined) st.transpose = Math.round(trVal);
    if (cfg.shuffleId && EUCLID_SHUFFLES.some((s) => s.id === cfg.shuffleId)) st.shuffleId = cfg.shuffleId;
    if (typeof cfg.keyLockKick === "boolean") st.keyLockKick = cfg.keyLockKick;
    euclid.setState(st, false);
    notes.push("Euclid feel updated");
  }
  const rmxPatch: Partial<ReturnType<typeof rmx.current extends never ? never : () => typeof rmx.current>> = {};
  let hasRmxPatch = false;
  if (typeof cfg.rmxKillLow === "boolean") {
    rmxPatch.killLow = cfg.rmxKillLow;
    hasRmxPatch = true;
    notes.push(cfg.rmxKillLow ? "Kill Lows" : "Lows back");
  }
  if (typeof cfg.rmxKillMid === "boolean") {
    rmxPatch.killMid = cfg.rmxKillMid;
    hasRmxPatch = true;
  }
  if (typeof cfg.rmxKillHigh === "boolean") {
    rmxPatch.killHigh = cfg.rmxKillHigh;
    hasRmxPatch = true;
  }
  const scAmt = clampExt(cfg.rmxSceneAmt, 0, 1);
  if (scAmt !== undefined) {
    rmxPatch.sceneAmount = scAmt;
    hasRmxPatch = true;
  }
  if (hasRmxPatch) rmx.patchState(rmxPatch);
  renderMasterMixer();
  pushMasterMixerRouting();
  markSessionDirty();
  const summary = notes.join(" · ") || "Master updated";
  say(summary);
  return summary;
}

function evolveExternalGroove(action: ExternalEvolveAction): string {
  const st = JSON.parse(JSON.stringify(euclid.getState())) as EuclidState;
  checkpoint(`ai-evolve-${action}`);
  let summary = "";
  const kick = st.tracks.find((t) => t.id === "kick");
  const hat = st.tracks.find((t) => t.id === "hat");
  const perc = st.tracks.find((t) => t.id === "perc");
  const bass = st.tracks.find((t) => t.id === "bass");
  const arp = st.tracks.find((t) => t.id === "arp");
  const dub = st.tracks.find((t) => t.id === "dub");

  if (action === "mutate") {
    mutateEuclidMelody(st);
    summary = "Fresh in-key melody";
  } else if (action === "more_energy") {
    if (kick) kick.mute = false;
    if (hat) {
      hat.mute = false;
      hat.pulses = Math.min(hat.steps, hat.pulses + 2);
      hat.overrides.fill(0);
    }
    if (perc) {
      perc.mute = false;
      perc.pulses = Math.min(perc.steps, Math.max(perc.pulses + 1, 4));
      perc.overrides.fill(0);
    }
    if (bass) {
      bass.synth.cutoff = Math.min(0.95, bass.synth.cutoff + 0.12);
      bass.synth.drive = Math.min(0.92, bass.synth.drive + 0.1);
    }
    if (arp) {
      arp.mute = false;
      arp.synth.cutoff = Math.min(0.95, arp.synth.cutoff + 0.12);
    }
    masterBusFeel.pump = Math.min(0.88, masterBusFeel.pump + 0.08);
    summary = "Energy up (brighter synth + more hats & pump)";
  } else if (action === "darker") {
    if (bass) {
      bass.synth.cutoff = Math.max(0.18, bass.synth.cutoff - 0.14);
      bass.synth.space = Math.min(0.55, bass.synth.space + 0.08);
    }
    if (arp) {
      arp.synth.cutoff = Math.max(0.22, arp.synth.cutoff - 0.16);
      arp.synth.space = Math.min(0.9, arp.synth.space + 0.12);
      arp.synth.echo = Math.min(0.92, arp.synth.echo + 0.1);
    }
    if (dub) {
      dub.synth.cutoff = Math.max(0.2, dub.synth.cutoff - 0.12);
      dub.synth.space = Math.min(0.95, dub.synth.space + 0.14);
      dub.synth.echo = Math.min(0.94, dub.synth.echo + 0.1);
    }
    if (st.scale === "major") st.scale = "dorian";
    else if (st.scale === "dorian") st.scale = "minor";
    summary = "Darker filter + deeper club space";
  } else if (action === "swap_bass" && bass) {
    const patches = euclidPatchesForKind("bass");
    const cur = Math.max(0, patches.findIndex((p) => p.id === bass.synth.patch));
    const next = patches[(cur + 1) % patches.length]!;
    applyEuclidPatch(bass, next.id);
    summary = `Bass → ${next.name}`;
  } else if (action === "drop_kick" && kick) {
    kick.mute = !kick.mute;
    summary = kick.mute ? "Kick dropped (breakdown)" : "Kick back in (drop!)";
  } else if (action === "full_drop") {
    for (const tr of st.tracks) tr.mute = false;
    masterBusFeel.pump = Math.max(0.54, masterBusFeel.pump);
    rmx.patchState({ killLow: false, killMid: false, killHigh: false, sceneAmount: 0 });
    summary = "Full drop (all tracks live + kills cleared)";
  }

  euclid.setState(st, false);
  renderMasterMixer();
  pushMasterMixerRouting();
  markSessionDirty();
  if (summary) say(summary);
  return summary;
}

window.addEventListener("message", (event: MessageEvent) => {
  const data = event.data as {
    type?: string;
    recipe?: ExternalGrooveRecipe;
    track?: ExternalTrackRecipe;
    master?: ExternalMasterTweak;
    action?: ExternalEvolveAction;
  } | null;
  if (!data || typeof data !== "object") return;
  const reply = (payload: Record<string, unknown>) => {
    try {
      (event.source as WindowProxy | null)?.postMessage(payload, event.origin === "null" ? "*" : event.origin || "*");
    } catch {
      /* ignore cross-origin postMessage errors */
    }
  };
  if (data.type === "undeck5:ping") {
    reply({
      type: "undeck5:ready",
      version: "0.4.0",
      bpm: spec.bpm,
      playing: audio.playing,
      kitPack: masterBusFeel.kitPack,
      pump: masterBusFeel.pump,
      glue: masterBusFeel.glue,
    });
  } else if (data.type === "undeck5:apply-recipe" && data.recipe) {
    applyExternalRecipe(data.recipe);
    reply({ type: "undeck5:recipe-applied", ok: true, title: data.recipe.title ?? "", bpm: spec.bpm, playing: audio.playing });
  } else if (data.type === "undeck5:tweak-track" && data.track) {
    const summary = tweakExternalTrack(data.track);
    reply({ type: "undeck5:tweaked", ok: Boolean(summary), trackId: data.track.id, summary });
  } else if (data.type === "undeck5:set-master" && data.master) {
    const summary = tweakExternalMaster(data.master);
    reply({ type: "undeck5:master-updated", ok: true, bpm: spec.bpm, summary });
  } else if (data.type === "undeck5:evolve" && data.action) {
    const summary = evolveExternalGroove(data.action);
    reply({ type: "undeck5:evolved", ok: Boolean(summary), action: data.action, summary });
  } else if (data.type === "undeck5:transport") {
    void togglePlay().catch(() => {});
  }
});

// ---- boot ----

if (!SINGLE) setupPwa($<HTMLButtonElement>("install"));
rmx.setBypassed(!powerRmx);
audio.prepare(); // compile the core now; audio itself waits for Play
commit({ markModified: false });
if (!__P5_SINGLE__) {
  void applyCc0Kit(masterBusFeel.kitPack, true);
  // Auto-connect USB MIDI silently if permission was already granted on this browser
  if (midiCtrl.supported && navigator.permissions?.query) {
    void navigator.permissions
      .query({ name: "midi" as PermissionName })
      .then((st) => {
        if (st.state === "granted") void midiCtrlPanel.connectMidi(false);
      })
      .catch(() => {});
  }
}
setPocketPage(1);
applyPocket(pocketWanted(), false);
booting = false;
renderPlayhead();
renderStatus("idle");
renderSyncPill();
renderFirstRun();
