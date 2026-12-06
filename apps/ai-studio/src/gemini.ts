export type Cc0KitId = "amsterdam-house" | "berlin-warehouse" | "uk-break" | "synth";

export interface TrackRecipe {
  id: "kick" | "clap" | "hat" | "perc" | "bass" | "arp" | "dub";
  steps?: number;
  pulses?: number;
  rotate?: number;
  direction?: "fwd" | "rev" | "pingpong" | "rand";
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

export interface MixerDeckRecipe {
  on?: boolean;
  level?: number;
  lowCut?: boolean;
  rmxSend?: boolean;
}

export interface GrooveRecipe {
  title: string;
  summary: string;
  heard?: string;
  modelUsed?: string;
  bpm: number;
  surface: "euclid" | "sequencer" | "traktor" | "booth";
  euclid: {
    presetId?: string;
    key: number;
    scale: "minor" | "phrygian" | "dorian" | "harmonic_minor" | "min_pent" | "major" | "chromatic";
    transpose?: number;
    shuffleId: "straight" | "push_9x9" | "mpc60" | "mpc3000" | "sp12" | "dmx" | "linn" | "berlin_bear";
    keyLockKick?: boolean;
    tracks: TrackRecipe[];
  };
  tr?: {
    presetId?: string;
    kitId?: string;
  };
  mixer: {
    tr?: MixerDeckRecipe;
    traktor?: MixerDeckRecipe;
    euclid?: MixerDeckRecipe;
    djs?: MixerDeckRecipe;
    rmxOn?: boolean;
    openDrawer?: boolean;
    kitPack?: Cc0KitId;
    pump?: number;
    glue?: number;
  };
  autoplay: boolean;
}

export const ONE_SHOT_MODELS = [
  "gemini-3.8-flash",
  "gemini-3-flash-preview",
  "gemini-2.5-flash",
] as const;

const SYSTEM_PROMPT = `You are the AI club groove architect for undeck5, a live browser drum machine and polymetric synth studio with bundled CC0 club drum kits, kick-to-synth sidechain pump, and master club bus glue.
The user will speak (audio in Russian, English, or any language, possibly humming or describing a mood/city/club vibe) OR type a short description of a starting beat.
Return ONLY valid JSON matching the schema below (no markdown fences, no commentary outside JSON).

Available undeck5 parameters (use ONLY these exact IDs):
- bpm: number (85..165, match requested BPM or pick genre-authentic tempo, e.g. 122-126 for deep/Amsterdam house, 126-130 for dub/afterhours, 132-138 for Berlin/acid techno)
- surface: "euclid" (default for drums+synths), "booth" (if user asks for FX / RMX), or "sequencer"
- euclid.presetId (optional starting base): "amsterdam-house" | "berlin-hypnotic" | "acid-warehouse" | "basic-dub" | "melodic-afterhours" | "polymetric-break"
- euclid.key: 0=C, 1=C#, 2=D, 3=D#, 4=E, 5=F, 6=F#, 7=G, 8=G#, 9=A, 10=A#, 11=B
- euclid.scale: "minor" | "phrygian" | "dorian" | "harmonic_minor" | "min_pent" | "major" | "chromatic"
- euclid.shuffleId: "straight" | "push_9x9" | "mpc60" | "mpc3000" | "sp12" | "dmx" | "linn" | "berlin_bear"
- euclid.keyLockKick: boolean (set true for deep house / melodic techno so the kick locks harmonically to the key!)
- euclid.tracks: array of up to 7 tracks with id in ["kick","clap","hat","perc","bass","arp","dub"]:
  - Drum patches (kick/clap/hat/perc): "kick_9x9", "kick_sub", "kick_hard", "clap_9x9", "snare_tight", "rim_dub", "hat_closed", "hat_open", "shaker", "perc_wood", "perc_fm", "perc_tom", "perc_cowbell"
  - Bass patches (id="bass"): "deep_house" (warm punchy Amsterdam club sub-bass!), "acid", "sub_rumble", "fm_bass", "reese", "sh_pluck", "house_organ"
  - Arp/Lead patches (id="arp"): "analog_keys", "hypno_pluck", "fm_bell", "supersaw", "acid_lead", "marimba"
  - Chord patches (id="dub", plays rich 4-note 7th chords!): "lofi_keys", "dub_stab", "organ_stab", "lush_pad", "fm_glass", "rave_brass"
  - steps: 1..16 (use polymeters like 12, 9, 11, 13, 7, 15 on bass/arp/dub/perc for hypnotic club movement, or 16 on house kicks/bass!)
  - pulses: 0..steps, rotate: 0..steps-1, direction: "fwd"|"rev"|"pingpong"|"rand"
  - baseOctave: 2 for bass (1 for sub rumble), 3 or 4 for arp, 3 for dub
  - notes: array of scale degrees 0..7 (e.g. [0,0,2,1,4,2,0,3])
  - cutoff, reso, decay, drive, space, echo: 0.05..0.95
  - level: 0.4..1.05, mute: boolean
- mixer:
  - kitPack: "amsterdam-house" (warm punchy house club kit), "berlin-warehouse" (tight warehouse techno/dub kit), "uk-break" (crisp broken beat/garage kit), or "synth" (pure Rust analog DSP)
  - pump: 0..1 (kick-to-bass/chord sidechain pump; use 0.52-0.68 for house/techno club bounce, 0.25-0.4 for breaks)
  - glue: 0..1 (master club bus compressor + tape warmth; 0.42-0.62 sounds rich and finished)
  - Always set euclid.on = true when building a synth+drum groove.
  - If layering TR Drums with Euclid, set tr.on = true, euclid.on = true, AND set euclid.lowCut = true (or mute euclid's kick) so kicks never clash!
  - Set rmxOn = true.

JSON shape:
{
  "title": "Short evocative beat title (2-4 words)",
  "summary": "1 concise sentence describing BPM, key, kit, synths, and vibe",
  "heard": "Short transcript of what the user said (if audio input) or prompt summary",
  "bpm": 124,
  "surface": "euclid",
  "euclid": {
    "presetId": "amsterdam-house",
    "key": 2,
    "scale": "dorian",
    "shuffleId": "mpc3000",
    "keyLockKick": true,
    "tracks": [ ... ]
  },
  "mixer": {
    "tr": { "on": false, "level": 1.0, "lowCut": false, "rmxSend": true },
    "euclid": { "on": true, "level": 0.94, "lowCut": false, "rmxSend": true },
    "kitPack": "amsterdam-house",
    "pump": 0.56,
    "glue": 0.48,
    "rmxOn": true
  },
  "autoplay": true
}`;

export async function generateGrooveWithGemini(opts: {
  apiKey: string;
  prompt?: string;
  audioBase64?: string;
  audioMimeType?: string;
}): Promise<GrooveRecipe> {
  const parts: Array<Record<string, unknown>> = [];
  if (opts.audioBase64 && opts.audioMimeType) {
    parts.push({
      inlineData: {
        mimeType: opts.audioMimeType,
        data: opts.audioBase64,
      },
    });
    parts.push({
      text: opts.prompt
        ? `Listen to the user's voice request and combine with this text note: "${opts.prompt}". Output the undeck5 GrooveRecipe JSON.`
        : "Listen to the user's voice request (may be in Russian or English) and output the undeck5 GrooveRecipe JSON.",
    });
  } else {
    parts.push({
      text: `Create a starting club beat for this request: "${opts.prompt || "Warm Amsterdam evening club house 124 bpm with deep rolling bass"}". Output the undeck5 GrooveRecipe JSON.`,
    });
  }

  let lastErr = "Gemini request failed.";
  for (const model of ONE_SHOT_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(opts.apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.85,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      lastErr = `Gemini (${model}) ${res.status}: ${errText.slice(0, 220) || res.statusText}`;
      // Auto-fallback to next model if model id is unavailable on this key/region
      if (res.status === 404 || res.status === 400) continue;
      throw new Error(lastErr);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!rawText) {
      lastErr = `Gemini (${model}) returned an empty response.`;
      continue;
    }

    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as GrooveRecipe;
    if (!parsed || typeof parsed !== "object" || !parsed.euclid) {
      throw new Error("Gemini response did not match GrooveRecipe JSON.");
    }
    parsed.autoplay = true;
    parsed.modelUsed = model;
    return parsed;
  }

  throw new Error(lastErr);
}

/** Smart offline/demo style matcher when no Gemini API key is configured yet. */
export function localFallbackRecipe(prompt: string): GrooveRecipe {
  const q = (prompt || "").toLowerCase();
  const bpmMatch = q.match(/\b(9\d|1[0-7]\d)\b/);
  const explicitBpm = bpmMatch ? parseInt(bpmMatch[1]!, 10) : undefined;

  if (/amsterdam|амстердам|хаусец|вечер|evening|deep house|дип хаус|тепл|тёпл|клуб/.test(q) && !/берлин|berghain|acid|кислот|техно|techno|break|брейк/.test(q)) {
    return {
      title: "Amsterdam Evening House",
      summary: `${explicitBpm ?? 124} BPM · D Dorian · Amsterdam CC0 Kit + Deep Rolling Bass + Warm min7 EP Chords · 56% Pump`,
      heard: prompt,
      bpm: explicitBpm ?? 124,
      surface: "euclid",
      euclid: {
        presetId: "amsterdam-house",
        key: 2,
        scale: "dorian",
        shuffleId: "mpc3000",
        keyLockKick: true,
        tracks: [
          { id: "kick", patch: "kick_9x9", steps: 16, pulses: 4, rotate: 0, drive: 0.46, level: 0.96 },
          { id: "clap", patch: "clap_9x9", steps: 16, pulses: 2, rotate: 4, echo: 0.22, level: 0.8 },
          { id: "hat", patch: "hat_open", steps: 16, pulses: 4, rotate: 2, decay: 0.46, level: 0.68 },
          { id: "perc", patch: "shaker", steps: 16, pulses: 9, rotate: 1, level: 0.56 },
          {
            id: "bass",
            patch: "deep_house",
            steps: 16,
            pulses: 7,
            rotate: 2,
            baseOctave: 2,
            notes: [0, 0, 0, 2, 0, 0, 4, 3, 0, 0, 2, 0, 5, 4, 2, 0],
            cutoff: 0.46,
            reso: 0.24,
            drive: 0.44,
            slide: true,
            level: 0.96,
          },
          {
            id: "arp",
            patch: "analog_keys",
            steps: 12,
            pulses: 5,
            rotate: 2,
            baseOctave: 3,
            notes: [4, 2, 6, 4, 7, 4, 2, 0, 4, 6, 2, 0],
            space: 0.64,
            echo: 0.48,
            level: 0.66,
          },
          {
            id: "dub",
            patch: "lofi_keys",
            steps: 16,
            pulses: 3,
            rotate: 2,
            baseOctave: 3,
            notes: [0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 3, 0],
            cutoff: 0.56,
            space: 0.72,
            echo: 0.66,
            level: 0.8,
          },
        ],
      },
      mixer: {
        tr: { on: false },
        euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true },
        kitPack: "amsterdam-house",
        pump: 0.56,
        glue: 0.48,
        rmxOn: true,
      },
      autoplay: true,
    };
  }

  if (/break|брейк|uk|garage|днб|broken/.test(q)) {
    return {
      title: "UK Polymetric Break",
      summary: `${explicitBpm ?? 132} BPM · D Dorian · UK Break CC0 Kit + FM Warehouse Bass + Wood Mallet + Organ 7th`,
      heard: prompt,
      bpm: explicitBpm ?? 132,
      surface: "euclid",
      euclid: {
        presetId: "polymetric-break",
        key: 2,
        scale: "dorian",
        shuffleId: "sp12",
        keyLockKick: true,
        tracks: [
          { id: "kick", patch: "kick_sub", steps: 16, pulses: 5, rotate: 0, level: 0.96 },
          { id: "clap", patch: "snare_tight", steps: 16, pulses: 3, rotate: 4, level: 0.84 },
          { id: "hat", patch: "hat_closed", steps: 16, pulses: 12, rotate: 0, level: 0.68 },
          { id: "perc", patch: "perc_wood", steps: 11, pulses: 4, rotate: 2, level: 0.72 },
          { id: "bass", patch: "fm_bass", steps: 5, pulses: 3, rotate: 0, baseOctave: 2, notes: [0, 2, 4, 0, 6], drive: 0.72 },
          { id: "arp", patch: "marimba", steps: 7, pulses: 4, rotate: 1, baseOctave: 3, notes: [4, 2, 6, 7, 4, 2, 0], space: 0.52 },
          { id: "dub", patch: "organ_stab", steps: 7, pulses: 2, rotate: 2, baseOctave: 3, notes: [0, 0, 2, 0, 0, 4, 0], echo: 0.62 },
        ],
      },
      mixer: {
        tr: { on: false },
        euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true },
        kitPack: "uk-break",
        pump: 0.34,
        glue: 0.44,
        rmxOn: true,
      },
      autoplay: true,
    };
  }

  if (/dub|даб|basic|deep|чилл|спокойн|minimal|минимал/.test(q)) {
    return {
      title: "Berlin Dub Chords",
      summary: `${explicitBpm ?? 126} BPM · C Minor · Berlin CC0 Kit + Sub Rumble + Juno Keys + Basic Channel Dub`,
      heard: prompt,
      bpm: explicitBpm ?? 126,
      surface: "euclid",
      euclid: {
        presetId: "basic-dub",
        key: 0,
        scale: "minor",
        shuffleId: "mpc60",
        keyLockKick: true,
        tracks: [
          { id: "kick", patch: "kick_sub", steps: 16, pulses: 4, rotate: 0, level: 0.94 },
          { id: "clap", patch: "rim_dub", steps: 16, pulses: 2, rotate: 4, echo: 0.45, level: 0.66 },
          { id: "hat", patch: "shaker", steps: 16, pulses: 11, rotate: 2, level: 0.6 },
          { id: "perc", patch: "perc_fm", steps: 13, pulses: 4, rotate: 3, echo: 0.5, level: 0.68 },
          { id: "bass", patch: "sub_rumble", steps: 16, pulses: 5, rotate: 2, baseOctave: 2, notes: [0, 0, 0, 0, 0, 2, 0, 0, 4, 0, 0, 3], cutoff: 0.34 },
          { id: "arp", patch: "analog_keys", steps: 15, pulses: 4, rotate: 1, baseOctave: 3, space: 0.72, echo: 0.78 },
          { id: "dub", patch: "dub_stab", steps: 11, pulses: 3, rotate: 2, baseOctave: 3, echo: 0.92, space: 0.76, level: 0.86 },
        ],
      },
      mixer: {
        tr: { on: false },
        euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true },
        kitPack: "berlin-warehouse",
        pump: 0.52,
        glue: 0.5,
        rmxOn: true,
      },
      autoplay: true,
    };
  }

  if (/house|хаус|organ|орган|disco|диско|groove|грув/.test(q)) {
    return {
      title: "Amsterdam Club House",
      summary: `${explicitBpm ?? 124} BPM · D Dorian · Amsterdam CC0 Kit + Deep Club Bass + Juno Keys + Warm min7 Chords`,
      heard: prompt,
      bpm: explicitBpm ?? 124,
      surface: "euclid",
      euclid: {
        presetId: "amsterdam-house",
        key: 2,
        scale: "dorian",
        shuffleId: "mpc3000",
        keyLockKick: true,
        tracks: [
          { id: "kick", patch: "kick_9x9", steps: 16, pulses: 4, rotate: 0, level: 0.96 },
          { id: "clap", patch: "clap_9x9", steps: 16, pulses: 2, rotate: 4, level: 0.82 },
          { id: "hat", patch: "hat_open", steps: 16, pulses: 4, rotate: 2, level: 0.68 },
          { id: "perc", patch: "shaker", steps: 16, pulses: 9, rotate: 1, level: 0.56 },
          { id: "bass", patch: "deep_house", steps: 16, pulses: 7, rotate: 2, baseOctave: 2, notes: [0, 0, 3, 0, 4, 2, 0, 5, 0, 0, 3, 0, 4, 2, 6, 4] },
          { id: "arp", patch: "analog_keys", steps: 12, pulses: 5, rotate: 2, baseOctave: 3, space: 0.65 },
          { id: "dub", patch: "lofi_keys", steps: 16, pulses: 3, rotate: 2, baseOctave: 3, notes: [0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0], level: 0.8 },
        ],
      },
      mixer: {
        tr: { on: false },
        euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true },
        kitPack: "amsterdam-house",
        pump: 0.56,
        glue: 0.48,
        rmxOn: true,
      },
      autoplay: true,
    };
  }

  if (/melodic|мелодик|afterhours|афтер|pad|пэд|trance|транс|rave|рейв|reese|риз/.test(q)) {
    return {
      title: "Melodic Afterhours",
      summary: `${explicitBpm ?? 128} BPM · A Minor · Berlin CC0 Kit + Detuned Reese + Supersaw Arp + Lush Stereo Pad`,
      heard: prompt,
      bpm: explicitBpm ?? 128,
      surface: "euclid",
      euclid: {
        presetId: "melodic-afterhours",
        key: 9,
        scale: "minor",
        shuffleId: "linn",
        keyLockKick: true,
        tracks: [
          { id: "kick", patch: "kick_9x9", steps: 16, pulses: 4, rotate: 0, level: 0.94 },
          { id: "clap", patch: "clap_9x9", steps: 16, pulses: 2, rotate: 4, level: 0.76 },
          { id: "hat", patch: "hat_closed", steps: 16, pulses: 10, rotate: 2, level: 0.64 },
          { id: "perc", patch: "perc_tom", steps: 15, pulses: 4, rotate: 2, level: 0.62 },
          { id: "bass", patch: "reese", steps: 16, pulses: 9, rotate: 0, baseOctave: 2, space: 0.42 },
          { id: "arp", patch: "supersaw", steps: 12, pulses: 9, rotate: 0, baseOctave: 3, space: 0.7, echo: 0.72 },
          { id: "dub", patch: "lush_pad", steps: 16, pulses: 2, rotate: 0, baseOctave: 3, space: 0.88, decay: 0.88 },
        ],
      },
      mixer: {
        tr: { on: false },
        euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true },
        kitPack: "berlin-warehouse",
        pump: 0.52,
        glue: 0.5,
        rmxOn: true,
      },
      autoplay: true,
    };
  }

  if (/acid|кислот|warehouse|хард|hard|жестк|жёстк/.test(q)) {
    return {
      title: "Acid Warehouse 3O3",
      summary: `${explicitBpm ?? 138} BPM · G Minor · Berlin CC0 Kit + Acid Squelch + Reso Acid Lead + Rave Brass`,
      heard: prompt,
      bpm: explicitBpm ?? 138,
      surface: "euclid",
      euclid: {
        presetId: "acid-warehouse",
        key: 7,
        scale: "minor",
        shuffleId: "push_9x9",
        keyLockKick: true,
        tracks: [
          { id: "kick", patch: "kick_hard", steps: 16, pulses: 4, rotate: 0, drive: 0.85, level: 0.98 },
          { id: "clap", patch: "clap_9x9", steps: 16, pulses: 2, rotate: 4, level: 0.82 },
          { id: "hat", patch: "hat_closed", steps: 7, pulses: 5, rotate: 1, level: 0.72 },
          { id: "perc", patch: "perc_fm", steps: 13, pulses: 5, rotate: 2, level: 0.68 },
          { id: "bass", patch: "acid", steps: 16, pulses: 11, rotate: 0, baseOctave: 2, cutoff: 0.66, reso: 0.8, drive: 0.84, slide: true },
          { id: "arp", patch: "acid_lead", steps: 12, pulses: 5, rotate: 2, direction: "pingpong", baseOctave: 4 },
          { id: "dub", patch: "rave_brass", steps: 16, pulses: 2, rotate: 6, baseOctave: 3 },
        ],
      },
      mixer: {
        tr: { on: false },
        euclid: { on: true, level: 0.95, lowCut: false, rmxSend: true },
        kitPack: "berlin-warehouse",
        pump: 0.58,
        glue: 0.56,
        rmxOn: true,
      },
      autoplay: true,
    };
  }

  // Default: Dark Berghain Hypnotic Techno
  return {
    title: "Dark Berghain Hypnotic",
    summary: `${explicitBpm ?? 136} BPM · F Phrygian · Berlin CC0 Kit + Acid Squelch (12) + FM Bell (9) + Dub Stab (11)`,
    heard: prompt,
    bpm: explicitBpm ?? 136,
    surface: "euclid",
    euclid: {
      presetId: "berlin-hypnotic",
      key: 5,
      scale: "phrygian",
      shuffleId: "push_9x9",
      keyLockKick: true,
      tracks: [
        { id: "kick", patch: "kick_hard", steps: 16, pulses: 4, rotate: 0, drive: 0.72, level: 0.96 },
        { id: "clap", patch: "clap_9x9", steps: 16, pulses: 2, rotate: 4, level: 0.78 },
        { id: "hat", patch: "hat_closed", steps: 16, pulses: 11, rotate: 2, level: 0.68 },
        { id: "perc", patch: "rim_dub", steps: 13, pulses: 5, rotate: 1, level: 0.68 },
        { id: "bass", patch: "acid", steps: 12, pulses: 7, rotate: 1, baseOctave: 2, cutoff: 0.58, reso: 0.66, drive: 0.7, slide: true },
        { id: "arp", patch: "fm_bell", steps: 9, pulses: 5, rotate: 0, baseOctave: 3, space: 0.62, echo: 0.7 },
        { id: "dub", patch: "dub_stab", steps: 11, pulses: 2, rotate: 3, baseOctave: 3, echo: 0.86, space: 0.68 },
      ],
    },
    mixer: {
      tr: { on: false },
      euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true },
      kitPack: "berlin-warehouse",
      pump: 0.52,
      glue: 0.5,
      rmxOn: true,
    },
    autoplay: true,
  };
}
