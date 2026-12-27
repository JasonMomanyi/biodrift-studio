# BioDrift

**Presage SmartSpectra SDK Challenge: Round 2 (Game Category)**

BioDrift is a desktop bio-responsive game and breathing studio built with **Presage SmartSpectra SDK (`3.5.0`)**. Your live **breathing rate** and **pulse rate** directly drive **Pulse Drift**, a 45-second arcade orb-catching game.

## How It Responds to Live Signals

- **Breathing rate (`BR/min`)** sets your **state** (`Settled`, `Focused`, `Elevated`), scaling the collector paddle width, orb catch radius, and flow multiplier.
- **Pulse rate (`BPM`)** controls **orb speed**, **spawn cadence**, **wave sway**, and the **live pulse glow ring** on the collector paddle.
- **Studio** gives you a live breathing meter, session timer, and an honest post-session report (if no live samples were recorded, it reports `No live data recorded` with score `0`).
- **Demo Mode** is clearly labelled (`DEMO MODE (simulated)`) so anyone without a key or webcam can test the game mechanics without mistaking simulated values for real biometric data.

## Presage SmartSpectra API Key Setup

No API keys are bundled in this repository or in any public installer/APK.

1. Sign up for a free key from the Presage SmartSpectra developer portal.
2. Provide your key silently on desktop (no API-key prompt or popup appears in the UI):
   - **Environment variable:** Set `PRESAGE_API_KEY` before starting the app.
   - **`.env` file (gitignored):** Put `PRESAGE_API_KEY=your_key_here` in either:
     - the project folder (`.env`) when running from source, or
     - your OS user data folder (`%APPDATA%\BioDrift\.env` on Windows, `~/Library/Application Support/BioDrift/.env` on macOS, `~/.config/BioDrift/.env` on Linux) for packaged installers.

## Local AI Coach (Ollama)

BioDrift uses **Ollama** (optional local small LLM such as `qwen2.5:0.5b` or `llama3.2:1b` on `127.0.0.1:11434`) for the **Coach & Log** assistant with zero API keys. If Ollama is not running, the built-in coach answers automatically. Note that Ollama powers coaching text only; live camera breathing and pulse measurements require the Presage SmartSpectra SDK.

## Platform Note for Judges

Use the **desktop app** (Windows, macOS, or Linux) to test live Presage SmartSpectra signals with your own API key. Public Android APK builds do not embed a private `PRESAGE_API_KEY`.

## Consent and Data Handling

- **Camera activation:** The camera starts only when you click **Start Live Camera**.
- **On-device frame processing:** Video frames are processed locally in memory by the Presage SmartSpectra SDK (`3.5.0`) to extract breathing and pulse metrics. No raw video is recorded, saved to disk, or uploaded by BioDrift.
- **Network authentication:** When running in live Presage mode, the SDK connects to Presage servers to validate your API key and subscription. Frame processing itself happens locally on the device.
- **Telemetry opt-out:** BioDrift initializes SmartSpectra with `enableTelemetry: false`.
- **Non-medical notice:** BioDrift is a wellness game and breathing experience. It is not a medical device and does not diagnose, treat, cure, or prevent any condition.

## Setup, Test, and Build (Desktop)

Requires Node.js 20+ (24 LTS recommended).

```powershell
npm install
npm test
npm run build
npm start
```

On Windows PowerShell inside VS Code/terminals where `ELECTRON_RUN_AS_NODE` may be set, clear it first:

```powershell
$env:ELECTRON_RUN_AS_NODE = $null
npm start
```

Package installers:

```powershell
npm run dist:win
npm run dist:mac
npm run dist:linux
```

## Android (`android/`)

An Android companion project is included under `android/` (`com.presagetech:smartspectra:3.5.0`, `minSdk 28`, `compileSdk 36`). To build locally with live Presage support, add `PRESAGE_API_KEY=your_key_here` to `android/local.properties` (gitignored).

## License

MIT — see [LICENSE](LICENSE).
