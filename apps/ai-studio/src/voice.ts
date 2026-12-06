export interface RecordedVoice {
  base64: string;
  mimeType: string;
  durationMs: number;
}

function pickMimeType(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const m of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const str = typeof reader.result === "string" ? reader.result : "";
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read recorded audio"));
    reader.readAsDataURL(blob);
  });
}

export class VoiceRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private mimeType = "audio/webm";
  private analyser: AnalyserNode | null = null;
  private audioCtx: AudioContext | null = null;
  private rafId = 0;

  async start(onLevel?: (level: number) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone is not available in this browser.");
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chosen = pickMimeType();
    this.mimeType = chosen || "audio/webm";
    this.chunks = [];
    this.startedAt = performance.now();

    const rec = chosen ? new MediaRecorder(this.stream, { mimeType: chosen }) : new MediaRecorder(this.stream);
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    rec.start();
    this.mediaRecorder = rec;

    if (onLevel) {
      try {
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(this.stream);
        const an = ctx.createAnalyser();
        an.fftSize = 256;
        src.connect(an);
        this.audioCtx = ctx;
        this.analyser = an;
        const buf = new Uint8Array(an.fftSize);
        const tick = () => {
          if (!this.analyser) return;
          this.analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i]! - 128) / 128;
            sum += v * v;
          }
          onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 3.5));
          this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
      } catch {
        /* meter is optional */
      }
    }
  }

  async stop(): Promise<RecordedVoice> {
    const rec = this.mediaRecorder;
    this.mediaRecorder = null;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.analyser = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (!rec) throw new Error("Recorder was not active.");

    const blob = await new Promise<Blob>((resolve) => {
      rec.onstop = () => {
        resolve(new Blob(this.chunks, { type: this.mimeType.split(";")[0] || "audio/webm" }));
      };
      rec.stop();
    });
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;

    const base64 = await blobToBase64(blob);
    return {
      base64,
      mimeType: blob.type || "audio/webm",
      durationMs: Math.max(100, Math.round(performance.now() - this.startedAt)),
    };
  }

  cancel(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.analyser = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    try {
      this.mediaRecorder?.stop();
    } catch {
      /* ignore */
    }
    this.mediaRecorder = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
  }
}

/** Optional browser SpeechRecognition fallback used only when no Gemini API key is set. */
export function startBrowserSpeech(
  onResult: (transcript: string) => void,
  onError: (msg: string) => void,
): (() => void) | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = navigator.language || "ru-RU";
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    const text = e.results?.[0]?.[0]?.transcript?.trim() ?? "";
    if (text) onResult(text);
  };
  rec.onerror = (e) => onError(e.error || "Speech recognition error");
  rec.start();
  return () => {
    try {
      rec.stop();
    } catch {
      /* ignore */
    }
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((e: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}
