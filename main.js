'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, dialog, ipcMain, session } = require('electron');

if (app.isPackaged && !process.env.SMARTSPECTRA_CAPI_PATH) {
    const libs = {
        darwin: 'libsmartspectra_capi.dylib',
        win32: 'smartspectra_capi.dll',
        linux: 'libsmartspectra_capi.so',
    };
    const lib = libs[process.platform];
    if (lib) {
        process.env.SMARTSPECTRA_CAPI_PATH = path.join(process.resourcesPath, 'smartspectra', lib);
    }
}

const { bindSmartSpectraIpc } = require('@smartspectra/node-sdk/main');
const diagnostics = process.env.SMARTSPECTRA_DIAGNOSTICS === '1';
const OLLAMA_URL = 'http://127.0.0.1:11434';

function getEnvPaths() {
    return [
        path.join(__dirname, '.env'),
        path.join(app.getPath('userData'), '.env'),
    ];
}

function getKeyFilePath() {
    return path.join(app.getPath('userData'), 'presage-key.json');
}

function readEnvFile(filePath) {
    const values = {};
    try {
        if (!fs.existsSync(filePath)) return values;
        const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
        for (const raw of lines) {
            const line = raw.trim();
            if (!line || !line.includes('=')) continue;
            const eq = line.indexOf('=');
            const k = line.slice(0, eq).trim();
            let v = line.slice(eq + 1).trim();
            if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                v = v.slice(1, -1);
            }
            values[k] = v;
        }
    } catch {}
    return values;
}

function getPresageKey() {
    if (process.env.PRESAGE_API_KEY) return process.env.PRESAGE_API_KEY.trim();
    for (const file of getEnvPaths()) {
        const env = readEnvFile(file);
        if (env.PRESAGE_API_KEY) return env.PRESAGE_API_KEY.trim();
    }
    try {
        const keyFile = getKeyFilePath();
        if (fs.existsSync(keyFile)) {
            const parsed = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
            if (parsed && typeof parsed.apiKey === 'string') return parsed.apiKey.trim();
        }
    } catch {}
    return '';
}

function savePresageKey(key) {
    const clean = String(key || '').trim();
    const keyFile = getKeyFilePath();
    if (!clean) {
        try { if (fs.existsSync(keyFile)) fs.unlinkSync(keyFile); } catch {}
        return { saved: true, hasPresage: false };
    }
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, JSON.stringify({ apiKey: clean }), 'utf8');
    return { saved: true, hasPresage: true };
}

async function detectOllama() {
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1400);
        const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) return { available: false, model: '' };
        const data = await res.json();
        const names = Array.isArray(data.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
        if (names.length === 0) return { available: false, model: '' };
        const preferred = ['qwen2.5:0.5b', 'qwen2.5:1.5b', 'llama3.2:1b', 'gemma3:1b', 'phi3:mini', 'tinyllama'];
        const chosen = preferred.find((p) => names.some((n) => n.startsWith(p))) || names[0];
        return { available: true, model: chosen, models: names };
    } catch {
        return { available: false, model: '' };
    }
}

async function queryOllama(model, prompt, contextSummary) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
        const system = 'You are BioDrift, a calm focus and game coach. Reply in 2 to 4 plain short sentences. Do not give medical diagnoses or treatment advice.';
        const res = await fetch(`${OLLAMA_URL}/api/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
                model,
                stream: false,
                system,
                prompt: `Session metrics: ${contextSummary}\nUser question: ${prompt}`,
                options: { temperature: 0.4, num_predict: 160 },
            }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        const text = (data.response || '').trim();
        return text || null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function registerIpc() {
    ipcMain.handle('biodrift:getStatus', async () => {
        const hasPresage = getPresageKey().length > 0;
        const ollama = await detectOllama();
        return { hasPresage, ollama, envPaths: getEnvPaths() };
    });

    ipcMain.handle('biodrift:getApiKey', () => getPresageKey());

    ipcMain.handle('biodrift:saveApiKey', (_event, key) => savePresageKey(key));

    ipcMain.handle('biodrift:checkOllama', async () => detectOllama());

    ipcMain.handle('biodrift:askCoach', async (_event, payload) => {
        const prompt = String(payload?.prompt || '').trim();
        const contextSummary = String(payload?.context || '');
        const ollama = await detectOllama();
        if (ollama.available && ollama.model && prompt) {
            const reply = await queryOllama(ollama.model, prompt, contextSummary);
            if (reply) {
                return { source: `Local LLM (${ollama.model})`, text: reply };
            }
        }
        return { source: 'Built in Coach', text: '' };
    });

    ipcMain.handle('biodrift:saveCsv', async (event, csvText) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
            title: 'Export BioDrift Journal',
            defaultPath: 'biodrift-journal.csv',
            filters: [{ name: 'CSV Files', extensions: ['csv'] }],
        });
        if (canceled || !filePath) return { saved: false };
        fs.writeFileSync(filePath, String(csvText || ''), 'utf8');
        return { saved: true, filePath };
    });
}

function createWindow() {
    const win = new BrowserWindow({
        width: 1120,
        height: 760,
        minWidth: 820,
        minHeight: 600,
        backgroundColor: '#f3f7fc',
        icon: fs.existsSync(path.join(__dirname, 'build', 'icon.png'))
            ? path.join(__dirname, 'build', 'icon.png')
            : undefined,
        titleBarStyle: 'default',
        webPreferences: {
            preload: path.join(__dirname, 'dist', 'preload.bundle.js'),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
        },
    });

    bindSmartSpectraIpc(win);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.loadFile(path.join(__dirname, 'index.html'));

    if (diagnostics) {
        win.webContents.openDevTools({ mode: 'detach' });
    }
}

app.whenReady().then(() => {
    registerIpc();
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
        const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
        const mediaTypes = (details && details.mediaTypes) || [];
        const cameraOnly = mediaTypes.length === 1 && mediaTypes[0] === 'video';
        callback(permission === 'media' && cameraOnly && url.startsWith('file://'));
    });

    createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
