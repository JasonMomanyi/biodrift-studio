'use strict';

const {
    SmartSpectraSDK,
    ProcessingStatus,
    ValidationCode,
    breathingMetrics,
    cardioMetrics,
    faceMetrics,
} = require('@smartspectra/node-sdk/renderer');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const JOURNAL_KEY = 'biodrift_journal_v2';
const BEST_KEY = 'biodrift_drift_best_v2';
const BODY_KEY = 'biodrift_body_v1';
const SKIP_NOTICE_KEY = 'biodrift_skip_notice_v1';
const MAX_JOURNAL = 24;

const PRESETS = {
    reading: {
        seconds: 60,
        kicker: 'ADAPTIVE FOCUS SURFACE',
        title: 'Steady your breath and let the page breathe with you.',
        copy: 'As live camera sensing tracks your breathing rhythm, line spacing, tint, and the horizontal tempo bar adapt automatically to help keep you calm and clear-headed.',
    },
    sprint: {
        seconds: 180,
        kicker: 'CALM FOCUS SPRINT',
        title: 'Stay relaxed, shoulders low, attention clear.',
        copy: 'Keep your gaze soft and jaw unclenched. BioDrift tracks cadence steadiness and produces an After-Activity Report when your sprint finishes.',
    },
    reset: {
        seconds: 45,
        kicker: 'QUICK BREATH RESET',
        title: 'Ease out slowly on every exhale.',
        copy: 'Follow the horizontal blue bar smoothly across the card. Gentle, longer exhales help bring elevated breathing back toward a calm baseline.',
    },
};

const $ = (id) => document.getElementById(id);

const els = {
    disclaimerModal: $('disclaimer-modal'),
    skipDisclaimerCheck: $('skip-disclaimer-check'),
    disclaimerAcceptBtn: $('disclaimer-accept-btn'),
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
        studio: $('tab-studio'),
        drift: $('tab-drift'),
        lab: $('tab-lab'),
        body: $('tab-body'),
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
    gameStartBtn: $('game-start-btn'),
    gameStopBtn: $('game-stop-btn'),
    gameScore: $('g-score'),
    gameBest: $('g-best'),
    gameMult: $('g-mult'),
    gameHint: $('game-hint'),
    labPreview: $('lab-preview'),
    labCamPlaceholder: $('lab-cam-placeholder'),
    labProgressPct: $('lab-progress-pct'),
    labProgressFill: $('lab-progress-fill'),
    labProgressText: $('lab-progress-text'),
    labCamBtn: $('lab-cam-btn'),
    labScanBtn: $('lab-scan-btn'),
    labBlinks: $('lab-blinks'),
    labEyeColor: $('lab-eye-color'),
    labVessel: $('lab-vessel'),
    labEyeReport: $('lab-eye-report'),
    labSkinTone: $('lab-skin-tone'),
    labMelanin: $('lab-melanin'),
    labAcne: $('lab-acne'),
    labTexture: $('lab-texture'),
    labSkinRec: $('lab-skin-rec'),
    labHairTone: $('lab-hair-tone'),
    labHairDist: $('lab-hair-dist'),
    labHeadSym: $('lab-head-sym'),
    labHeadFat: $('lab-head-fat'),
    labHairNote: $('lab-hair-note'),
    bodyForm: $('body-form'),
    bodyResetBtn: $('body-reset-btn'),
    bHeight: $('b-height'),
    bWeight: $('b-weight'),
    bAge: $('b-age'),
    bSex: $('b-sex'),
    bActivity: $('b-activity'),
    rBmr: $('r-bmr'),
    rTdee: $('r-tdee'),
    rBmi: $('r-bmi'),
    rBmiCat: $('r-bmi-cat'),
    rWater: $('r-water'),
    rRange: $('r-range'),
    rMacros: $('r-macros'),
    rMaxHr: $('r-maxhr'),
    rZone2: $('r-zone2'),
    rTip: $('r-tip'),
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
    preset: 'reading',
    sdk: null,
    stream: null,
    opticalTimer: null,
    clockTimer: null,
    sessionEndMs: 0,
    startedAtMs: 0,
    running: false,
    latestBr: null,
    latestHr: null,
    brHistory: [],
    waveHistory: [],
    fpsMarks: [],
    blinkCount: 0,
    prevBlinkDetected: false,
    lastBlinkTs: -1,
    prevEyeLuma: null,
    lastOptBlinkMs: 0,
    mood: 'Settled',
    tempoPhase: 0,
    tempoAnimId: null,
    lastReportText: '',
    lastScan: null,
    scanRunning: false,
    bodyMetrics: null,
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
    els.reportAdvice.textContent = report.advice || 'Keep building steady daily wellness habits.';
    state.lastReportText = [
        `BioDrift Report | ${report.title}`,
        `${report.kind} (${report.when})`,
        ...(report.metrics || []).map((m) => `${m.label}: ${m.value}`),
        ...(report.findings || []).map((f) => `* ${f}`),
        `Advice: ${report.advice || ''}`,
        'Note: Wellness estimate only, not medical advice.',
    ].join('\n');
    els.reportModal.classList.remove('hidden');
}

function setActiveTab(name) {
    for (const btn of els.tabs) {
        btn.classList.toggle('active', btn.dataset.tab === name);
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
    const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    const std = Math.sqrt(recent.reduce((s, v) => s + (v - avg) * (v - avg), 0) / recent.length);
    const score = Math.round(Math.max(35, Math.min(99, 98 - std * 6 - Math.max(0, avg - 17) * 2.5)));
    return { avg, std, score };
}

function updateAdaptation() {
    const st = computeSteadiness();
    if (!st) {
        state.mood = 'Settled';
        els.moodChip.textContent = 'Settled';
        els.moodChip.className = 'chip blue';
        els.stage.classList.remove('state-warm', 'state-calm');
        els.stageCopy.style.lineHeight = '1.65';
        return;
    }

    els.mSteady.textContent = String(st.score);
    if (state.latestBr != null) els.mBr.textContent = state.latestBr.toFixed(1);
    if (state.latestHr != null) els.mHr.textContent = state.latestHr.toFixed(0);
    els.sampleMeta.textContent = `${state.brHistory.length} pts`;

    if (st.avg <= 15.5) {
        state.mood = 'Settled';
        els.moodChip.textContent = 'Settled';
        els.moodChip.className = 'chip blue';
        els.stage.classList.add('state-calm');
        els.stage.classList.remove('state-warm');
        els.stageCopy.style.lineHeight = '1.68';
        els.liveInsight.textContent = 'Smooth breathing cadence detected. Ideal state for reading or Pulse Drift.';
    } else if (st.avg <= 19.5) {
        state.mood = 'Focused';
        els.moodChip.textContent = 'Focused';
        els.moodChip.className = 'chip blue';
        els.stage.classList.remove('state-warm', 'state-calm');
        els.stageCopy.style.lineHeight = '1.78';
        els.liveInsight.textContent = 'Balanced pace. Lengthen exhales slightly to raise steadiness.';
    } else {
        state.mood = 'Restless';
        els.moodChip.textContent = 'Restless';
        els.moodChip.className = 'chip warn';
        els.stage.classList.add('state-warm');
        els.stage.classList.remove('state-calm');
        els.stageCopy.style.lineHeight = '1.9';
        els.liveInsight.textContent = 'Cadence elevated. Page spacing widened automatically. Try a Quick Reset.';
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
    ctx.strokeStyle = state.mood === 'Restless' ? '#b9382c' : '#1860a8';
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
        const cycleSec = state.mood === 'Restless' ? 10 : 8;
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
    els.tempoCaption.textContent = 'Click Start Camera to adapt live';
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
        p.textContent = 'No reports yet. Complete any activity to generate one.';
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
        fill.style.width = `${Math.max(10, Math.min(100, Number(item.score) || 70))}%`;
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

function updateBlinkUi() {
    const mins = state.startedAtMs > 0 ? Math.max(0.1, (Date.now() - state.startedAtMs) / 60000) : 0;
    const rate = mins > 0 ? Math.round(state.blinkCount / mins) : 0;
    els.labBlinks.textContent = mins > 0 ? `${state.blinkCount} · ${rate} /min` : String(state.blinkCount);
}

function startLocalOptical() {
    els.engineChip.textContent = 'Local Optical';
    els.engineChip.className = 'chip blue';
    els.sensorState.textContent = 'Optical active';

    const video = els.preview;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 48;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    let prevLuma = null;
    let smoothed = 0;
    let lastSign = 0;
    const peaks = [];
    let frames = 0;
    let fpsStamp = performance.now();

    state.opticalTimer = setInterval(() => {
        if (!state.running || !video.videoWidth) return;
        ctx.drawImage(video, 0, 0, 64, 48);

        const chest = ctx.getImageData(16, 26, 32, 18).data;
        let sum = 0;
        for (let i = 0; i < chest.length; i += 4) {
            sum += 0.299 * chest[i] + 0.587 * chest[i + 1] + 0.114 * chest[i + 2];
        }
        const mean = sum / (32 * 18);

        const eye = ctx.getImageData(20, 14, 24, 8).data;
        let eSum = 0;
        for (let i = 0; i < eye.length; i += 4) {
            eSum += 0.299 * eye[i] + 0.587 * eye[i + 1] + 0.114 * eye[i + 2];
        }
        const eMean = eSum / (24 * 8);
        const now = performance.now();
        if (state.prevEyeLuma !== null && state.prevEyeLuma - eMean > 4.2 && now - state.lastOptBlinkMs > 380) {
            state.blinkCount += 1;
            state.lastOptBlinkMs = now;
            updateBlinkUi();
        }
        state.prevEyeLuma = state.prevEyeLuma === null ? eMean : state.prevEyeLuma * 0.6 + eMean * 0.4;

        frames += 1;
        if (now - fpsStamp >= 1000) {
            els.mFps.textContent = String(Math.round((frames * 1000) / (now - fpsStamp)));
            frames = 0;
            fpsStamp = now;
        }

        if (prevLuma === null) {
            prevLuma = mean;
            return;
        }
        smoothed = smoothed * 0.72 + (mean - prevLuma) * 0.28;
        prevLuma = mean;
        state.waveHistory.push(smoothed * 12);
        if (state.waveHistory.length > 96) state.waveHistory.shift();
        drawStudioWave();

        const sign = smoothed > 0.04 ? 1 : smoothed < -0.04 ? -1 : lastSign;
        if (lastSign === 1 && sign === -1 && (peaks.length === 0 || now - peaks[peaks.length - 1] > 1800)) {
            peaks.push(now);
            while (peaks.length > 0 && now - peaks[0] > 30000) peaks.shift();
            if (peaks.length >= 2) {
                const span = (peaks[peaks.length - 1] - peaks[0]) / 1000;
                const estBr = ((peaks.length - 1) / span) * 60;
                if (estBr >= 6 && estBr <= 32) {
                    state.latestBr = estBr;
                    state.brHistory.push(estBr);
                    if (state.brHistory.length > 180) state.brHistory.shift();
                    updateAdaptation();
                }
            }
        }
        lastSign = sign;
    }, 100);
}

async function startPresageSdk(stream) {
    els.engineChip.textContent = 'Presage Live';
    els.engineChip.className = 'chip blue';
    els.sensorState.textContent = 'Starting SDK';

    const sdk = new SmartSpectraSDK({
        apiKey: state.apiKey,
        requestedMetrics: [...breathingMetrics, ...cardioMetrics, ...faceMetrics],
        enableAccumulatedOutput: false,
        enableTelemetry: false,
    });
    state.sdk = sdk;

    sdk.on('processingStatus', (status) => {
        if (status === ProcessingStatus.kRunning) els.sensorState.textContent = 'Live rPPG';
        else if (status === ProcessingStatus.kStarting) els.sensorState.textContent = 'Calibrating';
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
                    updateAdaptation();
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
            if (Array.isArray(m.face?.blinking)) {
                for (const b of m.face.blinking) {
                    const ts = typeof b.timestamp === 'number' ? b.timestamp : Number(b.timestamp || 0);
                    if (ts <= state.lastBlinkTs) continue;
                    state.lastBlinkTs = ts;
                    const d = Boolean(b.detected);
                    if (d && !state.prevBlinkDetected) state.blinkCount += 1;
                    state.prevBlinkDetected = d;
                }
                updateBlinkUi();
            }
        } catch {}
    });

    sdk.on('error', (_code, msg) => {
        const cur = state.sdk;
        state.sdk = null;
        if (cur) cur.stop().catch(() => {}).finally(() => { try { cur.destroy(); } catch {} });
        if (state.running && state.stream) {
            showNotice(`Presage unavailable (${msg}). Switched to Local Optical mode.`);
            startLocalOptical();
        }
    });

    sdk.useMediaStream(stream);
    await sdk.start();
}

async function startCamera() {
    if (state.running) return;
    showNotice('');
    state.running = true;
    state.startedAtMs = Date.now();
    state.brHistory.length = 0;
    state.waveHistory.length = 0;
    state.fpsMarks.length = 0;
    state.latestBr = null;
    state.latestHr = null;
    state.blinkCount = 0;
    state.prevBlinkDetected = false;
    state.lastBlinkTs = -1;
    state.prevEyeLuma = null;
    els.mBr.textContent = '0';
    els.mHr.textContent = '0';
    els.mSteady.textContent = '0';
    els.mFps.textContent = '0';
    els.studioProgressFill.style.width = '0%';
    els.studioProgressLabel.textContent = 'Session progress: 0%';
    els.startBtn.disabled = true;
    els.stopBtn.disabled = false;
    els.labCamBtn.textContent = 'Stop Camera';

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
        els.labPreview.srcObject = stream;
        els.labCamPlaceholder.classList.add('hidden');
        els.labPreview.play().catch(() => {});
        refreshCameras();

        if (state.hasPresage && state.apiKey) {
            try {
                await startPresageSdk(stream);
            } catch {
                showNotice('Presage offline. Using Local Optical mode.');
                startLocalOptical();
            }
        } else {
            startLocalOptical();
        }

        const preset = PRESETS[state.preset] || PRESETS.reading;
        const totalSec = preset.seconds;
        state.sessionEndMs = Date.now() + totalSec * 1000;
        startTempoLoop();
        state.clockTimer = setInterval(() => {
            const left = Math.max(0, (state.sessionEndMs - Date.now()) / 1000);
            const pct = Math.round(Math.max(0, Math.min(100, ((totalSec - left) / totalSec) * 100)));
            els.studioProgressFill.style.width = `${pct}%`;
            els.studioProgressLabel.textContent = `Session progress: ${pct}%`;
            els.sessionClock.textContent = fmtTime(left);
            if (left <= 0) stopCamera(true);
        }, 250);
    } catch (err) {
        state.running = false;
        els.startBtn.disabled = false;
        els.stopBtn.disabled = true;
        els.labCamBtn.textContent = 'Start Camera';
        els.sensorState.textContent = 'Unavailable';
        showNotice(`Camera unavailable: ${err.message}. Pulse Drift, Body Lab, and Coach remain fully usable.`);
    }
}

function stopCamera(showReport = false) {
    const wasRunning = state.running;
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
        const cur = state.sdk;
        state.sdk = null;
        cur.stop().catch(() => {}).finally(() => { try { cur.destroy(); } catch {} });
    }
    if (state.stream) {
        for (const t of state.stream.getTracks()) {
            try { t.stop(); } catch {}
        }
        state.stream = null;
    }
    els.preview.srcObject = null;
    els.camPlaceholder.classList.remove('hidden');
    els.labPreview.srcObject = null;
    els.labCamPlaceholder.classList.remove('hidden');
    els.studioProgressFill.style.width = showReport ? '100%' : '0%';
    els.studioProgressLabel.textContent = showReport ? 'Session progress: 100%' : 'Session progress: 0%';
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    els.labCamBtn.textContent = 'Start Camera';
    els.sensorState.textContent = showReport ? 'Complete' : 'Standby';

    if (wasRunning && showReport) {
        const st = computeSteadiness();
        const report = saveJournalReport({
            title: `Studio | ${state.preset === 'reset' ? 'Quick Reset' : state.preset === 'sprint' ? 'Calm Sprint' : 'Deep Reading'}`,
            kind: 'Breathing & Focus Session',
            summary: st ? `Avg ${st.avg.toFixed(1)} BR/m · Steadiness ${st.score}` : 'Session completed',
            score: st ? st.score : 65,
            metrics: [
                { label: 'Avg Cadence', value: st ? `${st.avg.toFixed(1)} BR/m` : 'Pending' },
                { label: 'Steadiness', value: st ? `${st.score}/100` : 'Pending' },
                { label: 'Blinks', value: String(state.blinkCount) },
            ],
            findings: [
                `Detected mood state: ${state.mood}.`,
                state.latestHr != null ? `Latest pulse: ${state.latestHr.toFixed(0)} BPM.` : 'Pulse requires Presage mode in bright lighting.',
                `Blink count during session: ${state.blinkCount}.`,
            ],
            advice: st && st.avg > 19
                ? 'Breathing stayed elevated. Try 2 minutes of 4s inhale / 6s exhale and step away from the screen briefly.'
                : 'Steady rhythm recorded. Good condition for focused work or reading.',
        });
        openReport(report);
    }
}

function rgbToLab(r, g, b) {
    const lin = (c) => {
        const v = c / 255;
        return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
    };
    const rl = lin(r);
    const gl = lin(g);
    const bl = lin(b);
    const x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
    const y = (rl * 0.2126 + gl * 0.7152 + bl * 0.0722);
    const z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(x);
    const fy = f(y);
    const fz = f(z);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

function samplePatch(ctx, x, y, w, h) {
    const data = ctx.getImageData(x, y, w, h).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let lumaSum = 0;
    let redRatioSum = 0;
    const n = w * h;
    for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        lumaSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        redRatioSum += (data[i] + 1) / (data[i + 1] + 1);
    }
    return { r: r / n, g: g / n, b: b / n, luma: lumaSum / n, redRatio: redRatioSum / n, data, w, h };
}

function setLabProgress(pct, text) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    els.labProgressFill.style.width = `${clamped}%`;
    els.labProgressPct.textContent = `${clamped}%`;
    if (text) els.labProgressText.textContent = text;
}

async function runOpticalScan() {
    if (state.scanRunning) return;
    state.scanRunning = true;
    els.labScanBtn.disabled = true;
    showNotice('');

    try {
        if (!state.running) {
            setLabProgress(10, 'Starting camera for optical scan...');
            await startCamera();
        }
        const waitStart = Date.now();
        while (state.running && (!els.preview.videoWidth || !els.preview.videoHeight) && Date.now() - waitStart < 3000) {
            await new Promise((r) => setTimeout(r, 120));
        }
        const video = els.preview;
        if (!video || !video.videoWidth) {
            setLabProgress(0, 'Camera unavailable. Check camera access and try again.');
            return;
        }

        const steps = [
            { pct: 25, msg: 'Checking eye brightness and blink rate...' },
            { pct: 55, msg: 'Sampling skin tone (ITA°) and texture smoothness...' },
            { pct: 82, msg: 'Measuring hair coverage and head symmetry...' },
            { pct: 100, msg: 'Scan complete. Opening After Activity Report...' },
        ];
        for (const step of steps) {
            setLabProgress(step.pct, step.msg);
            await new Promise((r) => setTimeout(r, 550));
        }

        const cw = 192;
        const ch = 144;
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, cw, ch);

        const eyeBand = samplePatch(ctx, 60, 44, 72, 18);
        const skin = samplePatch(ctx, 68, 64, 56, 36);
        const crown = samplePatch(ctx, 56, 8, 80, 26);
        const jaw = samplePatch(ctx, 68, 102, 56, 26);
        const leftHalf = samplePatch(ctx, 48, 36, 48, 72);
        const rightHalf = samplePatch(ctx, 96, 36, 48, 72);

        const lab = rgbToLab(skin.r, skin.g, skin.b);
        const ita = Math.atan2(lab.L - 50, lab.b || 0.01) * (180 / Math.PI);
        const skinTone = ita > 55 ? 'Very Light' : ita > 41 ? 'Light' : ita > 28 ? 'Intermediate' : ita > 10 ? 'Tan' : ita > -30 ? 'Brown' : 'Deep';
        const melaninPct = Math.round(Math.max(8, Math.min(95, 100 - lab.L)));

        const aVals = [];
        for (let i = 0; i < skin.data.length; i += 4) {
            const px = rgbToLab(skin.data[i], skin.data[i + 1], skin.data[i + 2]);
            aVals.push(px.a);
        }
        const medA = aVals.slice().sort((x, y) => x - y)[Math.floor(aVals.length / 2)] || lab.a;
        let redClusters = 0;
        for (const a of aVals) {
            if (a - medA > 7.5) redClusters += 1;
        }
        const blemishPct = Math.round((redClusters / aVals.length) * 1000) / 10;

        let gradSum = 0;
        for (let y = 1; y < skin.h - 1; y++) {
            for (let x = 1; x < skin.w - 1; x++) {
                const idx = (y * skin.w + x) * 4;
                const gx = Math.abs(skin.data[idx + 4] - skin.data[idx - 4]);
                const gy = Math.abs(skin.data[idx + skin.w * 4] - skin.data[idx - skin.w * 4]);
                gradSum += gx + gy;
            }
        }
        const avgGrad = gradSum / ((skin.w - 2) * (skin.h - 2));
        const smoothness = Math.round(Math.max(15, Math.min(98, 100 - avgGrad * 1.15)));
        const textureLabel = smoothness >= 75 ? 'Clear / Smooth' : smoothness >= 55 ? 'Balanced' : 'Textured / Rough';

        const eyeTone = eyeBand.luma < 65 ? 'Shadowed' : eyeBand.luma > 180 ? 'High glare' : eyeBand.luma > 130 ? 'Light / Bright' : 'Medium / Deep';
        const vesselHint = eyeBand.redRatio > 1.28 ? 'Elevated redness' : eyeBand.redRatio > 1.14 ? 'Mild redness' : 'Low redness';
        const mins = state.startedAtMs > 0 ? Math.max(0.1, (Date.now() - state.startedAtMs) / 60000) : 0.25;
        const blinkRate = Math.round(state.blinkCount / mins);
        const eyeReport = blinkRate < 8 ? 'Dry eye break suggested' : vesselHint === 'Elevated redness' ? 'Rest & check lighting' : 'Comfortable appearance';

        const hairThreshold = skin.luma * 0.68;
        const darkRatio = (patch) => {
            let dark = 0;
            for (let i = 0; i < patch.data.length; i += 4) {
                const l = 0.299 * patch.data[i] + 0.587 * patch.data[i + 1] + 0.114 * patch.data[i + 2];
                if (l < hairThreshold) dark += 1;
            }
            return Math.round((dark / (patch.w * patch.h)) * 100);
        };

        const headHairPct = darkRatio(crown);
        const browHairPct = darkRatio(eyeBand);
        const jawHairPct = darkRatio(jaw);
        const hairColor = crown.luma < 52 ? 'Black / Deep' : crown.luma < 95 ? 'Dark Brown' : crown.luma < 145 ? 'Medium / Warm' : 'Light / Gray';
        const hairLength = jawHairPct > 45 && crown.luma < skin.luma * 0.8 ? 'Long / Full' : headHairPct > 35 ? 'Short to Medium' : 'Short / Receding view';

        const symDiff = Math.abs(leftHalf.luma - rightHalf.luma);
        const symmetryPct = Math.round(Math.max(55, Math.min(99, 100 - symDiff * 0.9)));
        const headShape = symmetryPct >= 88 ? 'Balanced / Oval' : symDiff > 18 ? 'Tilted / Uneven light' : 'Slightly asymmetric';

        const bmiVal = state.bodyMetrics?.bmi || null;
        const headFatHint = bmiVal == null
            ? 'Enter Body Lab height & weight for context'
            : bmiVal < 18.5
                ? 'Low overall body mass'
                : bmiVal < 25
                    ? 'Typical healthy range'
                    : 'General fat loss & low sodium habits help';

        updateBlinkUi();
        els.labEyeColor.textContent = eyeTone;
        els.labVessel.textContent = vesselHint;
        els.labEyeReport.textContent = eyeReport;
        els.labSkinTone.textContent = `${skinTone} (${Math.round(ita)}°)`;
        els.labMelanin.textContent = `${melaninPct}% est.`;
        els.labAcne.textContent = `${blemishPct}% redness`;
        els.labTexture.textContent = `${textureLabel} (${smoothness}%)`;
        els.labSkinRec.textContent = blemishPct > 12
            ? 'Higher visual redness detected. Use gentle cleansing, hydration, and consult a dermatologist if persistent.'
            : 'Moderate/even appearance under current light. Daily SPF and hydration support clarity.';

        els.labHairTone.textContent = `${hairColor} · ${hairLength}`;
        els.labHairDist.textContent = `${headHairPct}% / ${browHairPct}% / ${jawHairPct}%`;
        els.labHeadSym.textContent = `${headShape} (${symmetryPct}%)`;
        els.labHeadFat.textContent = headFatHint;
        els.labHairNote.textContent = 'DNA and genetic material cannot be detected from a webcam (requires lab testing). Facial fullness reflects hydration, sleep, genetics, and overall body fat.';

        state.lastScan = { skinTone, melaninPct, blemishPct, smoothness, textureLabel, eyeTone, vesselHint, eyeReport, hairColor, symmetryPct, headHairPct, browHairPct, jawHairPct };

        const report = saveJournalReport({
            title: 'Camera Lab | Optical Scan',
            kind: 'Eye, Skin & Hair Wellness Check',
            summary: `Skin ${smoothness}% smooth · Eye ${vesselHint} · Sym ${symmetryPct}%`,
            score: Math.round((smoothness + symmetryPct) / 2),
            metrics: [
                { label: 'Blinks / Rate', value: `${state.blinkCount} (${blinkRate}/m)` },
                { label: 'Skin Smoothness', value: `${smoothness}%` },
                { label: 'Melanin Est.', value: `${melaninPct}%` },
                { label: 'Redness Proxy', value: `${blemishPct}%` },
                { label: 'Symmetry', value: `${symmetryPct}%` },
                { label: 'Hair Shade', value: hairColor },
            ],
            findings: [
                `Eye: ${eyeTone}, ${vesselHint}. ${eyeReport}.`,
                `Skin: ${skinTone} (ITA° ${Math.round(ita)}), ${textureLabel}, ${blemishPct}% localized redness clusters.`,
                `Hair coverage est.: Head ${headHairPct}%, Brow ${browHairPct}%, Jaw ${jawHairPct}%. Shape: ${headShape}.`,
                'Genetics/DNA in hair and clinical head fat % cannot be measured by an RGB webcam; lab testing is required.',
            ],
            advice: 'Use even front lighting, follow the 20/20/20 eye rest rule, hydrate well, wear daily SPF, and consult a licensed doctor or dermatologist for any real medical concern.',
        });
        openReport(report);
    } finally {
        state.scanRunning = false;
        els.labScanBtn.disabled = false;
    }
}

function calculateBody(openAfter = true) {
    const h = Number(els.bHeight.value);
    const w = Number(els.bWeight.value);
    const age = Number(els.bAge.value);
    const sex = els.bSex.value;
    const act = Number(els.bActivity.value);
    if (!Number.isFinite(h) || !Number.isFinite(w) || !Number.isFinite(age) || h < 100 || w < 25) return;

    const bmr = Math.round(10 * w + 6.25 * h - 5 * age + (sex === 'male' ? 5 : -161));
    const tdee = Math.round(bmr * act);
    const hm = h / 100;
    const bmi = w / (hm * hm);
    const bmiCat = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy range' : bmi < 30 ? 'Overweight' : 'Higher range';
    const waterL = (w * 0.035).toFixed(1);
    const minW = (18.5 * hm * hm).toFixed(1);
    const maxW = (24.9 * hm * hm).toFixed(1);
    const pG = Math.round((tdee * 0.3) / 4);
    const cG = Math.round((tdee * 0.4) / 4);
    const fG = Math.round((tdee * 0.3) / 9);
    const maxHr = Math.max(120, Math.round(220 - age));
    const z2Low = Math.round(maxHr * 0.6);
    const z2High = Math.round(maxHr * 0.7);

    els.rBmr.textContent = String(bmr);
    els.rTdee.textContent = String(tdee);
    els.rBmi.textContent = bmi.toFixed(1);
    els.rBmiCat.textContent = bmiCat;
    els.rWater.textContent = waterL;
    els.rRange.textContent = `${minW} to ${maxW} kg`;
    els.rMacros.textContent = `${pG}g / ${cG}g / ${fG}g`;
    els.rMaxHr.textContent = `${maxHr} bpm`;
    els.rZone2.textContent = `${z2Low} to ${z2High} bpm`;

    const tip = bmi >= 25
        ? `A gentle daily calorie deficit (around ${tdee - 350} kcal), lower sodium, ${waterL} L water, quality sleep, and regular zone 2 cardio (${z2Low} to ${z2High} bpm) help reduce overall body fat and facial puffiness safely.`
        : `Maintenance sits near ${tdee} kcal/day with ${waterL} L water. Balance protein, sleep, and steady movement for healthy energy and skin clarity.`;
    els.rTip.textContent = tip;

    state.bodyMetrics = { h, w, age, sex, act, bmr, tdee, bmi, bmiCat, waterL, maxHr, z2Low, z2High };
    try {
        localStorage.setItem(BODY_KEY, JSON.stringify({ h, w, age, sex, act }));
    } catch {}

    if (openAfter) {
        const report = saveJournalReport({
            title: 'Body Lab | Energy Snapshot',
            kind: 'BMR, BMI & Heart Rate Zones',
            summary: `BMR ${bmr} · TDEE ${tdee} · BMI ${bmi.toFixed(1)}`,
            score: bmi >= 18.5 && bmi < 25 ? 92 : 76,
            metrics: [
                { label: 'BMR', value: `${bmr} kcal` },
                { label: 'TDEE', value: `${tdee} kcal` },
                { label: 'BMI', value: `${bmi.toFixed(1)}` },
                { label: 'Water', value: `${waterL} L` },
                { label: 'Max HR', value: `${maxHr} bpm` },
                { label: 'Fat Burn Zone', value: `${z2Low} to ${z2High}` },
            ],
            findings: [
                `BMI category: ${bmiCat}. Healthy weight range for ${h} cm: ${minW} to ${maxW} kg.`,
                `Suggested balanced daily macros: ${pG}g protein, ${cG}g carbs, ${fG}g fats.`,
            ],
            advice: tip,
        });
        openReport(report);
    }
}

function syncDriftCanvasSize() {
    const c = els.gameCanvas;
    const rect = c.getBoundingClientRect();
    const tw = Math.max(320, Math.round(rect.width || 960));
    const th = Math.max(260, Math.round(rect.height || 380));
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
    ctx.fillText('Press Play 45s Round', w / 2, h / 2 - 8);
    ctx.fillStyle = '#556c85';
    ctx.font = '14px "Segoe UI", sans-serif';
    ctx.fillText('Catch blue orbs. Dodge red spikes. Calm breath widens your collector.', w / 2, h / 2 + 20);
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
        const calmBonus = state.mood === 'Settled' ? 1.25 : state.mood === 'Focused' ? 1.05 : 0.85;
        const speed = state.mood === 'Restless' ? 1.25 : 0.92;

        if (g.keys.left) g.paddleX -= 480 * dt;
        if (g.keys.right) g.paddleX += 480 * dt;
        const paddleW = Math.round(96 * calmBonus);
        g.paddleX = Math.max(paddleW / 2, Math.min(els.gameCanvas.width - paddleW / 2, g.paddleX));

        if (g.lastSpawnMs === 0 || now - g.lastSpawnMs > (state.mood === 'Restless' ? 620 : 760)) {
            g.lastSpawnMs = now;
            const bad = Math.random() < 0.24;
            g.orbs.push({
                x: 32 + Math.random() * (els.gameCanvas.width - 64),
                y: 26,
                r: bad ? 12 : 14 * calmBonus,
                vy: (130 + Math.random() * 85) * speed,
                bad,
            });
        }

        const c = els.gameCanvas;
        const ctx = c.getContext('2d');
        const w = c.width;
        const h = c.height;
        ctx.clearRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(24, 96, 168, 0.12)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 24) {
            const y = h - 90 + Math.sin(now / 900 + x / 110) * 14;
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
                    g.mult = Math.min(5, 1 + Math.floor(g.streak / 3) + (state.mood === 'Settled' ? 1 : 0));
                    g.score += 10 * g.mult;
                }
                g.orbs.splice(i, 1);
                els.gameScore.textContent = String(g.score);
                els.gameMult.textContent = `x${g.mult}`;
            } else if (o.y > h + 30) {
                g.orbs.splice(i, 1);
            }
        }

        ctx.fillStyle = '#102a43';
        ctx.beginPath();
        ctx.roundRect(left, py, paddleW, 13, 7);
        ctx.fill();

        const leftSec = Math.max(0, (g.endsAtMs - Date.now()) / 1000);
        ctx.fillStyle = '#556c85';
        ctx.font = 'bold 14px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`TIME ${fmtTime(leftSec)}   STATE ${state.mood.toUpperCase()}`, 16, 26);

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
        const report = saveJournalReport({
            title: 'Pulse Drift | Game Round',
            kind: 'Bio Responsive Reflex Game',
            summary: `Score ${g.score} · Best ${g.best} · ${state.mood}`,
            score: Math.min(100, Math.round((g.score / Math.max(100, g.best)) * 100)),
            metrics: [
                { label: 'Score', value: String(g.score) },
                { label: 'Best', value: String(g.best) },
                { label: 'Breath State', value: state.mood },
            ],
            findings: [
                `Round completed in ${state.mood} state.`,
                `Final combo multiplier reached x${g.mult}.`,
            ],
            advice: 'Keep your camera active during Studio mode before playing so calm breathing widens your collector and unlocks higher multipliers.',
        });
        openReport(report);
    }
    drawDriftIdle();
}

function buildCoachReply(question) {
    const q = question.toLowerCase();
    const st = computeSteadiness();
    const bm = state.bodyMetrics;
    if (q.includes('fat') || q.includes('face') || q.includes('fullness') || q.includes('bmr')) {
        if (bm) {
            return `Your resting BMR is ${bm.bmr} kcal/day (TDEE ${bm.tdee} kcal, BMI ${bm.bmi.toFixed(1)}). You cannot spot reduce fat only from the face, so combine a mild calorie deficit, lower sodium, ${bm.waterL} L water/day, consistent sleep, and zone 2 cardio (${bm.z2Low} to ${bm.z2High} bpm).`;
        }
        return 'Open Body Lab and enter your height and weight first to unlock your exact BMR, TDEE, and fat burn heart rate zone.';
    }
    if (q.includes('eye') || q.includes('skin') || q.includes('hair')) {
        return state.lastScan
            ? `Last Camera Lab scan showed skin smoothness ${state.lastScan.smoothness}%, redness proxy ${state.lastScan.blemishPct}%, and eye redness "${state.lastScan.vesselHint}". Follow the 20/20/20 eye rest rule, hydrate, use daily SPF, and consult a doctor for persistent symptoms.`
            : 'Open Camera Lab, start your camera in bright even light, and click Scan Eye, Skin & Hair to get wellness hints.';
    }
    if (st) {
        return `Your latest cadence averages ${st.avg.toFixed(1)} BR/min (steadiness ${st.score}/100, ${state.mood}). ${st.avg <= 16 ? 'Well settled for deep focus.' : 'Try 4s inhale / 6s exhale for 2 minutes to ease down.'}`;
    }
    return 'BioDrift runs offline with zero API keys. Run Studio, Camera Lab, Body Lab, or Pulse Drift to generate an After-Activity Report I can review with you.';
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
    const context = `mood=${state.mood}, best_game=${state.game.best}, bmr=${state.bodyMetrics?.bmr || 'n/a'}, scan=${state.lastScan?.textureLabel || 'n/a'}`;
    try {
        const res = await window.biodrift.askCoach({ prompt: clean, context });
        if (res?.text) {
            appendBubble('bot', res.text, res.source);
            return;
        }
    } catch {}
    appendBubble('bot', buildCoachReply(clean), 'Built-in Local Coach');
}

function buildCsv() {
    const rows = ['Title,Kind,Summary,Score,Time'];
    const esc = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    for (const item of loadJournal()) {
        rows.push([esc(item.title), esc(item.kind), esc(item.summary), esc(item.score), esc(item.when)].join(','));
    }
    return rows.join('\n');
}

els.disclaimerAcceptBtn.addEventListener('click', () => {
    if (els.skipDisclaimerCheck.checked) localStorage.setItem(SKIP_NOTICE_KEY, '1');
    els.disclaimerModal.classList.add('hidden');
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
els.startBtn.addEventListener('click', startCamera);
els.stopBtn.addEventListener('click', () => stopCamera(true));
els.labCamBtn.addEventListener('click', () => {
    if (state.running) {
        stopCamera(false);
    } else {
        runOpticalScan();
    }
});
els.labScanBtn.addEventListener('click', runOpticalScan);
els.gameStartBtn.addEventListener('click', startDriftGame);
els.gameStopBtn.addEventListener('click', () => stopDriftGame(true));
els.bodyForm.addEventListener('submit', (e) => {
    e.preventDefault();
    calculateBody(true);
});
els.bodyResetBtn.addEventListener('click', () => {
    els.bHeight.value = '172';
    els.bWeight.value = '68';
    els.bAge.value = '23';
    els.bSex.value = 'male';
    els.bActivity.value = '1.55';
    calculateBody(false);
});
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
    }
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
    if (localStorage.getItem(SKIP_NOTICE_KEY) === '1') {
        els.disclaimerModal.classList.add('hidden');
    }
    try {
        const savedBody = JSON.parse(localStorage.getItem(BODY_KEY) || 'null');
        if (savedBody) {
            els.bHeight.value = savedBody.h;
            els.bWeight.value = savedBody.w;
            els.bAge.value = savedBody.age;
            els.bSex.value = savedBody.sex;
            els.bActivity.value = savedBody.act;
        }
    } catch {}
    calculateBody(false);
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
        els.engineChip.textContent = state.hasPresage ? 'Presage Ready' : 'Local Optical';
        if (state.ollama.available) {
            els.llmBadge.textContent = `Local LLM · ${state.ollama.model}`;
            els.llmBadge.className = 'chip blue';
            els.ollamaNote.textContent = `Ollama ready (${state.ollama.model}) · Offline`;
        }
    }
}

init();
