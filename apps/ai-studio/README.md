# undeck5 AI Studio Voice & Live DJ Wrapper

A thin, zero-rewrite **Google AI Studio Build** wrapper around `undeck5`. It embeds the live `undeck5` instrument in an `<iframe>` and steers it over `window.postMessage` (`undeck5:apply-recipe`, `undeck5:tweak-track`, `undeck5:set-master`, `undeck5:evolve`), giving you two voice workflows plus instant 1-tap groove evolutions:

1. **One-Shot Beat Architect (`🎙 Speak beat` / text prompt · Gemini 3.8 Flash):** Speak or type a club mood in Russian or English (e.g. *"давай хаусец с басом как вечером в амстердамском клубе"*) and `gemini-3.8-flash` (auto-fallback `gemini-3-flash-preview` -> `gemini-2.5-flash`) dials in BPM, key, scale, CC0 drum kit, synths, polymeters, sidechain pump, and Master Mixer routing live.
2. **Real-Time Live DJ Co-Pilot (`✦ Live DJ` · Gemini 4 Live, Silent Visual mode by default):** Opens a low-latency WebSocket to `gemini-4-live` (auto-fallback `gemini-3.1-flash-live-preview`) with 4 function-calling tools (`load_club_groove`, `tweak_track`, `set_master_feel`, `evolve_groove`). Runs in **`👁 Visual`** mode by default so Gemini confirms every live tweak with a non-intrusive HUD toast and never talks over your music (flip to **`🔊 Voice`** if you want spoken replies).
3. **Rapid Gratification Starters & 1-Tap Evolution Pills:** Jump straight into **`Amsterdam House 124`** (or 5 other club vibes) and sculpt live with **`🔥 More energy`**, **`🌑 Darker`**, **`🎛 Swap bass`**, **`🌊 Drop kick`**, **`⚡ Full drop`**, and **`🎲 Mutate`** with zero API latency.

## Run Locally

```sh
cd apps/ai-studio
npm install
GEMINI_API_KEY=your-key npm run dev
```

Open `http://localhost:5175` (or append `?deck=http://localhost:5173/?pocket=0` to target a local `apps/web` dev server instead of GitHub Pages).

## Deploy in Google AI Studio Build

1. Open [Google AI Studio Build](https://aistudio.google.com/apps) and import the `apps/ai-studio` folder (it already includes `metadata.json` with `microphone` permission and `vite.config.ts` reading `process.env.API_KEY`).
2. AI Studio automatically injects your Gemini API key and hosts the voice-enabled wrapper around `https://dnovakovskiy.github.io/undeck5/`.
