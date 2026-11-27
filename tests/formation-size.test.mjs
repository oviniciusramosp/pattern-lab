import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, drawField, projectMark } from '../src/engine.mjs';

const oldDocument = globalThis.document;
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {} }) }) };
test.after(() => { globalThis.document = oldDocument; });

function draw(field, options) {
  const ctx = { canvas: { width: 960, height: 960 }, marks: [] };
  for (const method of ['save', 'restore', 'setTransform', 'clearRect', 'fillRect', 'translate', 'scale', 'rotate', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'rect', 'fill', 'stroke']) ctx[method] = () => {};
  ctx.arc = (x, y, radius) => ctx.marks.push({ kind: 'circle', x, y, size: radius * 2 });
  ctx.fillText = () => ctx.marks.push({ kind: 'glyph', size: Number(ctx.font.match(/([\d.]+)px/)[1]) });
  ctx.drawImage = (...args) => ctx.marks.push({ kind: 'tile', size: args.at(-2) });
  drawField(ctx, field, field.settings, { transparent: true, ...options });
  return ctx.marks;
}

function fieldFor(pattern, native3D = false) {
  return {
    width: 960, height: 960, is3D: native3D,
    settings: { pattern, symbolSet: 'geometric' },
    marks: [5.5, 19].map((size, i) => ({ id: String(i), x: 360 + i * 130, y: 420 + i * 40, z: 35 + i * 20, nx: 0, ny: 0, nz: 1, tone: .6, depth: .6, detail: i ? 0 : 1, seed: 0, alpha: 1, size, shape: 'circle' })),
  };
}

test('all formation motions use each final adaptive diameter from the first visible frame', () => {
  for (const { id: pattern } of PATTERNS) for (const native3D of [false, true]) for (const rotationY of [0, 37]) {
    const finalField = fieldFor(pattern, native3D);
    const previous = { ...finalField, marks: finalField.marks.map(mark => ({ ...mark, x: mark.x - 90, size: mark.size * .2, nx: .6, nz: .8 })) };
    const expected = finalField.marks.map(mark => projectMark(mark, { is3D: native3D, rotationY, depth: .7 }).size);
    // The magnetic ring is the one deliberate exception: its waiting filings breathe (tested below).
    for (const motion of ['fixed', 'fluid', 'wave', 'vortex', 'magnetic', 'graph']) for (const progress of [0, .08, .25, .5, .9, 1]) {
      const marks = draw(finalField, { motion, progress, time: progress * 4, cycleSymbols: false, fromField: previous, morph: progress, finalField, rotationY, depth: .7 });
      if (motion === 'fixed' && progress === 0) { assert.equal(marks.length, 0); continue; }
      assert.equal(marks.length, 2, `${pattern}/${motion}/${native3D}/${progress}`);
      marks.forEach((mark, i) => assert.equal(mark.size, expected[i], `${pattern}/${motion}/${native3D}/${progress}/${i}`));
    }
  }
});

test('magnetic formation: the magnet sweeps in, its leading side fills first, filings stick and ride home', () => {
  const field = fieldFor('stipple');
  // Mark 0 belongs to the trailing side of the drawing, mark 1 to the leading side.
  Object.assign(field.marks[0], { x: 250 });
  Object.assign(field.marks[1], { x: 700, seed: 1 });
  const run = seconds => Array.from({ length: 601 }, (_, step) => draw(field, { motion: 'magnetic', progress: step / 600, turbulence: .6, formationSeconds: seconds }));
  const frames = run(6), release = 60;
  const arrival = sequence => sequence.findIndex(frame => frame.every((mark, i) => Math.hypot(mark.x - field.marks[i].x, mark.y - field.marks[i].y) < 1e-9));
  const steps = field.marks.map((anchor, i) => {
    const start = frames[0][i];
    assert.ok(start.x < anchor.x - 40 && Math.abs(start.y - anchor.y) < 100, 'rests behind its place, along the path of the magnet');
    assert.ok(frames.slice(0, release + 1).every(frame => frame[i].x === start.x && frame[i].y === start.y), 'lies still until the magnet is near');
    assert.ok(Math.min(...frames.map(frame => frame[i].x)) < start.x - 40, 'leaps back to meet the magnet coming from the left');
    return frames.slice(1).map((frame, k) => Math.hypot(frame[i].x - frames[k][i].x, frame[i].y - frames[k][i].y));
  });
  const peaks = steps.map(speed => speed.indexOf(Math.max(...speed)));
  steps.forEach((speed, i) => {
    assert.ok(speed.slice(release, peaks[i]).every((step, k) => step <= speed[release + k + 1] + 1e-9), 'keeps accelerating up to contact');
    assert.ok(speed[peaks[i]] > speed[peaks[i] + 2] * 1.8, 'then loses that speed at once: it is stuck to the magnet');
  });
  assert.ok(peaks[1] < peaks[0] - 10, 'the leading side of the drawing is filled before the trailing side');
  // Once both are caught they move as one rigid shape: the magnet itself.
  const caught = Math.max(...peaks) + 2;
  const offset = { x: field.marks[1].x - field.marks[0].x, y: field.marks[1].y - field.marks[0].y };
  assert.ok(caught < arrival(frames) - 20);
  for (const frame of frames.slice(caught)) assert.ok(Math.hypot(frame[1].x - frame[0].x - offset.x, frame[1].y - frame[0].y - offset.y) < 1e-9);
  assert.ok(Math.abs((arrival(frames) / 600 - .1) * 6 - 1.6) < .03, 'the approach takes 1.6 s');
  assert.ok(Math.abs((arrival(run(12)) / 600 - .1) * 12 - 1.6) < .05, 'and the same real time at twice the duration');
  assert.ok(arrival(run(1)) <= 564, 'a short formation compresses the approach instead of cutting it');
  field.marks.forEach((anchor, i) => assert.deepEqual(frames.at(-1)[i], { kind: 'circle', x: anchor.x, y: anchor.y, size: anchor.size }));
});

test('magnetic ring: filings wait on a ring, the rim of the rising drawing fills first, the centre last', () => {
  const field = fieldFor('stipple');
  // Mark 0 sits near the centre of the drawing, mark 1 near its rim.
  Object.assign(field.marks[0], { x: 520, y: 450, seed: .5 });
  Object.assign(field.marks[1], { x: 480, y: 160, seed: .5 });
  const frames = Array.from({ length: 601 }, (_, step) => draw(field, { motion: 'magnetic-ring', progress: step / 600, time: step / 100, turbulence: 0, formationSeconds: 6 }));
  const release = 60, polar = mark => ({ radius: Math.hypot(mark.x - 480, mark.y - 480), angle: Math.atan2(mark.y - 480, mark.x - 480) });
  const steps = field.marks.map((anchor, i) => {
    const start = polar(frames[0][i]);
    assert.ok(Math.abs(start.radius - .44 * 960) < 30, 'starts on the ring');
    assert.ok(Math.abs(start.angle - polar(anchor).angle) < .1, 'in the direction of its own place');
    assert.ok(frames.slice(0, release + 1).every(frame => frame[i].x === frames[0][i].x && frame[i].y === frames[0][i].y), 'lies still until the magnet rises');
    assert.deepEqual(frames.at(-1)[i], { kind: 'circle', x: anchor.x, y: anchor.y, size: anchor.size });
    return frames.slice(1).map((frame, k) => Math.hypot(frame[i].x - frames[k][i].x, frame[i].y - frames[k][i].y));
  });
  const peaks = steps.map(speed => speed.indexOf(Math.max(...speed)));
  steps.forEach((speed, i) => {
    assert.ok(speed.slice(release, peaks[i]).every((step, k) => step <= speed[release + k + 1] + 1e-9), 'keeps accelerating up to contact');
    assert.ok(speed[peaks[i]] > speed[peaks[i] + 2] * 1.8, 'then loses that speed at once: it is stuck to the magnet');
  });
  assert.ok(peaks[1] < peaks[0] - 10, 'the rim is filled before the centre');
  // Once caught, both sit on the same magnet, still growing to its final size.
  for (const frame of frames.slice(Math.max(...peaks) + 2)) {
    const scales = field.marks.map((anchor, i) => polar(frame[i]).radius / polar(anchor).radius);
    assert.ok(Math.abs(scales[0] - scales[1]) < 1e-9 && scales[0] > .55 - 1e-9 && scales[0] <= 1 + 1e-9);
    field.marks.forEach((anchor, i) => assert.equal(frame[i].size, anchor.size, 'a caught filing has its final size'));
  }
  // The ring is held for 1.5 s, and meanwhile each filing breathes a little.
  assert.ok(peaks.every(peak => peak > 150));
  const breathing = frames.slice(0, 150).map(frame => frame[0].size / field.marks[0].size);
  assert.ok(Math.min(...breathing) > .85 && Math.max(...breathing) < 1.07, 'subtle');
  assert.ok(Math.max(...breathing) - Math.min(...breathing) > .1, 'but alive');
});

test('pattern evolution and appearing/disappearing marks fade without changing final size', () => {
  const finalField = fieldFor('stipple');
  const blank = { ...finalField, marks: [] };
  const stages = [0.2, 1.8, .6].map(scale => ({ ...finalField, marks: finalField.marks.map(mark => ({ ...mark, size: mark.size * scale })) }));
  for (const target of stages) for (const morph of [.1, .3, .7, 1]) {
    for (const previous of [blank, ...stages]) {
      const marks = draw(target, { motion: 'fluid', progress: .4, fromField: previous, morph, finalField });
      assert.deepEqual(marks.map(mark => mark.size), finalField.marks.map(mark => mark.size));
    }
  }
  for (const morph of [0, .3, .7, .9]) {
    const marks = draw(blank, { motion: 'fluid', progress: .4, fromField: finalField, morph });
    assert.deepEqual(marks.map(mark => mark.size), finalField.marks.map(mark => mark.size));
  }
});

test('ASCII and bitmap repertoires retain final cell size while symbols alternate during formation', () => {
  for (const symbolSet of ['ascii', 'bitmap', 'tiles']) {
    const field = fieldFor('symbols');
    field.settings = { pattern: 'symbols', symbolSet, characters: '.#@', tileIds: ['checker-4'] };
    field.marks = [{ ...field.marks[0], size: 21, shape: symbolSet === 'ascii' ? 'glyph' : 'tile', glyph: '#', tileId: symbolSet === 'bitmap' ? 'bitmap-29' : 'checker-4' }];
    for (const motion of ['fixed', 'fluid', 'wave', 'vortex', 'magnetic']) for (const progress of [.25, .5, .85, .95, 1]) {
      const marks = draw(field, { motion, progress, time: progress * 4, cycleSymbols: true, finalField: field });
      assert.ok(marks.length > 0);
      assert.ok(marks.every(mark => mark.size === 21), `${symbolSet}/${motion}/${progress}`);
    }
  }
});

test('graph formation blooms from the centre and lands exactly on every anchor', () => {
  const field = fieldFor('dust');
  field.marks[1].seed = .9;
  const frames = Array.from({ length: 101 }, (_, step) => draw(field, { motion: 'graph', progress: step / 100 }));
  for (const [i, anchor] of field.marks.entries()) {
    const distances = frames.map(frame => Math.hypot(frame[i].x - anchor.x, frame[i].y - anchor.y));
    assert.ok(Math.hypot(frames[0][i].x - 480, frames[0][i].y - 480) < 30, 'starts gathered at the centre');
    assert.ok(Math.max(...distances.slice(70)) < 3, 'settles well before the end');
    assert.deepEqual(frames.at(-1)[i], { kind: 'circle', x: anchor.x, y: anchor.y, size: anchor.size });
  }
  // Its marks never pair with another family's field on the way in.
  const other = { ...field, marks: field.marks.map(mark => ({ ...mark, x: mark.x + 200 })) };
  assert.deepEqual(draw(field, { motion: 'graph', progress: .4, fromField: other, morph: .4 }), frames[40]);
});
