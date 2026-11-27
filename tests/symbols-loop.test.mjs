import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, drawField, buildSVG, symbolLoopSnapshot, loopFieldSnapshot } from '../src/engine.mjs';
import { getMosaicTile } from '../src/mosaic-tiles.mjs';

const originalDocument = globalThis.document;
let canvasId = 0;
globalThis.document = { createElement() {
  const canvas = { id: ++canvasId, width: 0, height: 0 };
  canvas.getContext = () => ({ fillRect() {} });
  return canvas;
} };
test.after(() => { globalThis.document = originalDocument; });

function fieldFor(symbolSet) {
  const settings = { pattern: 'symbols', symbolSet, characters: '.:+#@', tileIds: ['checker-4'], foreground: '#eeeeee', background: '#080808' };
  const mark = { x: 123, y: 287, size: 21, seed: .2, depth: .8, tone: .65, alpha: 1, angle: 0, shape: 'cross' };
  if (symbolSet === 'ascii') { mark.shape = 'glyph'; mark.glyph = '#'; }
  if (symbolSet === 'bitmap' || symbolSet === 'tiles') {
    mark.shape = 'tile'; mark.tileId = symbolSet === 'bitmap' ? 'bitmap-29' : 'checker-4'; mark.tileRects = getMosaicTile(mark.tileId).rects;
  }
  return { width: 960, height: 960, pattern: 'symbols', settings, marks: [mark] };
}

function draw(field, options) {
  const ctx = { canvas: { width: 960, height: 960 }, calls: [] };
  for (const method of ['save', 'restore', 'setTransform', 'clearRect', 'fillRect', 'translate', 'scale', 'rotate', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'rect', 'arc', 'fill', 'fillText']) {
    ctx[method] = (...args) => ctx.calls.push([method, ...args, ctx.globalAlpha]);
  }
  ctx.drawImage = (image, ...args) => ctx.calls.push(['drawImage', image.id, ...args, ctx.globalAlpha]);
  drawField(ctx, field, field.settings, { transparent: true, motion: 'symbols-loop', ...options });
  return ctx.calls;
}

test('every mosaic repertoire cycles on fixed, fully formed anchors', () => {
  for (const symbolSet of ['geometric', 'ascii', 'bitmap', 'tiles']) {
    const field = fieldFor(symbolSet);
    const source = field.marks[0];
    const signatures = new Set();
    for (const phase of [0, .1, .25, .4, .6, .85, .999999]) {
      const snapshot = symbolLoopSnapshot(field, field.settings, phase);
      assert.ok(snapshot.marks.length > 0, symbolSet);
      assert.ok(Math.abs(snapshot.marks.reduce((sum, mark) => sum + mark.alpha, 0) - 1) < 1e-12, symbolSet);
      for (const mark of snapshot.marks) {
        assert.equal(mark.x, source.x, symbolSet);
        assert.equal(mark.y, source.y, symbolSet);
        assert.equal(mark.size, source.size, symbolSet);
        assert.equal(mark.depth, source.depth, symbolSet);
        signatures.add(`${mark.shape}:${mark.glyph || ''}:${mark.tileId || ''}`);
      }
      assert.deepEqual(draw(field, { symbolPhase: phase, progress: 0, morph: .2, fromField: { marks: [{ ...source, x: 800, size: 8 }] } }), draw(field, { symbolPhase: phase, progress: 1 }), symbolSet);
    }
    assert.ok(signatures.size > 2, symbolSet);
  }
});

test('all rendered symbols repeat exactly at the period seam and after many periods', () => {
  for (const symbolSet of ['geometric', 'ascii', 'bitmap', 'tiles']) {
    const field = fieldFor(symbolSet);
    assert.deepEqual(draw(field, { symbolPhase: 0 }), draw(field, { symbolPhase: 1 }), symbolSet);
    assert.deepEqual(draw(field, { symbolPhase: .375 }), draw(field, { symbolPhase: 1000.375 }), symbolSet);
    assert.notDeepEqual(draw(field, { symbolPhase: 0 }), draw(field, { symbolPhase: .3 }), symbolSet);
    assert.deepEqual(draw(field, { symbolPhase: .375, time: 0 }), draw(field, { symbolPhase: .375, time: 900 }), 'a paused phase is independent of wall-clock time');
  }
});

test('SVG exports the exact loop snapshot with editable geometry and stable projection', () => {
  for (const symbolSet of ['geometric', 'ascii', 'bitmap', 'tiles']) {
    const field = fieldFor(symbolSet);
    const options = { transparent: true, rotationY: 37, depth: .7 };
    for (const phase of [0, .15, .32, .9999, 1]) {
      const snapshot = symbolLoopSnapshot(field, field.settings, phase);
      const expected = buildSVG(snapshot, field.settings, options);
      const actual = buildSVG(field, field.settings, { ...options, motion: 'symbols-loop', symbolPhase: phase });
      assert.equal(actual, expected, symbolSet);
      assert.ok(!actual.includes('<image') && !actual.includes('NaN'), symbolSet);
    }
  }
});

test('all eight families loop in place, preserve source volume and vary density without blank frames', () => {
  assert.equal(loopFieldSnapshot, symbolLoopSnapshot);
  for (const { id: pattern } of PATTERNS) {
    const field = fieldFor('geometric');
    field.pattern = field.settings.pattern = pattern;
    field.settings.symbolSet = pattern === 'symbols' ? 'geometric' : 'ascii';
    field.marks = Array.from({ length: 12 }, (_, i) => ({ ...field.marks[0], id: `point-${i}`, x: 180 + i * 40, y: 210 + i * 23, z: i * 3, tone: .15 + i * .07, seed: i / 13, shape: pattern === 'hatch' ? 'dash' : 'circle', angle: pattern === 'hatch' ? -.7 : 0, weight: .18 }));
    const shapes = new Set();
    for (const phase of [0, .1, .25, .5, .75, .9]) {
      const stillDensity = symbolLoopSnapshot(field, { loopDensity: 0 }, phase);
      const varyingDensity = symbolLoopSnapshot(field, { loopDensity: 1 }, phase);
      assert.ok(varyingDensity.marks.length >= field.marks.length, pattern);
      for (const source of field.marks) {
        const fixed = stillDensity.marks.filter(mark => mark.id === source.id);
        const changed = varyingDensity.marks.filter(mark => mark.id === source.id);
        assert.ok(Math.abs(fixed.reduce((sum, mark) => sum + mark.alpha, 0) - source.alpha) < 1e-12, pattern);
        assert.ok(changed.reduce((sum, mark) => sum + mark.alpha, 0) >= source.alpha * .55 - 1e-12, pattern);
        for (const mark of changed) {
          assert.deepEqual([mark.x, mark.y, mark.z, mark.tone, mark.angle], [source.x, source.y, source.z, source.tone, source.angle], pattern);
          assert.ok(mark.size >= source.size * .55 && mark.size <= source.size * 1.2, pattern);
          shapes.add(mark.shape);
        }
      }
      assert.notDeepEqual(varyingDensity.marks, stillDensity.marks, pattern);
    }
    assert.ok(shapes.size >= 2, pattern);
    if (pattern === 'hatch') assert.deepEqual(shapes, new Set(['dash', 'cross']));
    field.settings.loopDensity = 1;
    assert.deepEqual(draw(field, { symbolPhase: 0, progress: 0 }), draw(field, { symbolPhase: 1, progress: 1 }), pattern);
    for (const phase of [0, .23, .58, 1]) {
      const snapshot = symbolLoopSnapshot(field, field.settings, phase);
      assert.equal(buildSVG(field, field.settings, { motion: 'symbols-loop', symbolPhase: phase }), buildSVG(snapshot, field.settings), pattern);
    }
  }
});

function symbolSignature(commands) {
  return JSON.stringify(commands.filter(call => ['arc', 'rect', 'lineTo', 'fillText', 'drawImage'].includes(call[0])).map(call => {
    if (call[0] === 'fillText') return ['glyph', call[1]];
    if (call[0] === 'drawImage') return call.slice(0, 6);
    return call[0];
  }));
}

test('all formation motions keep every mosaic repertoire changing through90% and settle exactly', () => {
  for (const native3D of [false, true]) for (const symbolSet of ['geometric', 'ascii', 'bitmap', 'tiles']) {
    const field = fieldFor(symbolSet);
    if (native3D) { field.is3D = true; Object.assign(field.marks[0], { z: 100, nx: 0, ny: 0, nz: 1 }); }
    for (const motion of ['fixed', 'fluid', 'wave', 'vortex']) {
      for (const progress of [.8, .9]) {
        const signatures = new Set([0, .25, .5, 1, 2].map(time => symbolSignature(draw(field, { motion, progress, time, cycleSymbols: true }))));
        assert.ok(signatures.size > 1, `${native3D},${symbolSet},${motion},${progress}`);
      }
      assert.equal(symbolSignature(draw(field, { motion, progress: .9, time: 0, cycleSymbols: false })), symbolSignature(draw(field, { motion, progress: .9, time: 2, cycleSymbols: false })), `${symbolSet},${motion}: the checkbox is respected`);
      assert.deepEqual(draw(field, { motion, progress: 1, time: 0 }), draw(field, { motion, progress: 1, time: 100 }), `${symbolSet},${motion}`);
      assert.deepEqual(draw(field, { motion, progress: 1, cycleSymbols: true }), draw(field, { motion, progress: 1, cycleSymbols: false }), `${symbolSet},${motion}`);
    }
  }
});
