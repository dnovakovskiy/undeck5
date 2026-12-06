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
  bpm: number;
  surface: "euclid" | "sequencer" | "traktor" | "booth";
  euclid: {
    presetId?: string;
    key: number;
    scale: "minor" | "phrygian" | "dorian" | "harmonic_minor" | "min_pent" | "major" | "chromatic";
    transpose?: number;
    shuffleId: "straight" | "push_9x9" | "mpc60" | "mpc3000" | "sp12" | "dmx" | "linn" | "berlin";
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
  };
  autoplay: boolean;
}

const SYSTEM_PROMPT = `You are the AI club groove architect for undeck5, a live browser drum machine and polymetric synth studio.
The user will speak (audio in Russian, English, or any language, possibly humming or describing a mood/genre) OR type a short description of a starting beat.
Return ONLY valid JSON matching the schema below (no markdown fences, no commentary outside JSON).

Available undeck5 parameters (use ONLY these exact IDs):
- bpm: number (85..165, match requested BPM or pick genre-authentic tempo)
- surface: "euclid" (default for drums+synths), "booth" (if user asks for FX / RMX), or "sequencer"
- euclid.key: 0=C, 1=C#, 2=D, 3=D#, 4=E, 5=F, 6=F#, 7=G, 8=G#, 9=A, 10=A#, 11=B
- euclid.scale: "minor" | "phrygian" | "dorian" | "harmonic_minor" | "min_pent" | "major" | "chromatic"
- euclid.shuffleId: "straight" | "push_9x9" | "mpc60" | "mpc3000" | "sp12" | "dmx" | "linn" | "berlin"
- euclid.tracks: array of up to 7 tracks with id in ["kick","clap","hat","perc","bass","arp","dub"]:
  - Drum patches (kick/clap/hat/perc): "kick_9x9", "kick_sub", "kick_hard", "clap_9x9", "snare_tight", "rim_dub", "hat_closed", "hat_open", "shaker", "perc_wood", "perc_fm", "perc_tom", "perc_cowbell"
  - Bass patches (id="bass"): "acid", "sub_rumble", "fm_bass", "reese", "sh_pluck", "house_organ"
  - Arp/Lead patches (id="arp"): "hypno_pluck", "fm_bell", "supersaw", "acid_lead", "marimba", "analog_keys"
  - Chord patches (id="dub"): "dub_stab", "organ_stab", "lush_pad", "fm_glass", "rave_brass", "lofi_keys"
  - steps: 1..16 (use polymeters like 12, 9, 11, 13, 7, 15 on bass/arp/dub/perc for hypnotic club movement!)
  - pulses: 0..steps, rotate: 0..steps-1, direction: "fwd"|"rev"|"pingpong"|"rand"
  - baseOctave: 2 for bass (1 for deep sub), 3 or 4 for arp, 3 for dub
  - notes: array of scale degrees 0..7 (e.g. [0,0,2,1,4,2,0,3])
  - cutoff, reso, decay, drive, space, echo: 0.05..0.95
  - level: 0.4..1.05, mute: boolean
- tr (optional parallel TR Drums layer):
  - presetId: "berlin-tresor" | "warehouse-techno" | "dub-chord-pulse" | "uk-breakbeat" | "deep-house" | "electro-break"
  - kitId: "tr9x9" | "tr8x8" | "tr7x7" | "tr6x6" | "cr78"
- mixer:
  - Always set euclid.on = true when building a synth+drum groove.
  - If layering TR Drums with Euclid (e.g. heavy club kick from TR + synths from Euclid), set tr.on = true, euclid.on = true, AND set euclid.lowCut = true (or mute euclid's kick) so kicks never clash!
  - Set rmxOn = true.

JSON shape:
{
  "title": "Short evocative beat title (2-4 words)",
  "summary": "1 concise sentence describing BPM, key, synths, and vibe",
  "heard": "Short transcript of what the user said (if audio input) or prompt summary",
  "bpm": 134,
  "surface": "euclid",
  "euclid": {
    "key": 5,
    "scale": "phrygian",
    "shuffleId": "push_9x9",
    "tracks": [ ... ]
  },
  "mixer": {
    "tr": { "on": false, "level": 1.0, "lowCut": false, "rmxSend": true },
    "euclid": { "on": true, "level": 0.94, "lowCut": false, "rmxSend": true },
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
      text: `Create a starting club beat for this request: "${opts.prompt || "Dark Berlin hypnotic techno 134 bpm"}". Output the undeck5 GrooveRecipe JSON.`,
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(opts.apiKey)}`;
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
    throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 220) || res.statusText}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  if (!rawText) throw new Error("Gemini returned an empty response.");

  const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  const parsed = JSON.parse(cleaned) as GrooveRecipe;
  if (!parsed || typeof parsed !== "object" || !parsed.euclid) {
    throw new Error("Gemini response did not match GrooveRecipe JSON.");
  }
  parsed.autoplay = true;
  return parsed;
}

/** Smart offline/demo style matcher when no Gemini API key is configured yet. */
export function localFallbackRecipe(prompt: string): GrooveRecipe {
  const q = (prompt || "").toLowerCase();
  const bpmMatch = q.match(/\b(9\d|1[0-7]\d)\b/);
  const explicitBpm = bpmMatch ? parseInt(bpmMatch[1]!, 10) : undefined;

  if (/break|брейк|uk|garage|днб|broken/.test(q)) {
    return {
      title: "UK Polymetric Break",
      summary: `${explicitBpm ?? 132} BPM · D Dorian · FM Warehouse Bass + Wood Mallet + House Organ Stab`,
      heard: prompt,
      bpm: explicitBpm ?? 132,
      surface: "euclid",
      euclid: {
        presetId: "polymetric-break",
        key: 2,
        scale: "dorian",
        shuffleId: "sp12",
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
      mixer: { tr: { on: false }, euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true }, rmxOn: true },
      autoplay: true,
    };
  }

  if (/dub|даб|basic|deep|чилл|спокойн|minimal|минимал/.test(q)) {
    return {
      title: "Berlin Dub Chords",
      summary: `${explicitBpm ?? 126} BPM · C Minor · Berlin Sub Rumble + Juno Warm Keys + Basic Channel Dub`,
      heard: prompt,
      bpm: explicitBpm ?? 126,
      surface: "euclid",
      euclid: {
        presetId: "basic-dub",
        key: 0,
        scale: "minor",
        shuffleId: "mpc60",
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
      mixer: { tr: { on: false }, euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true }, rmxOn: true },
      autoplay: true,
    };
  }

  if (/house|хаус|organ|орган|disco|диско|groove|грув/.test(q)) {
    return {
      title: "90s House Organ",
      summary: `${explicitBpm ?? 124} BPM · A Minor · M1 Club Organ Bass + Juno Keys + House Organ Stab`,
      heard: prompt,
      bpm: explicitBpm ?? 124,
      surface: "euclid",
      euclid: {
        presetId: "melodic-afterhours",
        key: 9,
        scale: "dorian",
        shuffleId: "mpc3000",
        tracks: [
          { id: "kick", patch: "kick_9x9", steps: 16, pulses: 4, rotate: 0, level: 0.96 },
          { id: "clap", patch: "clap_9x9", steps: 16, pulses: 2, rotate: 4, level: 0.82 },
          { id: "hat", patch: "hat_open", steps: 16, pulses: 4, rotate: 2, level: 0.66 },
          { id: "perc", patch: "perc_cowbell", steps: 16, pulses: 5, rotate: 1, level: 0.56 },
          { id: "bass", patch: "house_organ", steps: 16, pulses: 7, rotate: 0, baseOctave: 2, notes: [0, 0, 3, 0, 4, 2, 0, 5, 0, 0, 3, 0, 4, 2, 6, 4] },
          { id: "arp", patch: "analog_keys", steps: 12, pulses: 5, rotate: 2, baseOctave: 3, space: 0.65 },
          { id: "dub", patch: "organ_stab", steps: 16, pulses: 3, rotate: 2, baseOctave: 3, notes: [0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0], level: 0.78 },
        ],
      },
      mixer: { tr: { on: false }, euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true }, rmxOn: true },
      autoplay: true,
    };
  }

  if (/melodic|мелодик|afterhours|афтер|pad|пэд|trance|транс|rave|рейв|reese|риз/.test(q)) {
    return {
      title: "Melodic Afterhours",
      summary: `${explicitBpm ?? 128} BPM · A Minor · Detuned Reese + Rave Supersaw + Lush Stereo Pad`,
      heard: prompt,
      bpm: explicitBpm ?? 128,
      surface: "euclid",
      euclid: {
        presetId: "melodic-afterhours",
        key: 9,
        scale: "minor",
        shuffleId: "linn",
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
      mixer: { tr: { on: false }, euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true }, rmxOn: true },
      autoplay: true,
    };
  }

  if (/acid|кислот|warehouse|хард|hard|жестк|жёстк/.test(q)) {
    return {
      title: "Acid Warehouse 3O3",
      summary: `${explicitBpm ?? 138} BPM · G Minor · Warehouse Rumble Kick + Acid Squelch + Reso Acid Lead + Rave Brass`,
      heard: prompt,
      bpm: explicitBpm ?? 138,
      surface: "euclid",
      euclid: {
        presetId: "acid-warehouse",
        key: 7,
        scale: "minor",
        shuffleId: "push_9x9",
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
      mixer: { tr: { on: false }, euclid: { on: true, level: 0.95, lowCut: false, rmxSend: true }, rmxOn: true },
      autoplay: true,
    };
  }

  // Default: Dark Berghain Hypnotic Techno
  return {
    title: "Dark Berghain Hypnotic",
    summary: `${explicitBpm ?? 136} BPM · F Phrygian · Warehouse Kick + Acid Squelch (12) + FM Bell (9) + Dub Stab (11)`,
    heard: prompt,
    bpm: explicitBpm ?? 136,
    surface: "euclid",
    euclid: {
      presetId: "berlin-hypnotic",
      key: 5,
      scale: "phrygian",
      shuffleId: "push_9x9",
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
    mixer: { tr: { on: false }, euclid: { on: true, level: 0.94, lowCut: false, rmxSend: true }, rmxOn: true },
    autoplay: true,
  };
}
