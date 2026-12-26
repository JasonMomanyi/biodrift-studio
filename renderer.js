'use strict';

const {
    SmartSpectraSDK,
    ProcessingStatus,
    ValidationCode,
    SmartSpectraErrorCode,
    breathingMetrics,
    cardioMetrics,
    faceMetrics,
} = require('@smartspectra/node-sdk/renderer');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const WINDOW_US = 30_000_000;
const KEY_STORAGE = 'calmsync_presage_key';
const HISTORY_STORAGE = 'calmsync_history_v1';
const MAX_HISTORY = 5;
const $ = (id) => document.getElementById(id);

const els = {
    gate: $('consent-gate'),
    workspace: $('workspace'),
    apiKeyInput: $('api-key-input'),
    consentCheck: $('consent-check'),
    consentBtn: $('consent-btn'),
    changeKeyBtn: $('change-key-btn'),
    errorBanner: $('error-banner'),
    fpsPill: $('fps-pill'),
    statePill: $('state-pill'),
    statusBadge: $('status-badge'),
    timerReadout: $('timer-readout'),
    durationSelect: $('duration-select'),
    cameraSelect: $('camera-select'),
    cardioToggle: $('cardio-toggle'),
    faceToggle: $('face-toggle'),
    chimeToggle: $('chime-toggle'),
    startBtn: $('start-btn'),
    stopBtn: $('stop-btn'),
    resetBtn: $('reset-btn'),
    breathRing: $('breath-ring'),
    breathPhase: $('breath-phase'),
    brReadout: $('br-readout'),
    coachTip: $('coach-tip'),
    camStatus: $('cam-status'),
    preview: $('preview'),
    videoPlaceholder: $('video-placeholder'),
    statBr: $('stat-br'),
    statHr: $('stat-hr'),
    statAvg: $('stat-avg'),
    statScore: $('stat-score'),
    samplesReadout: $('samples-readout'),
    brSpark: $('br-spark'),
    plethSpark: $('pleth-spark'),
    summaryBadge: $('summary-badge'),
    summaryText: $('summary-text'),
    historyList: $('history-list'),
    clearHistoryBtn: $('clear-history-btn'),
};

const STATUS_NAMES = Object.fromEntries(
    Object.entries(ProcessingStatus).map(([k, v]) => [v, k.replace(/^k/, '')])
);
const VALIDATION_NAMES = Object.fromEntries(
    Object.entries(ValidationCode).map(([k, v]) => [v, k.replace(/^k/, '')])
);

const ERROR_HINTS = {
    [SmartSpectraErrorCode.kAuthenticationFailed]: 'Check your Presage API key and click Change key if needed.',
    [SmartSpectraErrorCode.kCreditExhausted]: 'Your Presage API key quota is exhausted.',
    [SmartSpectraErrorCode.kNetworkError]: 'Check your internet connection and firewall settings.',
    [SmartSpectraErrorCode.kMetricNotAuthorized]: 'This API key is not enabled for Cardio or Face metrics. Try Breathing only.',
    [SmartSpectraErrorCode.kSustainedLowFrameRate]: 'Lighting is too dim or the camera dropped below 25 fps. Add light or pick a 30 fps camera.',
};

let apiKey = '';
let sdk = null;
let ownedStream = null;
let timerId = null;
let pacerId = null;
let endTimeMs = 0;
let pacerInhale = true;
let isStarting = false;
let isStopping = false;
let drawPending = false;
let completed = false;
let lastTone = '';
let fpsTimestamps = [];

const buffers = {
    br: [],
    pleth: [],
    sessionBr: [],
    latestHr: null,
};

function tsNum(ts) {
    if (ts == null) return 0;
    if (typeof ts === 'number') return ts;
    if (typeof ts === 'bigint') return Number(ts);
    if (typeof ts.toNumber === 'function') return ts.toNumber();
    return Number(ts);
}

function formatTime(sec) {
    const clamped = Math.max(0, Math.ceil(sec));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function playChime(freq, duration) {
    if (!els.chimeToggle.checked) return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + duration);
        setTimeout(() => ctx.close().catch(() => {}), Math.ceil(duration * 1000) + 120);
    } catch {}
}

function showError(msg) {
    els.errorBanner.textContent = msg || 'Unknown error';
    els.errorBanner.classList.remove('hidden');
}

function hideError() {
    els.errorBanner.textContent = '';
    els.errorBanner.classList.add('hidden');
}

function setFocusState(label, tone, tip) {
    els.statePill.textContent = label;
    els.statePill.className = tone ? `pill ${tone}` : 'pill';
    els.breathRing.classList.remove('ok', 'warn');
    if (tone === 'ok' || tone === 'warn') els.breathRing.classList.add(tone);
    if (tip) els.coachTip.textContent = tip;
    if (tone === 'warn' && lastTone !== 'warn') {
        playChime(392, 0.35);
    }
    lastTone = tone;
}

function updateFpsPill(fps) {
    if (fps == null) {
        els.fpsPill.textContent = '-- fps';
        els.fpsPill.className = 'pill';
        return;
    }
    const rounded = Math.round(fps);
    els.fpsPill.textContent = `${rounded} fps`;
    els.fpsPill.className = rounded >= 25 ? 'pill ok' : rounded >= 18 ? 'pill warn' : 'pill err';
}

function pushWindow(buf, items) {
    if (!items || items.length === 0) return;
    for (const item of items) {
        if (Number.isFinite(item.value)) {
            buf.push({ t: tsNum(item.timestamp), v: item.value });
        }
    }
    if (buf.length === 0) return;
    const cutoff = buf[buf.length - 1].t - WINDOW_US;
    while (buf.length > 0 && buf[0].t < cutoff) {
        buf.shift();
    }
}

function drawSpark(canvas, buf, color, fixedMin, fixedMax) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(147, 164, 188, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
        const y = (h / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }
    if (buf.length < 2) return;

    let min = fixedMin;
    let max = fixedMax;
    if (min == null || max == null) {
        min = Infinity;
        max = -Infinity;
        for (const p of buf) {
            if (p.v < min) min = p.v;
            if (p.v > max) max = p.v;
        }
        if (min === max) {
            min -= 1;
            max += 1;
        }
    }

    const t0 = buf[0].t;
    const span = Math.max(1, buf[buf.length - 1].t - t0);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < buf.length; i++) {
        const x = ((buf[i].t - t0) / span) * (w - 16) + 8;
        const norm = (buf[i].v - min) / (max - min);
        const y = h - 10 - Math.max(0, Math.min(1, norm)) * (h - 20);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();
}

function scheduleDraw() {
    if (drawPending) return;
    drawPending = true;
    requestAnimationFrame(() => {
        drawPending = false;
        drawSpark(els.brSpark, buffers.br, '#38bdf8', 5, 30);
        drawSpark(els.plethSpark, buffers.pleth, '#34d399', null, null);
    });
}

function computeSummary() {
    const vals = buffers.sessionBr;
    if (vals.length === 0) return null;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    let calmCount = 0;
    for (const v of vals) {
        sum += v;
        if (v < min) min = v;
        if (v > max) max = v;
        if (v <= 18) calmCount++;
    }
    return {
        samples: vals.length,
        avg: sum / vals.length,
        min,
        max,
        latest: vals[vals.length - 1],
        score: Math.round((calmCount / vals.length) * 100),
    };
}

function updateStats() {
    const s = computeSummary();
    els.samplesReadout.textContent = `${buffers.sessionBr.length} samples · 30s window`;
    if (s) {
        els.statBr.textContent = `${s.latest.toFixed(0)} BR/m`;
        els.brReadout.textContent = s.latest.toFixed(0);
        els.statAvg.textContent = `${s.avg.toFixed(0)} (${s.min.toFixed(0)}-${s.max.toFixed(0)})`;
        els.statScore.textContent = `${s.score}%`;

        if (s.latest <= 16) {
            setFocusState('Deep Flow', 'ok', 'Calm cadence. Stay locked in.');
        } else if (s.latest <= 20) {
            setFocusState('Steady', '', 'Pace looks balanced.');
        } else {
            setFocusState('Elevated Load', 'warn', 'Follow the ring: 4s inhale, 4s exhale.');
        }
    }
    if (buffers.latestHr != null) {
        els.statHr.textContent = `${buffers.latestHr.toFixed(0)} BPM`;
    }
}

function loadHistory() {
    try {
        const raw = localStorage.getItem(HISTORY_STORAGE);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveHistory(entry) {
    const list = loadHistory();
    list.unshift(entry);
    try {
        localStorage.setItem(HISTORY_STORAGE, JSON.stringify(list.slice(0, MAX_HISTORY)));
    } catch {}
    renderHistory();
}

function renderHistory() {
    const list = loadHistory();
    els.historyList.innerHTML = '';
    if (list.length === 0) {
        const li = document.createElement('li');
        li.className = 'muted';
        li.textContent = 'No completed sessions yet.';
        els.historyList.appendChild(li);
        return;
    }
    for (const item of list) {
        const li = document.createElement('li');
        li.className = 'history-item';
        const left = document.createElement('span');
        left.textContent = `${item.durationLabel} · Avg ${item.avg} BR/m · Flow ${item.score}%`;
        const right = document.createElement('span');
        right.className = 'muted';
        right.textContent = item.when;
        li.appendChild(left);
        li.appendChild(right);
        els.historyList.appendChild(li);
    }
}

async function refreshCameras() {
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter((d) => d.kind === 'videoinput');
        const current = els.cameraSelect.value;
        els.cameraSelect.innerHTML = '';
        const autoOpt = document.createElement('option');
        autoOpt.value = '';
        autoOpt.textContent = 'Default (Auto exposure lock)';
        els.cameraSelect.appendChild(autoOpt);
        cams.forEach((cam, idx) => {
            const opt = document.createElement('option');
            opt.value = cam.deviceId;
            opt.textContent = cam.label || `Camera ${idx + 1}`;
            els.cameraSelect.appendChild(opt);
        });
        if (current) els.cameraSelect.value = current;
    } catch {}
}

function startPacer() {
    stopPacer('Inhale');
    pacerInhale = true;
    els.breathRing.classList.add('pacing');
    pacerId = setInterval(() => {
        pacerInhale = !pacerInhale;
        els.breathPhase.textContent = pacerInhale ? 'Inhale' : 'Exhale';
    }, 4000);
}

function stopPacer(label) {
    if (pacerId) {
        clearInterval(pacerId);
        pacerId = null;
    }
    els.breathRing.classList.remove('pacing');
    els.breathPhase.textContent = label;
}

function clearTimers() {
    if (timerId) {
        clearInterval(timerId);
        timerId = null;
    }
    stopPacer('Ready');
}

function stopOwnedStream() {
    if (ownedStream) {
        for (const track of ownedStream.getTracks()) {
            try { track.stop(); } catch {}
        }
        ownedStream = null;
    }
    els.preview.srcObject = null;
    els.videoPlaceholder.classList.remove('hidden');
}

function destroySdk() {
    if (sdk) {
        try { sdk.destroy(); } catch {}
        sdk = null;
    }
}

function resetData() {
    buffers.br.length = 0;
    buffers.pleth.length = 0;
    buffers.sessionBr.length = 0;
    buffers.latestHr = null;
    fpsTimestamps = [];
    lastTone = '';
    els.brReadout.textContent = '--';
    els.statBr.textContent = '-- BR/m';
    els.statHr.textContent = '-- BPM';
    els.statAvg.textContent = '--';
    els.statScore.textContent = '--';
    els.samplesReadout.textContent = '0 samples · 30s window';
    updateFpsPill(null);
    scheduleDraw();
}

function setInputsDisabled(disabled) {
    els.durationSelect.disabled = disabled;
    els.cameraSelect.disabled = disabled;
    els.cardioToggle.disabled = disabled;
    els.faceToggle.disabled = disabled;
}

function buildSdk() {
    const requested = [...breathingMetrics];
    if (els.cardioToggle.checked) requested.push(...cardioMetrics);
    if (els.faceToggle.checked) requested.push(...faceMetrics);

    sdk = new SmartSpectraSDK({
        apiKey,
        requestedMetrics: requested,
        enableAccumulatedOutput: false,
        enableTelemetry: false,
    });

    sdk.on('processingStatus', (status) => {
        const label = STATUS_NAMES[status] || `Status(${status})`;
        els.statusBadge.textContent = label;
        els.statusBadge.className = status === ProcessingStatus.kRunning
            ? 'pill ok'
            : status === ProcessingStatus.kError
                ? 'pill err'
                : 'pill';

        if (status === ProcessingStatus.kRunning || status === ProcessingStatus.kStarting) {
            els.startBtn.disabled = true;
            els.stopBtn.disabled = false;
            els.resetBtn.disabled = true;
        } else if (status === ProcessingStatus.kError) {
            clearTimers();
            stopOwnedStream();
            els.startBtn.disabled = true;
            els.stopBtn.disabled = true;
            els.resetBtn.disabled = false;
        } else if (status === ProcessingStatus.kIdle || status === ProcessingStatus.kUninitialized) {
            if (!isStarting && !isStopping) {
                els.startBtn.disabled = false;
                els.stopBtn.disabled = true;
                els.resetBtn.disabled = false;
            }
        }
    });

    sdk.on('validationStatus', (code, _ts, hint) => {
        const name = VALIDATION_NAMES[code] || `Code(${code})`;
        els.camStatus.textContent = hint ? `${name}: ${hint}` : name;
        els.camStatus.className = code === ValidationCode.kOk
            ? 'pill ok'
            : code === ValidationCode.kCameraTuning
                ? 'pill warn'
                : 'pill err';
    });

    sdk.on('frameSentThrough', (sent) => {
        if (!sent) return;
        const now = performance.now();
        fpsTimestamps.push(now);
        const cutoff = now - 2000;
        while (fpsTimestamps.length > 0 && fpsTimestamps[0] < cutoff) {
            fpsTimestamps.shift();
        }
        if (fpsTimestamps.length >= 2) {
            const elapsedSec = (now - fpsTimestamps[0]) / 1000;
            if (elapsedSec > 0.25) updateFpsPill((fpsTimestamps.length - 1) / elapsedSec);
        }
    });

    sdk.on('metrics', (buf) => {
        try {
            const m = decodeMetrics(buf);
            pushWindow(buffers.br, m.breathing?.rate);
            pushWindow(buffers.pleth, m.breathing?.upperTrace);
            if (Array.isArray(m.breathing?.rate)) {
                for (const item of m.breathing.rate) {
                    if (Number.isFinite(item.value)) buffers.sessionBr.push(item.value);
                }
            }
            const hrArr = m.cardio?.pulseRate;
            if (hrArr && hrArr.length > 0 && Number.isFinite(hrArr[hrArr.length - 1].value)) {
                buffers.latestHr = hrArr[hrArr.length - 1].value;
            }
            updateStats();
            scheduleDraw();
        } catch {}
    });

    sdk.on('error', (code, message, retryable) => {
        clearTimers();
        stopPacer('Error');
        stopOwnedStream();
        if (sdk) {
            const current = sdk;
            sdk = null;
            current.stop().catch(() => {}).finally(() => {
                try { current.destroy(); } catch {}
            });
        }
        const hint = ERROR_HINTS[code];
        const suffix = retryable ? ' (retryable)' : '';
        showError(`${message}${suffix} [${code}]${hint ? ' — ' + hint : ''}`);
        setFocusState('Paused', 'err', hint || 'Reset and try again.');
        els.summaryBadge.textContent = `Error (${code})`;
        els.summaryBadge.className = 'pill err';
        els.startBtn.disabled = false;
        els.stopBtn.disabled = true;
        els.resetBtn.disabled = false;
        setInputsDisabled(false);
    });

    sdk.on('streamAvailable', (stream) => {
        els.videoPlaceholder.classList.add('hidden');
        els.preview.srcObject = stream;
        els.preview.play().catch(() => {});
        refreshCameras();
    });
}

async function acquireSelectedCamera(deviceId) {
    const stream = await navigator.mediaDevices.getUserMedia({
        video: {
            deviceId: { exact: deviceId },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
        },
        audio: false,
    });
    return stream;
}

async function startBlock() {
    if (isStarting || isStopping) return;
    isStarting = true;
    hideError();
    resetData();
    completed = false;

    const durationSec = Number(els.durationSelect.value) || 300;
    els.timerReadout.textContent = formatTime(durationSec);
    els.startBtn.disabled = true;
    els.resetBtn.disabled = true;
    setInputsDisabled(true);
    els.summaryBadge.textContent = 'Running';
    els.summaryBadge.className = 'pill ok';
    setFocusState('Calibrating', '', 'Keep face and upper chest steady in good light.');

    try {
        destroySdk();
        buildSdk();

        const selectedDeviceId = els.cameraSelect.value;
        if (selectedDeviceId) {
            ownedStream = await acquireSelectedCamera(selectedDeviceId);
            els.videoPlaceholder.classList.add('hidden');
            els.preview.srcObject = ownedStream;
            els.preview.play().catch(() => {});
            sdk.useMediaStream(ownedStream);
        }

        await sdk.start();
        startPacer();
        endTimeMs = Date.now() + durationSec * 1000;
        timerId = setInterval(async () => {
            const leftSec = (endTimeMs - Date.now()) / 1000;
            els.timerReadout.textContent = formatTime(leftSec);
            if (leftSec <= 0) {
                completed = true;
                await stopBlock('Done', durationSec);
            }
        }, 250);
    } catch (err) {
        clearTimers();
        stopOwnedStream();
        destroySdk();
        const hint = ERROR_HINTS[err.code];
        showError(`${err.message}${hint ? ' — ' + hint : ''}`);
        setFocusState('Standby', 'err', 'Check camera and API key, then retry.');
        els.startBtn.disabled = false;
        els.stopBtn.disabled = true;
        els.resetBtn.disabled = false;
        setInputsDisabled(false);
    } finally {
        isStarting = false;
    }
}

async function stopBlock(reason = 'Stopped', durationSec = null) {
    if (isStopping) return;
    isStopping = true;
    els.stopBtn.disabled = true;
    clearTimers();
    stopPacer(completed ? 'Done' : 'Stopped');

    try {
        if (sdk) await sdk.stop();
    } catch {}
    stopOwnedStream();
    destroySdk();

    const s = computeSummary();
    els.camStatus.textContent = reason;
    els.camStatus.className = 'muted';
    els.summaryBadge.textContent = completed ? 'Done' : reason;
    els.summaryBadge.className = completed ? 'pill ok' : 'pill';

    if (s) {
        els.summaryText.textContent = `Captured ${s.samples} samples · Avg ${s.avg.toFixed(1)} BR/m (${s.min.toFixed(0)}-${s.max.toFixed(0)}) · Flow Score ${s.score}%.`;
        if (completed) {
            playChime(523.25, 0.45);
            const sec = durationSec || Number(els.durationSelect.value) || 300;
            saveHistory({
                durationLabel: sec >= 60 ? `${Math.round(sec / 60)}m` : `${sec}s`,
                avg: s.avg.toFixed(1),
                score: s.score,
                when: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            });
        }
    } else {
        els.summaryText.textContent = 'No breathing samples recorded in this block.';
    }

    els.startBtn.disabled = false;
    els.resetBtn.disabled = false;
    setInputsDisabled(false);
    isStopping = false;
}

async function resetAll() {
    hideError();
    clearTimers();
    try {
        if (sdk) await sdk.reset();
    } catch {}
    stopOwnedStream();
    destroySdk();
    resetData();
    const durationSec = Number(els.durationSelect.value) || 300;
    els.timerReadout.textContent = formatTime(durationSec);
    els.statusBadge.textContent = 'UNINITIALIZED';
    els.statusBadge.className = 'pill';
    els.camStatus.textContent = 'Ready';
    els.camStatus.className = 'muted';
    els.summaryBadge.textContent = 'Idle';
    els.summaryBadge.className = 'pill';
    els.summaryText.textContent = 'Complete a block to view your focus and breathing summary.';
    setFocusState('Standby', '', 'Start a block to calibrate your breathing baseline.');
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    els.resetBtn.disabled = true;
    setInputsDisabled(false);
}

els.startBtn.addEventListener('click', startBlock);
els.stopBtn.addEventListener('click', () => stopBlock('Stopped'));
els.resetBtn.addEventListener('click', resetAll);
els.durationSelect.addEventListener('change', () => {
    const sec = Number(els.durationSelect.value) || 300;
    els.timerReadout.textContent = formatTime(sec);
});
els.clearHistoryBtn.addEventListener('click', () => {
    localStorage.removeItem(HISTORY_STORAGE);
    renderHistory();
});
els.changeKeyBtn.addEventListener('click', () => {
    if (isStarting || timerId) stopBlock('Stopped');
    els.workspace.classList.add('hidden');
    els.changeKeyBtn.classList.add('hidden');
    els.gate.classList.remove('hidden');
});

const savedKey = localStorage.getItem(KEY_STORAGE) || '';
if (savedKey) els.apiKeyInput.value = savedKey;

function syncConsent() {
    els.consentBtn.disabled = !(els.consentCheck.checked && els.apiKeyInput.value.trim().length > 0);
}

els.consentCheck.addEventListener('change', syncConsent);
els.apiKeyInput.addEventListener('input', syncConsent);
syncConsent();
renderHistory();
scheduleDraw();

els.consentBtn.addEventListener('click', () => {
    apiKey = els.apiKeyInput.value.trim();
    localStorage.setItem(KEY_STORAGE, apiKey);
    els.gate.classList.add('hidden');
    els.workspace.classList.remove('hidden');
    els.changeKeyBtn.classList.remove('hidden');
    els.camStatus.textContent = 'Ready';
    els.timerReadout.textContent = formatTime(Number(els.durationSelect.value) || 300);
    refreshCameras();
});

window.addEventListener('beforeunload', () => {
    clearTimers();
    stopOwnedStream();
    destroySdk();
});
