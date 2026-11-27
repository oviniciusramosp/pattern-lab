import test from 'node:test';
import assert from 'node:assert/strict';
import { densityPlan, densityState, densityLeaf, splitRank, sourceBounds } from '../src/density-reveal.mjs';

for (const width of [1080, 1920, 2160]) test(`equal detail octaves across time at ${width}px with density0–300`, () => {
  for (const spacing of [18, 8.9, 4, 400 / 300]) {
    const plan = densityPlan(width, width, spacing);
    assert.equal(densityState(plan, 0).count, plan.rootCount);
    assert.equal(densityState(plan, 1).count, plan.finalCount);
    for (let step = 0; step <= 100; step++) {
      const t = step / 100;
      const state = densityState(plan, t);
      const ideal = plan.rootCount * 4 ** (plan.depth * t);
      assert.ok(Math.abs(state.count - ideal) < 3.0001, 'only one atomic split of quantization');
      assert.equal(state.count, state.coarseCount + state.splits * 3);
      assert.ok(state.splits >= 0 && state.splits < state.coarseCount);
    }
    assert.ok(densityState(plan, .05).count < plan.rootCount * 1.6, 'the first frames must not collapse the pattern to pixel-size cells');
    for (let level = 1; level < plan.depth; level++) {
      const time = level / plan.depth;
      assert.equal(densityState(plan, time).side, plan.rootSide * 2 ** level);
      assert.equal(densityState(plan, time).splits, 0, 'each completed octave joins the next one exactly');
    }
  }
});

test('each deterministic split prefix is a bijection and grows geometrically', () => {
  for (const bits of [2, 4, 8, 12]) {
    const count = 2 ** bits;
    const order = Array.from({ length: count }, (_, index) => splitRank(index, bits));
    assert.equal(new Set(order).size, count);
    const first = order.filter(rank => rank < count / 4);
    const second = order.filter(rank => rank < count / 2);
    assert.ok(first.every(rank => second.includes(rank)));
  }
  const plan = densityPlan(64, 64, 24);
  const parent = densityLeaf(plan, 0, .5, .5);
  const child = densityLeaf(plan, .01, .5, .5);
  assert.equal(child.side, parent.side * 2);
  assert.equal(child.width, parent.width / 2);
});

test('seeking backwards and triangle loops recover the exact same partition', () => {
  const plan = densityPlan(1080, 1080, 9);
  const points = [[0,0], [540,540], [1079,1079], [222,675]];
  const first = points.map(([x,y]) => densityLeaf(plan, .37, x, y));
  points.forEach(([x,y]) => densityLeaf(plan, .8, x, y));
  assert.deepEqual(points.map(([x,y]) => densityLeaf(plan, .37, x, y)), first);
  assert.deepEqual(densityState(plan, -.1), densityState(plan, 0));
  assert.deepEqual(densityState(plan, 1.1), densityState(plan, 1));
});

test('all roots preserve the initial pattern, and refined leaves cover the full canvas exactly', () => {
  const plan = densityPlan(64, 64, 18);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    assert.equal(densityLeaf(plan, 0, x, y).base, true);
    const leaf = densityLeaf(plan, 1, x + .5, y + .5);
    assert.equal(leaf.base, false);
    assert.equal(leaf.width, 1);
    assert.ok(x + .5 >= leaf.x && x + .5 < leaf.x + leaf.width);
  }
});

test('source sampling retains the original fit, aspect ratio and transparent margins', () => {
  assert.deepEqual(sourceBounds({ width: 400, height: 200 }, 1000, 1000), { x: 80, y: 290, width: 840, height: 420 });
  assert.deepEqual(sourceBounds({ naturalWidth: 200, naturalHeight: 400 }, 2000, 2000), { x: 580, y: 160, width: 840, height: 1680 });
  assert.equal(sourceBounds(null, 1000, 1000), null);
});


test('GPU Morton/bitwise permutation agrees with the CPU partition in both axes', () => {
  const spread = number => {
    let v = number >>> 0;
    v = (v | (v << 8)) & 0x00ff00ff;
    v = (v | (v << 4)) & 0x0f0f0f0f;
    v = (v | (v << 2)) & 0x33333333;
    return ((v | (v << 1)) & 0x55555555) >>> 0;
  };
  const reverse = number => {
    let v = number >>> 0;
    v = ((v >>> 1) & 0x55555555) | ((v & 0x55555555) << 1);
    v = ((v >>> 2) & 0x33333333) | ((v & 0x33333333) << 2);
    v = ((v >>> 4) & 0x0f0f0f0f) | ((v & 0x0f0f0f0f) << 4);
    v = ((v >>> 8) & 0x00ff00ff) | ((v & 0x00ff00ff) << 8);
    return ((v >>> 16) | (v << 16)) >>> 0;
  };
  for (const side of [2, 4, 16, 64, 1024, 4096]) {
    const bits = Math.round(Math.log2(side * side));
    for (const [x, y] of [[0,0], [1,0], [0,1], [side - 1,0], [0,side - 1], [side - 1,side - 1], [Math.floor(side / 3), Math.floor(side / 2)]]) {
      const gpuRank = reverse(spread(x) | (spread(y) << 1)) >>> (32 - bits);
      assert.equal(gpuRank, splitRank(x + y * side, bits), `${side}/${x}/${y}`);
    }
  }
});

test('revealed relief uses the same front-relative camera as the pattern and closes a full turn', async () => {
  const { projectReliefPoint, normalizedRotation } = await import('../src/density-reveal.mjs');
  const { projectMark } = await import('../src/engine.mjs');
  for (const tone of [.1, .5, .9]) for (const depth of [0, .55, 1]) for (const rotationY of [0, 30, 90, 180, 270, 360]) {
    const actual = projectReliefPoint(630, 390, tone, { rotationY, depth });
    const expected = projectMark({ x: 630, y: 390, size: 1, tone, depth: .5 }, { rotationY, depth, is3D: false });
    assert.ok(Math.abs(actual.x - expected.x) < 1e-10);
    assert.ok(Math.abs(actual.y - expected.y) < 1e-10);
  }
  assert.deepEqual(projectReliefPoint(630, 390, .9, { rotationY: 0 }), projectReliefPoint(630, 390, .9, { rotationY: 360 }));
  assert.equal(normalizedRotation(-360), 0);
  assert.equal(normalizedRotation(720), 0);
  const shallow = projectReliefPoint(630, 390, .9, { rotationY: 90, depth: 0 });
  const raised = projectReliefPoint(630, 390, .9, { rotationY: 90, depth: 1 });
  assert.ok(raised.x > shallow.x + 50, 'side view exposes actual tonal relief instead of only scaling a flat snapshot');
});

test('relief height follows alpha over a neutral plane rather than sharp display-color edges', async () => {
  const { reliefTone, projectReliefPoint } = await import('../src/density-reveal.mjs');
  assert.equal(reliefTone(255, 255, 255, 0), .5);
  assert.equal(reliefTone(0, 0, 0, 0), .5, 'invisible RGB never raises the surface');
  assert.equal(reliefTone(0, 0, 0, 255), .65, 'opaque dark shapes still have modest volume');
  assert.ok(Math.abs(reliefTone(255, 255, 255, 255) - 1) < 1e-12);
  assert.equal(reliefTone(255, 255, 255, 127.5), .75);
  const outside = projectReliefPoint(480, 480, reliefTone(255, 255, 255, 0), { rotationY: 90, depth: 1 });
  const face = projectReliefPoint(480, 480, reliefTone(255, 255, 255, 255), { rotationY: 90, depth: 1 });
  assert.equal(outside.x, 480);
  assert.ok(Math.abs(face.x - (480 + 90 * (1400 - 90) / 1400)) < 1e-10);
});
