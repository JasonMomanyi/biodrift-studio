'use strict';

function computeSteadiness(values) {
    if (!Array.isArray(values) || values.length === 0) return null;
    const recent = values.slice(-18).filter((v) => Number.isFinite(v));
    if (recent.length === 0) return null;
    const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    const std = Math.sqrt(recent.reduce((s, v) => s + (v - avg) * (v - avg), 0) / recent.length);
    const score = Math.round(Math.max(35, Math.min(99, 98 - std * 6 - Math.max(0, avg - 17) * 2.5)));
    return { avg, std, score, samples: recent.length };
}

function classifyMood(avgBr) {
    if (!Number.isFinite(avgBr)) return 'Standby';
    if (avgBr <= 15.5) return 'Settled';
    if (avgBr <= 19.5) return 'Focused';
    return 'Elevated';
}

function computeDriftParams(mood, latestHr) {
    const calmBonus = mood === 'Settled' ? 1.28 : mood === 'Focused' ? 1.06 : mood === 'Elevated' ? 0.86 : 1.0;
    const hasPulse = Number.isFinite(latestHr) && latestHr > 30;
    const hrNorm = hasPulse ? Math.max(0, Math.min(1, (latestHr - 55) / 65)) : 0.25;
    return {
        paddleWidth: Math.round(96 * calmBonus),
        orbRadius: Math.round(14 * calmBonus),
        orbSpeedFactor: 0.82 + hrNorm * 0.72 + (mood === 'Elevated' ? 0.14 : 0),
        spawnGapMs: Math.round(860 - hrNorm * 280),
        waveFreq: 0.008 + hrNorm * 0.012,
        waveAmp: 10 + hrNorm * 16,
        pulseRateHz: hasPulse ? latestHr / 60 : 0,
        calmBonus,
        multBonus: mood === 'Settled' ? 1 : 0,
    };
}

function buildStudioReport(presetLabel, stats, latestHr, isDemo) {
    if (!stats || stats.samples === 0) {
        return {
            title: `Studio | ${presetLabel}`,
            kind: isDemo ? 'Demo Session (Simulated)' : 'Live Presage Session',
            summary: 'No live data recorded',
            score: 0,
            metrics: [
                { label: 'Avg Cadence', value: 'No data' },
                { label: 'Steadiness', value: 'No data' },
                { label: 'Pulse', value: 'No data' },
            ],
            findings: [
                'No breathing samples were captured during this session.',
                'Ensure good front lighting and keep face and upper chest visible, then try again.',
            ],
            advice: 'No live signal was recorded, so no session score was assigned.',
        };
    }

    const mood = classifyMood(stats.avg);
    return {
        title: `Studio | ${presetLabel}`,
        kind: isDemo ? 'Demo Session (Simulated)' : 'Live Presage Session',
        summary: `Avg ${stats.avg.toFixed(1)} BR/m · Steadiness ${stats.score}${Number.isFinite(latestHr) ? ` · ${Math.round(latestHr)} BPM` : ''}`,
        score: stats.score,
        metrics: [
            { label: 'Avg Cadence', value: `${stats.avg.toFixed(1)} BR/m` },
            { label: 'Steadiness', value: `${stats.score}/100` },
            { label: 'Pulse', value: Number.isFinite(latestHr) ? `${Math.round(latestHr)} BPM` : 'Pending' },
        ],
        findings: [
            `Detected rhythm state: ${mood}.`,
            `Samples analyzed: ${stats.samples}${isDemo ? ' (simulated demo values)' : ' (Presage SmartSpectra)'}.`,
        ],
        advice: mood === 'Elevated'
            ? 'Breathing pace was faster than baseline. Try slow, steady exhales and rerun when ready.'
            : 'Steady breathing pace recorded during this session.',
    };
}

module.exports = {
    computeSteadiness,
    classifyMood,
    computeDriftParams,
    buildStudioReport,
};
