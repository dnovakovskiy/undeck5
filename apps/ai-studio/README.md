# undeck5 AI Studio Voice Wrapper

A thin, zero-rewrite **Google AI Studio Build** wrapper around `undeck5`. It embeds the live `undeck5` instrument in an `<iframe>` and talks to it over `window.postMessage` (`undeck5:apply-recipe`), letting you **speak or type a starting club groove** in Russian or English and have **Gemini 2.5 Flash** dial in BPM, key, scale, polymeters, synths, drums, and Master Mixer routing live.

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
