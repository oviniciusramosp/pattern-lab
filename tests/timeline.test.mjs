import test from 'node:test';
import assert from 'node:assert/strict';
import { patternScene, advancePlayback, normalizeCyclePhase, advanceSymbolLoop } from '../src/timeline.mjs';

test('slow visible frames do not extend a six-second animation', () => {
  const intervals = [16, 16, 180, 600, 8, 2000, 3180];
  assert.equal(intervals.reduce((progress, delta) => advancePlayback(progress, delta, 6), 0), 1);
  assert.equal(advancePlayback(.4, 600, 6), .5);
  assert.equal(advancePlayback(.4, -100, 6), .4);
});

test('the midpoint joins the same pattern and supplies adjacent spline controls', () => {
  const fields = [{ pattern: 'cloud' }, { pattern: 'bayer' }, { pattern: 'stipple' }];
  const config = { pattern: 'stipple', motion: 'fluid', evolve: true };
  const before = patternScene(fields, fields[2], config, .48 - 1e-8);
  const after = patternScene(fields, fields[2], config, .48 + 1e-8);
  assert.equal(before.target, after.previous);
  assert.equal(before.after, after.target);
  assert.equal(before.previous, after.before);
  assert.equal(before.morphCurve, 'spline');
  assert.ok(before.morph > .999999);
  assert.ok(after.morph < .000001);
});

test('fixed positions, mosaics and the completed frame keep the selected field', () => {
  const fields = [{ pattern: 'cloud' }, { pattern: 'bayer' }, { pattern: 'stipple' }];
  const final = fields[2];
  for (const config of [{ motion: 'fixed', evolve: true }, { pattern: 'symbols', evolve: true }, { evolve: false }]) {
    assert.deepEqual(patternScene(fields, final, config, .5), { target: final, previous: null, morph: 1 });
  }
  assert.deepEqual(patternScene(fields, final, { evolve: true }, 1), { target: final, previous: null, morph: 1 });
});

test('symbol loops preserve residual time and repeat without a terminal frame', () => {
  assert.equal(normalizeCyclePhase(1), 0);
  assert.ok(Math.abs(normalizeCyclePhase(-.2) - .8) < 1e-12);
  assert.equal(normalizeCyclePhase(NaN), 0);
  assert.ok(Math.abs(advanceSymbolLoop(.9, 1800, 6) - .2) < 1e-12);
  assert.equal(advanceSymbolLoop(.375, 6000, 6), .375);
  assert.equal(advanceSymbolLoop(.375, 0, 6), .375, 'paused time changes no phase');
  assert.equal(advanceSymbolLoop(.375, -100, 6), .375);
  const intervals = [16, 16, 180, 600, 8, 2000, 3180];
  assert.ok(Math.abs(intervals.reduce((phase, delta) => advanceSymbolLoop(phase, delta, 6), .375) - .375) < 1e-12);
  assert.equal(advanceSymbolLoop(.375, 3000, 6), advanceSymbolLoop(.375, 5000, 10), 'duration changes the rate, not the current phase');
});
