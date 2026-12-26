# BioDrift Wellness Studio

**Presage SmartSpectra SDK Challenge: Round 2**

BioDrift is a clean, blue-and-white cross-platform desktop (Windows, macOS, Linux) and Android wellness studio powered by on-device optical analysis, optional Presage SmartSpectra SDK (`3.5.0`), and an offline AI coach.

## Key Features
- **Minimalist 2-Color Logo & Launch Disclaimer:** Opens with a clear non-medical wellness notice (never an API-key wall) and a `?` instructions icon in the header.
- **After-Activity Reports:** Every completed Studio session, Pulse Drift round, Camera Lab scan, and Body Lab calculation opens a structured report saved in the Journal with copy and CSV export.
- **Studio:** Adaptive reading surface whose line spacing, tint, and tempo bar respond live to breathing cadence (`Local Optical` offline mode or `Presage SmartSpectra` automatically when `PRESAGE_API_KEY` is in env / gitignored `.env`).
- **Pulse Drift:** 45-second bio-responsive orb-catching mini-game.
- **Camera Lab (Eye, Skin & Hair):**
  - Eye: blink count & rate (SmartSpectra `metrics.face.blinking` or optical dip estimator), eye shade/light, redness contrast ratio, and eye-rest report.
  - Skin: CIE Lab `ITA°` tone estimate, relative optical melanin index, Sobel texture smoothness (clear vs rough), and localized redness/blemish cluster %.
  - Hair & Head: crown/brow/jaw dark-coverage %, hair shade/length hint, left-right symmetry %, head fullness wellness tips, and honest science notes (DNA/genetics and clinical diagnoses require lab/medical testing).
- **Body Lab:** Height, weight, age, sex, and activity level -> Mifflin-St Jeor **BMR**, **TDEE**, **BMI**, healthy weight range, daily water target, macro split, max heart rate, and zone-2 fat-burn range.
- **Offline AI Coach:** Instant built-in coach with automatic **Ollama** local small-LLM detection (`qwen2.5:0.5b`, `llama3.2:1b`, `gemma3:1b` at `http://127.0.0.1:11434`).

## Desktop Run & Build
```powershell
npm install
npm run build
$env:ELECTRON_RUN_AS_NODE = $null
npm start
```
Installers: `npm run dist:win`, `npm run dist:mac`, `npm run dist:linux`.

## Android (`android/`)
Matches the blue-and-white theme, launch notice, `?` help dialog, After-Activity Reports, `Pulse Drift` game, `Body Lab` BMR/BMI calculator, and offline coach (`com.presagetech:smartspectra:3.5.0`, `minSdk 28`, `compileSdk 36`).
