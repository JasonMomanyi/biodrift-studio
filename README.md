# CalmSync Focus Gate

**Presage SmartSpectra SDK Challenge: Round 2 Submission (Productivity & Wellness)**

CalmSync Focus Gate is a lightweight, cross-platform desktop (Windows, macOS, Linux) and Android app that turns real-time contactless breathing signals into an adaptive focus and micro-reset companion.

## Highlights
- **Adaptive Focus State Engine:** Classifies live breathing rate into `Deep Flow` (<= 16 BR/min), `Steady` (17-20 BR/min), or `Elevated Load` (> 20 BR/min), with an 8-second (4s inhale / 4s exhale) pacer ring and Flow Score %.
- **Fast on Low-End Hardware:** Native `<canvas>` sparklines (desktop) and hardware-accelerated `SignalGraphView` (Android) with zero heavy charting dependencies.
- **Privacy & Key Safety:** Zero hardcoded API keys in source. Users enter their Presage key on the consent screen (stored locally), SDK telemetry is opted out on desktop (`enableTelemetry: false`), and raw video is never saved or uploaded.
- **Leak-Free Error Handling:** Live FPS pill (`frameSentThrough`), camera selector dropdown (Auto exposure lock or specific camera / DroidCam), explicit error hints per SDK error code, and immediate stream/pump teardown on error.

## Desktop Setup (Windows, macOS, Linux)
```powershell
cd JASON
npm install
npm run build
```

Launch in PowerShell (clear `ELECTRON_RUN_AS_NODE` if using a VS Code / integrated terminal):
```powershell
$env:ELECTRON_RUN_AS_NODE = $null
npm start
```

### Build Installers Locally
- Windows (`.exe`): `npm run dist:win`
- macOS (`.dmg`): `npm run dist:mac`
- Linux (`.AppImage`): `npm run dist:linux`

## Android Setup (`JASON/android/`)
Uses `com.presagetech:smartspectra:3.5.0`, `minSdk 28`, `compileSdk 36`, Kotlin `2.2.10`, and native CameraX `PreviewView`.
1. Open `JASON/android` in Android Studio (or build in CI).
2. Optional: set `PRESAGE_API_KEY=...` in `android/local.properties` or enter it in the app's consent gate on first launch.
3. Run on a physical Android 9+ device (arm64 recommended; emulators cannot measure rPPG).

## GitHub Actions CI/CD
Inside `JASON/.github/workflows/`:
- `desktop.yml` — Matrix builds Windows `.exe`, macOS `.dmg`, and Linux `.AppImage` on push/PR/tag.
- `android.yml` — Builds `CalmSync-Focus-Gate-debug.apk` on push/PR/tag (no secrets required; users enter their API key in-app).
- Push a version tag (for example `git tag v1.0.0 && git push origin v1.0.0`) to automatically attach all installers and the APK to a GitHub Release.
