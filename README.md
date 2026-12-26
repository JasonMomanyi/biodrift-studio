# BioDrift Studio

**Presage SmartSpectra SDK Challenge: Round 2 (Games, Productivity & Performance)**

BioDrift is a warm, editorial, cross-platform studio (Windows, macOS, Linux, Android) that transforms real-time camera breathing signals into an adaptive reading surface, a bio-responsive mini-game, and an offline AI coach.

## Highlights
- **Zero API-Key Wall on Launch:** Opens directly into the studio with zero hardcoded keys in source.
- **Dual Camera Engine:**
  - **Local Optical Mode (offline, no key required):** Estimates breathing cadence and waveform directly on-device using webcam luminance deltas.
  - **Presage SmartSpectra Mode (automatic):** Upgrades seamlessly to live rPPG breathing and pulse metrics whenever `PRESAGE_API_KEY` is provided in environment or a gitignored `.env` file (`local.properties` on Android).
- **Three Distinct Workspaces:**
  1. **Studio:** Adaptive reading sheet that widens line spacing, shifts warmth, and paces a horizontal tempo bar with your live cadence (`Settled` / `Focused` / `Restless`).
  2. **Pulse Drift:** Playable 45-second calm-reflex game where steady breathing widens your collector and orbs while boosting your multiplier.
  3. **Coach & Log:** Offline built-in AI coach with optional **Ollama local small LLM** auto-detection (`qwen2.5:0.5b`, `llama3.2:1b`, `gemma3:1b` at `http://127.0.0.1:11434` — zero API keys), plus a session journal with CSV export.

## Optional Local Small LLM (Entry-Level PC)
Install [Ollama](https://ollama.com/) and pull a tiny model if desired:
```bash
ollama pull qwen2.5:0.5b
```
BioDrift detects it automatically in the background; otherwise the built-in offline coach answers instantaneously with zero downloads.

## Desktop Setup
```powershell
npm install
npm run build
$env:ELECTRON_RUN_AS_NODE = $null
npm start
```
Package installers: `npm run dist:win`, `npm run dist:mac`, `npm run dist:linux`.

## Android Setup (`android/`)
Open `android/` in Android Studio (or push to GitHub so `android.yml` builds `BioDrift-debug.apk`).
Uses `com.presagetech:smartspectra:3.5.0`, `minSdk 28`, `compileSdk 36`, Kotlin `2.2.10`.
