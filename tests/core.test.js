'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    computeSteadiness,
    classifyMood,
    computeDriftParams,
    buildStudioReport,
} = require('../core.js');

test('computeSteadiness returns null for empty or invalid input', () => {
    assert.equal(computeSteadiness([]), null);
    assert.equal(computeSteadiness(null), null);
    assert.equal(computeSteadiness([NaN, Infinity]), null);
});

test('computeSteadiness scores calm consistent breathing higher than fast erratic breathing', () => {
    const calm = computeSteadiness([12, 12.2, 12.1, 11.9, 12, 12.1]);
    const fast = computeSteadiness([20, 26, 18, 25, 29, 21]);
    assert.ok(calm && fast);
    assert.equal(calm.samples, 6);
    assert.ok(calm.score > fast.score);
});

test('classifyMood maps breathing rate to Standby, Settled, Focused, and Elevated', () => {
    assert.equal(classifyMood(NaN), 'Standby');
    assert.equal(classifyMood(12), 'Settled');
    assert.equal(classifyMood(17), 'Focused');
    assert.equal(classifyMood(23), 'Elevated');
});

test('computeDriftParams uses both breathing mood and pulse rate', () => {
    const calmLowHr = computeDriftParams('Settled', 60);
    const calmHighHr = computeDriftParams('Settled', 110);
    const elevatedHighHr = computeDriftParams('Elevated', 110);
    assert.ok(calmLowHr.paddleWidth > elevatedHighHr.paddleWidth);
    assert.ok(calmLowHr.orbRadius > elevatedHighHr.orbRadius);
    assert.equal(calmLowHr.multBonus, 1);
    assert.equal(elevatedHighHr.multBonus, 0);
    assert.ok(calmHighHr.orbSpeedFactor > calmLowHr.orbSpeedFactor);
    assert.ok(calmHighHr.spawnGapMs < calmLowHr.spawnGapMs);
    assert.ok(calmHighHr.waveAmp > calmLowHr.waveAmp);
    assert.ok(calmHighHr.pulseRateHz > calmLowHr.pulseRateHz);
});

test('buildStudioReport reports no live data and score 0 when empty', () => {
    const report = buildStudioReport('Focus', null, null, false);
    assert.equal(report.score, 0);
    assert.equal(report.summary, 'No live data recorded');
    assert.equal(report.metrics[0].value, 'No data');
});

test('buildStudioReport marks demo and live sessions honestly', () => {
    const stats = computeSteadiness([13, 13.5, 13.2, 13.4]);
    const demoReport = buildStudioReport('Reset', stats, 68, true);
    const liveReport = buildStudioReport('Reset', stats, 68, false);
    assert.match(demoReport.kind, /Demo/);
    assert.match(liveReport.kind, /Presage/);
    assert.ok(liveReport.score > 0);
    assert.match(liveReport.summary, /68 BPM/);
});
