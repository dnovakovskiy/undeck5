// Gemini 4 Live real-time voice DJ co-pilot for undeck5.
// Runs in Silent Visual DJ mode by default (responseModalities: ["TEXT"]) so the
// AI listens while music plays, tweaks undeck5 live via function calling, and
// confirms visually without ever talking over the mix.

export const LIVE_MODELS = [
  "models/gemini-4-live",
  "models/gemini-3.1-flash-live-preview",
] as const;

export type LiveSessionState = "idle" | "connecting" | "live" | "error";

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveClientCallbacks {
  onState: (state: LiveSessionState, detail?: string, model?: string) => void;
  onMicLevel: (level: number) => void;
  onVisualReply: (text: string) => void;
  onToolCall: (call: LiveToolCall) => string;
}

const LIVE_SYSTEM_INSTRUCTION = `You are the silent real-time live DJ co-pilot inside undeck5 (a club drum machine + polymetric synth studio).
The user speaks short live commands in Russian or English while club music plays.
CRITICAL RULES:
1. NEVER give long explanations or talk over the music. Immediately call the best tool to execute the DJ's wish!
2. After calling tools, output ONLY a tiny 2-6 word visual confirmation badge (e.g. "Amsterdam House · 124 BPM", "Bass cutoff +25% · warmer", "Kick dropped · breakdown").
3. Match Russian & English club slang naturally:
   - "хаусец / амстердам / дип" -> load_club_groove with presetId="amsterdam-house", kitPack="amsterdam-house", bassPatch="deep_house", pump=0.56
   - "убери бочку / дропни кик / яма" -> evolve_groove(action="drop_kick") or tweak_track(id="kick", mute=true)
   - "верни бочку / дроп / все треки" -> evolve_groove(action="full_drop")
   - "потемнее / мрачнее / фильтр прикрой" -> evolve_groove(action="darker") or tweak_track(cutoff lower)
   - "пожирнее / качай / больше энергии / ярче" -> evolve_groove(action="more_energy") or increase pump/glue/cutoff
   - "другой бас / смени бас" -> evolve_groove(action="swap_bass") or tweak_track(id="bass", patch=...)
   - "побыстрее / помедленнее / 128 бпм" -> set_master_feel(bpm=...)
   - "другую мелодию / мутируй" -> evolve_groove(action="mutate")`;

const LIVE_TOOL_DECLARATIONS = [
  {
    name: "load_club_groove",
    description: "Load a full starting club groove with BPM, key, scale, drum kit, bass/arp/chord synths, and sidechain feel.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Short 2-4 word groove title" },
        bpm: { type: "NUMBER", description: "Tempo in BPM (90..160)" },
        presetId: {
          type: "STRING",
          enum: [
            "amsterdam-house",
            "berlin-hypnotic",
            "acid-warehouse",
            "basic-dub",
            "melodic-afterhours",
            "polymetric-break",
          ],
        },
        key: { type: "INTEGER", description: "Musical key 0=C .. 11=B" },
        scale: {
          type: "STRING",
          enum: ["minor", "phrygian", "dorian", "harmonic_minor", "min_pent", "major"],
        },
        shuffleId: {
          type: "STRING",
          enum: ["straight", "push_9x9", "mpc60", "mpc3000", "sp12", "dmx", "linn", "berlin_bear"],
        },
        kitPack: {
          type: "STRING",
          enum: ["amsterdam-house", "berlin-warehouse", "uk-break", "synth"],
        },
        bassPatch: {
          type: "STRING",
          enum: ["deep_house", "acid", "sub_rumble", "fm_bass", "reese", "sh_pluck", "house_organ"],
        },
        arpPatch: {
          type: "STRING",
          enum: ["analog_keys", "hypno_pluck", "fm_bell", "supersaw", "acid_lead", "marimba"],
        },
        dubPatch: {
          type: "STRING",
          enum: ["lofi_keys", "dub_stab", "organ_stab", "lush_pad", "fm_glass", "rave_brass"],
        },
        pump: { type: "NUMBER", description: "Kick sidechain pump 0..1" },
        glue: { type: "NUMBER", description: "Master club glue 0..1" },
      },
      required: ["title", "bpm"],
    },
  },
  {
    name: "tweak_track",
    description: "Modify a single Euclid track in real time without interrupting playback.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", enum: ["kick", "clap", "hat", "perc", "bass", "arp", "dub"] },
        patch: { type: "STRING", description: "Synth or drum patch ID" },
        steps: { type: "INTEGER", description: "Step count 1..16" },
        pulses: { type: "INTEGER", description: "Euclidean pulses 0..16" },
        rotate: { type: "INTEGER", description: "Rotation offset 0..15" },
        cutoff: { type: "NUMBER", description: "Filter cutoff 0.05..0.95" },
        reso: { type: "NUMBER", description: "Filter resonance 0..0.9" },
        decay: { type: "NUMBER", description: "Envelope decay 0.1..0.95" },
        drive: { type: "NUMBER", description: "Drive / FM depth 0..0.95" },
        space: { type: "NUMBER", description: "Chorus + club reverb 0..0.95" },
        echo: { type: "NUMBER", description: "Dub echo send 0..0.95" },
        level: { type: "NUMBER", description: "Track volume 0..1.15" },
        mute: { type: "BOOLEAN", description: "True to mute track, false to unmute" },
        baseOctave: { type: "INTEGER", description: "Octave 1..5" },
      },
      required: ["id"],
    },
  },
  {
    name: "set_master_feel",
    description: "Adjust global BPM, sidechain pump, club bus glue, drum kit pack, key/scale, or RMX isolator kills live.",
    parameters: {
      type: "OBJECT",
      properties: {
        bpm: { type: "NUMBER", description: "Tempo in BPM (80..165)" },
        pump: { type: "NUMBER", description: "Sidechain pump 0..1" },
        glue: { type: "NUMBER", description: "Master club glue 0..1" },
        kitPack: {
          type: "STRING",
          enum: ["amsterdam-house", "berlin-warehouse", "uk-break", "synth"],
        },
        key: { type: "INTEGER", description: "Key 0..11" },
        scale: { type: "STRING", enum: ["minor", "phrygian", "dorian", "harmonic_minor", "min_pent", "major"] },
        transpose: { type: "INTEGER", description: "Transpose -12..12 semitones" },
        keyLockKick: { type: "BOOLEAN" },
        rmxKillLow: { type: "BOOLEAN" },
        rmxKillMid: { type: "BOOLEAN" },
        rmxKillHigh: { type: "BOOLEAN" },
      },
    },
  },
  {
    name: "evolve_groove",
    description: "Trigger an instant live club evolution without stopping playback.",
    parameters: {
      type: "OBJECT",
      properties: {
        action: {
          type: "STRING",
          enum: ["mutate", "more_energy", "darker", "swap_bass", "drop_kick", "full_drop"],
        },
      },
      required: ["action"],
    },
  },
];

function downsampleTo16kPcmBase64(input: Float32Array, inputRate: number): string {
  const targetRate = 16000;
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, input[idx] ?? 0));
    pcm[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  const bytes = new Uint8Array(pcm.buffer);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export class GeminiLiveDjClient {
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private outCtx: AudioContext | null = null;
  private nextOutTime = 0;
  private micMuted = false;
  private setupComplete = false;
  private closedByUser = false;
  private modelIdx = 0;
  private apiKey = "";
  private voiceReplies = false;

  constructor(private readonly cb: LiveClientCallbacks) {}

  get connected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.setupComplete;
  }

  setMicMuted(muted: boolean): void {
    this.micMuted = muted;
    if (muted) this.cb.onMicLevel(0);
  }

  async connect(opts: { apiKey: string; voiceReplies: boolean }): Promise<void> {
    this.disconnect();
    this.closedByUser = false;
    this.apiKey = opts.apiKey.trim();
    this.voiceReplies = opts.voiceReplies;
    this.modelIdx = 0;
    if (!this.apiKey) {
      this.cb.onState("error", "Add a Gemini API key to start Gemini 4 Live DJ.");
      return;
    }
    try {
      await this.startMicCapture();
    } catch (err) {
      this.cb.onState("error", err instanceof Error ? err.message : "Microphone access denied.");
      return;
    }
    this.openSocket();
  }

  private openSocket(): void {
    const model = LIVE_MODELS[this.modelIdx];
    if (!model) {
      this.disconnect();
      this.cb.onState("error", "Gemini Live models are unavailable on this API key.");
      return;
    }
    this.setupComplete = false;
    this.cb.onState("connecting", `Connecting ${model.replace("models/", "")}...`, model);
    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.BidiGenerateContent/BidiGenerateContent?key=${encodeURIComponent(this.apiKey)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      const setupMsg = {
        setup: {
          model,
          generationConfig: this.voiceReplies
            ? {
                responseModalities: ["AUDIO"],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } },
              }
            : {
                responseModalities: ["TEXT"],
              },
          systemInstruction: {
            parts: [{ text: LIVE_SYSTEM_INSTRUCTION }],
          },
          tools: [{ functionDeclarations: LIVE_TOOL_DECLARATIONS }],
        },
      };
      ws.send(JSON.stringify(setupMsg));
    };

    ws.onmessage = async (event) => {
      let text = "";
      if (typeof event.data === "string") {
        text = event.data;
      } else if (event.data instanceof Blob) {
        text = await event.data.text();
      }
      if (!text) return;
      try {
        const msg = JSON.parse(text) as Record<string, unknown>;
        this.handleServerMessage(msg, model);
      } catch {
        /* ignore malformed frames */
      }
    };

    ws.onerror = () => {
      /* onclose handles fallback/reporting */
    };

    ws.onclose = (ev) => {
      if (this.closedByUser) return;
      if (!this.setupComplete && this.modelIdx + 1 < LIVE_MODELS.length) {
        this.modelIdx++;
        this.openSocket();
        return;
      }
      this.stopMicCapture();
      this.ws = null;
      this.cb.onState(
        "error",
        ev.reason ? `Live DJ closed: ${ev.reason}` : `Live DJ disconnected (code ${ev.code}).`,
      );
    };
  }

  private handleServerMessage(msg: Record<string, unknown>, model: string): void {
    if ("setupComplete" in msg) {
      this.setupComplete = true;
      this.cb.onState(
        "live",
        this.voiceReplies
          ? `${model.replace("models/", "")} · Voice + Visual`
          : `${model.replace("models/", "")} · Silent Visual DJ`,
        model,
      );
      return;
    }

    const toolCall = msg.toolCall as { functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> } | undefined;
    if (toolCall?.functionCalls?.length) {
      const responses: Array<Record<string, unknown>> = [];
      for (const fc of toolCall.functionCalls) {
        const id = fc.id || `${Date.now()}`;
        const name = fc.name || "";
        const args = fc.args || {};
        const result = this.cb.onToolCall({ id, name, args });
        responses.push({
          id,
          name,
          response: { ok: true, summary: result },
        });
      }
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
      }
    }

    const sc = msg.serverContent as {
      modelTurn?: { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }> };
    } | undefined;
    const parts = sc?.modelTurn?.parts;
    if (parts?.length) {
      let combinedText = "";
      for (const p of parts) {
        if (typeof p.text === "string" && p.text.trim()) {
          combinedText += (combinedText ? " " : "") + p.text.trim();
        }
        if (this.voiceReplies && p.inlineData?.data && p.inlineData.mimeType?.startsWith("audio/pcm")) {
          this.playPcm24k(p.inlineData.data);
        }
      }
      if (combinedText) this.cb.onVisualReply(combinedText);
    }
  }

  sendText(text: string): boolean {
    const clean = text.trim();
    if (!clean || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupComplete) return false;
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: clean }] }],
          turnComplete: true,
        },
      }),
    );
    return true;
  }

  private async startMicCapture(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone capture is unavailable in this browser.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor();
    await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    proc.onaudioprocess = (ev) => {
      if (this.micMuted || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupComplete) return;
      const samples = ev.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
      const rms = Math.sqrt(sum / Math.max(1, samples.length));
      this.cb.onMicLevel(Math.min(1, rms * 6));
      const b64 = downsampleTo16kPcmBase64(samples, ctx.sampleRate);
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: b64 }],
          },
        }),
      );
    };
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    src.connect(proc);
    proc.connect(silentGain);
    silentGain.connect(ctx.destination);

    this.micStream = stream;
    this.audioCtx = ctx;
    this.sourceNode = src;
    this.processor = proc;
  }

  private stopMicCapture(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        /* ignore */
      }
      this.processor = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        /* ignore */
      }
      this.sourceNode = null;
    }
    if (this.micStream) {
      for (const t of this.micStream.getTracks()) t.stop();
      this.micStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.cb.onMicLevel(0);
  }

  private playPcm24k(base64: string): void {
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const view = new DataView(bytes.buffer);
      const frames = Math.floor(bytes.byteLength / 2);
      if (frames <= 0) return;
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = (this.outCtx ??= new Ctor());
      const buf = ctx.createBuffer(1, frames, 24000);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < frames; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const startAt = Math.max(ctx.currentTime + 0.01, this.nextOutTime);
      src.start(startAt);
      this.nextOutTime = startAt + buf.duration;
    } catch {
      /* ignore audio playback errors */
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    this.setupComplete = false;
    this.stopMicCapture();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
    if (this.outCtx) {
      void this.outCtx.close().catch(() => {});
      this.outCtx = null;
      this.nextOutTime = 0;
    }
  }
}
