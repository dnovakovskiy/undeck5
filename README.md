<div align="center">
  <img src="docs/assets/logo.svg" alt="undeck5: Local Prototype · 3 Friends: 2x B2B DJs + 1x Laptop Drum Machine" width="560" />
  <br /><br />
  <img src="docs/assets/hero-inzhyr-cosmic.jpg" alt="Psychedelic cosmic illustration of three friends at a club DJ booth: two mixing B2B on CDJs and a club mixer while the third friend beside them jams on a glowing laptop drum machine wired into the decks, framed by a swirling nebula vortex and glowing concentric halo rings" width="100%" />

  <h3>
    Berlin booth. Four CDJs. Two friends intensely pretending to tweak the EQs B2B.<br />
    <em>What is Friend #3 supposed to do? Nod politely with an unlit cigarette waiting 40 minutes for a turn?</em>
  </h3>
  <p>
    Plug an Ethernet dongle into the booth switch, hijack the master clock over reverse-engineered Pro DJ Link (or Ableton Link), and declare yourself <strong>Deck #5</strong>, casually dropping dub techno sub-bass, breakbeats, and dramatic noise buildups from a MacBook keyboard like it's completely normal.
  </p>
  <p>
    <a href="https://dnovakovskiy.github.io/undeck5/">
      <img src="https://img.shields.io/badge/%E2%96%B6%20TRY%20NOW-Open%20undeck5%20in%20Browser-ff7a1a?style=for-the-badge" alt="TRY NOW: Open undeck5 in Browser" height="38" />
    </a>
    <br />
    <sub>Synthesized club drums, Pattern Player, Euclid polymetric drum &amp; melody sequencer, DJS-1000, RMX FX, Master Mixer, offline PWA install, and local WAV folder loading right in Chrome / Safari / Edge. On a phone it opens the one-screen <strong>Pocket</strong> layout (patterns, buildups and drums with big buttons), because your friends will absolutely open it in the club toilet queue.</sub>
  </p>
  <p>
    <img src="docs/assets/undeck5-demo.gif" alt="25-second quick-start walkthrough of undeck5 v0.5.0: Euclid Amsterdam House 124, A/B/C/D live slots, Mutate, drum REV and Dual-Layer waveform, Master Mixer CC0 kits with Sidechain Pump and Club Glue, and M-Audio Oxygen Pro Mini USB MIDI controller" width="100%" />
    <br />
    <sub>🎬 <a href="https://github.com/dnovakovskiy/undeck5/releases/download/v0.5.0/undeck5-intro-30s.mp4"><strong>Watch the 25-second HD video intro with 124 BPM club audio (.mp4)</strong></a> (also in <a href="docs/assets/undeck5-intro-30s.mp4"><code>docs/assets/undeck5-intro-30s.mp4</code></a>)</sub>
  </p>
</div>

> [!IMPORTANT]
> **Status: Shameless Local Prototype (Runs on Your Laptop Today, Native App Maybe Later)**
> Nobody asked for a Rust drum machine pretending to be a fifth CDJ, yet here we are. `undeck5` is currently an **early local prototype** meant for living-room afterhours, questionable studio experiments, and crashing your friends' B2B set from a browser tab (or one offline `.html` file + a tiny Rust sync bridge). Because the whole synth and sequencer core (`core/`) is already deterministic Rust, it **may grow up into a native macOS / iPadOS booth app** later.

---

## ⚡ How It Works in 10 Seconds (ADHD-Friendly Edition)

1. **Pick a machine at the top (`⌥1`–`⌥6` or `` ` ``):** **TR Drums** (`⌥1`), **Pattern Player** *(Traktor Pro 4+ style, `⌥2`)*, **Euclid** *(polymetric drums + in-key synths, `⌥6`)*, **DJS-1000** (`⌥3`), **RMX FX** (`⌥4`), or **Split** (`⌥5` / `Shift + ~`).
2. **Press `Space` (or the orange `Play` button):** instant synthesized club drums, acid basslines, hypnotic arps, and dub chords right out of your laptop, **zero plugins or paid sample packs needed**.
3. **Layer multiple machines with `Mix` (Master Mixer):** click the **`Mix`** pill at the top (or the LED dot next to any tab) to run machines in parallel with per-deck volume faders, **Low cut** (keeps stacked kicks and subs from clashing), **RMX** send routing (choose which decks go through RMX FX vs stay dry), Solo, and Mute. Hold **`⌘`** anytime to reveal every keyboard shortcut overlay on screen.
4. **Cook a techno buildup & drop with one finger:** on **Pattern Player**, hold **`Echo riser`** (`Q`), **`Noise sweep`** (`W`), **`Snare roll`** (`E`), or **`Reverb wash`** (`T`), then hit **`Drop`** (`R`) on Beat 1 to slam full sub-bass back onto the groove.
5. **Glue it to your friends' decks:** click the **`Internal clock`** sync pill at the top to open **Clock & sync** for **Pioneer Pro DJ Link** / **Opus Quad**, **Ableton Link**, **USB/DIN MIDI**, or **Tap Tempo**. Press **`?`** anytime for the 30-second Quick guide.

---

## 🎛️ What It Looks Like in Action

<div align="center">
  <img src="docs/assets/devices-overview.svg" alt="Overview of the 4 emulated club devices in undeck5: Step Sequencer, Pattern Player, DJS-1000 Deck, and RMX-1000 Station sharing one Rust/Wasm engine" width="100%" />
</div>

Every surface shares **one sample-accurate clock and Rust/Wasm audio engine**, so switching views or color themes never hiccups. Fresh builds always open clean. Click **`Save`** to store your startup rig, or **`Reset`** anytime to wipe back to factory defaults.

### 1. Pattern Player *(Traktor Pro 4+ Style Heavy-Bass Layer Deck)*

Minimalist club layer deck built to ride underneath or on top of a playing DJ track. Filter by **All / Techno / House / Breaks**, tap any of the **12 patterns** (`1`–`0`, `-`, `=`), toggle **`Kick off` (`.`)** or **`Duck` (`U`)** so you never clash with the mixer's kick, and hold any of the 4 **Buildup** buttons (`Echo riser`, `Noise sweep`, `Snare roll`, `Reverb wash` → `Drop`) during breakdowns. Hold **`⌘`** to see every keyboard shortcut on the pads.

![Pattern Player: Traktor Pro 4+ style layer deck with genre filter chips, heavy sub-bass kits, UK Sub Breakbeat pattern, and Echo riser buildup armed for the drop](docs/assets/screen-pattern-player.png)

- **7 Heavy-Bass Synthesized Kits + Offline WAV Loader:** Ships with `Berlin Sub Rumble`, `Hard Industrial Sub`, `Peak-Time Acid Sub`, `UK Sub & Breakbeat`, `Minimal Sub-Click`, `Chicago Sub-Jack`, and `Top + Sub Layer (No Kick)`, plus **`+ Sample`** to drop local `.wav`/`.mp3`/`.ogg` one-shots from your laptop *(commercial artist kits inside Traktor Pro 4 are proprietary bundled assets, so `undeck5` synthesizes club-weight sub kits natively and supports offline local samples)*.

---

### 2. Euclid *(Polymetric Drum & Melody Sequencer + Built-In Club Synths, `⌥6`)*

Inspired by Euclidean grid sequencers like Rapid Flow's omniGRID, **Euclid** runs **4 drum tracks** (using built-in DSP or your loaded NI `.wav` samples) alongside **3 built-in stereo club synths** (**Acid Bass**, **Hypnotic Arp**, and **Dub Chord** with tempo-synced ping-pong dub echo) on independent per-track loop lengths (`1–16` steps).

![Euclid: Polymetric drum and melody sequencer with Steps, Pulses, Rotate, Key and Scale quantization, built-in Acid Bass, Hypnotic Arp, and Dub Chord synths, per-step Note lane, and live Euclidean ring](docs/assets/screen-euclid.png)

- **Non-destructive Euclidean rows & polymeters:** dial **Steps**, **Pulses**, and **Rotate** per track (e.g. 12-step acid bass and 9-step arp cycling against a 16-step kick), plus per-track playback direction (`Fwd`, `Rev`, `Ping-pong`, `Rand`) and live Euclidean ring visualizer.
- **3 studio-mastered CC0 club drum kits + Dual-Layer / REV / Attack drum shaping + 19 synth engines:** plays out of the box with bundled open-licensed uncompressed 16-bit WAV club kits (**Amsterdam House**, **Berlin Warehouse**, **UK Break & Sub**, 665 KB total, cached offline by the PWA) or switches in one click to **Pure Synth (Rust DSP)** or your own NI / WAV samples. Drum tracks include a **live mini-waveform preview**, **`REV` (reverse)**, **`Attack` transient shaper**, **Dual-Layer `Layer` blending** (`CC0/WAV + Synth`), and **`Key-lock Kick`** harmonic tuning. Melodic tracks flip through **19 built-in synth models** with `◀ / ▶` (including **Amsterdam Deep Bass**, **Acid Squelch**, **Berlin Sub Rumble**, **FM Warehouse Bass**, **Detuned Reese**, **M1 Club Organ**, **Juno Warm Keys**, **Basic Channel Dub**, **Warm EP 7th Chords**, **Lush Stereo Pad**, and more), glued by **kick-triggered Sidechain Pump**, **Master Club Bus Glue**, **Juno-style stereo chorus**, **dark club reverb (`Space`)**, and **ping-pong tape dub echo**.
- **Scale-locked melody discovery + `A / B / C / D` live slots:** switch between **4 auto-seeded Euclid performance slots** (`A` Main, `B` Intro, `C` Breakdown, `D` Peak) with **bar-quantized Beat-1 switching** and `Copy`, lock every melodic track to global **Key**, **Scale** (Minor, Phrygian, Dorian, Harmonic Minor, Minor Pentatonic, Major, Chromatic), and **Transpose** (`±12 st`), drag **5 per-step lanes** (`Note`, `Vel`, `Chance`, `Ratchet`, `Gate`), hit **`🎲 Mutate`** for instant in-key hooks or **`🎲 Sound`** to audition a fresh synth, pick from **8 hardware-inspired shuffle profiles** and **6 club presets** (including **Amsterdam Evening House 124**), and hit **`↓ Export MIDI`** to drag a 4-bar `.mid` clip straight into Ableton or Logic.
- **Optional AI Voice & Live DJ wrapper (`apps/ai-studio`):** zero-rewrite Google AI Studio Build wrapper powered by **Gemini 3.8 Flash** (one-shot voice/text starting grooves) and **Gemini 4 Live** (**Silent Visual DJ mode** that listens while music plays, tweaks synths/mixer/drops via function calling, and confirms visually without talking over the mix), plus instant 1-tap evolution pills (`More energy`, `Darker`, `Swap bass`, `Drop kick`, `Full drop`, `Mutate`).
- **M-Audio Oxygen Pro Mini & USB MIDI Controller (`MIDI` / `⌥K`):** plug in via USB-C in Chrome/Edge for immediate 8 RGB Pads (Bank A/B context-aware across Euclid, **Euclid Scenes `A/B/C/D`**, Pattern Player buildups/drops, DJS-1000, TR Drums, and RMX FX), **MIDI Out RGB LED feedback**, 4 Knobs (Cutoff/Reso/Space/Echo), 4 Faders (Sidechain Pump, Club Glue, Euclid Vol, Drums Vol), Mod Wheel -> RMX Scene FX riser, **32 Mini-Keys (`Play Synth` with Scale-Lock OR `Transpose Groove` live)**, plus 1-click **MIDI Learn** and **8-step `⚡ Quick calibrate`**.

---

### 3. Three Classic Club Hardware Paradigms + 13" MacBook Booth Split (`⌥5` / `⇧~`)

Pair **TR Grid**, **Pattern Player**, **Euclid**, or **DJS-1000** on the left with **Pioneer RMX-1000** on the right on a `1280×800` / `1440×800` screen with zero scrolling, and open **`Mix`** anytime to balance parallel decks, cut competing lows, or choose which decks feed RMX FX. Press **`⌥~`** to swap keyboard focus between the left deck and `RMX-1000`.

![Booth Split: Zero-scroll 1440x800 cockpit pairing the 64-step TR drum machine on the left with the RMX-1000 Remix Station on the right](docs/assets/screen-booth-split.png)

| Machine | Switch / Toggle | Signature Workflow |
| :--- | :--- | :--- |
| **🥁 TR Step Sequencer** | View: `⌥1` · Toggle: `\` or `⌥⇧1` | `10×16` grid with **64-step `A–D` chains**, 7 drum circuits (`TR-8O8`, `TR-9O9`, `TR-7O7`, `TR-6O6`, `TR-72x`, `CR-78`), Breakbeat presets, **`Hold R` Fill**, and **`⌥F` Auto-Fill** |
| **🎛️ Pattern Player** | View: `⌥2` · Toggle: `\` or `⌥⇧2` | **12 Techno / House / Breakbeat loops** (`1–0, -, =`), heavy sub weight, **`KICK CUT` (`.`)**, **`DUCKING` (`U`)**, and **1-button Buildup → Drop (`Q/W/E/T` → `R`)** |
| **🧬 Euclid** | View: `⌥6` · Toggle: `\` or `⌥⇧6` | **7 polymetric tracks** (4 Drums + **Acid Bass**, **Hypnotic Arp**, **Dub Chord**), **Steps / Pulses / Rotate**, Key + Scale lock, **5 per-step lanes**, **8 shuffle profiles**, **`🎲 Mutate`**, and **4-bar `.mid` export** |
| **🟦 DJS-1000 Deck** | View: `⌥3` · Toggle: `\` or `⌥⇧3` | **8 Scenes** (incl. Breakbeats `S3`, `S6`, `S8`), left-hand **`4×4` RGB Pads** (`1–4 / Q–R / A–F / Z–V`), **Touch Strip** (`G/H/J/K`), and quantized **Live Rec** (`U`) |
| **🌀 RMX-1000 Station** | View: `⌥4` · Toggle: `\` or `⌥⇧4` | **3-Band Isolator Kills** (`Q/W/E`), **10 Scene FX** (`Y–P` Build / `A–G` Break), **X-Pad Roll Ribbon** (`1–4` + `5–0`), and **`Hold R` Release Lever** |

![Pioneer DJS-1000 Deck in Pioneer CDJ color scheme with S3 Warehouse Break scene, 4x4 RGB performance pads, and corner MacBook hotkey badges](docs/assets/screen-djs1000.png)

---

### 4. 30-Second Quick Guide & Full Animated Visual Manual (`?`)

Press **`?`** anytime for a **3-step 30-second Quick guide** tailored to whichever machine you're on, with an expandable **Keyboard map** and the full **3Blue1Brown-style animated manual** tucked neatly underneath so beginners aren't hit with a wall of text.

![30-second Quick guide showing the Sync section with expandable keyboard map and full animated manual](docs/assets/screen-howto-sync.png)

---

## 🛠️ How to Install & Start (Local Prototype)

<div align="center">
  <img src="docs/assets/setup-diagram.svg" alt="undeck5 local installation and DJ booth hookup architecture diagram" width="100%" />
</div>

### Option 0: Zero-Build Offline File (Fastest)

Download **`undeck5-offline.html`** from the [**`v0.3.0` Release**](https://github.com/dnovakovskiy/undeck5/releases/tag/v0.3.0) *(see [`CHANGELOG.md`](CHANGELOG.md) for what's new)* and double-click it in Chrome, Safari, or Edge. Everything (synthesizer, 5 machines, Master Mixer, visual manual) runs locally with zero server and zero network requests *(note: Pro DJ Link / Ableton Link sync needs the local bridge below)*.

### Option A: Copy-Paste Prompt for Your AI Coding Agent

Using **Antigravity**, **Claude Code**, **Cursor**, or **Codex**? Paste this prompt:

```text
Clone https://github.com/dnovakovskiy/undeck5.git (if not already cloned), check that Rust (with wasm32-unknown-unknown) and Node.js 20+ are installed, build the WebAssembly DSP core with ./scripts/build-wasm.sh, install web dependencies in apps/web, start the local dev server, and give me the localhost URL to open in Chrome.
```

### Option B: Run Locally from Source (Mac / Linux)

**Prerequisites:** [Node.js 20+](https://nodejs.org/) and [Rust (`rustup`)](https://rustup.rs/).

```sh
git clone https://github.com/dnovakovskiy/undeck5.git
cd undeck5
rustup target add wasm32-unknown-unknown
./scripts/build-wasm.sh
cd apps/web && npm install && npm run dev
```

Open **`http://localhost:5173`**, hit **`Space`**, and start annoying your B2B friends. *(Or run `npm run build:single` inside `apps/web` to pack everything into one offline file at `apps/web/dist-single/player5.html`.)*

---

## 🥁 Plugging In Your Own Sounds (Native Instruments Maschine / Custom `.wav` Kits)

Out of the box, `undeck5` synthesizes every drum in pure Rust math (`[SYNTH]`) so the repo stays lightweight and 100% free of copyrighted audio. Want real studio punch from libraries you **already own on your laptop** (like **NI Maschine 2 Factory**, **Deep Matter**, **Expansions**, or any personal `.wav` pack)?

1. **Zero-Setup Browser Picker (Works Everywhere):**
   - Click **`My sounds`** in the top toolbar → **`+ Load NI / WAV Folder`** → point it at e.g. `/Users/Shared/Deep Matter Library/Samples/Drums` or `/Users/Shared/Maschine 2 Factory Library Library/Samples/Drums`.
   - `undeck5` auto-maps **Kick, Snare, Clap, Closed/Open Hat, Rim, Toms & Cowbell** straight into the AudioWorklet sampler (`Auto-Fill Kit`), and every plugged-in voice gets an emerald **`[WAV]`** badge + sample name so you never confuse NI samples with built-in `[SYNTH]`.
2. **Automatic Local Mount via `player5-bridge`:**
   - Start `player5-bridge` (or pass `--samples-dir "/path/to/your/drums"`). On macOS it automatically discovers NI sample libraries in `/Users/Shared` and serves them locally at `http://localhost:17505` with zero copying into the repo.
3. **Bookmark Your Go-To Hits (`★ Favorites`):**
   - Click **`☆ → ★`** next to any sample in the browser to pin your favorite NI kicks, claps, and tops to the top of the list, and toggle **`★ Favorites Only`** mid-set.

---

## 🔗 Syncing with Friends' CDJs, Opus Quad, Ableton Link & MIDI

| Booth Setup | What You Need | Exact Setup Steps |
| :--- | :--- | :--- |
| **Pioneer CDJ-2000NXS2 / CDJ-3000 + DJM** *(Pro DJ Link)* | USB-C → Ethernet into the booth LAN switch | Build web (`cd apps/web && npm run build`), then from repo root run `cargo run --release -p player5-bridge -- --source prolink --web apps/web/dist` (use `--source opus` for **AlphaTheta Opus Quad**). Open **`http://localhost:17505`**, select **`Bridge`** in **CLOCK**, click **`Connect`**, and set **Follow** to **`Tempo master`**. |
| **Ableton Live, Traktor Pro 4, Serato, Rekordbox, DJay** *(Ableton Link)* | Same Wi-Fi / LAN | Enable **Link** in your DJ app/DAW, build web (`cd apps/web && npm run build`), then run `cargo run --release -p player5-bridge --features ableton-link -- --source link --web apps/web/dist`. Open **`http://localhost:17505`**, select **`Ableton Link`** in **CLOCK**, and click **`Join Link`**. |
| **Hardware Mixer / Synth MIDI Out** *(24 PPQN)* | USB-MIDI cable + Chrome/Edge | Select **`MIDI`** in **CLOCK** and pick your MIDI input port. |
| **Vinyl / Turntables / Zero Cables** *(Tap + Nudge)* | Just your ears | Select **`Tap`** in **CLOCK**, tap **`T`** 4× on the kick, and nudge phase `±1 ms` with **`;` / `'`** + calibrate speaker delay with **`Sync Click`**. |

---

## 🧭 Where `undeck5`'s Specific Novelty Sits (Even Though Nobody Asked for It)

Look, running a reverse-engineered CDJ protocol in Rust so a 3rd friend can mash drum rolls on a MacBook keyboard behind two serious techno DJs is inherently absurd, which is exactly why it's fun. Surprisingly, though, **nothing else on GitHub actually puts all the pieces together**:

- **Sync-Only Bridges** (`Deep-Symmetry/beat-link-trigger`, `strikeout/autoblink`, `Suva/pro-dj-link-to-midi`, `evanpurkhiser/prolink-go`, `kyleawayan/opus-quad-pro-dj-link-analysis`): Brilliant at decoding Pro DJ Link / Opus Quad packets, **zero sound engine**. You still need Ableton Live or an \$800+ hardware drum machine on the receiving end.
- **Browser Drum Toys** (`io-8O8` web clones, `gdamdam/mpump`, `x-1000`, `noturderek/djs1000-emulator`): Fun in isolation, **useless in an actual DJ booth** because they lack native Pioneer Pro DJ Link + Opus Quad + 24-PPQN MIDI PLL phase-locking, or require proprietary QEMU firmware images.
- **`undeck5` = All Booth Sync Protocols Built Directly Into a Multi-Device Instrument:**
  1. **Omni-Protocol Clock Follower Inside the Audio Engine (`core/clock` + `apps/bridge`):** Native clean-room Rust followers for **Pioneer Pro DJ Link**, **AlphaTheta Opus Quad**, **Ableton Link (`UDP 20808`)**, **USB/DIN MIDI (24 PPQN PLL)**, and **Tap + ms phase/latency calibration** feeding sample-accurate lookahead scheduling directly. No virtual MIDI buses, no JVM, no extra DAW.
  2. **4 Club Workflows + Owned NI `.wav` Samples + Built-In Synth (`core/dsp` + `host.js`):** **TR Step Sequencer**, **Traktor-style Pattern Player** (with tempo-synced noise buildups & rolling post-filter drop tails), **DJS-1000 Pad/Scene Deck**, and **RMX-1000 Remix Station**, all playable from one laptop keyboard with **`ACTIVE`/`PASSIVE`** zero-bleed routing.

---

<details>
<summary><strong>🧪 Developer Commands &amp; Architecture Docs (Click to expand)</strong></summary>

<br />

```sh
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd apps/web && npm run check && npm run verify-wasm && npx playwright test
```

- [`CLAUDE.md`](CLAUDE.md): architecture conventions & test invariants
- [`apps/bridge/README.md`](apps/bridge/README.md): `player5-bridge` CLI flags (`prolink`, `opus`, `sim`, Ableton Link)
- [`docs/adr/`](docs/adr/) & [`docs/protocols/`](docs/protocols/): clean-room protocol & DSP architecture notes

</details>
