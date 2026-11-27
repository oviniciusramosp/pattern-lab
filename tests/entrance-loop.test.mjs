import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, drawField, symbolLoopSnapshot } from '../src/engine.mjs';
import { getMosaicTile } from '../src/mosaic-tiles.mjs';
import { animationFrame } from '../src/timeline.mjs';

const originalDocument = globalThis.document;
let canvasId = 0;
globalThis.document = { createElement() {
  const image = { id: ++canvasId, width: 0, height: 0 };
  image.getContext = () => ({ fillRect() {} });
  return image;
} };
test.after(() => { globalThis.document = originalDocument; });

function multiply(a, b) {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}

// Capture visible paints rather than beginPath/save bookkeeping. Text and tile
// paths paint directly, so an extra empty fill must not count as geometry.
function paints(field, options = {}) {
  const calls = [];
  let path = [], matrix = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const ctx = {
    canvas: { width: 960, height: 960 }, globalAlpha: 1,
    save() { stack.push({ matrix: [...matrix], globalAlpha: this.globalAlpha }); },
    restore() { const saved = stack.pop(); matrix = saved.matrix; this.globalAlpha = saved.globalAlpha; },
    setTransform(...value) { matrix = value; },
    translate(x, y) { matrix = multiply(matrix, [1, 0, 0, 1, x, y]); },
    scale(x, y) { matrix = multiply(matrix, [x, 0, 0, y, 0, 0]); },
    rotate(angle) { matrix = multiply(matrix, [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]); },
    clearRect() {}, fillRect() {},
    beginPath() { path = []; },
    fill() { if (path.length && this.globalAlpha > 0) calls.push({ type: 'path', path: structuredClone(path), alpha: this.globalAlpha }); },
    fillText(text, x, y) { if (this.globalAlpha > 0) calls.push({ type: 'text', text, x, y, font: this.font, matrix: [...matrix], alpha: this.globalAlpha }); },
    drawImage(image, ...args) { if (this.globalAlpha > 0) calls.push({ type: 'image', image: image.id, args, matrix: [...matrix], alpha: this.globalAlpha }); },
  };
  for (const method of ['moveTo', 'lineTo', 'closePath', 'rect', 'arc']) ctx[method] = (...args) => path.push({ method, args, matrix: [...matrix] });
  drawField(ctx, field, field.settings, { progress: 1, transparent: true, ...options });
  return calls;
}

function fixture(pattern, symbolSet, native3D, loopDensity) {
  const settings = { pattern, shape: pattern === 'hatch' ? 'dash' : 'circle', symbolSet, characters: '.:+#@', tileIds: ['checker-4'], tileCoverage: .7, loopDensity, foreground: '#eeeeee', background: '#080808' };
  const seeds = [.043, .052, .103, .174, .23, .32, .41, .5, .61, .73, .85, .97];
  const marks = seeds.map((seed, i) => {
    const mark = { id: `mark-${i}`, x: 210 + i * 37, y: 240 + i * 31, size: 12 + i * .5, seed, tone: .18 + i * .06, depth: .2 + i * .05, alpha: i % 3 === 0 ? .04 : .7, angle: pattern === 'hatch' ? -.7 : .1, weight: .18, shape: pattern === 'hatch' ? 'dash' : 'circle' };
    if (pattern === 'symbols' && symbolSet === 'ascii') { mark.shape = 'glyph'; mark.glyph = '#'; }
    if (pattern === 'symbols' && ['bitmap', 'tiles'].includes(symbolSet)) {
      mark.shape = 'tile'; mark.tileId = symbolSet === 'bitmap' ? `bitmap-${10 + i * 3}` : 'checker-4'; mark.tileRects = getMosaicTile(mark.tileId).rects;
    }
    if (native3D) Object.assign(mark, { z: -80 + i * 16, nx: i % 4 === 0 ? .8 : 0, ny: i % 4 === 1 ? -.6 : 0, nz: i === 11 ? -1 : 1 });
    return mark;
  });
  return { width: 960, height: 960, pattern, settings, marks, is3D: native3D };
}

const families = PATTERNS.flatMap(({ id }) => id === 'symbols' ? ['geometric', 'ascii', 'bitmap', 'tiles'].map(symbolSet => ({ pattern: id, symbolSet })) : [{ pattern: id, symbolSet: 'geometric' }]);

test('the frozen entrance endpoint exactly matches the first loop paint across every family', () => {
  for (const { pattern, symbolSet } of families) for (const native3D of [false, true]) for (const loopDensity of [0, 1]) for (const phase of [0, .375]) for (const rotationY of [0, 37]) {
    const field = fixture(pattern, symbolSet, native3D, loopDensity);
    const frozen = symbolLoopSnapshot(field, field.settings, phase);
    const view = { rotationY, depth: .7 };
    const actual = paints(frozen, { ...view, motion: 'fixed', finalField: frozen, loopSnapshot: true, cycleSymbols: false });
    const expected = paints(field, { ...view, motion: 'symbols-loop', symbolPhase: phase });
    assert.deepEqual(actual, expected, `${pattern}/${symbolSet}, 3D=${native3D}, density=${loopDensity}, phase=${phase}, angle=${rotationY}`);
    assert.ok(actual.length > 0, 'the endpoint must contain visible geometry');
  }
});

test('frozen endpoints retain both tiny crossfade contributions and per-mark alpha', () => {
  const field = fixture('symbols', 'geometric', false, 1);
  const frozen = symbolLoopSnapshot(field, field.settings, 0);
  assert.ok(frozen.marks.some(mark => mark.alpha > 0 && mark.alpha < .005), 'fixture exercises the old snapshot alpha cutoff');
  const actual = paints(frozen, { motion: 'fixed', finalField: frozen, loopSnapshot: true });
  const expected = paints(field, { motion: 'symbols-loop', symbolPhase: 0 });
  assert.deepEqual(actual, expected);
  assert.ok(actual.some(paint => paint.alpha > 0 && paint.alpha < .005), 'small symbol weights survive the formation endpoint');
  assert.ok(new Set(actual.map(paint => paint.alpha)).size > 2, 'individual weights are not flattened into one opaque batched path');
});

test('the loop starts at its frozen phase immediately after entrance without an extra settling transition', () => {
  for (const config of [{ loop: true, motion: 'fluid' }, { loop: false, motion: 'symbols-loop' }]) for (const symbolPhase of [0, .375]) {
    const settings = { ...config, entrance: true, symbolPhase };
    const before = animationFrame(settings, .35 - 1e-9);
    const join = animationFrame(settings, .35);
    const after = animationFrame(settings, .35 + 1e-9);
    assert.equal(before.phase, 'entrance');
    assert.ok(before.formation > .999999);
    assert.equal(join.formation, 1);
    assert.equal(join.symbolPhase, symbolPhase);
    assert.equal(join.symbolLoop, true);
    assert.equal(join.symbolMix, 1);
    assert.equal(after.symbolMix, 1);
    assert.ok(Math.abs(after.symbolPhase - symbolPhase) < 1e-7);
  }
});
