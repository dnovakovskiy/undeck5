import React, { useEffect, useMemo, useRef, useState } from "react";
import { generateGrooveWithGemini, localFallbackRecipe, type GrooveRecipe } from "./gemini";
import { startBrowserSpeech, VoiceRecorder } from "./voice";

declare const process: { env: { API_KEY?: string; GEMINI_API_KEY?: string } };

const QUICK_PROMPTS = [
  { label: "Berghain 136", prompt: "Dark Berghain hypnotic techno 136 bpm, acid bass, FM bells and dub stabs" },
  { label: "Acid 138", prompt: "Hard acid warehouse 138 bpm, distorted kick, squelchy bass and rave brass" },
  { label: "Dub 126", prompt: "Deep Berlin Basic Channel dub techno 126 bpm, warm sub rumble and echoing minor chords" },
  { label: "UK Break 132", prompt: "Broken UK breakbeat 132 bpm, FM warehouse bass, wood mallet and organ stab" },
  { label: "Afterhours 128", prompt: "Melodic afterhours 128 bpm, detuned Reese bass, rave supersaw arp and lush stereo pad" },
  { label: "House Organ 124", prompt: "90s club house 124 bpm, M1 organ bass, open hat and percussive organ chord stabs" },
];

function resolveDeckUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const custom = params.get("deck");
  if (custom) return custom;
  return "https://dnovakovskiy.github.io/undeck5/?pocket=0";
}

function initialApiKey(): string {
  const envKey = process.env.API_KEY || process.env.GEMINI_API_KEY || "";
  if (envKey) return envKey;
  try {
    return sessionStorage.getItem("undeck5-gemini-key") || "";
  } catch {
    return "";
  }
}

export function App() {
  const deckUrl = useMemo(() => resolveDeckUrl(), []);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const stopSpeechRef = useRef<(() => void) | null>(null);
  const recTimerRef = useRef<number | null>(null);

  const [deckReady, setDeckReady] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [apiKey, setApiKey] = useState(initialApiKey);
  const [keyOpen, setKeyOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Speak or type a style to build a starting beat inside undeck5.");
  const [lastRecipe, setLastRecipe] = useState<GrooveRecipe | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; title?: string; bpm?: number; playing?: boolean } | null;
      if (!d || typeof d !== "object") return;
      if (d.type === "undeck5:ready") {
        setDeckReady(true);
      } else if (d.type === "undeck5:recipe-applied") {
        setStatus(
          d.playing
            ? `Live: ${d.title || "Beat loaded"} (${d.bpm ?? ""} BPM)`
            : `Loaded ${d.title || "beat"} (${d.bpm ?? ""} BPM). Tap Play in undeck5 if audio is paused.`,
        );
      }
    };
    window.addEventListener("message", onMessage);
    const ping = window.setInterval(() => {
      iframeRef.current?.contentWindow?.postMessage({ type: "undeck5:ping" }, "*");
    }, 900);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(ping);
    };
  }, []);

  const sendRecipe = (recipe: GrooveRecipe) => {
    setLastRecipe(recipe);
    iframeRef.current?.contentWindow?.postMessage({ type: "undeck5:apply-recipe", recipe }, "*");
  };

  const runTextPrompt = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setBusy(true);
    setStatus(apiKey ? "Gemini 2.5 Flash is building your groove..." : "Building demo groove locally...");
    try {
      const recipe = apiKey
        ? await generateGrooveWithGemini({ apiKey, prompt: clean })
        : localFallbackRecipe(clean);
      sendRecipe(recipe);
      if (!apiKey) {
        setStatus(`Demo mode: ${recipe.title} (${recipe.bpm} BPM). Add a Gemini key for live AI generation.`);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to generate beat.");
    } finally {
      setBusy(false);
    }
  };

  const toggleVoice = async () => {
    if (recording) {
      if (recTimerRef.current) {
        window.clearTimeout(recTimerRef.current);
        recTimerRef.current = null;
      }
      setRecording(false);
      setMicLevel(0);

      if (stopSpeechRef.current) {
        stopSpeechRef.current();
        stopSpeechRef.current = null;
        return;
      }

      const rec = recorderRef.current;
      recorderRef.current = null;
      if (!rec) return;

      setBusy(true);
      setStatus("Sending voice to Gemini 2.5 Flash...");
      try {
        const audio = await rec.stop();
        const recipe = await generateGrooveWithGemini({
          apiKey,
          prompt: prompt.trim() || undefined,
          audioBase64: audio.base64,
          audioMimeType: audio.mimeType,
        });
        if (recipe.heard) setPrompt(recipe.heard);
        sendRecipe(recipe);
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "Voice generation failed.");
      } finally {
        setBusy(false);
      }
      return;
    }

    // Start voice capture
    if (apiKey) {
      try {
        const rec = new VoiceRecorder();
        recorderRef.current = rec;
        await rec.start((lvl) => setMicLevel(lvl));
        setRecording(true);
        setStatus("Listening... speak your style in Russian or English, then tap Stop.");
        recTimerRef.current = window.setTimeout(() => {
          void toggleVoice();
        }, 10_000);
      } catch (err) {
        recorderRef.current = null;
        setStatus(err instanceof Error ? err.message : "Microphone access denied.");
      }
    } else {
      // No Gemini key yet: try browser SpeechRecognition so voice still demos locally!
      const stop = startBrowserSpeech(
        (transcript) => {
          setRecording(false);
          stopSpeechRef.current = null;
          setPrompt(transcript);
          void runTextPrompt(transcript);
        },
        (errMsg) => {
          setRecording(false);
          stopSpeechRef.current = null;
          setStatus(`Browser speech unavailable (${errMsg}). Add a Gemini API key for universal voice input.`);
        },
      );
      if (stop) {
        stopSpeechRef.current = stop;
        setRecording(true);
        setStatus("Listening (browser speech demo)... say a style and BPM.");
      } else {
        setKeyOpen(true);
        setStatus("Add a Gemini API key to use direct microphone voice prompting in any browser.");
      }
    }
  };

  const saveKey = (val: string) => {
    const trimmed = val.trim();
    setApiKey(trimmed);
    try {
      if (trimmed) sessionStorage.setItem("undeck5-gemini-key", trimmed);
      else sessionStorage.removeItem("undeck5-gemini-key");
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="ai-shell">
      <header className="ai-bar">
        <div className="ai-brand">
          <span className="ai-badge">AI VOICE</span>
          <strong>undeck5</strong>
        </div>

        <button
          type="button"
          className={`ai-mic-btn${recording ? " recording" : ""}`}
          onClick={() => void toggleVoice()}
          disabled={busy}
          title="Speak a starting beat in Russian or English"
        >
          <span className="ai-mic-dot" style={{ transform: `scale(${1 + micLevel * 0.6})` }} />
          {recording ? "Stop & Build" : "🎙 Speak beat"}
        </button>

        <form
          className="ai-form"
          onSubmit={(e) => {
            e.preventDefault();
            void runTextPrompt(prompt);
          }}
        >
          <input
            type="text"
            className="ai-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='Describe a beat (RU / EN): "тёмный бергхайн 136 с кислотным басом и даб-аккордами"'
            disabled={busy}
          />
          <button type="submit" className="ai-go-btn" disabled={busy || !prompt.trim()}>
            {busy ? "Building..." : "Generate"}
          </button>
        </form>

        <button
          type="button"
          className={`ai-key-btn${apiKey ? " connected" : ""}`}
          onClick={() => setKeyOpen((v) => !v)}
          title="Gemini API Key (injected automatically in Google AI Studio Build)"
        >
          {apiKey ? "✦ Gemini live" : "🔑 API Key"}
        </button>
      </header>

      <div className="ai-subbar">
        <div className="ai-chips">
          {QUICK_PROMPTS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="ai-chip"
              disabled={busy}
              onClick={() => {
                setPrompt(chip.prompt);
                void runTextPrompt(chip.prompt);
              }}
            >
              {chip.label}
            </button>
          ))}
        </div>
        <div className="ai-status" role="status" aria-live="polite">
          <span className={`ai-conn-dot${deckReady ? " ready" : ""}`} title={deckReady ? "Connected to undeck5" : "Loading undeck5..."} />
          {lastRecipe ? (
            <span>
              <strong>{lastRecipe.title}</strong> · {lastRecipe.summary}
            </span>
          ) : (
            <span>{status}</span>
          )}
        </div>
      </div>

      {keyOpen && (
        <div className="ai-key-drawer">
          <label htmlFor="ai-key-input">Gemini API Key (stored only in this browser tab; auto-injected in AI Studio Build):</label>
          <input
            id="ai-key-input"
            type="password"
            value={apiKey}
            onChange={(e) => saveKey(e.target.value)}
            placeholder="AIza..."
          />
          <button type="button" onClick={() => setKeyOpen(false)}>
            Done
          </button>
        </div>
      )}

      <main className="ai-frame-wrap">
        <iframe
          ref={iframeRef}
          src={deckUrl}
          title="undeck5 live instrument"
          className="ai-frame"
          allow="autoplay; microphone; midi"
        />
      </main>
    </div>
  );
}
