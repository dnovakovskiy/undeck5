# Changelog

## v0.5.0: Studio WAV Club Kits & Sample DSP Overhaul, Euclid A/B/C/D Live Slots, Drum REV / Attack / Dual-Layer & Mini-Waveform, Oxygen Pro Mini Transpose + RGB LED Out

- **Studio-Mastered CC0 Club Kits & Sample-Playback DSP Overhaul:**
  - Replaced all 30 bundled one-shots across **Amsterdam House (CC0)**, **Berlin Warehouse (CC0)**, and **UK Break & Sub (CC0)** with uncompressed **44.1 kHz 16-bit WAV** studio drums (`665 KB` total, zero MP3 priming lag or hi-hat smearing) curated from public-domain / open-licensed modern analog-processed recordings (`uzu-drumkit` LA76-compressed kicks/snares/claps/hats/toms, Michael Fischer analog 8O8 set, and Pearl Master Studio acoustic layering), with per-voice peak/RMS club balance and surgical DC/low-end cleanup.
  - Added automatic **onset & trailing silence trimming** inside `AudioEngine.decodeSampleBytes()` so both bundled kits and user-imported local WAV/MP3 samples fire sample-accurately on frame 0 (`<0.2 ms`).
  - Fixed TR Drums sample pitch scaling (`samplePitchRate`) from `±1 octave` to musical per-voice spans (`±4 st` kicks/toms, `±3 st` snares, `±2 st` hats/claps/rims) and smooth quadratic `decay` release shaping so TR presets never warp or truncate real drum samples.
  - Cleaned up Euclid drum sample headroom (`drive <= 0.38` stays 100% transparent), kept dedicated Euclid synth percussion patches (`shaker`, `perc_fm`, `perc_wood`) on their upgraded synth models, and refined **Master Club Bus Glue** to preserve crisp hi-hat transients.
- **Euclid `A / B / C / D` Live Performance Slots:** Every Euclid preset now ships with 4 ready-to-jam club variations (**`A` Main Groove**, **`B` Minimal Intro**, **`C` Breakdown / No Kick**, **`D` Peak / Drop**), editable independently with **`Copy`** (`A -> B -> C -> D`) and **bar-quantized Beat-1 switching** while playing (first click arms the slot in amber; second click performs an instant cut).
- **Drum Sound Depth (`REV`, `Attack`, Dual-Layer `Layer`, Live Mini-Waveform):**
  - Added a live **Drum Mini-Waveform Canvas** inside Euclid's Sound Designer card rendering the active CC0/NI PCM sample (or synth envelope), flipping visually when **`REV`** is engaged and overlaying the cyan **`Layer`** contour.
  - Added **`REV` (Reverse)** playback for both CC0/NI samples and synthesized drum envelopes (reverse claps, open hats, and sweeps into Beat 1).
  - Added **`Attack` Transient Shaper (`-100%` to `+100%`)** to soften hits or add punchy 14 ms transient snap.
  - Added **Dual-Layer Drum Blending (`Layer` `0–100%`)** mixing CC0/NI samples in parallel with the built-in drum synth body/click (or layering sub-click transients on Pure Synth DSP).
- **M-Audio Oxygen Pro Mini Pro Polish:**
  - Added **`Euclid Scenes A/B/C/D + Drops`** RGB Pad mode (Bank A Pads 1–4 launch Slots `A/B/C/D`, Pads 5–8 fire Drop Kick / Mutate / Swap Bass / Full Drop, Bank B mutes all 7 tracks + copies slots forward).
  - Added **`32 Keys: Transpose Groove`** mode alongside **`Play Synth`** (`Scale-lock`) so pressing any mini-key shifts the entire Euclid groove live (`-12..+12 st` relative to C3).
  - Added **MIDI Out RGB Pad LED Feedback (`LED Out`)** transmitting pad status colors back to connected Oxygen Pro Mini / USB MIDI output ports.
- **25-Second Educational Video Intro (`undeck5-intro-30s.mp4` + refreshed `undeck5-demo.gif`):** Crisp 1280×720 30 fps 5-step visual quick-start walkthrough with spotlight callouts and a 124 BPM Amsterdam House audio track rendered from the bundled CC0 kit.

## v0.4.0: Curated CC0 Club Kits, Sidechain Pump & Glue Bus, Amsterdam House DSP, and Gemini 3.8 + Gemini 4 Live Silent Visual DJ

- **3 Bundled CC0 / Public Domain Club Drum Kits (`236 KB` total, offline PWA precached):** Ships with **Amsterdam House (CC0)**, **Berlin Warehouse (CC0)**, and **UK Break & Sub (CC0)** (30 trimmed, club-EQ'd, peak-normalized MP3 one-shots curated from public-domain hardware drum recordings in `apps/web/public/kits/`), switchable live from **Master Mixer -> Drum kit** alongside **Pure Synth (Rust DSP)** and your own **NI Maschine / local `.wav` samples** (which always take priority over CC0 kits). Single-file offline HTML (`undeck5-offline.html`) remains 100% network-free on pure Rust DSP.
- **Club Bus Polish (Sidechain Pump + Master Glue):** Added kick-triggered **Sidechain pump (`0–100%`)** ducking Euclid Bass and Dub Chords from both Euclid and TR/Pattern Player kicks, plus a **Master Club Glue compressor + subtle analog tape warmth (`0–100%`)** in `EngineHost` right before the safety limiter, persisted across Undo/Redo and Save/Reset.
- **Amsterdam Evening House & Harmonic Upgrades:** Added the **`Amsterdam Deep Bass`** (`deep_house`) engine (sub sine + punchy woody octave transient + warm LP envelope), upgraded **Dub Chord** to **4-note 7th chords (`min7`/`maj7`)**, added **`Key-lock kick`** (automatically tunes kick & tom drums to match the active scale key), and added the **`Amsterdam Evening House` (124 BPM, D Dorian, MPC-3000 swing)** flagship preset in Euclid.
- **Live Incremental `postMessage` Bridge:** Extended the zero-rewrite external host bridge with `undeck5:tweak-track`, `undeck5:set-master`, and `undeck5:evolve` (`more_energy`, `darker`, `swap_bass`, `drop_kick`, `full_drop`, `mutate`) so external controllers and AI wrappers can sculpt any track or feel in real time without stopping playback.
- **AI Studio Wrapper (`apps/ai-studio`) upgraded to Gemini 3.8 Flash & Gemini 4 Live:**
  - One-shot voice & text beat generation upgraded to **`gemini-3.8-flash`** (with automatic fallback to `gemini-3-flash-preview` and `gemini-2.5-flash`).
  - Added **`✦ Live DJ`** powered by **`gemini-4-live`** (fallback `gemini-3.1-flash-live-preview`) running in **Silent Visual DJ mode (`👁 Visual`) by default**, streaming real-time mic audio and applying live DJ commands via function calling with non-intrusive visual confirmation toasts so the AI never talks over the music (optional `🔊 Voice` toggle included).
  - **Rapid Gratification UX:** One-tap **`Amsterdam House 124`** starter pill plus instant 1-tap **Live Evolution Pills** (`🔥 More energy`, `🌑 Darker`, `🎛 Swap bass`, `🌊 Drop kick`, `⚡ Full drop`, `🎲 Mutate`).
- **M-Audio Oxygen Pro Mini & Universal Web MIDI Controller (`MIDI` button / `⌥K`):**
  - Dual-port plug-and-play Web MIDI engine (`apps/web/src/midi-controller.ts`) attaching alongside MIDI Clock without conflict, auto-detecting **M-Audio Oxygen Pro Mini** (`USB MIDI` + `Mackie/HUI` ports) and silently reconnecting once MIDI permission is granted.
  - **Context-Aware 8 RGB Pads (Bank A / Bank B):** In **Euclid** -> Pads 1-4 play velocity-sensitive CC0/NI/Synth drums, Pads 5-8 fire **Drop Kick**, **Mutate**, **Swap Bass**, and **Full Drop**, Bank B toggles track mutes + Key-Lock Kick. In **Pattern Player** -> Pads 1-4 hold the 4 Buildups (momentary Note-On/Off), Pad 5 slams **DROP**, Pads 6-8 control Kick Off / Ducking / Next Pattern. In **DJS-1000** -> mirrors all 16 RGB Pads. In **RMX FX** -> Isolator Kills, Release FX Lever hold, and quantized X-Pad drums. Switchable anytime to **8-Pad Drum Kit** or **Euclid Track Mutes**.
  - **4 Knobs, 4 Faders, Mod Wheel, Pitch Bend, 32 Mini-Keys & Transport:** Knobs sculpt selected Euclid synth (`Cutoff`, `Reso`, `Space`, `Dub Echo`) or RMX Scene/Isolator; Faders control **Sidechain Pump**, **Club Glue**, **Euclid Vol**, and **Drums Vol**; **Mod Wheel (`CC 1`)** rides the **RMX Scene FX Riser**; **32 Mini-Keys** play the active Euclid synth live with **Scale-Lock** ON by default; Mackie/CC **Play & Stop** control transport.
  - **Live MIDI Monitor, 1-Click MIDI Learn & 8-Step `⚡ Quick calibrate`:** Interactive drawer (`#midi-controller-drawer`) mirrors all 8 RGB pads, 4 knobs, and 4 faders live (mouse-testable even without hardware plugged in) and persists learned CCs/notes to `localStorage`.

## v0.3.0: Euclid Sequencer, Master Mixer & Pocket (phone) layout

- **Euclid drum & melody sequencer (`⌥6`):** New Euclidean polymetric sequencer with 4 drum tracks (13 selectable tuned club drum models or your loaded NI `.wav` samples) + 3 stereo synth tracks offering **18 selectable polyBLEP & FM synth engines** (Acid Squelch, Berlin Sub Rumble, FM Warehouse Bass, Detuned Reese, SH Analog Pluck, M1 Club Organ, Hypnotic Pluck, FM Metallic Bell, Rave Supersaw, Reso Acid Lead, Wood Mallet, Juno Warm Keys, Basic Channel Dub, House Organ Stab, Lush Stereo Pad, FM Glass Chord, Rave Brass Stab, Warm EP Chord) running natively inside the AudioWorklet with stereo Juno chorus, dark club reverb (`Space`), and tempo-synced ping-pong tape dub echo. Includes inline per-row synth dropdowns, a **`◀ / ▶` Sound Designer** (Octave, Cutoff, Reso, Decay, Drive/FM depth, Space, Dub echo, Tune, **`🎲 Sound`**), non-destructive **Steps / Pulses / Rotate**, playback direction (`Fwd`, `Rev`, `Ping-pong`, `Rand`), global **Key + Scale + Transpose** lock, **5 draggable per-step lanes** (`Note`, `Vel`, `Chance`, `Ratchet`, `Gate`), **8 hardware-inspired shuffle profiles**, **5 club presets**, **`🎲 Mutate`**, live **Euclidean SVG ring**, dedicated **Euclid keyboard shortcuts** (`1–7`, `Q/W/E/R`, `A/S/Z/X/D/F`, `,/.`) with zero bleed into TR Drums, **Undo/Redo**, dedicated **Euclid 30-second Quick guide (`?`)**, Booth Split support (`Euclid ⇄`), and **4-bar Type 1 `.mid` export**.
- **Master Mixer (`Mix` drawer / `⌥M`):** Layer **TR Drums**, **Pattern Player**, **Euclid**, and **DJS-1000** in parallel with per-deck power, **0–125% volume faders** (double-click to reset), **Low cut** (prevents competing kick/sub buildup across stacked machines), **RMX** send routing (route the shared drum bus and Euclid independently pre-RMX FX or dry post-RMX, with a clear note when RMX FX is off), **Solo**, **Mute**, **`↗` open-deck jump**, live per-strip routing readout, **Undo/Redo**, **Save dirty tracking**, `Escape` to close, and **Reset mix**. Header pill displays **`Mix · N live`** whenever multiple decks run together.
- **PWA deploy freshness:** Service worker navigations now revalidate with `cache: "no-cache"` so new GitHub Pages deploys load immediately instead of waiting on a 10-minute HTTP cache.
- **Pocket mode on phones:** Phones now open a one-screen layout with two tabs. **Patterns** shows 12 big pattern pads, Kick off, Duck, the 4 hold buildups and Drop. **Drums** shows the TR grid 8 steps at a time with big squares. Play and the menu stay pinned to the bottom of the screen. Every other machine is one tap away under **Full version ↗**, and the app remembers your choice. Add `?pocket=1` or `?pocket=0` to the URL to force either layout.
- **Phone audio fixes:**
  - iPhones play sound even with the silent switch on (Safari 17+).
  - The screen stays awake while the groove runs.
  - Buttons respond without double-tap zoom.
  - Pads give a short vibration on Android.

## v0.2.0: Renamed to `undeck5`, Hobbyist-Friendly UI v2 & Local NI / WAV Sampler

> **Status:** Local prototype, now dramatically cleaner for hobbyist DJs, with your own Native Instruments / `.wav` drum samples plugged straight into the AudioWorklet engine.

### UI v2: Hobbyist-First Declutter
- **78% fewer words & 67% fewer controls above the fold** on TR Drums (565 → 127 words, 208 → 68 non-step controls); Pattern Player and RMX FX now fit cleanly in `1440×900` with zero scrolling, and MacBook Air 13" **Split** stays zero-scroll at `1280×800` / `1440×800`.
- **One place for machine power:** LED power dots sit directly on each top tab (**TR Drums**, **Pattern Player**, **DJS-1000**, **RMX FX**, **Split**) instead of three redundant status strips.
- **Drawers for secondary controls:** **Clock & sync** lives behind the top sync pill (`Internal clock` / `Link · locked`), **Output volume, limiter, colour themes & shortcuts toggle** live behind `⋯` (**Settings**), **Feel** (Swing/Accent/Flam) expands inline, and **Share / Import** opens on demand.
- **Shortcuts on demand:** On-screen hotkey clutter is hidden by default. **Hold `⌘`** anytime (or flip *Always show keyboard shortcuts* in Settings) to reveal every key badge.
- **Readable drum rows & sentence-case controls:** Full drum names (`Kick`, `Snare`, `Closed hat`) with subtle grey codes (`BD`, `SD`, `CH`), hover-reveal `S / M / FX` buttons, and calmer sentence-case labels across DJS-1000 and RMX FX.
- **Pattern Player layout:** Added **All / Techno / House / Breaks** genre filter chips, larger pattern tiles, and 4 separate buildup buttons (**Echo riser**, **Noise sweep**, **Snare roll**, **Reverb wash**) + **Drop** stacked on the right.
- **30-Second Quick Guide (`?`):** Opens to a 3-step visual card per machine (~65 words), with the interactive **Keyboard map** and full **3Blue1Brown animated manual** tucked neatly inside expandable `<details>` sections.

### Owned Samples (NI Maschine / Local `.wav` Kits)
- **10-Voice AudioWorklet Sampler (`My sounds`):** Load any local `.wav` drum folder from your laptop (e.g. NI Maschine 2 Factory, Deep Matter, Expansions) with automatic voice mapping (`Auto-Fill Kit`), `★ Favorites` pinning, and clear `[WAV]` vs `[SYNTH]` badges.
- **Automatic Bridge Discovery:** `player5-bridge` auto-discovers Native Instruments sample folders in `/Users/Shared` on macOS (or any `--samples-dir`) and serves them locally at `/samples/index.json` without copying copyrighted audio into the repo.
- **3 New Berlin Presets** + refreshed sparse architecture diagrams (`devices-overview.svg`, `setup-diagram.svg`) and Retina UI screenshots.

---

## v0.1.0: First Local Prototype Release

> **Status:** Early local prototype running in your browser, offline single-file HTML (`undeck5.html`), and local Rust sync bridge (`player5-bridge`). Built on a deterministic Rust DSP + Sequencer core (`core/`) as the foundation for an eventual native booth app.

### 4 Performance Surfaces on One Clock
- **Step Sequencer (`⌥1`):** Classic `10×16` drum grid with 64-step `A–D` bar chains, 7 analog-inspired drum circuits (`TR-8O8`, `TR-9O9`, `TR-7O7`, `TR-6O6`, `TR-72x`, `CR-78`), Breakbeat presets, Groove/Humanize/Auto-Fill, Per-Sample & Group FX, and `Hold R` momentary fill.
- **Pattern Player (`⌥2`, Traktor Pro 4+ Style):** Minimalist layer deck with 7 heavy sub-bass kits, 12 pre-baked Techno Sub / House / Breakbeat loops, `KICK CUT`, `DUCKING`, offline `+ Load WAV` sample layering, and tempo-synced **Buildup → Post-Filter Drop Tail** (`Q/W/E/T` → `R`).
- **DJS-1000 Deck (`⌥3`):** 8-Scene launcher (including Breakbeats), left-hand `4×4` RGB pad matrix (`1–4 / Q–R / A–F / Z–V`), 4 Pad Modes, `1/4–1/32` Touch Strip rolls, and quantized `LIVE REC`.
- **RMX-1000 Station (`⌥4`) & 13" MacBook Booth Split (`⌥5` / `⇧~`):** 3-Band Isolator (`24 dB/oct` Linkwitz-Riley), 10 Scene FX, X-Pad Beat Roll, Release FX Lever, and zero-scroll dual cockpit (`1280×800` / `1440×800`).

### Booth Sync Protocols (`core/clock` + `apps/bridge`)
- **Pioneer Pro DJ Link (`--source prolink`):** CDJ-2000NXS2 / CDJ-3000 / DJM beat & bar-phase follower over Ethernet.
- **AlphaTheta Opus Quad (`--source opus`):** Standalone 4-deck unit support.
- **Ableton Link (`--source link`):** Real-time LAN UDP `20808` peer sync + Start/Stop sync + live idle BPM display + browser-tab mesh.
- **USB / DIN MIDI Clock (24 PPQN PLL)**, **Tap Tempo (`T`)**, **`Sync Click`**, **`Latency offset (ms)`**, and **1-Bar Launch**.

### UX, Safety & Learning
- **Active / Passive Machine Routing:** Toggle each machine **`ACTIVE`** or **`PASSIVE`** (`\` or `⌥⇧1–4`) with single-target `⌨ KEYS → …` routing so hotkeys never bleed across machines.
- **Explicit Session Control:** Clean startup defaults with **`Save`** and **`Reset`**.
- **5-Tab 3Blue1Brown Visual Manual (`?`):** Animated explainers & live MacBook Air key tester for every device plus CDJ / Ableton Link / MIDI sync.
