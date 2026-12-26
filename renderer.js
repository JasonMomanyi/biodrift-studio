'use strict';

const {
    SmartSpectraSDK,
    ProcessingStatus,
    ValidationCode,
    breathingMetrics,
    cardioMetrics,
} = require('@smartspectra/node-sdk/renderer');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');
const {
    computeSteadiness,
    classifyMood,
    computeDriftParams,
    buildStudioReport,
} = require('./core');

const JOURNAL_KEY = 'biodrift_journal_v3';
const BEST_KEY = 'biodrift_drift_best_v3';
const SKIP_NOTICE_KEY = 'biodrift_skip_notice_v2';
const MAX_JOURNAL = 24;

const PRESETS = {
    reading: {
        seconds: 60,
        kicker: 'ADAPTIVE FOCUS SURFACE',
        title: 'Steady your breath and let the page breathe with you.',
        copy: 'Connect your Presage SmartSpectra camera session to adapt line spacing, tint, and the horizontal tempo bar to your live breathing rate and pulse.',
    },
    sprint: {
        seconds: 180,
        kicker: 'CALM FOCUS SPRINT',
        title: 'Stay relaxed, shoulders low, attention clear.',
        copy: 'Keep your gaze soft and jaw unclenched. BioDrift tracks live cadence steadiness and creates an After Activity Report when your sprint finishes.',
    },
    reset: {
        seconds: 45,
        kicker: 'QUICK BREATH RESET',
        title: 'Ease out slowly on every exhale.',
        copy: 'Follow the horizontal blue bar smoothly across the card. Gentle, longer exhales help settle elevated breathing.',
    },
};

const $ = (id) => document.getElementById(id);

const els = {
    disclaimerModal: $('disclaimer-modal'),
    skipDisclaimerCheck: $('skip-disclaimer-check'),
    disclaimerAcceptBtn: $('disclaimer-accept-btn'),
    settingsModal: $('settings-modal'),
    settingsCloseBtn: $('settings-close-btn'),
    settingsKeyInput: $('settings-key-input'),
    settingsEnvPaths: $('settings-env-paths'),
    settingsSaveBtn: $('settings-save-btn'),
    settingsClearBtn: $('settings-clear-btn'),
    helpBtn: $('help-btn'),
    helpModal: $('help-modal'),
    helpCloseBtn: $('help-close-btn'),
    reportModal: $('report-modal'),
    reportCloseBtn: $('report-close-btn'),
    reportDoneBtn: $('report-done-btn'),
    reportCopyBtn: $('report-copy-btn'),
    reportTitle: $('report-title'),
    reportMeta: $('report-meta'),
    reportMetrics: $('report-metrics'),
    reportFindings: $('report-findings'),
    reportAdvice: $('report-advice'),
    tabs: Array.from(document.querySelectorAll('.tab-btn')),
    panels: {
        drift: $('tab-drift'),
        studio: $('tab-studio'),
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
    studioProgressFill: $('studio-progress-fill'),
    studioProgressLabel: $('studio-progress-label'),
    cameraSelect: $('camera-select'),
    startBtn: $('start-btn'),
    stopBtn: $('stop-btn'),
    studioWave: $('studio-wave'),
    sampleMeta: $('sample-meta'),
    liveInsight: $('live-insight'),
    gameCanvas: $('drift-canvas'),
    gameCamBtn: $('game-cam-btn'),
    gameDemoBtn: $('game-demo-btn'),
    gameStartBtn: $('game-start-btn'),
    gameStopBtn: $('game-stop-btn'),
    gameBr: $('g-br'),
    gameHr: $('g-hr'),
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
    envPaths: [],
    ollama: { available: false, model: '' },
    preset: 'reading',
    sdk: null,
    stream: null,
    demoTimer: null,
    clockTimer: null,
    sessionEndMs: 0,
    running: false,
    isDemo: false,
    latestBr: null,
    latestHr: null,
    brHistory: [],
    waveHistory: [],
    fpsMarks: [],
    mood: 'Standby',
    tempoPhase: 0,
    tempoAnimId: null,
    lastReportText: '',
    game: {
        active: false,
        rafId: null,
        endsAtMs: 0,
        score: 0,
        best: Number(localStorage.getItem(BEST_KEY) || 0),
        streak: 0,
        mult: 1,
        paddleX: 480,
        keys: { left: false, right: false },
        orbs: [],
        lastSpawnMs: 0,
        lastFrameMs: 0,
    },
};

function fmtTime(sec) {
    const clamped = Math.max(0, Math.ceil(sec));
    return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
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

function openReport(report) {
    els.reportTitle.textContent = report.title;
    els.reportMeta.textContent = `${report.kind} · ${report.when}`;
    els.reportMetrics.innerHTML = '';
    for (const m of report.metrics || []) {
        const tile = document.createElement('div');
        tile.className = 'result-tile';
        const k = document.createElement('span');
        k.className = 'kicker';
        k.textContent = m.label;
        const v = document.createElement('strong');
        v.className = 'metric-num';
        v.style.fontSize = '1.05rem';
        v.textContent = m.value;
        tile.appendChild(k);
        tile.appendChild(v);
        els.reportMetrics.appendChild(tile);
    }
    els.reportFindings.innerHTML = '';
    for (const line of report.findings || []) {
        const p = document.createElement('div');
        p.textContent = `• ${line}`;
        els.reportFindings.appendChild(p);
    }
    els.reportAdvice.textContent = report.advice || '';
    state.lastReportText = [
        `BioDrift Report | ${report.title}`,
        `${report.kind} (${report.when})`,
        ...(report.metrics || []).map((m) => `${m.label}: ${m.value}`),
        ...(report.findings || []).map((f) => `* ${f}`),
        `Advice: ${report.advice || ''}`,
        'Note: Wellness and game experience only, not medical advice.',
    ].join('\n');
    els.reportModal.classList.remove('hidden');
}

function updateEngineChip() {
    if (state.isDemo) {
        els.engineChip.textContent = 'Demo Mode (Simulated)';
        els.engineChip.className = 'chip chip-btn warn';
    } else if (state.hasPresage) {
        els.engineChip.textContent = state.running ? 'Presage Live' : 'Presage Ready';
        els.engineChip.className = 'chip chip-btn blue';
    } else {
        els.engineChip.textContent = 'Setup Presage Key';
        els.engineChip.className = 'chip chip-btn';
    }
}

function resetLiveMetrics() {
    state.latestBr = null;
    state.latestHr = null;
    state.brHistory.length = 0;
    state.waveHistory.length = 0;
    state.fpsMarks.length = 0;
    state.mood = 'Standby';
    els.mBr.textContent = '0';
    els.mHr.textContent = '0';
    els.mSteady.textContent = '0';
    els.mFps.textContent = '0';
    els.gameBr.textContent = '0';
    els.gameHr.textContent = '0';
    els.sampleMeta.textContent = '0 pts';
    els.moodChip.textContent = 'Standby';
    els.moodChip.className = 'chip blue';
    els.stage.classList.remove('state-warm', 'state-calm');
    els.stageCopy.style.lineHeight = '1.65';
    drawStudioWave();
}

function updateAdaptation() {
    const st = computeSteadiness(state.brHistory);
    if (!st) {
        state.mood = 'Standby';
        els.moodChip.textContent = 'Standby';
        els.moodChip.className = 'chip blue';
        return;
    }

    const mood = classifyMood(st.avg);
    state.mood = mood;
    els.mSteady.textContent = String(st.score);
    if (state.latestBr != null) {
        const brTxt = state.latestBr.toFixed(1);
        els.mBr.textContent = brTxt;
        els.gameBr.textContent = brTxt;
    }
    if (state.latestHr != null) {
        const hrTxt = state.latestHr.toFixed(0);
        els.mHr.textContent = hrTxt;
        els.gameHr.textContent = hrTxt;
    }
    els.sampleMeta.textContent = `${state.brHistory.length} pts`;
    els.moodChip.textContent = state.isDemo ? `${mood} (Demo)` : mood;

    if (mood === 'Settled') {
        els.moodChip.className = 'chip blue';
        els.stage.classList.add('state-calm');
        els.stage.classList.remove('state-warm');
        els.stageCopy.style.lineHeight = '1.68';
        els.liveInsight.textContent = 'Calm breathing detected. Pulse Drift collector widened with bonus multiplier.';
    } else if (mood === 'Focused') {
        els.moodChip.className = 'chip blue';
        els.stage.classList.remove('state-warm', 'state-calm');
        els.stageCopy.style.lineHeight = '1.78';
        els.liveInsight.textContent = 'Balanced pace. Smooth exhales raise steadiness and game score multiplier.';
    } else {
        els.moodChip.className = 'chip warn';
        els.stage.classList.add('state-warm');
        els.stage.classList.remove('state-calm');
        els.stageCopy.style.lineHeight = '1.9';
        els.liveInsight.textContent = 'Elevated cadence. Line spacing widened automatically. Try a Quick Reset.';
    }
}

function drawStudioWave() {
    const c = els.studioWave;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(24, 96, 168, 0.14)';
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
    ctx.strokeStyle = state.mood === 'Elevated' ? '#b9382c' : '#1860a8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
        const x = (i / (pts.length - 1)) * (w - 14) + 7;
        const y = h - 10 - ((pts[i] - min) / span) * (h - 20);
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
        const cycleSec = state.mood === 'Elevated' ? 10 : 8;
        state.tempoPhase = (state.tempoPhase + dt / cycleSec) % 1;
        const inhale = state.tempoPhase < 0.45;
        const pct = inhale ? (state.tempoPhase / 0.45) * 100 : (1 - (state.tempoPhase - 0.45) / 0.55) * 100;
        els.tempoFill.style.width = `${Math.max(4, Math.min(100, pct))}%`;
        els.tempoCaption.textContent = inhale ? 'Inhale gently...' : 'Exhale smoothly...';
        state.tempoAnimId = requestAnimationFrame(step);
    };
    state.tempoAnimId = requestAnimationFrame(step);
}

function stopTempoLoop() {
    if (state.tempoAnimId) {
        cancelAnimationFrame(state.tempoAnimId);
        state.tempoAnimId = null;
    }
    els.tempoFill.style.width = '20%';
    els.tempoCaption.textContent = 'Start Live Camera or Demo Mode to begin';
}

function setActiveTab(name) {
    for (const btn of els.tabs) {
        btn.classList.toggle('active', btn.dataset.tab === name);
    }
    for (const [key, panel] of Object.entries(els.panels)) {
        panel.classList.toggle('active', key === name);
    }
    if (name === 'drift' && !state.game.active) drawDriftIdle();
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
    if (!state.running) els.sessionClock.textContent = fmtTime(preset.seconds);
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

function saveJournalReport(report) {
    const entry = {
        ...report,
        when: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    const items = loadJournal();
    items.unshift(entry);
    try {
        localStorage.setItem(JOURNAL_KEY, JSON.stringify(items.slice(0, MAX_JOURNAL)));
    } catch {}
    renderJournal();
    return entry;
}

function renderJournal() {
    const items = loadJournal();
    els.journalList.innerHTML = '';
    if (items.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted-text';
        p.textContent = 'No reports yet. Complete an activity to generate one.';
        els.journalList.appendChild(p);
        return;
    }
    for (const item of items) {
        const card = document.createElement('div');
        card.className = 'journal-item';
        const row = document.createElement('div');
        row.className = 'row-between';
        const title = document.createElement('strong');
        title.textContent = item.title;
        const viewBtn = document.createElement('button');
        viewBtn.className = 'btn-outline compact';
        viewBtn.type = 'button';
        viewBtn.textContent = 'Report';
        viewBtn.addEventListener('click', () => openReport(item));
        row.appendChild(title);
        row.appendChild(viewBtn);
        const detail = document.createElement('span');
        detail.textContent = `${item.summary || item.kind} · ${item.when}`;
        const bar = document.createElement('div');
        bar.className = 'journal-bar';
        const fill = document.createElement('span');
        fill.style.width = `${Math.max(0, Math.min(100, Number(item.score) || 0))}%`;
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

function setRunningButtons(active) {
    els.startBtn.disabled = active;
    els.stopBtn.disabled = !active;
    els.gameCamBtn.textContent = active && !state.isDemo ? 'Stop Camera' : 'Start Live Camera';
    els.gameDemoBtn.textContent = active && state.isDemo ? 'Stop Demo' : 'Try Demo Mode';
}

function stopSdkSafe() {
    if (!state.sdk) return;
    const cur = state.sdk;
    state.sdk = null;
    cur.stop().catch(() => {}).finally(() => {
        try { cur.destroy(); } catch {}
    });
}

function stopStreamSafe() {
    if (state.stream) {
        for (const t of state.stream.getTracks()) {
            try { t.stop(); } catch {}
        }
        state.stream = null;
    }
    els.preview.srcObject = null;
    els.camPlaceholder.classList.remove('hidden');
}

function startClock() {
    if (state.clockTimer) clearInterval(state.clockTimer);
    const preset = PRESETS[state.preset] || PRESETS.reading;
    const totalSec = preset.seconds;
    state.sessionEndMs = Date.now() + totalSec * 1000;
    els.studioProgressFill.style.width = '0%';
    els.studioProgressLabel.textContent = 'Session progress: 0%';
    els.clockTimer = setInterval(() => {
        const left = Math.max(0, (state.sessionEndMs - Date.now()) / 1000);
        const pct = Math.round(Math.max(0, Math.min(100, ((totalSec - left) / totalSec) * 100)));
        els.studioProgressFill.style.width = `${pct}%`;
        els.studioProgressLabel.textContent = `Session progress: ${pct}%`;
        els.sessionClock.textContent = fmtTime(left);
        if (left <= 0) stopSession(true);
    }, 250);
}

function startDemoMode() {
    if (state.running && state.isDemo) {
        stopSession(true);
        return;
    }
    stopSession(false);
    showNotice('Demo Mode active: simulated breathing and pulse values are driving the UI and Pulse Drift (no camera required).');
    resetLiveMetrics();
    state.running = true;
    state.isDemo = true;
    updateEngineChip();
    setRunningButtons(true);
    els.sensorState.textContent = 'Simulated Demo';
    els.mFps.textContent = '30';

    let t = 0;
    state.demoTimer = setInterval(() => {
        if (!state.running || !state.isDemo) return;
        t += 0.35;
        const simBr = 14 + Math.sin(t * 0.45) * 4.2;
        const simHr = 68 + Math.sin(t * 0.32) * 16;
        state.latestBr = simBr;
        state.latestHr = simHr;
        state.brHistory.push(simBr);
        if (state.brHistory.length > 180) state.brHistory.shift();
        state.waveHistory.push(Math.sin(t * 1.4));
        if (state.waveHistory.length > 96) state.waveHistory.shift();
        drawStudioWave();
        updateAdaptation();
    }, 350);

    startTempoLoop();
    startClock();
}

async function startLivePresage() {
    if (state.running && !state.isDemo) {
        stopSession(true);
        return;
    }
    if (!state.hasPresage || !state.apiKey) {
        openSettingsModal();
        showNotice('Add a Presage API key to stream live breathing and pulse, or click Try Demo Mode to preview.');
        return;
    }

    stopSession(false);
    showNotice('');
    resetLiveMetrics();
    state.running = true;
    state.isDemo = false;
    updateEngineChip();
    setRunningButtons(true);
    els.sensorState.textContent = 'Starting SDK';

    try {
        const selected = els.cameraSelect.value;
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
            else if (status === ProcessingStatus.kError) els.sensorState.textContent = 'Error';
        });

        sdk.on('validationStatus', (code, _ts, hint) => {
            if (code === ValidationCode.kOk) els.sensorState.textContent = 'Tracking';
            else if (hint) els.sensorState.textContent = hint.slice(0, 28);
        });

        sdk.on('frameSentThrough', (sent) => {
            if (!sent) return;
            const now = performance.now();
            state.fpsMarks.push(now);
            while (state.fpsMarks.length > 0 && now - state.fpsMarks[0] > 2000) state.fpsMarks.shift();
            if (state.fpsMarks.length >= 2) {
                const sec = (now - state.fpsMarks[0]) / 1000;
                if (sec > 0.25) els.mFps.textContent = String(Math.round((state.fpsMarks.length - 1) / sec));
            }
        });

        sdk.on('metrics', (buf) => {
            try {
                const m = decodeMetrics(buf);
                if (Array.isArray(m.breathing?.rate) && m.breathing.rate.length > 0) {
                    const v = m.breathing.rate[m.breathing.rate.length - 1].value;
                    if (Number.isFinite(v)) {
                        state.latestBr = v;
                        state.brHistory.push(v);
                        if (state.brHistory.length > 180) state.brHistory.shift();
                    }
                }
                if (Array.isArray(m.breathing?.upperTrace)) {
                    for (const item of m.breathing.upperTrace) {
                        if (Number.isFinite(item.value)) {
                            state.waveHistory.push(item.value);
                            if (state.waveHistory.length > 96) state.waveHistory.shift();
                        }
                    }
                    drawStudioWave();
                }
                if (Array.isArray(m.cardio?.pulseRate) && m.cardio.pulseRate.length > 0) {
                    const hr = m.cardio.pulseRate[m.cardio.pulseRate.length - 1].value;
                    if (Number.isFinite(hr)) state.latestHr = hr;
                }
                updateAdaptation();
            } catch {}
        });

        sdk.on('error', (_code, msg) => {
            showNotice(`Presage error: ${msg}`);
            stopSession(false);
        });

        sdk.useMediaStream(stream);
        await sdk.start();
        startTempoLoop();
        startClock();
    } catch (err) {
        stopSdkSafe();
        stopStreamSafe();
        state.running = false;
        state.isDemo = false;
        updateEngineChip();
        setRunningButtons(false);
        els.sensorState.textContent = 'Unavailable';
        showNotice(`Live sensing could not start: ${err.message}. Check your Presage key or click Try Demo Mode.`);
    }
}

function stopSession(showReport = false) {
    const wasRunning = state.running;
    const wasDemo = state.isDemo;
    const st = computeSteadiness(state.brHistory);
    const hrSnap = state.latestHr;

    state.running = false;
    state.isDemo = false;
    stopTempoLoop();
    if (state.clockTimer) {
        clearInterval(state.clockTimer);
        state.clockTimer = null;
    }
    if (state.demoTimer) {
        clearInterval(state.demoTimer);
        state.demoTimer = null;
    }
    stopSdkSafe();
    stopStreamSafe();
    els.studioProgressFill.style.width = showReport && st ? '100%' : '0%';
    els.studioProgressLabel.textContent = showReport && st ? 'Session progress: 100%' : 'Session progress: 0%';
    els.sensorState.textContent = showReport && st ? 'Complete' : 'Standby';
    setRunningButtons(false);
    updateEngineChip();

    if (wasRunning && showReport) {
        const presetLabel = state.preset === 'reset' ? 'Quick Reset' : state.preset === 'sprint' ? 'Calm Sprint' : 'Deep Reading';
        const report = saveJournalReport(buildStudioReport(presetLabel, st, hrSnap, wasDemo));
        openReport(report);
    }

    resetLiveMetrics();
}

function syncDriftCanvasSize() {
    const c = els.gameCanvas;
    const rect = c.getBoundingClientRect();
    const tw = Math.max(320, Math.round(rect.width || 960));
    const th = Math.max(260, Math.round(rect.height || 390));
    if (c.width !== tw || c.height !== th) {
        c.width = tw;
        c.height = th;
    }
}

function drawDriftIdle() {
    syncDriftCanvasSize();
    const c = els.gameCanvas;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(24, 96, 168, 0.14)';
    ctx.lineWidth = 1.5;
    for (let y = 70; y < h; y += 70) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }
    ctx.fillStyle = '#1860a8';
    ctx.font = 'bold 24px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Press Play 45s Round', w / 2, h / 2 - 10);
    ctx.fillStyle = '#556c85';
    ctx.font = '14px "Segoe UI", sans-serif';
    ctx.fillText('Breathing cadence widens your paddle. Pulse rate drives orb speed and wave rhythm.', w / 2, h / 2 + 20);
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

    const frame = (now) => {
        if (!g.active) return;
        const dt = Math.min(0.05, Math.max(0.008, (now - g.lastFrameMs) / 1000));
        g.lastFrameMs = now;
        const params = computeDriftParams(state.mood, state.latestHr);

        if (g.keys.left) g.paddleX -= 480 * dt;
        if (g.keys.right) g.paddleX += 480 * dt;
        const paddleW = params.paddleWidth;
        g.paddleX = Math.max(paddleW / 2, Math.min(els.gameCanvas.width - paddleW / 2, g.paddleX));

        if (g.lastSpawnMs === 0 || now - g.lastSpawnMs > params.spawnGapMs) {
            g.lastSpawnMs = now;
            const bad = Math.random() < 0.24;
            g.orbs.push({
                x: 32 + Math.random() * (els.gameCanvas.width - 64),
                y: 26,
                r: bad ? 12 : params.orbRadius,
                vy: (130 + Math.random() * 80) * params.orbSpeedFactor,
                bad,
            });
        }

        const c = els.gameCanvas;
        const ctx = c.getContext('2d');
        const w = c.width;
        const h = c.height;
        ctx.clearRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(24, 96, 168, 0.16)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 20) {
            const y = h - 92 + Math.sin(now * 0.002 + x * params.waveFreq) * params.waveAmp;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();

        const py = h - 38;
        const left = g.paddleX - paddleW / 2;
        const right = g.paddleX + paddleW / 2;
        for (let i = g.orbs.length - 1; i >= 0; i--) {
            const o = g.orbs[i];
            o.y += o.vy * dt;
            ctx.beginPath();
            ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
            ctx.fillStyle = o.bad ? '#b9382c' : '#1860a8';
            ctx.fill();

            if (o.y + o.r >= py && o.y - o.r <= py + 14 && o.x >= left && o.x <= right) {
                if (o.bad) {
                    g.streak = 0;
                    g.mult = 1;
                    g.score = Math.max(0, g.score - 15);
                } else {
                    g.streak += 1;
                    g.mult = Math.min(5, 1 + Math.floor(g.streak / 3) + params.multBonus);
                    g.score += 10 * g.mult;
                }
                g.orbs.splice(i, 1);
                els.gameScore.textContent = String(g.score);
                els.gameMult.textContent = `x${g.mult}`;
            } else if (o.y > h + 30) {
                g.orbs.splice(i, 1);
            }
        }

        const pulseGlow = params.pulseRateHz > 0
            ? 0.25 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(now * 0.001 * Math.PI * 2 * params.pulseRateHz), 2)
            : 0;
        if (pulseGlow > 0) {
            ctx.strokeStyle = `rgba(24, 96, 168, ${pulseGlow.toFixed(2)})`;
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.roundRect(left - 4, py - 4, paddleW + 8, 21, 10);
            ctx.stroke();
        }

        ctx.fillStyle = '#102a43';
        ctx.beginPath();
        ctx.roundRect(left, py, paddleW, 13, 7);
        ctx.fill();

        const leftSec = Math.max(0, (g.endsAtMs - Date.now()) / 1000);
        const hrLabel = Number.isFinite(state.latestHr) ? `${Math.round(state.latestHr)} BPM` : 'No Pulse';
        const modeLabel = state.isDemo ? 'DEMO' : state.running ? 'PRESAGE' : 'MANUAL';
        ctx.fillStyle = '#556c85';
        ctx.font = 'bold 13px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`TIME ${fmtTime(leftSec)}   MODE ${modeLabel}   STATE ${state.mood.toUpperCase()}   PULSE ${hrLabel}`, 16, 26);

        if (leftSec <= 0) {
            stopDriftGame(true);
            return;
        }
        g.rafId = requestAnimationFrame(frame);
    };
    frame(performance.now());
}

function stopDriftGame(saveReport = false) {
    const g = state.game;
    if (g.rafId) {
        cancelAnimationFrame(g.rafId);
        g.rafId = null;
    }
    if (!g.active && !saveReport) return;
    g.active = false;
    els.gameStartBtn.disabled = false;
    els.gameStopBtn.disabled = true;

    if (saveReport) {
        if (g.score > g.best) {
            g.best = g.score;
            localStorage.setItem(BEST_KEY, String(g.best));
        }
        els.gameBest.textContent = String(g.best);
        const sourceLabel = state.isDemo ? 'Demo Mode (Simulated)' : state.running ? 'Live Presage' : 'Manual (No Sensor)';
        const report = saveJournalReport({
            title: 'Pulse Drift | Game Round',
            kind: sourceLabel,
            summary: `Score ${g.score} · Best ${g.best} · ${state.mood}`,
            score: Math.min(100, Math.round((g.score / Math.max(100, g.best)) * 100)),
            metrics: [
                { label: 'Score', value: String(g.score) },
                { label: 'Best', value: String(g.best) },
                { label: 'Breath State', value: state.mood },
            ],
            findings: [
                `Signal source: ${sourceLabel}.`,
                `Latest pulse: ${Number.isFinite(state.latestHr) ? `${Math.round(state.latestHr)} BPM` : 'No pulse data'}.`,
                `Combo multiplier reached x${g.mult}.`,
            ],
            advice: state.running
                ? 'Keep exhales calm to widen your collector while pulse rate sets wave speed.'
                : 'Start Live Camera (Presage) or Demo Mode before playing so breathing and pulse drive gameplay.',
        });
        openReport(report);
    }
    drawDriftIdle();
}

function buildCoachReply(question) {
    const q = question.toLowerCase();
    const st = computeSteadiness(state.brHistory);
    if (q.includes('game') || q.includes('how') || q.includes('pulse')) {
        return 'Breathing cadence widens your Pulse Drift paddle and adds a multiplier bonus when you stay Settled. Live pulse rate drives the wave frequency, orb drop speed, and collector glow.';
    }
    if (q.includes('pacing') || q.includes('calm') || q.includes('tip')) {
        return 'Sit comfortably with your shoulders relaxed. Breathe in gently for 4 seconds and ease out slowly for 6 seconds to settle your rhythm.';
    }
    if (st) {
        return `Latest cadence averages ${st.avg.toFixed(1)} BR/min (steadiness ${st.score}/100, ${state.mood}${state.isDemo ? ', simulated demo' : ''}).${Number.isFinite(state.latestHr) ? ` Pulse is ${Math.round(state.latestHr)} BPM.` : ''}`;
    }
    const last = loadJournal()[0];
    if (last) {
        return `Last report: ${last.title} (${last.summary}). Run Start Live Camera or Try Demo Mode to gather fresh data.`;
    }
    return 'Connect your Presage API key using the top chip to stream real breathing and pulse metrics, or click Try Demo Mode to test Pulse Drift right away.';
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

async function handleCoach(prompt) {
    const clean = prompt.trim();
    if (!clean) return;
    appendBubble('user', clean);
    els.coachInput.value = '';
    const st = computeSteadiness(state.brHistory);
    const context = `mood=${state.mood}, avgBr=${st ? st.avg.toFixed(1) : 'none'}, hr=${Number.isFinite(state.latestHr) ? Math.round(state.latestHr) : 'none'}, best_game=${state.game.best}, demo=${state.isDemo}`;
    try {
        const res = await window.biodrift.askCoach({ prompt: clean, context });
        if (res?.text) {
            appendBubble('bot', res.text, res.source);
            return;
        }
    } catch {}
    appendBubble('bot', buildCoachReply(clean), 'Built in Coach');
}

function buildCsv() {
    const rows = ['Title,Kind,Summary,Score,Time'];
    const esc = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    for (const item of loadJournal()) {
        rows.push([esc(item.title), esc(item.kind), esc(item.summary), esc(item.score), esc(item.when)].join(','));
    }
    return rows.join('\n');
}

function openSettingsModal() {
    els.settingsKeyInput.value = state.apiKey || '';
    if (state.envPaths.length > 0) {
        els.settingsEnvPaths.textContent = `Also reads PRESAGE_API_KEY from environment or: ${state.envPaths.join('  |  ')}`;
    }
    els.settingsModal.classList.remove('hidden');
}

els.disclaimerAcceptBtn.addEventListener('click', () => {
    if (els.skipDisclaimerCheck.checked) localStorage.setItem(SKIP_NOTICE_KEY, '1');
    els.disclaimerModal.classList.add('hidden');
});
els.engineChip.addEventListener('click', openSettingsModal);
els.settingsCloseBtn.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
els.settingsSaveBtn.addEventListener('click', async () => {
    const key = els.settingsKeyInput.value.trim();
    const res = await window.biodrift.saveApiKey(key);
    state.apiKey = key;
    state.hasPresage = Boolean(res?.hasPresage);
    updateEngineChip();
    els.settingsModal.classList.add('hidden');
    showNotice(state.hasPresage ? 'Presage API key saved locally. Click Start Live Camera to begin.' : 'Presage key cleared.');
});
els.settingsClearBtn.addEventListener('click', async () => {
    els.settingsKeyInput.value = '';
    await window.biodrift.saveApiKey('');
    state.apiKey = '';
    state.hasPresage = false;
    updateEngineChip();
    showNotice('Presage key cleared.');
});

els.helpBtn.addEventListener('click', () => els.helpModal.classList.remove('hidden'));
els.helpCloseBtn.addEventListener('click', () => els.helpModal.classList.add('hidden'));
els.reportCloseBtn.addEventListener('click', () => els.reportModal.classList.add('hidden'));
els.reportDoneBtn.addEventListener('click', () => els.reportModal.classList.add('hidden'));
els.reportCopyBtn.addEventListener('click', () => {
    navigator.clipboard?.writeText(state.lastReportText).catch(() => {});
    els.reportCopyBtn.textContent = 'Copied!';
    setTimeout(() => { els.reportCopyBtn.textContent = 'Copy Summary'; }, 1400);
});

els.tabs.forEach((btn) => btn.addEventListener('click', () => setActiveTab(btn.dataset.tab)));
els.presetBtns.forEach((btn) => btn.addEventListener('click', () => applyPreset(btn.dataset.preset)));
els.startBtn.addEventListener('click', startLivePresage);
els.stopBtn.addEventListener('click', () => stopSession(true));
els.gameCamBtn.addEventListener('click', startLivePresage);
els.gameDemoBtn.addEventListener('click', startDemoMode);
els.gameStartBtn.addEventListener('click', startDriftGame);
els.gameStopBtn.addEventListener('click', () => stopDriftGame(true));
els.coachForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCoach(els.coachInput.value);
});
els.quickBtns.forEach((btn) => btn.addEventListener('click', () => handleCoach(btn.dataset.q)));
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
    if (e.key === 'Escape') {
        els.helpModal.classList.add('hidden');
        els.reportModal.classList.add('hidden');
        els.settingsModal.classList.add('hidden');
    }
    if (e.key === 'ArrowLeft') state.game.keys.left = true;
    if (e.key === 'ArrowRight') state.game.keys.right = true;
});
window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft') state.game.keys.left = false;
    if (e.key === 'ArrowRight') state.game.keys.right = false;
});
window.addEventListener('beforeunload', () => {
    stopSession(false);
    stopDriftGame(false);
});

async function init() {
    if (localStorage.getItem(SKIP_NOTICE_KEY) === '1') {
        els.disclaimerModal.classList.add('hidden');
    }
    els.gameBest.textContent = String(state.game.best);
    renderJournal();
    drawStudioWave();
    drawDriftIdle();
    applyPreset('reading');
    refreshCameras();

    if (window.biodrift) {
        const status = await window.biodrift.getStatus();
        state.hasPresage = Boolean(status?.hasPresage);
        state.envPaths = Array.isArray(status?.envPaths) ? status.envPaths : [];
        state.apiKey = state.hasPresage ? await window.biodrift.getApiKey() : '';
        state.ollama = status?.ollama || { available: false, model: '' };
        updateEngineChip();
        if (state.ollama.available) {
            els.llmBadge.textContent = `Local LLM · ${state.ollama.model}`;
            els.llmBadge.className = 'chip blue';
            els.ollamaNote.textContent = `Ollama ready (${state.ollama.model}) · On device processing`;
        }
    }
}

init();
