import test from 'node:test';
import assert from 'node:assert/strict';
import { drawField, buildSVG, projectMark, loopFieldSnapshot } from '../src/engine.mjs';

const settings = { pattern: 'stipple', shape: 'circle', foreground: '#ffffff', background: '#000000' };
const point = { id: 'front', x: 520, y: 420, z: 90, nx: 0, ny: 0, nz: 1, tone: .8, materialTone: 1, size: 14, shape: 'circle', seed: .2, depth: .1, alpha: .8 };
const box = {
  width: 960, height: 960, is3D: true, settings,
  marks: [
    point,
    { ...point, id: 'back', z: -90, nz: -1 },
    { ...point, id: 'right', x: 600, z: 0, nx: 1, nz: 0 },
    { ...point, id: 'left', x: 360, z: 0, nx: -1, nz: 0 },
    { ...point, id: 'top', y: 320, z: 0, ny: -1, nz: 0 },
    { ...point, id: 'bottom', y: 560, z: 0, ny: 1, nz: 0 },
  ],
};

function draw(field, options = {}) {
  const ctx = { canvas: { width: 960, height: 960 }, calls: [] };
  for (const method of ['save', 'restore', 'setTransform', 'clearRect', 'fillRect', 'translate', 'scale', 'rotate', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'rect', 'arc', 'fill']) ctx[method] = (...args) => ctx.calls.push([method, ...args, ctx.globalAlpha]);
  drawField(ctx, field, field.settings, { progress: 1, transparent: true, ...options });
  return ctx.calls;
}
const rounded = value => Number(value.toFixed(3));

test('native mesh projection uses actual thickness, rotates normals and ignores estimated relief', () => {
  assert.deepEqual(projectMark(point, { rotationY: 0 }), projectMark(point, { rotationY: 360 }));
  assert.equal(projectMark(point).x, point.x);
  assert.equal(projectMark(point).y, point.y);
  assert.equal(projectMark(point).z, point.z);
  assert.equal(projectMark(point).visible, true);
  const side = projectMark(point, { rotationY: 90 });
  assert.ok(Math.abs(side.x - (480 + point.z)) < 1e-12);
  assert.ok(Math.abs(side.z + (point.x - 480)) < 1e-12);
  assert.equal(side.visible, false);
  assert.ok(Math.abs(side.nx - 1) < 1e-12);
  assert.deepEqual(projectMark(point, { rotationY: 57, depth: 0 }), projectMark(point, { rotationY: 57, depth: 1 }));
  const alteredTone = projectMark({ ...point, depth: .99, seed: .99, tone: .01, materialTone: .01 }, { rotationY: 57 });
  const original = projectMark(point, { rotationY: 57 });
  assert.deepEqual([alteredTone.x, alteredTone.y, alteredTone.z, alteredTone.size], [original.x, original.y, original.z, original.size], 'albedo and sampled family tone must not be applied twice');
  const roll = projectMark(point, { rotationZ: 90 });
  assert.ok(Math.abs(roll.x - (480 - (point.y - 480))) < 1e-12);
  assert.ok(Math.abs(roll.y - (480 + (point.x - 480))) < 1e-12);
});

test('front, back and side views expose actual surfaces in Canvas and SVG', () => {
  for (const [rotationY, id] of [[0, 'front'], [90, 'left'], [180, 'back'], [270, 'right'], [360, 'front']]) {
    const visible = box.marks.filter(mark => projectMark(mark, { rotationY }).visible);
    assert.deepEqual(visible.map(mark => mark.id), [id]);
    const projected = projectMark(visible[0], { rotationY });
    const arcs = draw(box, { rotationY }).filter(call => call[0] === 'arc');
    assert.equal(arcs.length, 1);
    assert.deepEqual(arcs[0].slice(1, 4), [projected.x, projected.y, projected.size / 2]);
    const svg = buildSVG(box, settings, { transparent: true, rotationY });
    assert.equal((svg.match(/<circle /g) || []).length, 1);
    assert.ok(svg.includes(`cx="${rounded(projected.x)}" cy="${rounded(projected.y)}" r="${rounded(projected.size / 2)}"`));
  }
  assert.deepEqual(draw(box, { rotationY: 0 }), draw(box, { rotationY: 360 }));
  assert.equal(buildSVG(box, settings, { rotationY: 0 }), buildSVG(box, settings, { rotationY: 360 }));
  assert.deepEqual(box.marks.filter(mark => projectMark(mark, { rotationX: 90 }).visible).map(mark => mark.id), ['bottom']);
  assert.equal(projectMark({ ...point, nx: 1, nz: .01 }).visible, false, 'nearly tangent normals are culled');
});

test('3D loops use identical snapshot geometry and repeat at a fixed camera', () => {
  const field = { ...box, settings: { ...settings, loopDensity: 1 } };
  for (const rotationY of [0, 47, 90, 180, 270]) {
    for (const phase of [0, .2, .53, 1]) {
      const snapshot = loopFieldSnapshot(field, field.settings, phase);
      const options = { transparent: true, rotationY };
      assert.equal(buildSVG(field, field.settings, { ...options, motion: 'symbols-loop', symbolPhase: phase }), buildSVG(snapshot, field.settings, options));
      assert.deepEqual(draw(field, { rotationY, motion: 'symbols-loop', symbolPhase: phase, progress: 0 }), draw(field, { rotationY, motion: 'symbols-loop', symbolPhase: phase, progress: 1 }));
    }
    assert.deepEqual(draw(field, { rotationY, motion: 'symbols-loop', symbolPhase: 0 }), draw(field, { rotationY, motion: 'symbols-loop', symbolPhase: 1 }));
  }
});

test('native field joins interpolate real Z and normals without a final projection jump', () => {
  const a = { ...box, marks: [{ ...point, x: 300, z: -80, nx: -.6, nz: .8 }] };
  const b = { ...box, marks: [{ ...point, x: 500, z: 20, nx: .2, nz: .98 }] };
  const c = { ...box, marks: [{ ...point, x: 650, z: 120, nx: .6, nz: .8 }] };
  const frame = { progress: .8, rotationY: 25, time: 4, motion: 'fluid', morphCurve: 'spline', finalField: c };
  assert.deepEqual(draw(b, { ...frame, fromField: a, afterField: c, morph: 1 }), draw(c, { ...frame, fromField: b, beforeField: a, morph: 0 }));
  assert.deepEqual(draw(b, { fromField: a, morph: 1, rotationY: 25 }), draw(b, { rotationY: 25 }));
  assert.ok(draw(b, { ...frame, fromField: a, morph: .5 }).flat().filter(value => typeof value === 'number').every(Number.isFinite));
});
