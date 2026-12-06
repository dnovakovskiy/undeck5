import React, { useEffect, useMemo, useRef, useState } from "react";
import { generateGrooveWithGemini, localFallbackRecipe, type Cc0KitId, type GrooveRecipe } from "./gemini";
import { GeminiLiveDjClient, type LiveSessionState, type LiveToolCall } from "./live";
import { startBrowserSpeech, VoiceRecorder } from "./voice";

declare const process: { env: { API_KEY?: string; GEMINI_API_KEY?: string } };

const QUICK_PROMPTS = [
  {
    label: "Amsterdam House 124",
    hero: true,
    prompt: "Warm Amsterdam evening club house 124 bpm, deep rolling bass, soft min7 chords and MPC swing",
  },
  { label: "Berghain 136", prompt: "Dark Berghain hypnotic techno 136 bpm, acid bass, FM bells and dub stabs" },
  { label: "Acid 138", prompt: "Hard acid warehouse 138 bpm, distorted kick, squelchy bass and rave brass" },
  { label: "Dub 126", prompt: "Deep Berlin Basic Channel dub techno 126 bpm, warm sub rumble and echoing minor chords" },
  { label: "UK Break 132", prompt: "Broken UK breakbeat 132 bpm, FM warehouse bass, wood mallet and organ stab" },
  { label: "Afterhours 128", prompt: "Melodic afterhours 128 bpm, detuned Reese bass, rave supersaw arp and lush stereo pad" },
];

const EVOLVE_PILLS: ReadonlyArray<{
  action: "more_energy" | "darker" | "swap_bass" | "drop_kick" | "full_drop" | "mutate";
  label: string;
  title: string;
}> = [
  { action: "more_energy", label: "🔥 More energy", title: "Open synth filter, boost hats & sidechain pump" },
  { action: "darker", label: "🌑 Darker", title: "Close filters, add dark club reverb & echo" },
  { action: "swap_bass", label: "🎛 Swap bass", title: "Cycle bass synth engine live (Deep / Acid / FM / Reese)" },
  { action: "drop_kick", label: "🌊 Drop kick", title: "Toggle Kick mute for an instant DJ breakdown" },
  { action: "full_drop", label: "⚡ Full drop", title: "Bring every track back in and clear RMX kills" },
  { action: "mutate", label: "🎲 Mutate", title: "Generate fresh in-key Bass, Arp & Chord notes" },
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
  const liveClientRef = useRef<GeminiLiveDjClient | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [deckReady, setDeckReady] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [apiKey, setApiKey] = useState(initialApiKey);
  const [keyOpen, setKeyOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    "Tap Amsterdam House 124, speak a beat, or start Gemini 4 Live DJ (visual replies, zero audio overlap).",
  );
  const [lastRecipe, setLastRecipe] = useState<GrooveRecipe | null>(null);
  const [liveState, setLiveState] = useState<LiveSessionState>("idle");
  const [liveLabel, setLiveLabel] = useState("");
  const [liveMicMuted, setLiveMicMuted] = useState(false);
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [visualToast, setVisualToast] = useState<{ badge: string; detail: string } | null>(null);

  const flashVisual = (badge: string, detail: string) => {
    setVisualToast({ badge, detail });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setVisualToast(null), 4600);
  };

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as {
        type?: string;
        title?: string;
        bpm?: number;
        playing?: boolean;
        summary?: string;
      } | null;
      if (!d || typeof d !== "object") return;
      if (d.type === "undeck5:ready") {
        setDeckReady(true);
      } else if (d.type === "undeck5:recipe-applied") {
        setStatus(
          d.playing
            ? `Live: ${d.title || "Beat loaded"} (${d.bpm ?? ""} BPM)`
            : `Loaded ${d.title || "beat"} (${d.bpm ?? ""} BPM). Tap Play in undeck5 if paused.`,
        );
      } else if ((d.type === "undeck5:evolved" || d.type === "undeck5:tweaked" || d.type === "undeck5:master-updated") && d.summary) {
        flashVisual("LIVE TWEAK", d.summary);
      }
    };
    window.addEventListener("message", onMessage);
    const ping = window.setInterval(() => {
      iframeRef.current?.contentWindow?.postMessage({ type: "undeck5:ping" }, "*");
    }, 900);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(ping);
      liveClientRef.current?.disconnect();
    };
  }, []);

  const postDeck = (payload: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(payload, "*");
  };

  const sendRecipe = (recipe: GrooveRecipe) => {
    setLastRecipe(recipe);
    postDeck({ type: "undeck5:apply-recipe", recipe });
    flashVisual(recipe.modelUsed ? `✦ ${recipe.modelUsed}` : "GROOVE LOADED", `${recipe.title} · ${recipe.bpm} BPM`);
  };

  const sendEvolve = (action: (typeof EVOLVE_PILLS)[number]["action"], label: string) => {
    postDeck({ type: "undeck5:evolve", action });
    flashVisual("EVOLVE", label);
  };

  const handleLiveToolCall = (call: LiveToolCall): string => {
    const a = call.args;
    if (call.name === "load_club_groove") {
      const base = localFallbackRecipe(String(a.title || a.presetId || "amsterdam house"));
      const kitPack = (a.kitPack as Cc0KitId | undefined) ?? base.mixer.kitPack ?? "amsterdam-house";
      const tracks = base.euclid.tracks.map((tr) => {
        if (tr.id === "bass" && typeof a.bassPatch === "string") return { ...tr, patch: a.bassPatch };
        if (tr.id === "arp" && typeof a.arpPatch === "string") return { ...tr, patch: a.arpPatch };
        if (tr.id === "dub" && typeof a.dubPatch === "string") return { ...tr, patch: a.dubPatch };
        return tr;
      });
      const recipe: GrooveRecipe = {
        ...base,
        title: String(a.title || base.title),
        bpm: typeof a.bpm === "number" ? a.bpm : base.bpm,
        summary: `${typeof a.bpm === "number" ? Math.round(a.bpm) : base.bpm} BPM · ${kitPack} · Gemini 4 Live`,
        modelUsed: "gemini-4-live",
        euclid: {
          ...base.euclid,
          presetId: typeof a.presetId === "string" ? a.presetId : base.euclid.presetId,
          key: typeof a.key === "number" ? a.key : base.euclid.key,
          scale: (a.scale as GrooveRecipe["euclid"]["scale"] | undefined) ?? base.euclid.scale,
          shuffleId: (a.shuffleId as GrooveRecipe["euclid"]["shuffleId"] | undefined) ?? base.euclid.shuffleId,
          keyLockKick: true,
          tracks,
        },
        mixer: {
          ...base.mixer,
          kitPack,
          pump: typeof a.pump === "number" ? a.pump : base.mixer.pump,
          glue: typeof a.glue === "number" ? a.glue : base.mixer.glue,
        },
        autoplay: true,
      };
      sendRecipe(recipe);
      return `Loaded ${recipe.title} at ${recipe.bpm} BPM`;
    }

    if (call.name === "tweak_track") {
      postDeck({ type: "undeck5:tweak-track", track: a });
      const desc = `${String(a.id || "track")} ${a.patch ? `→ ${String(a.patch)}` : a.mute === true ? "muted" : a.mute === false ? "on" : "updated"}`;
      flashVisual("✦ LIVE DJ", desc);
      return desc;
    }

    if (call.name === "set_master_feel") {
      postDeck({ type: "undeck5:set-master", master: a });
      const bits: string[] = [];
      if (typeof a.bpm === "number") bits.push(`${Math.round(a.bpm)} BPM`);
      if (typeof a.pump === "number") bits.push(`Pump ${Math.round(a.pump * 100)}%`);
      if (typeof a.glue === "number") bits.push(`Glue ${Math.round(a.glue * 100)}%`);
      if (typeof a.kitPack === "string") bits.push(a.kitPack);
      if (typeof a.rmxKillLow === "boolean") bits.push(a.rmxKillLow ? "Kill Lows" : "Lows back");
      const desc = bits.join(" · ") || "Master updated";
      flashVisual("✦ LIVE DJ", desc);
      return desc;
    }

    if (call.name === "evolve_groove") {
      const action = String(a.action || "mutate") as (typeof EVOLVE_PILLS)[number]["action"];
      postDeck({ type: "undeck5:evolve", action });
      const pill = EVOLVE_PILLS.find((p) => p.action === action);
      flashVisual("✦ LIVE DJ", pill?.label ?? action);
      return `Evolved: ${action}`;
    }

    return "ok";
  };

  const toggleLiveDj = async () => {
    if (liveState === "live" || liveState === "connecting") {
      liveClientRef.current?.disconnect();
      liveClientRef.current = null;
      setLiveState("idle");
      setLiveLabel("");
      setLiveMicMuted(false);
      setStatus("Live DJ paused. Music keeps playing.");
      return;
    }
    if (!apiKey) {
      setKeyOpen(true);
      setStatus("Add your Gemini API key to start Gemini 4 Live DJ (Silent Visual mode).");
      return;
    }
    const client = new GeminiLiveDjClient({
      onState: (st, detail) => {
        setLiveState(st);
        setLiveLabel(detail || "");
        if (detail) setStatus(detail);
      },
      onMicLevel: (lvl) => setMicLevel(lvl),
      onVisualReply: (txt) => flashVisual("✦ LIVE DJ", txt),
      onToolCall: (call) => handleLiveToolCall(call),
    });
    liveClientRef.current = client;
    setLiveMicMuted(false);
    await client.connect({ apiKey, voiceReplies });
  };

  const runTextPrompt = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (liveState === "live" && liveClientRef.current?.sendText(clean)) {
      flashVisual("✦ SENT TO LIVE DJ", clean);
      setPrompt("");
      return;
    }
    setBusy(true);
    setStatus(apiKey ? "Gemini 3.8 Flash is building your groove..." : "Building club groove locally...");
    try {
      const recipe = apiKey
        ? await generateGrooveWithGemini({ apiKey, prompt: clean })
        : localFallbackRecipe(clean);
      sendRecipe(recipe);
      if (!apiKey) {
        setStatus(`Instant club preset: ${recipe.title} (${recipe.bpm} BPM). Add a Gemini key for custom AI + Live DJ.`);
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
      setStatus("Sending voice to Gemini 3.8 Flash...");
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
          <span className="ai-badge">AI DJ</span>
          <strong>undeck5</strong>
        </div>

        <button
          type="button"
          className={`ai-live-btn${liveState === "live" ? " live" : liveState === "connecting" ? " connecting" : ""}`}
          onClick={() => void toggleLiveDj()}
          disabled={busy || recording}
          title="Gemini 4 Live real-time voice co-pilot (visual replies only by default, never talks over music)"
        >
          <span
            className="ai-live-dot"
            style={liveState === "live" && !liveMicMuted ? { transform: `scale(${1 + micLevel * 0.7})` } : undefined}
          />
          {liveState === "live"
            ? "✦ Live DJ ON"
            : liveState === "connecting"
              ? "Connecting..."
              : "✦ Live DJ"}
        </button>

        {liveState === "live" && (
          <button
            type="button"
            className={`ai-mute-btn${liveMicMuted ? " muted" : ""}`}
            onClick={() => {
              const next = !liveMicMuted;
              setLiveMicMuted(next);
              liveClientRef.current?.setMicMuted(next);
            }}
            title="Mute/unmute Live DJ microphone while keeping the session connected"
          >
            {liveMicMuted ? "Mic muted" : "Mic live"}
          </button>
        )}

        <button
          type="button"
          className={`ai-mic-btn${recording ? " recording" : ""}`}
          onClick={() => void toggleVoice()}
          disabled={busy || liveState === "live"}
          title="One-shot voice prompt via Gemini 3.8 Flash (Russian or English)"
        >
          <span className="ai-mic-dot" style={recording ? { transform: `scale(${1 + micLevel * 0.6})` } : undefined} />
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
            placeholder={
              liveState === "live"
                ? 'Live DJ active: speak or type tweak ("убери бочку", "потемнее", "другой бас")'
                : 'Describe a beat (RU / EN): "давай хаусец с басом как вечером в амстердамском клубе"'
            }
            disabled={busy}
          />
          <button type="submit" className="ai-go-btn" disabled={busy || !prompt.trim()}>
            {busy ? "Building..." : liveState === "live" ? "Send live" : "Generate"}
          </button>
        </form>

        <button
          type="button"
          className={`ai-reply-mode${voiceReplies ? " audio" : ""}`}
          onClick={() => setVoiceReplies((v) => !v)}
          disabled={liveState === "live"}
          title={
            voiceReplies
              ? "Voice replies ON (Gemini speaks short confirmations). Click for Silent Visual mode."
              : "Silent Visual mode ON (Gemini answers visually without talking over the music)."
          }
        >
          {voiceReplies ? "🔊 Voice" : "👁 Visual"}
        </button>

        <button
          type="button"
          className={`ai-key-btn${apiKey ? " connected" : ""}`}
          onClick={() => setKeyOpen((v) => !v)}
          title="Gemini API Key (injected automatically in Google AI Studio Build)"
        >
          {apiKey ? "✦ Gemini 3.8" : "🔑 API Key"}
        </button>
      </header>

      <div className="ai-subbar">
        <div className="ai-chips">
          <span className="ai-group-lbl">Start:</span>
          {QUICK_PROMPTS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className={`ai-chip${chip.hero ? " hero" : ""}`}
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

        <div className="ai-evolve" role="group" aria-label="Instant live groove evolutions">
          <span className="ai-group-lbl">Evolve:</span>
          {EVOLVE_PILLS.map((pill) => (
            <button
              key={pill.action}
              type="button"
              className="ai-evolve-pill"
              title={pill.title}
              onClick={() => sendEvolve(pill.action, pill.label)}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="ai-status" role="status" aria-live="polite">
          <span className={`ai-conn-dot${deckReady ? " ready" : ""}`} title={deckReady ? "Connected to undeck5" : "Loading undeck5..."} />
          {liveState === "live" && liveLabel ? (
            <span>
              <strong>{liveLabel}</strong> · {lastRecipe ? `${lastRecipe.title} (${lastRecipe.bpm} BPM)` : "Listening"}
            </span>
          ) : lastRecipe ? (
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
          <label htmlFor="ai-key-input">Gemini API Key (Gemini 3.8 Flash + Gemini 4 Live; auto-injected in AI Studio Build):</label>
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
        {visualToast && (
          <div className="ai-visual-toast" role="status" aria-live="polite">
            <span className="ai-toast-badge">{visualToast.badge}</span>
            <span className="ai-toast-text">{visualToast.detail}</span>
          </div>
        )}
      </main>
    </div>
  );
}
