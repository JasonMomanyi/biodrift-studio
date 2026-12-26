'use strict';

const {
    SmartSpectraSDK,
    ProcessingStatus,
    ValidationCode,
    breathingMetrics,
    cardioMetrics,
} = require('@smartspectra/node-sdk/renderer');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const JOURNAL_KEY = 'biodrift_journal_v1';
const BEST_KEY = 'biodrift_drift_best_v1';
const MAX_JOURNAL = 20;

const PRESETS = {
    reading: {
        seconds: 120,
        kicker: 'ADAPTIVE READING SURFACE',
        title: 'Let your eyes settle into the line ahead.',
        copy: 'As live camera sensing tracks your cadence, this reading sheet automatically adjusts its line spacing, warmth, and tempo bar so faster breathing gently widens the page and slows you down.',
    },
    sprint: {
        seconds: 300,
        kicker: 'CALM FOCUS SPRINT',
        title: 'Hold one clear thought at a time.',
        copy: 'Keep your gaze soft and your shoulders dropped. BioDrift rewards steady respiration by holding the surface in sage calm and keeping your steadiness score high.',
    },
    reset: {
        seconds: 60,
        kicker: 'POSTURE & BREATH RESET',
        title: 'Unclench your jaw and lengthen the exhale.',
        copy: 'Sit tall with both feet flat on the floor. Follow the horizontal horizon bar across the page: glide smoothly forward as you breathe in, then release slowly on the return.',
    },
};

const $ = (id) => document.getElementById(id);
const els = {
    tabs: Array.from(document.querySelectorAll('.tab-btn')),
    panels: {
        studio: $('tab-studio'),
        drift: $('tab-drift'),
        coach: $('tab-coach'),
    },
    presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
    engineChip: $('engine-chip'),
    moodChip: $('mood-chip'),
    notice: $('notice-strip'),
    stage: $('reading-stage'),
    stageKicker: $('stage-kicker'),
    stageHeading: $('stage-heading'),
    stageCopy: $('stage-copy'),
    sessionClock: $('session-clock'),
    tempoFill: $('tempo-fill'),
    tempoCaption: $('tempo-caption'),
    mBr: $('m-br'),
    mHr: $('m-hr'),
    mSteady: $('m-steady'),
    mFps: $('m-fps'),
    sensorState: $('sensor-state'),
    preview: $('preview'),
    camPlaceholder: $('cam-placeholder'),
    cameraSelect: $('camera-select'),
    startBtn: $('start-btn'),
    stopBtn: $('stop-btn'),
    studioWave: $('studio-wave'),
    sampleMeta: $('sample-meta'),
    liveInsight: $('live-insight'),
    gameCanvas: $('drift-canvas'),
    gameStartBtn: $('game-start-btn'),
    gameStopBtn: $('game-stop-btn'),
    gameScore: $('g-score'),
    gameBest: $('g-best'),
    gameMult: $('g-mult'),
    gameHint: $('game-hint'),
    llmBadge: $('llm-badge'),
    ollamaNote: $('ollama-note'),
    coachThread: $('coach-thread'),
    coachForm: $('coach-form'),
    coachInput: $('coach-input'),
    quickBtns: Array.from(document.querySelectorAll('.quick-q')),
    journalList: $('journal-list'),
    exportCsvBtn: $('export-csv-btn'),
    clearLogBtn: $('clear-log-btn'),
};

const state = {
    hasPresage: false,
    apiKey: '',
    ollama: { available: false, model: '' },
    engine: 'idle',
    preset: 'reading',
    sdk: null,
    stream: null,
    opticalTimer: null,
    clockTimer: null,
    sessionEndMs: 0,
    running: false,
    latestBr: null,
    latestHr: null,
    brHistory: [],
    waveHistory: [],
    fpsMarks: [],
    mood: 'Settled',
    tempoPhase: 0,
    tempoAnimId: null,
    game: {
        active: false,
        rafId: null,
        endsAtMs: 0,
        score: 0,
        best: Number(localStorage.getItem(BEST_KEY) || 0),
        streak: 0,
        mult: 1,
        paddleX: 380,
        keys: { left: false, right: false },
        orbs: [],
        lastSpawnMs: 0,
        lastFrameMs: 0,
    },
};

function fmtTime(sec) {
    const clamped = Math.max(0, Math.ceil(sec));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function showNotice(msg) {
    if (!msg) {
        els.notice.classList.add('hidden');
        els.notice.textContent = '';
        return;
    }
    els.notice.textContent = msg;
    els.notice.classList.remove('hidden');
}

function setActiveTab(name) {
    for (const btn of els.tabs) {
        const active = btn.dataset.tab === name;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
    }
    for (const [key, panel] of Object.entries(els.panels)) {
        panel.classList.toggle('active', key === name);
    }
    if (name === 'drift' && !state.game.active) {
        drawDriftIdle();
    }
}

function applyPreset(name) {
    const preset = PRESETS[name] || PRESETS.reading;
    state.preset = name;
    for (const btn of els.presetBtns) {
        btn.classList.toggle('active', btn.dataset.preset === name);
    }
    els.stageKicker.textContent = preset.kicker;
    els.stageHeading.textContent = preset.title;
    els.stageCopy.textContent = preset.copy;
    if (!state.running) {
        els.sessionClock.textContent = fmtTime(preset.seconds);
    }
}

function computeSteadiness() {
    const vals = state.brHistory;
    if (vals.length === 0) return null;
    const recent = vals.slice(-18);
    let sum = 0;
    for (const v of recent) sum += v;
    const avg = sum / recent.length;
    let sq = 0;
    for (const v of recent) sq += (v - avg) * (v - avg);
    const std = Math.sqrt(sq / recent.length);
    const score = Math.round(Math.max(35, Math.min(99, 98 - std * 6 - Math.max(0, avg - 17) * 2.5)));
    return { avg, std, score };
}

function updateAdaptation() {
    const st = computeSteadiness();
    if (!st) {
        state.mood = 'Settled';
        els.moodChip.textContent = 'Settled';
        els.moodChip.className = 'chip sage';
        els.stage.classList.remove('state-warm', 'state-calm');
        els.stageCopy.style.lineHeight = '1.65';
        els.stageCopy.style.letterSpacing = '0px';
        return;
    }

    els.mSteady.textContent = `${st.score}`;
    if (state.latestBr != null) els.mBr.textContent = state.latestBr.toFixed(1);
    if (state.latestHr != null) els.mHr.textContent = state.latestHr.toFixed(0);
    els.sampleMeta.textContent = `${state.brHistory.length} pts`;

    if (st.avg <= 15.5) {
        state.mood = 'Settled';
        els.moodChip.textContent = 'Settled';
        els.moodChip.className = 'chip sage';
        els.stage.classList.add('state-calm');
        els.stage.classList.remove('state-warm');
        els.stageCopy.style.lineHeight = '1.68';
        els.stageCopy.style.letterSpacing = '0.01em';
        els.liveInsight.textContent = 'Smooth rhythm detected. Stay in Deep Reading or collect a x2 bonus in Pulse Drift.';
    } else if (st.avg <= 19.5) {
        state.mood = 'Focused';
        els.moodChip.textContent = 'Focused';
        els.moodChip.className = 'chip amber';
        els.stage.classList.remove('state-warm', 'state-calm');
        els.stageCopy.style.lineHeight = '1.78';
        els.stageCopy.style.letterSpacing = '0.015em';
        els.liveInsight.textContent = 'Balanced pace. Keep your exhale slightly longer than your inhale to deepen steadiness.';
    } else {
        state.mood = 'Restless';
        els.moodChip.textContent = 'Restless';
        els.moodChip.className = 'chip coral';
        els.stage.classList.add('state-warm');
        els.stage.classList.remove('state-calm');
        els.stageCopy.style.lineHeight = '1.92';
        els.stageCopy.style.letterSpacing = '0.025em';
        els.liveInsight.textContent = 'Cadence climbed above baseline. The reading sheet widened automatically — pause for a 60s Posture Reset.';
    }
}

function drawStudioWave() {
    const canvas = els.studioWave;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(110, 104, 93, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
        const y = (h / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }

    const pts = state.waveHistory;
    if (pts.length < 2) return;
    let min = Infinity;
    let max = -Infinity;
    for (const v of pts) {
        if (v < min) min = v;
        if (v > max) max = v;
    }
    const span = max - min < 0.001 ? 1 : max - min;
    ctx.strokeStyle = state.mood === 'Restless' ? '#cf5c3a' : '#1e6b56';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
        const x = (i / (pts.length - 1)) * (w - 14) + 7;
        const norm = (pts[i] - min) / span;
        const y = h - 10 - norm * (h - 20);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();
}

function startTempoLoop() {
    stopTempoLoop();
    let prev = performance.now();
    const step = (now) => {
        if (!state.running) return;
        const dt = (now - prev) / 1000;
        prev = now;
        const cycleSec = state.mood === 'Restless' ? 10 : state.mood === 'Focused' ? 8.5 : 8;
        state.tempoPhase = (state.tempoPhase + dt / cycleSec) % 1;
        const inhale = state.tempoPhase < 0.45;
        const pct = inhale
            ? (state.tempoPhase / 0.45) * 100
            : (1 - (state.tempoPhase - 0.45) / 0.55) * 100;
        els.tempoFill.style.width = `${Math.max(4, Math.min(100, pct))}%`;
        els.tempoCaption.textContent = inhale ? 'Glide in slowly...' : 'Ease out gently...';
        state.tempoAnimId = requestAnimationFrame(step);
    };
    state.tempoAnimId = requestAnimationFrame(step);
}

function stopTempoLoop() {
    if (state.tempoAnimId) {
        cancelAnimationFrame(state.tempoAnimId);
        state.tempoAnimId = null;
    }
    els.tempoFill.style.width = '18%';
    els.tempoCaption.textContent = 'Press Start Camera to adapt live';
}

function loadJournal() {
    try {
        const raw = localStorage.getItem(JOURNAL_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function pushJournal(entry) {
    const items = loadJournal();
    items.unshift(entry);
    try {
        localStorage.setItem(JOURNAL_KEY, JSON.stringify(items.slice(0, MAX_JOURNAL)));
    } catch {}
    renderJournal();
}

function renderJournal() {
    const items = loadJournal();
    els.journalList.innerHTML = '';
    if (items.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted-text';
        p.textContent = 'No sessions logged yet. Complete a reading block or Pulse Drift round.';
        els.journalList.appendChild(p);
        return;
    }
    for (const item of items) {
        const card = document.createElement('div');
        card.className = 'journal-item';
        const row = document.createElement('div');
        row.className = 'row-between';
        const title = document.createElement('strong');
        title.textContent = item.kind;
        const when = document.createElement('span');
        when.className = 'muted-text';
        when.textContent = item.when;
        row.appendChild(title);
        row.appendChild(when);
        const detail = document.createElement('span');
        detail.textContent = item.summary;
        const bar = document.createElement('div');
        bar.className = 'journal-bar';
        const fill = document.createElement('span');
        fill.style.width = `${Math.max(10, Math.min(100, Number(item.score) || 50))}%`;
        bar.appendChild(fill);
        card.appendChild(row);
        card.appendChild(detail);
        card.appendChild(bar);
        els.journalList.appendChild(card);
    }
}

async function refreshCameras() {
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter((d) => d.kind === 'videoinput');
        const current = els.cameraSelect.value;
        els.cameraSelect.innerHTML = '';
        const base = document.createElement('option');
        base.value = '';
        base.textContent = 'Default camera';
        els.cameraSelect.appendChild(base);
        cams.forEach((cam, idx) => {
            const opt = document.createElement('option');
            opt.value = cam.deviceId;
            opt.textContent = cam.label || `Camera ${idx + 1}`;
            els.cameraSelect.appendChild(opt);
        });
        if (current) els.cameraSelect.value = current;
    } catch {}
}

function recordBrSample(value) {
    if (!Number.isFinite(value) || value < 4 || value > 40) return;
    state.latestBr = value;
    state.brHistory.push(value);
    if (state.brHistory.length > 180) state.brHistory.shift();
    updateAdaptation();
}

function pushWaveSample(value) {
    if (!Number.isFinite(value)) return;
    state.waveHistory.push(value);
    if (state.waveHistory.length > 96) state.waveHistory.shift();
    drawStudioWave();
}

function startLocalOptical(stream) {
    state.engine = 'optical';
    els.engineChip.textContent = 'Local Optical Mode';
    els.engineChip.className = 'chip sage';
    els.sensorState.textContent = 'Optical active';

    const video = els.preview;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 48;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    let prevLuma = null;
    let smoothed = 0;
    let lastSign = 0;
    const peakTimes = [];
    let frameCount = 0;
    let lastFpsStamp = performance.now();

    state.opticalTimer = setInterval(() => {
        if (!state.running || !video.videoWidth) return;
        ctx.drawImage(video, 0, 0, 64, 48);
        const chest = ctx.getImageData(16, 26, 32, 18).data;
        let sum = 0;
        for (let i = 0; i < chest.length; i += 4) {
            sum += 0.299 * chest[i] + 0.587 * chest[i + 1] + 0.114 * chest[i + 2];
        }
        const mean = sum / (32 * 18);
        frameCount += 1;
        const now = performance.now();
        if (now - lastFpsStamp >= 1000) {
            els.mFps.textContent = `${Math.round((frameCount * 1000) / (now - lastFpsStamp))}`;
            frameCount = 0;
            lastFpsStamp = now;
        }

        if (prevLuma === null) {
            prevLuma = mean;
            return;
        }
        const delta = mean - prevLuma;
        prevLuma = mean;
        smoothed = smoothed * 0.72 + delta * 0.28;
        pushWaveSample(smoothed * 12);

        const sign = smoothed > 0.04 ? 1 : smoothed < -0.04 ? -1 : lastSign;
        if (lastSign === 1 && sign === -1) {
            if (peakTimes.length === 0 || now - peakTimes[peakTimes.length - 1] > 1800) {
                peakTimes.push(now);
                while (peakTimes.length > 0 && now - peakTimes[0] > 30000) {
                    peakTimes.shift();
                }
                if (peakTimes.length >= 2) {
                    const spanSec = (peakTimes[peakTimes.length - 1] - peakTimes[0]) / 1000;
                    const estBr = ((peakTimes.length - 1) / spanSec) * 60;
                    if (estBr >= 6 && estBr <= 32) {
                        recordBrSample(estBr);
                    }
                }
            }
        }
        lastSign = sign;
    }, 100);
}

async function startPresageSdk(stream) {
    state.engine = 'presage';
    els.engineChip.textContent = 'Presage SmartSpectra';
    els.engineChip.className = 'chip sage';
    els.sensorState.textContent = 'Starting SDK';

    const sdk = new SmartSpectraSDK({
        apiKey: state.apiKey,
        requestedMetrics: [...breathingMetrics, ...cardioMetrics],
        enableAccumulatedOutput: false,
        enableTelemetry: false,
    });
    state.sdk = sdk;

    sdk.on('processingStatus', (status) => {
        if (status === ProcessingStatus.kRunning) els.sensorState.textContent = 'Live rPPG';
        else if (status === ProcessingStatus.kStarting) els.sensorState.textContent = 'Calibrating';
        else if (status === ProcessingStatus.kError) els.sensorState.textContent = 'Fallback ready';
    });

    sdk.on('validationStatus', (code, _ts, hint) => {
        if (code === ValidationCode.kOk) els.sensorState.textContent = 'Tracking';
        else if (hint) els.sensorState.textContent = hint.slice(0, 26);
    });

    sdk.on('frameSentThrough', (sent) => {
        if (!sent) return;
        const now = performance.now();
        state.fpsMarks.push(now);
        while (state.fpsMarks.length > 0 && now - state.fpsMarks[0] > 2000) state.fpsMarks.shift();
        if (state.fpsMarks.length >= 2) {
            const sec = (now - state.fpsMarks[0]) / 1000;
            if (sec > 0.25) els.mFps.textContent = `${Math.round((state.fpsMarks.length - 1) / sec)}`;
        }
    });

    sdk.on('metrics', (buf) => {
        try {
            const m = decodeMetrics(buf);
            if (Array.isArray(m.breathing?.rate) && m.breathing.rate.length > 0) {
                recordBrSample(m.breathing.rate[m.breathing.rate.length - 1].value);
            }
            if (Array.isArray(m.breathing?.upperTrace)) {
                for (const item of m.breathing.upperTrace) {
                    pushWaveSample(item.value);
                }
            }
            if (Array.isArray(m.cardio?.pulseRate) && m.cardio.pulseRate.length > 0) {
                const hr = m.cardio.pulseRate[m.cardio.pulseRate.length - 1].value;
                if (Number.isFinite(hr)) state.latestHr = hr;
            }
        } catch {}
    });

    sdk.on('error', (_code, message) => {
        const current = state.sdk;
        state.sdk = null;
        if (current) {
            current.stop().catch(() => {}).finally(() => {
                try { current.destroy(); } catch {}
            });
        }
        if (state.running && state.stream) {
            showNotice(`Presage unavailable (${message}). Switched seamlessly to Local Optical Mode.`);
            startLocalOptical(state.stream);
        }
    });

    sdk.useMediaStream(stream);
    await sdk.start();
}

async function startCamera() {
    if (state.running) return;
    showNotice('');
    state.running = true;
    state.brHistory.length = 0;
    state.waveHistory.length = 0;
    state.fpsMarks.length = 0;
    state.latestBr = null;
    state.latestHr = null;
    els.mBr.textContent = '--';
    els.mHr.textContent = '--';
    els.mSteady.textContent = '--';
    els.mFps.textContent = '--';
    els.startBtn.disabled = true;
    els.stopBtn.disabled = false;

    const selected = els.cameraSelect.value;
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: selected
                ? { deviceId: { exact: selected }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
                : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
            audio: false,
        });
        state.stream = stream;
        els.preview.srcObject = stream;
        els.camPlaceholder.classList.add('hidden');
        els.preview.play().catch(() => {});
        refreshCameras();

        if (state.hasPresage && state.apiKey) {
            try {
                await startPresageSdk(stream);
            } catch {
                showNotice('Could not connect to Presage service. Running in Local Optical Mode instead.');
                startLocalOptical(stream);
            }
        } else {
            startLocalOptical(stream);
        }

        const preset = PRESETS[state.preset] || PRESETS.reading;
        state.sessionEndMs = Date.now() + preset.seconds * 1000;
        startTempoLoop();
        state.clockTimer = setInterval(() => {
            const left = (state.sessionEndMs - Date.now()) / 1000;
            els.sessionClock.textContent = fmtTime(left);
            if (left <= 0) stopCamera(true);
        }, 250);
    } catch (err) {
        state.running = false;
        els.startBtn.disabled = false;
        els.stopBtn.disabled = true;
        els.sensorState.textContent = 'Unavailable';
        showNotice(`Camera unavailable: ${err.message}. You can still play Pulse Drift or ask the Local Coach.`);
    }
}

function stopCamera(completed = false) {
    state.running = false;
    stopTempoLoop();
    if (state.clockTimer) {
        clearInterval(state.clockTimer);
        state.clockTimer = null;
    }
    if (state.opticalTimer) {
        clearInterval(state.opticalTimer);
        state.opticalTimer = null;
    }
    if (state.sdk) {
        const current = state.sdk;
        state.sdk = null;
        current.stop().catch(() => {}).finally(() => {
            try { current.destroy(); } catch {}
        });
    }
    if (state.stream) {
        for (const t of state.stream.getTracks()) {
            try { t.stop(); } catch {}
        }
        state.stream = null;
    }
    els.preview.srcObject = null;
    els.camPlaceholder.classList.remove('hidden');
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    els.sensorState.textContent = completed ? 'Completed' : 'Standby';

    const st = computeSteadiness();
    if (st) {
        pushJournal({
            kind: `Studio · ${state.preset}`,
            summary: `Avg ${st.avg.toFixed(1)} BR/m · Steadiness ${st.score} · ${state.mood}`,
            score: st.score,
            when: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
    }
}

function syncDriftCanvasSize() {
    const c = els.gameCanvas;
    const rect = c.getBoundingClientRect();
    const targetW = Math.max(320, Math.round(rect.width || 960));
    const targetH = Math.max(260, Math.round(rect.height || 390));
    if (c.width !== targetW || c.height !== targetH) {
        c.width = targetW;
        c.height = targetH;
    }
}

function drawDriftIdle() {
    syncDriftCanvasSize();
    const c = els.gameCanvas;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(30, 107, 86, 0.14)';
    ctx.lineWidth = 1.5;
    for (let y = 70; y < h; y += 70) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }

    ctx.fillStyle = '#1e6b56';
    ctx.font = 'bold 24px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Press Play 45s Round', w / 2, h / 2 - 8);
    ctx.fillStyle = '#6e685d';
    ctx.font = '14px "Trebuchet MS", sans-serif';
    ctx.fillText('Catch sage orbs. Avoid coral spikes. Steady breath widens your collector.', w / 2, h / 2 + 20);
}

function startDriftGame() {
    stopDriftGame(false);
    syncDriftCanvasSize();
    const g = state.game;
    g.active = true;
    g.score = 0;
    g.streak = 0;
    g.mult = 1;
    g.orbs = [];
    g.paddleX = els.gameCanvas.width / 2;
    g.endsAtMs = Date.now() + 45000;
    g.lastSpawnMs = 0;
    g.lastFrameMs = performance.now();
    els.gameScore.textContent = '0';
    els.gameMult.textContent = 'x1';
    els.gameStartBtn.disabled = true;
    els.gameStopBtn.disabled = false;

    const renderFrame = (now) => {
        if (!g.active) return;
        const dt = Math.min(0.05, Math.max(0.008, (now - g.lastFrameMs) / 1000));
        g.lastFrameMs = now;
        const calmBonus = state.mood === 'Settled' ? 1.25 : state.mood === 'Focused' ? 1.05 : 0.85;
        const speedFactor = state.mood === 'Restless' ? 1.28 : 0.92;

        if (g.keys.left) g.paddleX -= 460 * dt;
        if (g.keys.right) g.paddleX += 460 * dt;
        const paddleW = Math.round(92 * calmBonus);
        g.paddleX = Math.max(paddleW / 2, Math.min(els.gameCanvas.width - paddleW / 2, g.paddleX));

        const spawnGap = state.mood === 'Restless' ? 620 : 760;
        if (g.lastSpawnMs === 0 || now - g.lastSpawnMs > spawnGap) {
            g.lastSpawnMs = now;
            const bad = Math.random() < 0.24;
            g.orbs.push({
                x: 30 + Math.random() * (els.gameCanvas.width - 60),
                y: 28,
                r: bad ? 12 : 14 * calmBonus,
                vy: (130 + Math.random() * 85) * speedFactor,
                bad,
            });
        }

        const c = els.gameCanvas;
        const ctx = c.getContext('2d');
        const w = c.width;
        const h = c.height;
        ctx.clearRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(30, 107, 86, 0.1)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 24) {
            const y = h - 90 + Math.sin(now / 900 + x / 110) * 14;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();

        const paddleY = h - 38;
        const left = g.paddleX - paddleW / 2;
        const right = g.paddleX + paddleW / 2;

        for (let i = g.orbs.length - 1; i >= 0; i--) {
            const orb = g.orbs[i];
            orb.y += orb.vy * dt;
            ctx.beginPath();
            ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
            ctx.fillStyle = orb.bad ? '#cf5c3a' : '#1e6b56';
            ctx.fill();

            const hit = orb.y + orb.r >= paddleY && orb.y - orb.r <= paddleY + 14 && orb.x >= left && orb.x <= right;
            if (hit) {
                if (orb.bad) {
                    g.streak = 0;
                    g.mult = 1;
                    g.score = Math.max(0, g.score - 15);
                } else {
                    g.streak += 1;
                    g.mult = Math.min(5, 1 + Math.floor(g.streak / 3) + (state.mood === 'Settled' ? 1 : 0));
                    g.score += 10 * g.mult;
                }
                g.orbs.splice(i, 1);
                els.gameScore.textContent = String(g.score);
                els.gameMult.textContent = `x${g.mult}`;
            } else if (orb.y > h + 30) {
                g.orbs.splice(i, 1);
            }
        }

        ctx.fillStyle = '#1e1c18';
        ctx.beginPath();
        ctx.roundRect(left, paddleY, paddleW, 13, 7);
        ctx.fill();

        const secLeft = Math.max(0, (g.endsAtMs - Date.now()) / 1000);
        ctx.fillStyle = '#6e685d';
        ctx.font = 'bold 14px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`TIME ${fmtTime(secLeft)}   STATE ${state.mood.toUpperCase()}`, 16, 26);

        if (secLeft <= 0) {
            stopDriftGame(true);
            return;
        }
        g.rafId = requestAnimationFrame(renderFrame);
    };
    renderFrame(performance.now());
}

function stopDriftGame(saveScore = false) {
    const g = state.game;
    if (g.rafId) {
        cancelAnimationFrame(g.rafId);
        g.rafId = null;
    }
    if (!g.active && !saveScore) return;
    g.active = false;
    els.gameStartBtn.disabled = false;
    els.gameStopBtn.disabled = true;

    if (saveScore && g.score > 0) {
        if (g.score > g.best) {
            g.best = g.score;
            localStorage.setItem(BEST_KEY, String(g.best));
        }
        els.gameBest.textContent = String(g.best);
        pushJournal({
            kind: 'Pulse Drift Game',
            summary: `Score ${g.score} · Best ${g.best} · ${state.mood}`,
            score: Math.min(100, Math.round((g.score / Math.max(100, g.best)) * 100)),
            when: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
        els.gameHint.textContent = `Round complete — scored ${g.score}! Best: ${g.best}.`;
    }
    drawDriftIdle();
}

function buildCoachReply(question) {
    const q = question.toLowerCase();
    const st = computeSteadiness();
    if (q.includes('game') || q.includes('drift') || q.includes('score')) {
        return `Your best Pulse Drift score is ${state.game.best}. Start the camera on Studio first and keep breathing under 16 breaths/min — Settled mode widens both the collector and orbs while adding a bonus multiplier.`;
    }
    if (q.includes('reset') || q.includes('calm') || q.includes('stress')) {
        return 'Drop your shoulders, breathe in quietly through the nose for 4 seconds, pause 1 second, then exhale slowly for 6 seconds. Repeat 8 times on the Posture Reset preset to bring your cadence down smoothly.';
    }
    if (st) {
        return `Current cadence averages ${st.avg.toFixed(1)} breaths/min with a steadiness score of ${st.score}/100 (${state.mood}). ${st.avg <= 16 ? 'You are well paced for deep reading or creative work.' : 'Aim for a softer, longer exhale over the next 2 minutes.'}`;
    }
    const last = loadJournal()[0];
    if (last) {
        return `Your most recent logged entry is "${last.kind}" (${last.summary}). Run a 2-minute Deep Reading block to refresh your live cadence metrics.`;
    }
    return 'Start the camera in Studio to capture your cadence, or play a 45-second Pulse Drift round. I keep all analysis strictly local on this device.';
}

function appendBubble(role, text, meta = '') {
    const div = document.createElement('div');
    div.className = `bubble ${role}`;
    div.textContent = text;
    if (meta) {
        const span = document.createElement('span');
        span.className = 'bubble-meta';
        span.textContent = meta;
        div.appendChild(span);
    }
    els.coachThread.appendChild(div);
    els.coachThread.scrollTop = els.coachThread.scrollHeight;
}

async function handleCoachQuestion(prompt) {
    const clean = prompt.trim();
    if (!clean) return;
    appendBubble('user', clean);
    els.coachInput.value = '';

    const st = computeSteadiness();
    const context = st
        ? `avg_br=${st.avg.toFixed(1)}, steadiness=${st.score}, mood=${state.mood}, best_game=${state.game.best}`
        : `no live samples yet, best_game=${state.game.best}`;

    try {
        const res = await window.biodrift.askCoach({ prompt: clean, context });
        if (res && res.text) {
            appendBubble('bot', res.text, res.source);
            return;
        }
    } catch {}
    appendBubble('bot', buildCoachReply(clean), 'Built-in Local Coach');
}

function buildCsv() {
    const rows = ['Kind,Summary,Score,Time'];
    for (const item of loadJournal()) {
        const esc = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
        rows.push([esc(item.kind), esc(item.summary), esc(item.score), esc(item.when)].join(','));
    }
    return rows.join('\n');
}

els.tabs.forEach((btn) => btn.addEventListener('click', () => setActiveTab(btn.dataset.tab)));
els.presetBtns.forEach((btn) => btn.addEventListener('click', () => applyPreset(btn.dataset.preset)));
els.startBtn.addEventListener('click', startCamera);
els.stopBtn.addEventListener('click', () => stopCamera(false));
els.gameStartBtn.addEventListener('click', startDriftGame);
els.gameStopBtn.addEventListener('click', () => stopDriftGame(true));
els.coachForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCoachQuestion(els.coachInput.value);
});
els.quickBtns.forEach((btn) => btn.addEventListener('click', () => handleCoachQuestion(btn.dataset.q)));
els.clearLogBtn.addEventListener('click', () => {
    localStorage.removeItem(JOURNAL_KEY);
    renderJournal();
});
els.exportCsvBtn.addEventListener('click', async () => {
    const res = await window.biodrift.saveCsv(buildCsv());
    if (res?.saved) showNotice(`Journal exported to ${res.filePath}`);
});

els.gameCanvas.addEventListener('mousemove', (e) => {
    const rect = els.gameCanvas.getBoundingClientRect();
    if (rect.width > 0) {
        state.game.paddleX = ((e.clientX - rect.left) / rect.width) * els.gameCanvas.width;
    }
});
window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') state.game.keys.left = true;
    if (e.key === 'ArrowRight') state.game.keys.right = true;
});
window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft') state.game.keys.left = false;
    if (e.key === 'ArrowRight') state.game.keys.right = false;
});

window.addEventListener('beforeunload', () => {
    stopCamera(false);
    stopDriftGame(false);
});

async function init() {
    els.gameBest.textContent = String(state.game.best);
    renderJournal();
    drawStudioWave();
    drawDriftIdle();
    applyPreset('reading');
    refreshCameras();

    if (window.biodrift) {
        const status = await window.biodrift.getStatus();
        state.hasPresage = Boolean(status?.hasPresage);
        state.apiKey = state.hasPresage ? await window.biodrift.getApiKey() : '';
        state.ollama = status?.ollama || { available: false, model: '' };
        els.engineChip.textContent = state.hasPresage ? 'Presage Ready' : 'Local Optical Ready';
        if (state.ollama.available) {
            els.llmBadge.textContent = `Local LLM · ${state.ollama.model}`;
            els.llmBadge.className = 'chip sage';
            els.ollamaNote.textContent = `Ollama connected (${state.ollama.model}) · Offline`;
        } else {
            els.llmBadge.textContent = 'Built-in Local Coach';
            els.ollamaNote.textContent = 'Offline coach active · Optional Ollama auto-detect';
        }
    }
}

init();
