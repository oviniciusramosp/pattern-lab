import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, buildField, drawField, buildSVG, projectMark } from '../src/engine.mjs';

// Sampling and draw-command tests need no browser or native canvas dependency.
// Browser QA separately verifies rasterization and the actual installed fonts.
const originalDocument = globalThis.document;
globalThis.document = {
  createElement() {
    const canvas = { width: 960, height: 960 };
    let image, bounds;
    canvas.getContext = () => ({
      drawImage(source, x, y, width, height) { image = source; bounds = { x, y, width, height }; },
      getImageData() {
        const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
          if (x < bounds.x || x >= bounds.x + bounds.width || y < bounds.y || y >= bounds.y + bounds.height) continue;
          const pixel = image.pixel(x, y);
          data.set(pixel, (y * canvas.width + x) * 4);
        }
        return { data };
      },
    });
    return canvas;
  },
};
test.after(() => { globalThis.document = originalDocument; });

const gradient = { width: 960, height: 960, pixel: x => { const value = Math.round((x - 77) / 806 * 255); return [value, value, value, 255]; } };
const common = { spacing: 12, size: 1, contrast: 1, gamma: 1, exposure: 0, seed: 37, foreground: '#fff', background: '#000' };

function context() {
  const ctx = { canvas: { width: 960, height: 960 }, calls: [] };
  for (const method of ['save', 'restore', 'setTransform', 'clearRect', 'fillRect', 'translate', 'scale', 'rotate', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'rect', 'arc', 'fill']) {
    ctx[method] = (...args) => ctx.calls.push([method, ...args]);
  }
  ctx.fillText = (...args) => ctx.calls.push(['fillText', ...args, ctx.font, ctx.textAlign, ctx.textBaseline, ctx.globalAlpha]);
  return ctx;
}

function draw(field, settings, options) {
  const ctx = context();
  drawField(ctx, field, settings, options);
  return ctx.calls;
}

test('all pattern fields are deterministic and contain finite geometry', () => {
  assert.equal(PATTERNS.length, 9);
  for (const { id: pattern } of PATTERNS) {
    const a = buildField(gradient, { ...common, pattern });
    const b = buildField(gradient, { ...common, pattern });
    assert.ok(a.marks.length > 100, pattern);
    assert.deepEqual(a.marks, b.marks, pattern);
    assert.ok(a.marks.every(m => [m.x, m.y, m.size, m.tone].every(Number.isFinite) && m.size > 0));
  }
});

test('geometric mosaic uses multiple primitives inside one image', () => {
  const field = buildField(gradient, { ...common, pattern: 'symbols', symbolSet: 'geometric' });
  assert.deepEqual(new Set(field.marks.map(m => m.shape)), new Set(['circle', 'dash', 'cross', 'diamond', 'square']));
});

test('ASCII mosaic uses a tonal ramp, handles spaces, and limits codepoints', () => {
  const field = buildField(gradient, { ...common, pattern: 'symbols', symbolSet: 'ascii', characters: ' .:+#@' });
  assert.ok(new Set(field.marks.map(m => m.glyph)).size > 1);
  assert.ok(field.marks.every(m => m.shape === 'glyph' && /\S/u.test(m.glyph)));
  assert.ok(field.marks.every(m => m.tone >= 1 / 6));
  const limited = buildField(gradient, { ...common, pattern: 'symbols', symbolSet: 'ascii', characters: '😀'.repeat(40) });
  assert.equal(Array.from(limited.settings.characters).length, 32);
  assert.ok(limited.marks.every(m => m.glyph === '😀'));
});

test('ASCII draws every mark and exports escaped editable SVG text', () => {
  const field = buildField(gradient, { ...common, pattern: 'symbols', symbolSet: 'ascii', characters: '<&@' });
  const calls = draw(field, field.settings, { progress: 1 });
  assert.equal(calls.filter(c => c[0] === 'fillText').length, field.marks.length);
  const svg = buildSVG(field);
  assert.equal((svg.match(/<text /g) || []).length, field.marks.length);
  assert.ok(svg.includes('&lt;'));
  assert.ok(svg.includes('&amp;'));
  const first = field.marks[0];
  const baseline = Number((first.y + first.size * 0.34).toFixed(3));
  assert.ok(svg.includes(`y="${baseline}"`));
});

test('symbols change during formation and settle to an exact static result', () => {
  const settings = { ...common, pattern: 'symbols', symbolSet: 'ascii', characters: '.#@' };
  const field = { width: 960, height: 960, settings, marks: [{ x: 480, y: 480, size: 12, shape: 'glyph', glyph: '@', seed: 0.2, alpha: 1, tone: 0.8 }] };
  const glyphs = calls => calls.filter(c => c[0] === 'fillText').map(c => c[1]);
  const forming = { progress: 0.4, motion: 'fixed', cycleSymbols: true };
  assert.notDeepEqual(glyphs(draw(field, settings, { ...forming, time: 0 })), glyphs(draw(field, settings, { ...forming, time: 1 })));
  assert.deepEqual(draw(field, settings, { ...forming, cycleSymbols: false, time: 0 }), draw(field, settings, { ...forming, cycleSymbols: false, time: 1 }));
  assert.deepEqual(draw(field, settings, { progress: 1, time: 0 }), draw(field, settings, { progress: 1, time: 100 }));
  assert.deepEqual(glyphs(draw(field, settings, { progress: 1 })), ['@']);
});

test('fixed motion reveals density without moving canonical anchors', () => {
  const settings = { ...common, pattern: 'stipple' };
  const marks = [0.1, 0.3, 0.7].map((seed, i) => ({ x: 200 + i * 100, y: 300 + i * 80, size: 12, shape: 'circle', seed, alpha: 1 }));
  const field = { width: 960, height: 960, settings, marks };
  const previous = { ...field, marks: marks.map(mark => ({ ...mark, x: mark.x + 50, y: mark.y - 50 })) };
  for (const progress of [0.2, 0.4, 0.8, 1]) {
    const centers = draw(field, settings, { progress, motion: 'fixed', fromField: previous, morph: 0, time: 5 }).filter(c => c[0] === 'arc').map(c => [c[1], c[2]]);
    for (const [x, y] of centers) assert.ok(marks.some(mark => mark.x === x && mark.y === y));
    if (progress === 1) assert.equal(centers.length, marks.length);
  }
});

test('front and 360-degree projection are exactly equal; edge-on has thickness', () => {
  const marks = [0.1, 0.9].map((depth, i) => ({ x: 300 + i * 300, y: 480, size: 12, shape: 'circle', tone: 0.5, depth }));
  for (const mark of marks) {
    assert.deepEqual(projectMark(mark, { rotationY: 0 }), mark);
    assert.deepEqual(projectMark(mark, { rotationY: 360, rotationX: 360 }), mark);
    for (const rotationY of [90, 180, 270]) {
      const p = projectMark(mark, { rotationY });
      assert.ok([p.x, p.y, p.size].every(Number.isFinite));
      assert.ok(p.size > 0);
    }
  }
  assert.ok(Math.abs(projectMark(marks[0], { rotationY: 90 }).x - projectMark(marks[1], { rotationY: 90 }).x) > 20);
  const settings = { ...common, pattern: 'stipple' };
  const field = { width: 960, height: 960, marks, settings };
  assert.deepEqual(draw(field, settings, { progress: 1, rotationY: 0 }), draw(field, settings, { progress: 1, rotationY: 360 }));
  assert.equal(buildSVG(field, settings, { rotationY: 0 }), buildSVG(field, settings, { rotationY: 360 }));
  const back = projectMark(marks[0], { rotationY: 180 });
  assert.ok(back.x > 480);
});

test('final shape geometry is time-independent for all five primitives', () => {
  for (const shape of ['circle', 'square', 'diamond', 'dash', 'cross']) {
    const field = { width: 960, height: 960, settings: common, marks: [{ x: 480, y: 480, size: 20, shape, angle: 0.4, alpha: 1 }] };
    assert.deepEqual(draw(field, common, { progress: 1, time: 0 }), draw(field, common, { progress: 1, time: 100 }));
    assert.ok(!buildSVG(field).includes('NaN'));
  }
});

test('field transition boundaries preserve motion and relief attributes', () => {
  const makeField = mark => ({ width: 960, height: 960, settings: common, marks: [{ size: 12, shape: 'circle', alpha: 1, ...mark }] });
  const a = makeField({ x: 160, y: 220, seed: 0.4, depth: 0.3, tone: 0.1 });
  for (const attributes of [
    [{ seed: 0.1, depth: 0.2, tone: 0.4 }, { seed: 0.9, depth: 0.8, tone: 0.9 }],
    // Fluid depth falls back to .5; relief depth historically falls back to seed.
    [{ seed: 0.1 }, { seed: 0.9, depth: 0.8, tone: 0.9 }],
    [{}, { depth: 0.8, tone: 0.9 }],
  ]) {
    const b = makeField({ x: 400, y: 420, ...attributes[0] });
    const c = makeField({ x: 600, y: 620, ...attributes[1] });
    for (const motion of ['fluid', 'wave', 'vortex']) {
      for (const morphCurve of [undefined, 'spline']) {
        for (const rotation of [{}, { rotationY: 71, rotationX: -18, depth: 0.85 }]) {
          const frame = { progress: 0.6066666667, time: 3.64, motion, turbulence: 0.6, morphCurve, finalField: c, ...rotation };
          const endOfPrevious = draw(b, common, { ...frame, fromField: a, morph: 1, afterField: c });
          const startOfNext = draw(c, common, { ...frame, fromField: b, morph: 0, beforeField: a });
          assert.deepEqual(startOfNext, endOfPrevious, `${motion}, curve=${morphCurve}, yaw=${rotation.rotationY || 0}`);
        }
      }
    }
  }
});

test('symbol cycling retains the same repertoire phase at field boundaries', () => {
  const settings = { ...common, pattern: 'symbols', symbolSet: 'ascii', characters: '.#@' };
  const makeField = mark => ({ width: 960, height: 960, settings, marks: [{ size: 12, shape: 'glyph', alpha: 1, ...mark }] });
  const a = makeField({ x: 160, y: 220, glyph: '.', seed: 0.4, depth: 0.3, tone: 0.1 });
  const b = makeField({ x: 400, y: 420, glyph: '#', seed: 0.1, depth: 0.2, tone: 0.4 });
  const c = makeField({ x: 600, y: 620, glyph: '@', seed: 0.9, depth: 0.8, tone: 0.9 });
  for (const motion of ['fluid', 'wave', 'vortex']) {
    const frame = { progress: 0.6, time: 3.6, motion, cycleSymbols: true, morphCurve: 'spline', rotationY: 35, finalField: c };
    assert.deepEqual(
      draw(c, settings, { ...frame, fromField: b, morph: 0, beforeField: a }),
      draw(b, settings, { ...frame, fromField: a, morph: 1, afterField: c }),
    );
  }
});

test('spline field positions have continuous nonzero velocity through internal knots', () => {
  const makeField = (x, y, seed, depth, tone) => ({ width: 960, height: 960, settings: common, marks: [{ x, y, seed, depth, tone, size: 12, shape: 'circle', alpha: 1 }] });
  const a = makeField(180, 240, 0.1, 0.2, 0.3);
  const b = makeField(320, 520, 0.8, 0.9, 0.1);
  const c = makeField(700, 360, 0.2, 0.1, 0.8);
  const d = makeField(800, 680, 0.9, 0.7, 0.6);
  const center = (field, options) => draw(field, common, options).find(call => call[0] === 'arc').slice(1, 3);
  const epsilon = 1e-5;
  for (const motion of ['fluid', 'wave', 'vortex']) {
    for (const rotationY of [0, 37]) {
      const frame = { progress: 0.6, time: 3.6, motion, morphCurve: 'spline', rotationY };
      const leftOptions = { ...frame, fromField: a, afterField: c };
      const rightOptions = { ...frame, fromField: b, beforeField: a, afterField: d };
      const knot = center(b, { ...leftOptions, morph: 1 });
      const left = center(b, { ...leftOptions, morph: 1 - epsilon });
      const right = center(c, { ...rightOptions, morph: epsilon });
      const incoming = knot.map((v, axis) => (v - left[axis]) / epsilon);
      const outgoing = knot.map((v, axis) => (right[axis] - v) / epsilon);
      assert.ok(Math.hypot(...incoming) > 1, `${motion}: the transition must not stop at the knot`);
      assert.ok(Math.hypot(...incoming.map((v, axis) => v - outgoing[axis])) < 0.1, `${motion}: incoming/outgoing velocities differ`);
    }
  }
});

test('spline controls preserve final composition and missing-mark fade behavior', () => {
  const makeField = marks => ({ width: 960, height: 960, settings: common, marks });
  const a = makeField([{ x: 240, y: 280, size: 12, shape: 'circle', seed: 0.1, depth: 0.3, tone: 0.2, alpha: 1 }]);
  const b = makeField([{ x: 620, y: 580, size: 20, shape: 'circle', seed: 0.9, depth: 0.7, tone: 0.8, alpha: 1 }]);
  const blank = makeField([]);
  assert.deepEqual(
    draw(b, common, { progress: 1, fromField: a, beforeField: a, afterField: blank, morph: 1, morphCurve: 'spline' }),
    draw(b, common, { progress: 1 }),
  );
  for (const [fromField, field] of [[blank, b], [a, blank], [blank, blank]]) {
    for (const morph of [0, 0.3, 0.7, 1]) {
      const options = { progress: 0.6, time: 3.6, motion: 'fluid', fromField, morph };
      assert.deepEqual(
        draw(field, common, { ...options, morphCurve: 'spline', beforeField: a, afterField: b }),
        draw(field, common, options),
      );
    }
  }
});

test('blank-to-full and full-to-blank transitions remain valid', () => {
  const full = { width: 960, height: 960, settings: common, marks: [{ x: 480, y: 480, size: 10, shape: 'circle', tone: 1 }] };
  const blank = { ...full, marks: [] };
  for (const [fromField, field] of [[blank, full], [full, blank], [blank, blank]]) {
    for (const progress of [0, 0.5, 1]) for (const morph of [0, 0.5, 1]) {
      assert.doesNotThrow(() => draw(field, common, { progress, morph, fromField }));
    }
  }
});

test('diffusion propagates error through opaque black cells', () => {
  const checker = { width: 960, height: 960, pixel: (x, y) => { const value = (Math.floor(x / 15) + Math.floor(y / 15)) % 2 === 0 ? 51 : 0; return [value, value, value, 255]; } };
  const field = buildField(checker, { ...common, pattern: 'diffusion', spacing: 15 });
  assert.ok(field.marks.length > 200, 'zero-tone cells must not discard all quantization error');
  const transparent = { ...checker, pixel: () => [0, 0, 0, 0] };
  assert.equal(buildField(transparent, { ...common, pattern: 'diffusion' }).marks.length, 0);
});

test('black transparent logos remain visible without selecting invert', () => {
  const logo = { width: 960, height: 960, pixel: (x, y) => [0, 0, 0, x > 300 && x < 660 && y > 220 && y < 740 ? 255 : 0] };
  const field = buildField(logo, { ...common, pattern: 'stipple' });
  assert.equal(field.alphaSilhouette, true);
  assert.ok(field.marks.length > 100);
});

test('higher density accepts sub-three-pixel spacing without changing the default', () => {
  const source = { width: 960, height: 960, pixel: (x, y) => [255, 255, 255, x > 450 && x < 510 && y > 450 && y < 510 ? 255 : 0] };
  const coarse = buildField(source, { ...common, spacing: 4, pattern: 'stipple' });
  const dense = buildField(source, { ...common, spacing: 4 / 3, pattern: 'stipple' });
  assert.equal(dense.settings.spacing, 4 / 3);
  assert.ok(dense.marks.length > coarse.marks.length * 8);
  assert.ok(Math.max(...dense.marks.map(mark => mark.size)) < Math.min(...coarse.marks.map(mark => mark.size)));
  assert.equal(buildField(source).settings.spacing, 7);
  assert.equal(buildField(source, { spacing: .1 }).settings.spacing, 1);
});

test('adaptive sizes shrink fine detail while keeping uniform areas and all anchors intact', () => {
  const source = { width: 960, height: 960, pixel: x => {
    const value = x < 480 || x % 24 < 12 ? 128 : 255;
    return [value, value, value, 255];
  } };
  const families = [...PATTERNS.map(({ id: pattern }) => ({ pattern })), ...['ascii', 'bitmap', 'tiles'].map(symbolSet => ({ pattern: 'symbols', symbolSet }))];
  for (const family of families) {
    const pattern = `${family.pattern}/${family.symbolSet || 'geometric'}`;
    const base = buildField(source, { ...common, ...family, adaptiveSize: 0 });
    const adaptive = buildField(source, { ...common, ...family, adaptiveSize: 1 });
    assert.equal(base.marks.length, adaptive.marks.length, pattern);
    let uniform = 0, detailed = 0;
    for (let i = 0; i < base.marks.length; i++) {
      const before = base.marks[i], after = adaptive.marks[i];
      assert.deepEqual([after.id, after.x, after.y, after.shape, after.glyph, after.tileId, after.tone, after.alpha, after.seed], [before.id, before.x, before.y, before.shape, before.glyph, before.tileId, before.tone, before.alpha, before.seed], pattern);
      assert.ok(after.detail >= 0 && after.detail <= 1, pattern);
      assert.ok(Math.abs(after.size - before.size * (1 - .75 * after.detail)) < 1e-12, pattern);
      if (Math.abs(before.tone - 128 / 255) > .001 || before.y < 250 || before.y > 700) continue;
      if (before.x > 180 && before.x < 400) {
        assert.ok(after.detail < 1e-6, pattern);
        assert.ok(Math.abs(after.size - before.size) < 1e-6, pattern);
        uniform++;
      }
      if (before.x > 560 && before.x < 760 && after.detail > .3) {
        assert.ok(after.size < before.size * .775, pattern);
        detailed++;
      }
    }
    assert.ok(uniform > 10 && detailed > 10, `${pattern}: the fixture must compare equal center tones in both regions`);
  }
  assert.equal(buildField(source).settings.adaptiveSize, 0);
  assert.deepEqual(buildField(source, common).marks, buildField(source, { ...common, adaptiveSize: 0 }).marks);
});

test('density scales matching mark identities and jitter around the fixed artboard center', () => {
  const source = { width: 960, height: 960, pixel: () => [255, 255, 255, 255] };
  // Dust is blue noise without a grid, so it has no cell identities to keep.
  const families = [...PATTERNS.filter(({ id }) => id !== 'dust').map(({ id: pattern }) => ({ pattern })), ...['ascii', 'bitmap', 'tiles'].map(symbolSet => ({ pattern: 'symbols', symbolSet }))];
  for (const family of families) {
    const fields = [9, 14, 21.5].map(spacing => buildField(source, { ...common, ...family, spacing }));
    const tileMode = ['bitmap', 'tiles'].includes(family.symbolSet);
    const anchor = fields[0].marks.find(mark => mark.id === '0:0');
    assert.ok(anchor, JSON.stringify(family));
    assert.deepEqual([anchor.x, anchor.y], [480, 480]);
    const reference = new Map(fields[0].marks.map(mark => [mark.id, mark]));
    for (const field of fields) {
      const step = field.settings.spacing * (tileMode ? 4 : 1);
      const central = field.marks.find(mark => mark.id === '0:0');
      assert.deepEqual([central.x, central.y, central.seed, central.depth], [480, 480, anchor.seed, anchor.depth]);
      let compared = 0;
      assert.equal(new Set(field.marks.map(mark => mark.id)).size, field.marks.length);
      for (const mark of field.marks) {
        const [col, row] = mark.id.split(':').map(Number);
        if (Math.abs(col) > 3 || Math.abs(row) > 3) continue;
        const before = reference.get(mark.id);
        assert.ok(before, `${family.pattern}, ${mark.id}`);
        for (const axis of ['x', 'y']) assert.ok(Math.abs((mark[axis] - 480) / step - (before[axis] - 480) / (9 * (tileMode ? 4 : 1))) < 1e-10, `${family.pattern}, ${mark.id}, ${axis}`);
        assert.equal(mark.seed, before.seed, `${family.pattern}, ${mark.id}`);
        assert.equal(mark.depth, before.depth, `${family.pattern}, ${mark.id}`);
        compared++;
      }
      assert.ok(compared >= 49, JSON.stringify(family));
      if (family.pattern === 'hatch') {
        const secondary = field.marks.find(mark => mark.id === '0:0:h');
        assert.ok(secondary);
        assert.notEqual(secondary.seed, central.seed);
        assert.equal(secondary.seed, reference.get('0:0:h').seed);
      }
    }
  }
});

test('Bayer and grid phase stay centered and repeat correctly across negative indices', () => {
  const source = { width: 960, height: 960, pixel: () => [80, 80, 80, 255] };
  for (const pattern of ['bayer', 'grid']) {
    let reference;
    for (const spacing of [7, 12, 24]) {
      const field = buildField(source, { ...common, pattern, spacing });
      const ids = new Set(field.marks.filter(mark => {
        const [col, row] = mark.id.split(':').map(Number);
        return Math.abs(col) <= 8 && Math.abs(row) <= 8;
      }).map(mark => mark.id));
      if (reference) assert.deepEqual(ids, reference, `${pattern}, ${spacing}`);
      else reference = ids;
      assert.ok(ids.has('0:0') && ids.has('-8:0') && ids.has('8:0'), pattern);
      assert.ok(!ids.has('-1:0'), pattern);
      if (pattern === 'grid') assert.ok(!ids.has('-2:0'), 'negative coarse-grid phases must use a positive modulo');
      for (const mark of field.marks) {
        const [col, row] = mark.id.split(':').map(Number);
        assert.ok(Math.abs(mark.x - (480 + col * spacing)) < 1e-10);
        assert.ok(Math.abs(mark.y - (480 + row * spacing)) < 1e-10);
      }
    }
  }
});

test('signed diffusion identities retain finite in-bounds lattice coordinates', () => {
  const source = { width: 960, height: 480, pixel: () => [160, 160, 160, 255] };
  for (const spacing of [7, 12.5, 24]) {
    const field = buildField(source, { ...common, pattern: 'diffusion', spacing });
    assert.ok(field.marks.length > 100);
    assert.equal(new Set(field.marks.map(mark => mark.id)).size, field.marks.length);
    assert.ok(field.marks.some(mark => mark.id.startsWith('-')));
    for (const mark of field.marks) {
      const [col, row] = mark.id.split(':').map(Number);
      assert.ok([mark.x, mark.y, mark.size, mark.seed].every(Number.isFinite));
      assert.ok(mark.x > 0 && mark.x < 960 && mark.y > 0 && mark.y < 960);
      assert.ok(Math.abs(mark.x - (480 + col * spacing)) < 1e-10);
      assert.ok(Math.abs(mark.y - (480 + row * spacing)) < 1e-10);
    }
  }
});

test('dust keeps one dot size and spaces dots by tone without touching neighbours', () => {
  const field = buildField(gradient, { ...common, pattern: 'dust', spacing: 9 });
  const near = 9 * .62;
  assert.ok(new Set(field.marks.map(mark => mark.size)).size === 1);
  const count = (from, to) => field.marks.filter(mark => mark.x >= from && mark.x < to).length;
  const dark = count(77, 279), middle = count(279, 480), bright = count(681, 883);
  assert.ok(dark * 3 < middle && middle * 1.5 < bright, `${dark}/${middle}/${bright}`);
  for (const [i, a] of field.marks.entries()) for (let j = 0; j < i; j++) {
    const b = field.marks[j];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= near - 1e-9);
  }
});
