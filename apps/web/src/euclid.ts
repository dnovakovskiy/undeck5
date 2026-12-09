// Euclidean drum + melody sequencer core model, Bjorklund math, scale locking,
// 8 hardware-inspired shuffle profiles, 5 club presets, and Standard MIDI File
// (.mid) exporter for undeck5.

export type EuclidTrackKind = "drum" | "bass" | "arp" | "dub";
export type EuclidDirection = "fwd" | "rev" | "pingpong" | "rand";
export type EuclidLaneMode = "note" | "vel" | "chance" | "ratchet" | "gate";

export type EuclidShuffleId =
  | "straight"
  | "push_9x9"
  | "mpc60"
  | "mpc3000"
  | "sp12"
  | "dmx"
  | "linn"
  | "berlin_bear";

export interface EuclidShuffleProfile {
  id: EuclidShuffleId;
  name: string;
  /** Swing ratio offset for odd 16th steps (0 = straight 50%, 0.16 ≈ 58%, 0.24 ≈ 62%). */
  swing: number;
  /** Slight per-step groove curve across 16 steps (in fraction of a 16th step). */
  micro: readonly number[];
  /** Subtle hardware clock jitter in ms (deterministic hash per step). */
  jitterMs: number;
}

export const EUCLID_SHUFFLES: readonly EuclidShuffleProfile[] = [
  {
    id: "straight",
    name: "Straight · Accurate",
    swing: 0,
    micro: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    jitterMs: 0,
  },
  {
    id: "push_9x9",
    name: "9O9 Push · Techno",
    swing: 0.14,
    micro: [0, 0.02, -0.01, 0.03, 0, 0.02, -0.01, 0.03, 0, 0.02, -0.01, 0.04, 0, 0.02, -0.01, 0.03],
    jitterMs: 0.4,
  },
  {
    id: "mpc60",
    name: "MPC-60 · 62% Pocket",
    swing: 0.24,
    micro: [0, 0.03, 0, 0.04, -0.01, 0.03, 0, 0.05, 0, 0.03, 0, 0.04, -0.01, 0.03, 0, 0.05],
    jitterMs: 0.9,
  },
  {
    id: "mpc3000",
    name: "MPC-3000 · Tight Swing",
    swing: 0.18,
    micro: [0, 0.01, 0, 0.02, 0, 0.01, 0, 0.02, 0, 0.01, 0, 0.02, 0, 0.01, 0, 0.02],
    jitterMs: 0.5,
  },
  {
    id: "sp12",
    name: "SP-12 · 12-Bit Grit",
    swing: 0.21,
    micro: [0.01, 0.04, -0.02, 0.03, 0.01, 0.05, -0.01, 0.02, 0, 0.04, -0.02, 0.04, 0.01, 0.05, -0.01, 0.03],
    jitterMs: 1.6,
  },
  {
    id: "dmx",
    name: "DMX · Electro Snap",
    swing: 0.12,
    micro: [0, 0.01, 0.01, 0.02, -0.01, 0.01, 0.01, 0.02, 0, 0.01, 0.01, 0.02, -0.01, 0.01, 0.01, 0.02],
    jitterMs: 0.7,
  },
  {
    id: "linn",
    name: "Linn · Classic Groove",
    swing: 0.2,
    micro: [0, 0.02, -0.01, 0.03, 0.01, 0.02, -0.01, 0.03, 0, 0.02, -0.01, 0.03, 0.01, 0.02, -0.01, 0.03],
    jitterMs: 0.8,
  },
  {
    id: "berlin_bear",
    name: "Berlin Bear · Analog Drift",
    swing: 0.16,
    micro: [0, 0.02, 0.01, 0.04, 0, 0.03, -0.02, 0.05, 0, 0.02, 0.01, 0.03, 0, 0.03, -0.02, 0.04],
    jitterMs: 1.4,
  },
];

export const KEY_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

export type ScaleId =
  | "minor"
  | "phrygian"
  | "dorian"
  | "harmonic_minor"
  | "min_pent"
  | "major"
  | "chromatic";

export interface ScaleDef {
  id: ScaleId;
  name: string;
  intervals: readonly number[];
}

export const SCALES: readonly ScaleDef[] = [
  { id: "minor", name: "Minor", intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: "phrygian", name: "Phrygian", intervals: [0, 1, 3, 5, 7, 8, 10] },
  { id: "dorian", name: "Dorian", intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: "harmonic_minor", name: "Harmonic Minor", intervals: [0, 2, 3, 5, 7, 8, 11] },
  { id: "min_pent", name: "Min Pentatonic", intervals: [0, 3, 5, 7, 10] },
  { id: "major", name: "Major", intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: "chromatic", name: "Chromatic", intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
];

export const EUCLID_MAX_STEPS = 16;

export interface EuclidPatchDef {
  id: string;
  name: string;
  short: string;
  /** Optional drum voice slot (0..9) for NI/WAV sample lookup when kind === "drum". */
  drumVoiceIdx?: number;
  /** Recommended musical starting parameters when switching to this patch. */
  defaults: Partial<EuclidSynthParams>;
}

export interface EuclidSynthParams {
  /** Selected synth or drum sound model id. */
  patch: string;
  cutoff: number; // 0..1
  reso: number; // 0..1
  decay: number; // 0..1
  drive: number; // 0..1 (saturation / FM timbre)
  echo: number; // 0..1 (tempo-synced ping-pong dub echo)
  space: number; // 0..1 (stereo chorus + dark club reverb)
  tune: number; // -12..+12 semitones (drums & fine pitch)
  slide: boolean;
  /** Play drum sample or envelope in reverse (REV). */
  reverse?: boolean;
  /** Drum transient shaper (0 = soft, 0.5 = neutral, 1 = snappy punch). */
  attack?: number;
  /** Dual-layer blend (0 = single source, 1 = full CC0/WAV + Synth body/click blend). */
  layerMix?: number;
}

export const EUCLID_BASS_PATCHES: readonly EuclidPatchDef[] = [
  { id: "acid", name: "Acid Squelch", short: "ACID", defaults: { cutoff: 0.56, reso: 0.66, decay: 0.42, drive: 0.68, echo: 0.16, space: 0.12, slide: true } },
  { id: "deep_house", name: "Amsterdam Deep Bass", short: "DEEP", defaults: { cutoff: 0.44, reso: 0.24, decay: 0.56, drive: 0.42, echo: 0.12, space: 0.22, slide: true } },
  { id: "sub_rumble", name: "Berlin Sub Rumble", short: "SUB", defaults: { cutoff: 0.34, reso: 0.22, decay: 0.68, drive: 0.46, echo: 0.14, space: 0.22, slide: true } },
  { id: "fm_bass", name: "FM Warehouse Bass", short: "FM", defaults: { cutoff: 0.62, reso: 0.3, decay: 0.4, drive: 0.72, echo: 0.2, space: 0.18, slide: false } },
  { id: "reese", name: "Detuned Reese", short: "REESE", defaults: { cutoff: 0.48, reso: 0.32, decay: 0.72, drive: 0.52, echo: 0.18, space: 0.42, slide: true } },
  { id: "sh_pluck", name: "SH Analog Pluck", short: "PLUCK", defaults: { cutoff: 0.58, reso: 0.42, decay: 0.34, drive: 0.38, echo: 0.2, space: 0.2, slide: false } },
  { id: "house_organ", name: "M1 Club Organ", short: "ORGAN", defaults: { cutoff: 0.74, reso: 0.18, decay: 0.38, drive: 0.36, echo: 0.24, space: 0.32, slide: false } },
];

export const EUCLID_ARP_PATCHES: readonly EuclidPatchDef[] = [
  { id: "hypno_pluck", name: "Hypnotic Pluck", short: "PLUCK", defaults: { cutoff: 0.62, reso: 0.44, decay: 0.42, drive: 0.28, echo: 0.62, space: 0.44 } },
  { id: "fm_bell", name: "FM Metallic Bell", short: "BELL", defaults: { cutoff: 0.78, reso: 0.24, decay: 0.58, drive: 0.56, echo: 0.7, space: 0.58 } },
  { id: "supersaw", name: "Rave Supersaw", short: "SSAW", defaults: { cutoff: 0.68, reso: 0.34, decay: 0.48, drive: 0.45, echo: 0.55, space: 0.64 } },
  { id: "acid_lead", name: "Reso Acid Lead", short: "LEAD", defaults: { cutoff: 0.64, reso: 0.72, decay: 0.36, drive: 0.66, echo: 0.54, space: 0.32 } },
  { id: "marimba", name: "Wood Mallet", short: "WOOD", defaults: { cutoff: 0.72, reso: 0.18, decay: 0.36, drive: 0.24, echo: 0.56, space: 0.42 } },
  { id: "analog_keys", name: "Juno Warm Keys", short: "KEYS", defaults: { cutoff: 0.56, reso: 0.28, decay: 0.62, drive: 0.22, echo: 0.5, space: 0.68 } },
];

export const EUCLID_DUB_PATCHES: readonly EuclidPatchDef[] = [
  { id: "dub_stab", name: "Basic Channel Dub", short: "DUB", defaults: { cutoff: 0.44, reso: 0.54, decay: 0.54, drive: 0.42, echo: 0.84, space: 0.62 } },
  { id: "organ_stab", name: "House Organ Stab", short: "ORGAN", defaults: { cutoff: 0.76, reso: 0.22, decay: 0.38, drive: 0.36, echo: 0.52, space: 0.46 } },
  { id: "lush_pad", name: "Lush Stereo Pad", short: "PAD", defaults: { cutoff: 0.52, reso: 0.26, decay: 0.88, drive: 0.24, echo: 0.64, space: 0.84 } },
  { id: "fm_glass", name: "FM Glass Chord", short: "GLASS", defaults: { cutoff: 0.74, reso: 0.28, decay: 0.62, drive: 0.52, echo: 0.78, space: 0.72 } },
  { id: "rave_brass", name: "Rave Brass Stab", short: "BRASS", defaults: { cutoff: 0.66, reso: 0.42, decay: 0.44, drive: 0.62, echo: 0.58, space: 0.52 } },
  { id: "lofi_keys", name: "Warm EP Chord", short: "EP", defaults: { cutoff: 0.6, reso: 0.18, decay: 0.68, drive: 0.28, echo: 0.62, space: 0.66 } },
];

export const EUCLID_DRUM_PATCHES: readonly EuclidPatchDef[] = [
  { id: "kick_9x9", name: "Club 9O9 Kick", short: "9O9 BD", drumVoiceIdx: 0, defaults: { decay: 0.5, drive: 0.52, tune: 0, echo: 0 } },
  { id: "kick_sub", name: "Sub 8O8 Boom", short: "8O8 BD", drumVoiceIdx: 0, defaults: { decay: 0.78, drive: 0.42, tune: -2, echo: 0 } },
  { id: "kick_hard", name: "Warehouse Rumble", short: "HARD BD", drumVoiceIdx: 0, defaults: { decay: 0.64, drive: 0.86, tune: -1, echo: 0.08 } },
  { id: "clap_9x9", name: "9O9 Layered Clap", short: "CLAP", drumVoiceIdx: 6, defaults: { decay: 0.46, drive: 0.32, tune: 0, echo: 0.24 } },
  { id: "snare_tight", name: "Club Snare", short: "SNARE", drumVoiceIdx: 1, defaults: { decay: 0.42, drive: 0.44, tune: 0, echo: 0.18 } },
  { id: "rim_dub", name: "Dub Rimshot", short: "RIM", drumVoiceIdx: 5, defaults: { decay: 0.34, drive: 0.36, tune: 0, echo: 0.42 } },
  { id: "hat_closed", name: "9O9 Crisp Hat", short: "CH", drumVoiceIdx: 7, defaults: { decay: 0.28, drive: 0.22, tune: 0, echo: 0.06 } },
  { id: "hat_open", name: "9O9 Open Hat", short: "OH", drumVoiceIdx: 8, defaults: { decay: 0.62, drive: 0.24, tune: 0, echo: 0.12 } },
  { id: "shaker", name: "16th Shaker", short: "SHKR", drumVoiceIdx: 7, defaults: { decay: 0.32, drive: 0.16, tune: 2, echo: 0.1 } },
  { id: "perc_wood", name: "Wood Perc", short: "WOOD", drumVoiceIdx: 5, defaults: { decay: 0.3, drive: 0.26, tune: 2, echo: 0.36 } },
  { id: "perc_fm", name: "FM Techno Zap", short: "FM PERC", drumVoiceIdx: 5, defaults: { decay: 0.38, drive: 0.64, tune: 0, echo: 0.44 } },
  { id: "perc_tom", name: "Analog Tom", short: "TOM", drumVoiceIdx: 3, defaults: { decay: 0.48, drive: 0.4, tune: -2, echo: 0.3 } },
  { id: "perc_cowbell", name: "8O8 Cowbell", short: "CB", drumVoiceIdx: 9, defaults: { decay: 0.46, drive: 0.34, tune: 0, echo: 0.28 } },
];

export function euclidPatchesForKind(kind: EuclidTrackKind): readonly EuclidPatchDef[] {
  if (kind === "bass") return EUCLID_BASS_PATCHES;
  if (kind === "arp") return EUCLID_ARP_PATCHES;
  if (kind === "dub") return EUCLID_DUB_PATCHES;
  return EUCLID_DRUM_PATCHES;
}

export function defaultDrumPatchForVoice(drumVoiceIdx: number): string {
  if (drumVoiceIdx === 0) return "kick_9x9";
  if (drumVoiceIdx === 1) return "snare_tight";
  if (drumVoiceIdx === 6) return "clap_9x9";
  if (drumVoiceIdx === 7) return "hat_closed";
  if (drumVoiceIdx === 8) return "hat_open";
  if (drumVoiceIdx === 9) return "perc_cowbell";
  if (drumVoiceIdx === 2 || drumVoiceIdx === 3 || drumVoiceIdx === 4) return "perc_tom";
  return "rim_dub";
}

export function euclidPatchMeta(kind: EuclidTrackKind, patchId?: string, drumVoiceIdx = 0): EuclidPatchDef {
  const list = euclidPatchesForKind(kind);
  const target = patchId || (kind === "drum" ? defaultDrumPatchForVoice(drumVoiceIdx) : list[0]!.id);
  return list.find((p) => p.id === target) ?? list[0]!;
}

export function applyEuclidPatch(tr: EuclidTrack, patchId: string): void {
  const meta = euclidPatchMeta(tr.kind, patchId, tr.drumVoiceIdx);
  tr.synth.patch = meta.id;
  if (tr.kind === "drum" && meta.drumVoiceIdx !== undefined) {
    tr.drumVoiceIdx = meta.drumVoiceIdx;
  }
  const d = meta.defaults;
  if (d.cutoff !== undefined) tr.synth.cutoff = d.cutoff;
  if (d.reso !== undefined) tr.synth.reso = d.reso;
  if (d.decay !== undefined) tr.synth.decay = d.decay;
  if (d.drive !== undefined) tr.synth.drive = d.drive;
  if (d.echo !== undefined) tr.synth.echo = d.echo;
  if (d.space !== undefined) tr.synth.space = d.space;
  if (d.tune !== undefined) tr.synth.tune = d.tune;
  if (d.slide !== undefined) tr.synth.slide = d.slide;
}

export function randomizeEuclidTrackSound(tr: EuclidTrack): EuclidPatchDef {
  const list = euclidPatchesForKind(tr.kind);
  const others = list.filter((p) => p.id !== tr.synth.patch);
  const next = (others.length ? others : list)[Math.floor(Math.random() * (others.length || list.length))]!;
  applyEuclidPatch(tr, next.id);
  // Subtle organic parameter variation around the patch sweet spot
  const jitter = (v: number, amt: number, lo = 0.08, hi = 0.94) =>
    Math.round(Math.max(lo, Math.min(hi, v + (Math.random() * 2 - 1) * amt)) * 100) / 100;
  tr.synth.cutoff = jitter(tr.synth.cutoff, 0.14);
  tr.synth.reso = jitter(tr.synth.reso, 0.14, 0.1, 0.85);
  tr.synth.decay = jitter(tr.synth.decay, 0.14, 0.18, 0.92);
  tr.synth.drive = jitter(tr.synth.drive, 0.14, 0.12, 0.9);
  return next;
}

export interface EuclidTrack {
  id: string;
  name: string;
  kind: EuclidTrackKind;
  /** Drum voice index (0..9) for kind === "drum", ignored for melodic tracks. */
  drumVoiceIdx: number;
  /** Base MIDI octave for scale degree 0 (e.g. 2 = C2 for bass, 3/4 for arp/dub). */
  baseOctave: number;
  /** Independent polymetric loop length (1..16). */
  steps: number;
  /** Euclidean pulse count (0..steps). */
  pulses: number;
  /** Euclidean pattern rotation (0..steps-1). */
  rotate: number;
  direction: EuclidDirection;
  /** Manual toggle overrides (0 = inherit Euclidean, 1 = force on, -1 = force off). */
  overrides: number[];
  /** Scale degree offset (0..14) per step for melodic tracks. */
  notes: number[];
  /** Velocity per step (0.15..1.0). */
  vel: number[];
  /** Trigger probability per step (0..1). */
  chance: number[];
  /** Ratchet / sub-step repeat count (1..4). */
  ratchet: number[];
  /** Gate length ratio per step (0.15..1.8; >1.0 slides mono bass). */
  gate: number[];
  /** Per-track timing shift in ms (-24..+24). */
  shiftMs: number;
  /** Per-track gain (0..1.2). */
  level: number;
  mute: boolean;
  solo: boolean;
  synth: EuclidSynthParams;
}

export type EuclidSlotId = "a" | "b" | "c" | "d";
export const EUCLID_SLOTS: readonly EuclidSlotId[] = ["a", "b", "c", "d"];

export interface EuclidSlotSnapshot {
  tracks: EuclidTrack[];
  transpose: number;
  shuffleId: EuclidShuffleId;
}

export interface EuclidState {
  presetId: string;
  key: number; // 0..11 (C..B)
  scale: ScaleId;
  transpose: number; // -12..+12 semitones
  shuffleId: EuclidShuffleId;
  /** Auto-tunes Kick & Tom voices harmonically to the active musical Key. */
  keyLockKick?: boolean;
  /** Active live performance slot (A / B / C / D). */
  activeSlot?: EuclidSlotId;
  /** 4 live performance snapshots (A Main, B Minimal Intro, C Breakdown, D Peak). */
  slots?: Partial<Record<EuclidSlotId, EuclidSlotSnapshot>>;
  tracks: EuclidTrack[];
}

export function cloneEuclidTracks(tracks: readonly EuclidTrack[]): EuclidTrack[] {
  return JSON.parse(JSON.stringify(tracks)) as EuclidTrack[];
}

function makeSlotSnapshot(state: EuclidState, tracks: readonly EuclidTrack[]): EuclidSlotSnapshot {
  return {
    tracks: cloneEuclidTracks(tracks),
    transpose: state.transpose,
    shuffleId: state.shuffleId,
  };
}

/** Ensures slots A/B/C/D exist, auto-seeding musical Intro (B), Breakdown (C), and Peak (D) scenes from A. */
export function ensureEuclidSlots(state: EuclidState): void {
  const active: EuclidSlotId = state.activeSlot ?? "a";
  state.activeSlot = active;
  if (!state.slots) state.slots = {};
  if (!state.slots[active]) {
    state.slots[active] = makeSlotSnapshot(state, state.tracks);
  }
  const baseTracks = state.slots.a?.tracks ?? state.tracks;

  if (!state.slots.a) {
    state.slots.a = makeSlotSnapshot(state, baseTracks);
  }
  if (!state.slots.b) {
    // B: Minimal / Intro mix-in (kick + hats + warm filtered bass)
    const bTracks = cloneEuclidTracks(baseTracks);
    for (const t of bTracks) {
      if (t.id === "clap" || t.id === "arp" || t.id === "dub") t.mute = true;
      if (t.id === "bass") {
        t.mute = false;
        t.synth.cutoff = Math.max(0.24, t.synth.cutoff - 0.14);
      }
    }
    state.slots.b = makeSlotSnapshot(state, bTracks);
  }
  if (!state.slots.c) {
    // C: Breakdown (no kick, wide airy arp & dub chord echo/space)
    const cTracks = cloneEuclidTracks(baseTracks);
    for (const t of cTracks) {
      if (t.id === "kick") t.mute = true;
      if (t.id === "arp" || t.id === "dub") {
        t.mute = false;
        t.synth.space = Math.min(0.92, (t.synth.space ?? 0.5) + 0.18);
        t.synth.echo = Math.min(0.94, (t.synth.echo ?? 0.5) + 0.16);
      }
    }
    state.slots.c = makeSlotSnapshot(state, cTracks);
  }
  if (!state.slots.d) {
    // D: Peak / Drop (all tracks live, open filter, extra drive & denser hats/perc)
    const dTracks = cloneEuclidTracks(baseTracks);
    for (const t of dTracks) {
      t.mute = false;
      if (t.id === "hat" || t.id === "perc") {
        t.pulses = Math.min(t.steps, t.pulses + 2);
        t.overrides.fill(0);
      }
      if (t.kind === "bass" || t.kind === "arp") {
        t.synth.cutoff = Math.min(0.92, t.synth.cutoff + 0.14);
        t.synth.drive = Math.min(0.9, t.synth.drive + 0.12);
      }
    }
    state.slots.d = makeSlotSnapshot(state, dTracks);
  }
}

/** Saves current slot edits and switches Euclid to the target slot (A/B/C/D). */
export function switchEuclidSlot(state: EuclidState, nextSlot: EuclidSlotId): void {
  ensureEuclidSlots(state);
  const cur: EuclidSlotId = state.activeSlot ?? "a";
  state.slots![cur] = makeSlotSnapshot(state, state.tracks);
  const target = state.slots![nextSlot];
  if (target) {
    state.tracks = cloneEuclidTracks(target.tracks);
    state.transpose = target.transpose;
    state.shuffleId = target.shuffleId;
  }
  state.activeSlot = nextSlot;
}

/** Copies the active slot forward (A->B->C->D->A) and switches to the destination slot. */
export function copyEuclidSlotForward(state: EuclidState): EuclidSlotId {
  ensureEuclidSlots(state);
  const cur: EuclidSlotId = state.activeSlot ?? "a";
  const next: EuclidSlotId = cur === "a" ? "b" : cur === "b" ? "c" : cur === "c" ? "d" : "a";
  const snap = makeSlotSnapshot(state, state.tracks);
  state.slots![cur] = snap;
  state.slots![next] = makeSlotSnapshot(state, state.tracks);
  state.tracks = cloneEuclidTracks(snap.tracks);
  state.activeSlot = next;
  return next;
}

export type Cc0KitId = "amsterdam-house" | "berlin-warehouse" | "uk-break" | "synth";

export interface Cc0KitMeta {
  id: Cc0KitId;
  name: string;
}

export const CC0_KITS: readonly Cc0KitMeta[] = [
  { id: "amsterdam-house", name: "Amsterdam House (CC0)" },
  { id: "berlin-warehouse", name: "Berlin Warehouse (CC0)" },
  { id: "uk-break", name: "UK Break & Sub (CC0)" },
  { id: "synth", name: "Pure Synth (Rust DSP)" },
];

export interface MasterBusFeel {
  kitPack: Cc0KitId;
  /** Kick-to-synth sidechain ducking pump (0..1). */
  pump: number;
  /** Master club bus glue compression + analog warmth (0..1). */
  glue: number;
}

export function defaultMasterBusFeel(): MasterBusFeel {
  return {
    kitPack: "berlin-warehouse",
    pump: 0.48,
    glue: 0.45,
  };
}

export interface MasterDeckChannel {
  level: number; // 0..1.25
  lowCut: boolean;
  rmxSend: boolean;
  mute: boolean;
  solo: boolean;
}

export interface MasterMixerState {
  tr: MasterDeckChannel;
  traktor: MasterDeckChannel;
  euclid: MasterDeckChannel;
  djs: MasterDeckChannel;
}

export function defaultMasterMixer(): MasterMixerState {
  return {
    tr: { level: 1.0, lowCut: false, rmxSend: true, mute: false, solo: false },
    traktor: { level: 1.0, lowCut: false, rmxSend: true, mute: false, solo: false },
    euclid: { level: 0.92, lowCut: false, rmxSend: true, mute: false, solo: false },
    djs: { level: 1.0, lowCut: false, rmxSend: true, mute: false, solo: false },
  };
}

/**
 * Bjorklund's Euclidean rhythm algorithm.
 * Returns a boolean array of length `steps` with `pulses` hits distributed as
 * evenly as possible, rotated right by `rotate` steps.
 */
export function bjorklund(steps: number, pulses: number, rotate = 0): boolean[] {
  const n = Math.max(1, Math.min(EUCLID_MAX_STEPS, Math.round(steps)));
  const k = Math.max(0, Math.min(n, Math.round(pulses)));
  const out = new Array<boolean>(n).fill(false);
  if (k === 0) return out;
  if (k === n) return out.fill(true);

  let pattern: number[][] = [];
  let remainder: number[][] = [];
  for (let i = 0; i < k; i++) pattern.push([1]);
  for (let i = 0; i < n - k; i++) remainder.push([0]);

  while (remainder.length > 1) {
    const count = Math.min(pattern.length, remainder.length);
    const nextPattern: number[][] = [];
    for (let i = 0; i < count; i++) {
      nextPattern.push([...pattern[i]!, ...remainder[i]!]);
    }
    const leftover =
      pattern.length > count ? pattern.slice(count) : remainder.slice(count);
    pattern = nextPattern;
    remainder = leftover;
  }
  const flat: number[] = [];
  for (const g of pattern) flat.push(...g);
  for (const g of remainder) flat.push(...g);

  const rot = ((Math.round(rotate) % n) + n) % n;
  for (let i = 0; i < n; i++) {
    out[(i + rot) % n] = flat[i] === 1;
  }
  return out;
}

/** Computes effective active steps (length `track.steps`) combining Euclidean pulses and non-destructive overrides. */
export function effectiveTrackHits(track: EuclidTrack): boolean[] {
  const base = bjorklund(track.steps, track.pulses, track.rotate);
  return base.map((hit, i) => {
    const ov = track.overrides[i] ?? 0;
    if (ov > 0) return true;
    if (ov < 0) return false;
    return hit;
  });
}

export function getScale(id: ScaleId): ScaleDef {
  return SCALES.find((s) => s.id === id) ?? SCALES[0]!;
}

/** Converts a scale degree (0..14) + key + scale + baseOctave + transpose into a MIDI note (24..108). */
export function scaleDegreeToMidi(
  degree: number,
  key: number,
  scaleId: ScaleId,
  baseOctave: number,
  transpose = 0,
): number {
  const iv = getScale(scaleId).intervals;
  const len = iv.length;
  const d = Math.max(0, Math.round(degree));
  const oct = Math.floor(d / len);
  const idx = d % len;
  const rootMidi = (baseOctave + 1) * 12 + (((key % 12) + 12) % 12);
  const midi = rootMidi + oct * 12 + (iv[idx] ?? 0) + transpose;
  return Math.max(24, Math.min(108, midi));
}

/** Returns a 4-note 7th chord voiced cleanly inside the current scale for Dub / House Chord tracks. */
export function scaleChordMidiNotes(
  degree: number,
  key: number,
  scaleId: ScaleId,
  baseOctave: number,
  transpose = 0,
): [number, number, number, number] {
  const n0 = scaleDegreeToMidi(degree, key, scaleId, baseOctave, transpose);
  const n1 = scaleDegreeToMidi(degree + 2, key, scaleId, baseOctave, transpose);
  const n2 = scaleDegreeToMidi(degree + 4, key, scaleId, baseOctave, transpose);
  const n3 = scaleDegreeToMidi(degree + 6, key, scaleId, baseOctave, transpose);
  return [n0, n1, n2, n3];
}

export function midiToName(midi: number): string {
  const m = Math.max(0, Math.min(127, Math.round(midi)));
  const name = KEY_NAMES[m % 12] ?? "C";
  const oct = Math.floor(m / 12) - 1;
  return `${name}${oct}`;
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function makeArray<T>(val: T, len = EUCLID_MAX_STEPS): T[] {
  return Array.from({ length: len }, () => val);
}

function fillArr(src: readonly number[] | undefined, fallback: number): number[] {
  const out = makeArray(fallback);
  if (!src) return out;
  for (let i = 0; i < Math.min(src.length, EUCLID_MAX_STEPS); i++) {
    out[i] = src[i]!;
  }
  return out;
}

function mkTrack(init: {
  id: string;
  name: string;
  kind: EuclidTrackKind;
  drumVoiceIdx?: number;
  baseOctave?: number;
  steps: number;
  pulses: number;
  rotate?: number;
  direction?: EuclidDirection;
  notes?: number[];
  vel?: number[];
  chance?: number[];
  ratchet?: number[];
  gate?: number[];
  shiftMs?: number;
  level?: number;
  mute?: boolean;
  synth?: Partial<EuclidSynthParams>;
}): EuclidTrack {
  return {
    id: init.id,
    name: init.name,
    kind: init.kind,
    drumVoiceIdx: init.drumVoiceIdx ?? 0,
    baseOctave: init.baseOctave ?? (init.kind === "bass" ? 2 : 3),
    steps: Math.max(1, Math.min(EUCLID_MAX_STEPS, init.steps)),
    pulses: Math.max(0, Math.min(init.steps, init.pulses)),
    rotate: init.rotate ?? 0,
    direction: init.direction ?? "fwd",
    overrides: makeArray(0),
    notes: fillArr(init.notes, 0),
    vel: fillArr(init.vel, 0.86),
    chance: fillArr(init.chance, 1.0),
    ratchet: fillArr(init.ratchet, 1),
    gate: fillArr(init.gate, init.kind === "bass" ? 0.72 : init.kind === "dub" ? 0.48 : 0.45),
    shiftMs: init.shiftMs ?? 0,
    level: init.level ?? 0.88,
    mute: init.mute ?? false,
    solo: false,
    synth: {
      patch:
        init.synth?.patch ??
        (init.kind === "drum"
          ? defaultDrumPatchForVoice(init.drumVoiceIdx ?? 0)
          : euclidPatchesForKind(init.kind)[0]!.id),
      cutoff: init.synth?.cutoff ?? 0.56,
      reso: init.synth?.reso ?? 0.48,
      decay: init.synth?.decay ?? 0.45,
      drive: init.synth?.drive ?? 0.52,
      echo: init.synth?.echo ?? (init.kind === "bass" ? 0.14 : init.kind === "drum" ? (init.drumVoiceIdx === 5 || init.drumVoiceIdx === 6 ? 0.25 : 0) : 0.58),
      space: init.synth?.space ?? (init.kind === "bass" ? 0.18 : init.kind === "drum" ? 0.08 : 0.56),
      tune: init.synth?.tune ?? 0,
      slide: init.synth?.slide ?? (init.kind === "bass"),
    },
  };
}

export interface EuclidPreset {
  id: string;
  name: string;
  bpm: number;
  blurb: string;
  create: () => EuclidState;
}

export const EUCLID_PRESETS: readonly EuclidPreset[] = [
  {
    id: "berlin-hypnotic",
    name: "Berlin Hypnotic Arp",
    bpm: 134,
    blurb: "F Phrygian polymetric club groove: 12-step acid bass, 9-step hypnotic arp, 11-step dub stab & 13-step perc",
    create: () => ({
      presetId: "berlin-hypnotic",
      key: 5, // F
      scale: "phrygian",
      transpose: 0,
      shuffleId: "push_9x9",
      keyLockKick: true,
      tracks: [
        mkTrack({ id: "kick", name: "Kick", kind: "drum", drumVoiceIdx: 0, steps: 16, pulses: 4, rotate: 0, level: 0.95 }),
        mkTrack({ id: "clap", name: "Clap", kind: "drum", drumVoiceIdx: 6, steps: 16, pulses: 2, rotate: 4, level: 0.78 }),
        mkTrack({
          id: "hat",
          name: "Closed hat",
          kind: "drum",
          drumVoiceIdx: 7,
          steps: 16,
          pulses: 11,
          rotate: 2,
          vel: [0.55, 0.9, 0.7, 0.95, 0.55, 0.9, 0.68, 0.92, 0.55, 0.9, 0.72, 0.96, 0.55, 0.88, 0.7, 0.92],
          level: 0.68,
        }),
        mkTrack({
          id: "perc",
          name: "Rim / Perc",
          kind: "drum",
          drumVoiceIdx: 5,
          steps: 13,
          pulses: 5,
          rotate: 1,
          chance: [1, 0.85, 1, 0.9, 1, 0.75, 1, 1, 0.8, 1, 0.9, 1, 0.85],
          level: 0.66,
        }),
        mkTrack({
          id: "bass",
          name: "Acid Bass",
          kind: "bass",
          baseOctave: 2,
          steps: 12,
          pulses: 7,
          rotate: 1,
          notes: [0, 0, 2, 1, 4, 2, 0, 3, 2, 5, 1, 3],
          vel: [0.9, 0.78, 0.95, 0.8, 1.0, 0.92, 0.75, 0.88, 0.84, 0.94, 0.8, 0.72],
          gate: [0.6, 0.55, 1.15, 0.65, 1.25, 0.7, 0.55, 0.8, 0.6, 1.1, 0.65, 0.55],
          level: 0.9,
          synth: { patch: "acid", cutoff: 0.58, reso: 0.62, decay: 0.42, drive: 0.68, echo: 0.16, space: 0.16, slide: true },
        }),
        mkTrack({
          id: "arp",
          name: "Hypnotic Arp",
          kind: "arp",
          baseOctave: 3,
          steps: 9,
          pulses: 5,
          rotate: 0,
          direction: "fwd",
          notes: [7, 4, 4, 2, 1, 4, 6, 3, 5],
          vel: [0.92, 0.7, 0.86, 0.78, 0.95, 0.75, 0.88, 0.72, 0.84],
          chance: [1, 0.9, 1, 0.85, 1, 0.9, 1, 0.8, 0.95],
          ratchet: [1, 1, 1, 1, 2, 1, 1, 1, 1],
          level: 0.74,
          synth: { patch: "fm_bell", cutoff: 0.74, reso: 0.34, decay: 0.52, drive: 0.52, echo: 0.68, space: 0.58, slide: false },
        }),
        mkTrack({
          id: "dub",
          name: "Dub Chord",
          kind: "dub",
          baseOctave: 3,
          steps: 11,
          pulses: 2,
          rotate: 3,
          notes: [0, 0, 0, 0, 0, 3, 0, 0, 4, 0, 0],
          vel: [0.85, 0.8, 0.8, 0.92, 0.8, 0.82, 0.8, 0.8, 0.88, 0.8, 0.8],
          chance: [1, 1, 1, 0.92, 1, 0.85, 1, 1, 0.8, 1, 1],
          level: 0.68,
          synth: { patch: "dub_stab", cutoff: 0.46, reso: 0.52, decay: 0.58, drive: 0.42, echo: 0.84, space: 0.64, slide: false },
        }),
      ],
    }),
  },
  {
    id: "amsterdam-house",
    name: "Amsterdam Evening House",
    bpm: 124,
    blurb: "D Dorian warm club house: MPC-3000 groove, deep woody sub bass, min7 electric piano stabs & Juno keys",
    create: () => ({
      presetId: "amsterdam-house",
      key: 2, // D
      scale: "dorian",
      transpose: 0,
      shuffleId: "mpc3000",
      keyLockKick: true,
      tracks: [
        mkTrack({ id: "kick", name: "Kick", kind: "drum", drumVoiceIdx: 0, steps: 16, pulses: 4, rotate: 0, level: 0.96, synth: { patch: "kick_9x9", decay: 0.48, drive: 0.45 } }),
        mkTrack({ id: "clap", name: "Clap", kind: "drum", drumVoiceIdx: 6, steps: 16, pulses: 2, rotate: 4, level: 0.82, synth: { patch: "clap_9x9", echo: 0.22 } }),
        mkTrack({
          id: "hat",
          name: "Open Hat",
          kind: "drum",
          drumVoiceIdx: 8,
          steps: 16,
          pulses: 4,
          rotate: 2,
          vel: [0.7, 0.7, 0.92, 0.7, 0.7, 0.7, 0.95, 0.7, 0.7, 0.7, 0.9, 0.7, 0.7, 0.7, 0.96, 0.7],
          level: 0.72,
          synth: { patch: "hat_open", decay: 0.56 },
        }),
        mkTrack({
          id: "perc",
          name: "16th Shaker",
          kind: "drum",
          drumVoiceIdx: 5,
          steps: 16,
          pulses: 7,
          rotate: 1,
          vel: [0.55, 0.85, 0.6, 0.8, 0.55, 0.88, 0.62, 0.82, 0.55, 0.86, 0.6, 0.84, 0.55, 0.82, 0.65, 0.9],
          level: 0.68,
          synth: { patch: "shaker", echo: 0.22 },
        }),
        mkTrack({
          id: "bass",
          name: "Acid Bass",
          kind: "bass",
          baseOctave: 2,
          steps: 16,
          pulses: 7,
          rotate: 2,
          notes: [0, 0, 0, 2, 0, 4, 3, 0, 0, 2, 0, 5, 4, 2, 0, 3],
          vel: [0.9, 0.78, 0.96, 0.84, 0.8, 0.92, 0.85, 0.76, 0.94, 0.82, 0.88, 0.96, 0.84, 0.8, 0.92, 0.78],
          gate: [0.75, 0.6, 0.95, 0.7, 0.65, 0.9, 0.8, 0.6, 0.78, 0.65, 0.95, 0.75, 0.7, 0.85, 0.75, 0.65],
          level: 0.94,
          synth: { patch: "deep_house", cutoff: 0.46, reso: 0.26, decay: 0.58, drive: 0.44, echo: 0.14, space: 0.24, slide: true },
        }),
        mkTrack({
          id: "arp",
          name: "Hypnotic Arp",
          kind: "arp",
          baseOctave: 3,
          steps: 12,
          pulses: 4,
          rotate: 2,
          notes: [4, 2, 6, 4, 7, 5, 4, 2, 6, 4, 2, 0],
          chance: [0.85, 0.7, 0.9, 0.8, 0.95, 0.75, 0.85, 0.7, 0.9, 0.8, 0.85, 0.75],
          level: 0.64,
          synth: { patch: "analog_keys", cutoff: 0.58, reso: 0.28, decay: 0.62, drive: 0.22, echo: 0.56, space: 0.72, slide: false },
        }),
        mkTrack({
          id: "dub",
          name: "Dub Chord",
          kind: "dub",
          baseOctave: 3,
          steps: 16,
          pulses: 3,
          rotate: 2,
          notes: [0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 2, 0, 0, 4, 0],
          vel: [0.85, 0.8, 0.92, 0.8, 0.8, 0.8, 0.88, 0.8, 0.8, 0.8, 0.8, 0.86, 0.8, 0.8, 0.9, 0.8],
          level: 0.82,
          synth: { patch: "lofi_keys", cutoff: 0.62, reso: 0.22, decay: 0.74, drive: 0.3, echo: 0.68, space: 0.74, slide: false },
        }),
      ],
    }),
  },
  {
    id: "acid-warehouse",
    name: "Acid Warehouse 3O3",
    bpm: 138,
    blurb: "G Minor peak-time squelch: 16-step resonant acid bass with slides, 7-step hat roll & punchy clap",
    create: () => ({
      presetId: "acid-warehouse",
      key: 7, // G
      scale: "minor",
      transpose: 0,
      shuffleId: "push_9x9",
      tracks: [
        mkTrack({ id: "kick", name: "Kick", kind: "drum", drumVoiceIdx: 0, steps: 16, pulses: 4, rotate: 0, level: 0.98 }),
        mkTrack({ id: "clap", name: "Clap", kind: "drum", drumVoiceIdx: 6, steps: 16, pulses: 2, rotate: 4, level: 0.8 }),
        mkTrack({ id: "hat", name: "Closed hat", kind: "drum", drumVoiceIdx: 7, steps: 7, pulses: 5, rotate: 1, level: 0.72 }),
        mkTrack({
          id: "perc",
          name: "Rim / Perc",
          kind: "drum",
          drumVoiceIdx: 8,
          steps: 16,
          pulses: 4,
          rotate: 2,
          level: 0.68,
        }),
        mkTrack({
          id: "bass",
          name: "Acid Bass",
          kind: "bass",
          baseOctave: 2,
          steps: 16,
          pulses: 11,
          rotate: 0,
          notes: [0, 0, 7, 0, 3, 2, 0, 5, 0, 0, 6, 4, 7, 3, 2, 0],
          vel: [1, 0.72, 0.96, 0.75, 0.92, 0.8, 0.7, 1.0, 0.85, 0.7, 0.95, 0.82, 1.0, 0.78, 0.88, 0.74],
          gate: [0.65, 0.5, 1.25, 0.55, 1.15, 0.6, 0.5, 1.2, 0.6, 0.5, 1.15, 0.65, 1.3, 0.55, 0.7, 0.5],
          level: 0.95,
          synth: { patch: "acid", cutoff: 0.66, reso: 0.78, decay: 0.36, drive: 0.82, echo: 0.22, space: 0.14, slide: true },
        }),
        mkTrack({
          id: "arp",
          name: "Hypnotic Arp",
          kind: "arp",
          baseOctave: 4,
          steps: 12,
          pulses: 5,
          rotate: 2,
          direction: "pingpong",
          notes: [0, 2, 4, 6, 7, 4, 2, 0, 5, 4, 2, 1],
          ratchet: [1, 1, 2, 1, 1, 1, 1, 1, 2, 1, 1, 1],
          level: 0.62,
          synth: { patch: "acid_lead", cutoff: 0.68, reso: 0.64, decay: 0.34, drive: 0.58, echo: 0.62, space: 0.34, slide: false },
        }),
        mkTrack({
          id: "dub",
          name: "Dub Chord",
          kind: "dub",
          baseOctave: 3,
          steps: 16,
          pulses: 2,
          rotate: 6,
          notes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0],
          level: 0.58,
          synth: { patch: "rave_brass", cutoff: 0.6, reso: 0.44, decay: 0.46, drive: 0.55, echo: 0.72, space: 0.5, slide: false },
        }),
      ],
    }),
  },
  {
    id: "basic-dub",
    name: "Basic Channel Dub",
    bpm: 126,
    blurb: "C Minor deep Berlin dub: MPC-60 pocket, 11-step tape-echo chord stabs, sub pulse & hypnotic rim",
    create: () => ({
      presetId: "basic-dub",
      key: 0, // C
      scale: "minor",
      transpose: 0,
      shuffleId: "mpc60",
      tracks: [
        mkTrack({ id: "kick", name: "Kick", kind: "drum", drumVoiceIdx: 0, steps: 16, pulses: 4, rotate: 0, level: 0.94 }),
        mkTrack({ id: "clap", name: "Clap", kind: "drum", drumVoiceIdx: 6, steps: 16, pulses: 1, rotate: 12, level: 0.58 }),
        mkTrack({
          id: "hat",
          name: "Closed hat",
          kind: "drum",
          drumVoiceIdx: 7,
          steps: 16,
          pulses: 9,
          rotate: 2,
          chance: [0.8, 1, 0.9, 1, 0.85, 1, 0.75, 1, 0.9, 1, 0.8, 1, 0.85, 1, 0.9, 0.75],
          level: 0.6,
        }),
        mkTrack({
          id: "perc",
          name: "Rim / Perc",
          kind: "drum",
          drumVoiceIdx: 5,
          steps: 13,
          pulses: 4,
          rotate: 3,
          level: 0.72,
        }),
        mkTrack({
          id: "bass",
          name: "Acid Bass",
          kind: "bass",
          baseOctave: 2,
          steps: 16,
          pulses: 5,
          rotate: 2,
          notes: [0, 0, 0, 0, 0, 2, 0, 0, 4, 0, 0, 3, 0, 0, 0, 0],
          gate: makeArray(0.92),
          level: 0.88,
          synth: { patch: "sub_rumble", cutoff: 0.34, reso: 0.24, decay: 0.68, drive: 0.46, echo: 0.18, space: 0.24, slide: true },
        }),
        mkTrack({
          id: "arp",
          name: "Hypnotic Arp",
          kind: "arp",
          baseOctave: 3,
          steps: 15,
          pulses: 4,
          rotate: 1,
          notes: [4, 6, 2, 0, 4, 7, 5, 2, 0, 4, 6, 2, 1, 0, 4],
          chance: makeArray(0.75),
          level: 0.58,
          synth: { patch: "analog_keys", cutoff: 0.52, reso: 0.3, decay: 0.58, drive: 0.22, echo: 0.78, space: 0.68, slide: false },
        }),
        mkTrack({
          id: "dub",
          name: "Dub Chord",
          kind: "dub",
          baseOctave: 3,
          steps: 11,
          pulses: 3,
          rotate: 2,
          notes: [0, 0, 0, 0, 0, 0, 3, 0, 0, 4, 0],
          vel: [0.85, 0.75, 0.95, 0.8, 0.8, 0.8, 0.88, 0.8, 0.8, 0.84, 0.8],
          level: 0.84,
          synth: { patch: "dub_stab", cutoff: 0.44, reso: 0.56, decay: 0.62, drive: 0.42, echo: 0.9, space: 0.72, slide: false },
        }),
      ],
    }),
  },
  {
    id: "melodic-afterhours",
    name: "Melodic Afterhours",
    bpm: 128,
    blurb: "A Minor emotional rolling arp (12-step) + warm octave sub bass + Linn groove",
    create: () => ({
      presetId: "melodic-afterhours",
      key: 9, // A
      scale: "minor",
      transpose: 0,
      shuffleId: "linn",
      tracks: [
        mkTrack({ id: "kick", name: "Kick", kind: "drum", drumVoiceIdx: 0, steps: 16, pulses: 4, rotate: 0, level: 0.92 }),
        mkTrack({ id: "clap", name: "Clap", kind: "drum", drumVoiceIdx: 6, steps: 16, pulses: 2, rotate: 4, level: 0.74 }),
        mkTrack({ id: "hat", name: "Closed hat", kind: "drum", drumVoiceIdx: 7, steps: 16, pulses: 8, rotate: 2, level: 0.64 }),
        mkTrack({ id: "perc", name: "Rim / Perc", kind: "drum", drumVoiceIdx: 8, steps: 15, pulses: 4, rotate: 2, level: 0.64 }),
        mkTrack({
          id: "bass",
          name: "Acid Bass",
          kind: "bass",
          baseOctave: 2,
          steps: 16,
          pulses: 10,
          rotate: 0,
          notes: [0, 0, 7, 0, 0, 5, 0, 4, 2, 2, 7, 2, 3, 3, 5, 4],
          level: 0.86,
          synth: { patch: "reese", cutoff: 0.48, reso: 0.32, decay: 0.62, drive: 0.5, echo: 0.16, space: 0.38, slide: true },
        }),
        mkTrack({
          id: "arp",
          name: "Hypnotic Arp",
          kind: "arp",
          baseOctave: 3,
          steps: 12,
          pulses: 9,
          rotate: 0,
          notes: [0, 2, 4, 7, 4, 2, 5, 4, 2, 6, 4, 2],
          vel: [0.95, 0.72, 0.85, 0.96, 0.75, 0.82, 0.92, 0.74, 0.85, 0.94, 0.76, 0.8],
          level: 0.82,
          synth: { patch: "supersaw", cutoff: 0.68, reso: 0.36, decay: 0.52, drive: 0.36, echo: 0.7, space: 0.66, slide: false },
        }),
        mkTrack({
          id: "dub",
          name: "Dub Chord",
          kind: "dub",
          baseOctave: 3,
          steps: 16,
          pulses: 2,
          rotate: 0,
          notes: [0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0],
          level: 0.7,
          synth: { patch: "lush_pad", cutoff: 0.52, reso: 0.28, decay: 0.86, drive: 0.24, echo: 0.68, space: 0.84, slide: false },
        }),
      ],
    }),
  },
  {
    id: "polymetric-break",
    name: "Polymetric Break",
    bpm: 132,
    blurb: "D Dorian broken UK beat: 5-step rolling sub, 7-step stabs, ratcheted hats & SP-12 grit",
    create: () => ({
      presetId: "polymetric-break",
      key: 2, // D
      scale: "dorian",
      transpose: 0,
      shuffleId: "sp12",
      tracks: [
        mkTrack({ id: "kick", name: "Kick", kind: "drum", drumVoiceIdx: 0, steps: 16, pulses: 5, rotate: 0, level: 0.96 }),
        mkTrack({ id: "clap", name: "Clap", kind: "drum", drumVoiceIdx: 1, steps: 16, pulses: 3, rotate: 4, level: 0.82 }),
        mkTrack({
          id: "hat",
          name: "Closed hat",
          kind: "drum",
          drumVoiceIdx: 7,
          steps: 16,
          pulses: 12,
          rotate: 0,
          ratchet: [1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 3],
          level: 0.68,
        }),
        mkTrack({ id: "perc", name: "Rim / Perc", kind: "drum", drumVoiceIdx: 5, steps: 11, pulses: 4, rotate: 2, level: 0.7 }),
        mkTrack({
          id: "bass",
          name: "Acid Bass",
          kind: "bass",
          baseOctave: 2,
          steps: 5,
          pulses: 3,
          rotate: 0,
          notes: [0, 2, 4, 0, 6],
          gate: [0.85, 0.7, 1.15, 0.7, 0.65],
          level: 0.92,
          synth: { patch: "fm_bass", cutoff: 0.56, reso: 0.34, decay: 0.46, drive: 0.72, echo: 0.16, space: 0.2, slide: false },
        }),
        mkTrack({
          id: "arp",
          name: "Hypnotic Arp",
          kind: "arp",
          baseOctave: 3,
          steps: 7,
          pulses: 4,
          rotate: 1,
          notes: [4, 2, 6, 7, 4, 2, 0],
          level: 0.72,
          synth: { patch: "marimba", cutoff: 0.72, reso: 0.22, decay: 0.38, drive: 0.28, echo: 0.6, space: 0.48, slide: false },
        }),
        mkTrack({
          id: "dub",
          name: "Dub Chord",
          kind: "dub",
          baseOctave: 3,
          steps: 7,
          pulses: 2,
          rotate: 2,
          notes: [0, 0, 2, 0, 0, 4, 0],
          level: 0.72,
          synth: { patch: "organ_stab", cutoff: 0.74, reso: 0.24, decay: 0.42, drive: 0.36, echo: 0.62, space: 0.5, slide: false },
        }),
      ],
    }),
  },
];

export function defaultEuclidState(): EuclidState {
  return EUCLID_PRESETS[0]!.create();
}

/** Mutates melodic note degrees across all melodic tracks (in key, musically weighted toward root/3rd/5th). */
export function mutateEuclidMelody(state: EuclidState): void {
  const weightedDegrees = [0, 0, 0, 1, 2, 2, 3, 4, 4, 5, 6, 7];
  const pick = () => weightedDegrees[Math.floor(Math.random() * weightedDegrees.length)] ?? 0;
  for (const tr of state.tracks) {
    if (tr.kind === "drum") continue;
    if (tr.kind === "bass") {
      // Keep bass anchored on root/octave with occasional color notes
      for (let i = 0; i < EUCLID_MAX_STEPS; i++) {
        tr.notes[i] = Math.random() < 0.45 ? 0 : pick();
      }
      tr.rotate = Math.floor(Math.random() * Math.max(1, tr.steps));
    } else if (tr.kind === "arp") {
      for (let i = 0; i < EUCLID_MAX_STEPS; i++) {
        tr.notes[i] = pick() + (Math.random() < 0.25 ? 2 : 0);
      }
      tr.pulses = Math.max(3, Math.min(tr.steps - 1, Math.round(tr.steps * (0.45 + Math.random() * 0.35))));
    } else if (tr.kind === "dub") {
      for (let i = 0; i < EUCLID_MAX_STEPS; i++) {
        tr.notes[i] = Math.random() < 0.65 ? 0 : [2, 3, 4, 5][Math.floor(Math.random() * 4)] ?? 0;
      }
      tr.rotate = Math.floor(Math.random() * Math.max(1, tr.steps));
    }
  }
}

/** Randomizes one specific parameter lane on a single track. */
export function randomizeTrackLane(track: EuclidTrack, lane: EuclidLaneMode): void {
  const weighted = [0, 0, 1, 2, 2, 3, 4, 4, 5, 6, 7];
  for (let i = 0; i < EUCLID_MAX_STEPS; i++) {
    if (lane === "note") {
      track.notes[i] = weighted[Math.floor(Math.random() * weighted.length)] ?? 0;
    } else if (lane === "vel") {
      track.vel[i] = Math.round((0.45 + Math.random() * 0.55) * 100) / 100;
    } else if (lane === "chance") {
      track.chance[i] = Math.random() < 0.5 ? 1 : Math.round((0.45 + Math.random() * 0.5) * 20) / 20;
    } else if (lane === "ratchet") {
      track.ratchet[i] = Math.random() < 0.78 ? 1 : Math.random() < 0.75 ? 2 : 3;
    } else if (lane === "gate") {
      track.gate[i] = Math.round((0.35 + Math.random() * 0.95) * 100) / 100;
    }
  }
}

// ---- Standard MIDI File (Type 1 .mid) Exporter ----
// Exports 4 full bars (64 16th steps) so polymetric lengths (9, 11, 12, 13) bake
// into a DAW-ready clip with velocity, gate, ratchets, and hardware shuffle.

const DRUM_GM_NOTES = [36, 38, 41, 45, 48, 37, 39, 42, 46, 56] as const;

function writeVarLen(out: number[], value: number): void {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) bytes.push((v & 0x7f) | 0x80);
  for (let i = bytes.length - 1; i >= 0; i--) out.push(bytes[i]!);
}

function u16be(v: number): number[] {
  return [(v >> 8) & 0xff, v & 0xff];
}

function u32be(v: number): number[] {
  return [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
}

function asciiBytes(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0x7f);
  return out;
}

function stepIdxForDirection(absStep: number, len: number, dir: EuclidDirection): number {
  const n = Math.max(1, len);
  if (dir === "fwd") return absStep % n;
  if (dir === "rev") return n - 1 - (absStep % n);
  if (dir === "pingpong") {
    if (n <= 1) return 0;
    const span = 2 * (n - 1);
    const p = absStep % span;
    return p < n ? p : span - p;
  }
  // Deterministic pseudo-random for MIDI export reproducibility
  return ((absStep * 1103515245 + 12345) >>> 16) % n;
}

export function exportEuclidMidi(state: EuclidState, bpm: number, bars = 4): Uint8Array {
  const ppq = 480;
  const stepTicks = ppq / 4; // 120 ticks per 16th note
  const totalSteps = bars * 16;
  const shuffle = EUCLID_SHUFFLES.find((s) => s.id === state.shuffleId) ?? EUCLID_SHUFFLES[0]!;
  const anySolo = state.tracks.some((t) => t.solo);
  const trackChunks: number[][] = [];

  // Track 0: tempo + time signature meta track
  const tempoUs = Math.round(60_000_000 / Math.max(20, Math.min(400, bpm)));
  const metaBody: number[] = [];
  writeVarLen(metaBody, 0);
  metaBody.push(0xff, 0x58, 0x04, 4, 2, 24, 8); // 4/4
  writeVarLen(metaBody, 0);
  metaBody.push(0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff);
  writeVarLen(metaBody, 0);
  metaBody.push(0xff, 0x2f, 0x00);
  trackChunks.push([...asciiBytes("MTrk"), ...u32be(metaBody.length), ...metaBody]);

  // One MIDI track per active Euclid track
  state.tracks.forEach((tr, tIdx) => {
    if (tr.mute || (anySolo && !tr.solo)) return;
    const hits = effectiveTrackHits(tr);
    const ch = tr.kind === "drum" ? 9 : Math.min(15, tIdx); // MIDI ch 10 (index 9) for drums
    const events: Array<{ tick: number; status: number; d1: number; d2: number }> = [];

    for (let abs = 0; abs < totalSteps; abs++) {
      const idx = stepIdxForDirection(abs, tr.steps, tr.direction);
      if (!hits[idx]) continue;
      const prob = tr.chance[idx] ?? 1;
      if (prob < 1) {
        const h = (((abs * 2654435761) ^ (tIdx * 40503)) >>> 0) / 0xffffffff;
        if (h > prob) continue;
      }
      const swingOff = (abs % 2 === 1 ? shuffle.swing * 0.5 : 0) + (shuffle.micro[abs % 16] ?? 0);
      const shiftTicks = Math.round((tr.shiftMs / 1000) * (bpm / 60) * ppq);
      const baseTick = Math.max(0, Math.round(abs * stepTicks + swingOff * stepTicks + shiftTicks));
      const reps = Math.max(1, Math.min(4, Math.round(tr.ratchet[idx] ?? 1)));
      const vel = Math.max(1, Math.min(127, Math.round((tr.vel[idx] ?? 0.85) * tr.level * 120)));
      const gate = Math.max(0.15, Math.min(1.8, tr.gate[idx] ?? 0.6));
      const subStepTicks = Math.max(15, Math.floor(stepTicks / reps));
      const durTicks = Math.max(12, Math.round(subStepTicks * gate));

      const notes: number[] =
        tr.kind === "drum"
          ? [DRUM_GM_NOTES[tr.drumVoiceIdx] ?? 36]
          : tr.kind === "dub"
            ? [...scaleChordMidiNotes(tr.notes[idx] ?? 0, state.key, state.scale, tr.baseOctave, state.transpose)]
            : [scaleDegreeToMidi(tr.notes[idx] ?? 0, state.key, state.scale, tr.baseOctave, state.transpose)];

      for (let r = 0; r < reps; r++) {
        const tOn = baseTick + r * subStepTicks;
        const tOff = tOn + durTicks;
        const rVel = Math.max(1, Math.round(vel * (1 - r * 0.12)));
        for (const n of notes) {
          events.push({ tick: tOn, status: 0x90 | ch, d1: n & 0x7f, d2: rVel });
          events.push({ tick: tOff, status: 0x80 | ch, d1: n & 0x7f, d2: 0 });
        }
      }
    }

    events.sort((a, b) => a.tick - b.tick || a.status - b.status);
    const body: number[] = [];
    const nameBytes = asciiBytes(`undeck5 ${tr.name}`);
    writeVarLen(body, 0);
    body.push(0xff, 0x03, nameBytes.length, ...nameBytes);
    let lastTick = 0;
    for (const ev of events) {
      writeVarLen(body, Math.max(0, ev.tick - lastTick));
      body.push(ev.status, ev.d1, ev.d2);
      lastTick = ev.tick;
    }
    writeVarLen(body, 0);
    body.push(0xff, 0x2f, 0x00);
    trackChunks.push([...asciiBytes("MTrk"), ...u32be(body.length), ...body]);
  });

  const header = [
    ...asciiBytes("MThd"),
    ...u32be(6),
    ...u16be(1), // format 1
    ...u16be(trackChunks.length),
    ...u16be(ppq),
  ];
  const totalLen = header.length + trackChunks.reduce((a, b) => a + b.length, 0);
  const bytes = new Uint8Array(totalLen);
  let pos = 0;
  bytes.set(header, pos);
  pos += header.length;
  for (const ch of trackChunks) {
    bytes.set(ch, pos);
    pos += ch.length;
  }
  return bytes;
}
