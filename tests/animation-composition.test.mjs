import test from 'node:test';
import assert from 'node:assert/strict';
import { animationFrame, animationSpan, seekAnimationProgress, imageRotationStart } from '../src/timeline.mjs';

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} differs from ${b}`);
const circularDistance = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

test('all entrance, exit and looping combinations have deterministic endpoints', () => {
  for (const entrance of [false, true]) for (const exit of [false, true]) for (const loop of [false, true]) {
    const config = { entrance, exit, loop, motion: 'fluid' };
    const first = animationFrame(config, 0);
    const final = animationFrame(config, 1);
    assert.equal(first.formation, entrance ? 0 : 1);
    assert.equal(first.opacity, entrance ? 0 : 1);
    assert.equal(final.formation, exit && !loop ? 0 : 1);
    assert.equal(final.opacity, exit && !loop ? 0 : 1);
    assert.equal(final.finished, !loop);
    assert.equal(animationFrame(config, 50).finished, !loop);
    if (loop) assert.equal(animationFrame(config, .85).phase, 'loop');
  }
});

test('entry and exit share a settled hold, and loops suppress exit without mutating config', () => {
  const finite = { entrance: true, exit: true, loop: false };
  assert.equal(animationFrame(finite, .2).formation, .5);
  assert.equal(animationFrame(finite, .5).formation, 1);
  near(animationFrame(finite, .8).formation, .5);
  const looping = { ...finite, loop: true };
  for (const p of [.6, .8, 1, 2, 100]) {
    assert.equal(animationFrame(looping, p).formation, 1);
    assert.equal(animationFrame(looping, p).opacity, 1);
  }
  assert.equal(looping.exit, true);
});

test('loop entry meets its first live phase without an intermediate static conversion', () => {
  const config = { entrance: true, loop: true, symbolPhase: .375 };
  const left = animationFrame(config, .35 - 1e-8);
  const join = animationFrame(config, .35);
  const right = animationFrame(config, .35 + 1e-8);
  near(left.formation, join.formation, 1e-6);
  near(join.formation, right.formation, 1e-6);
  assert.equal(join.symbolMix, 1);
  assert.equal(right.symbolMix, 1);
  assert.equal(join.symbolLoop, true);
  near(join.symbolPhase, .375);
  for (const p of [.47, 1.35, 2.35, 20.35]) assert.equal(animationFrame(config, p).formation, 1);
  near(animationFrame(config, 1.35).symbolPhase, .375);
  const aroundWrap = [animationFrame(config, 1.35 - 1e-8), animationFrame(config, 1.35 + 1e-8)];
  assert.ok(circularDistance(aroundWrap[0].symbolPhase, aroundWrap[1].symbolPhase) < 1e-6);
});

test('symbol motion supports optional entrance, finite playback and a reversible exit', () => {
  assert.equal(animationFrame({ motion: 'symbols-loop', entrance: false }, 0).symbolLoop, true);
  const config = { motion: 'symbols-loop', entrance: true, exit: true, loop: false };
  assert.equal(animationFrame(config, .1).symbolLoop, false);
  assert.ok(animationFrame(config, .5).symbolMix > 0);
  assert.equal(animationFrame(config, .7).symbolMix, 0);
  assert.equal(animationFrame(config, 1).opacity, 0);
  assert.equal(animationFrame(config, 1).finished, true);
});

test('image reveal begins as a pattern and ends at the original image', () => {
  for (const entrance of [false, true]) {
    const config = { animationModel: 'image', entrance, loop: false };
    assert.equal(animationFrame(config, 0).imageReveal, 0);
    assert.equal(animationFrame(config, 1).imageReveal, 1);
    assert.equal(animationFrame(config, 1).opacity, 1);
    assert.equal(animationFrame(config, 1).formation, 1);
    assert.equal(animationFrame(config, 1).finished, true);
    if (entrance) {
      assert.equal(animationFrame(config, .35).imageReveal, 0);
      assert.equal(animationFrame(config, .35).formation, 1);
    }
  }
});

test('finite image density advances linearly through the reveal with optional entrance', () => {
  for (const entrance of [false, true]) for (const exit of [false, true]) {
    const config = { animationModel: 'image', entrance, exit, loop: false };
    const start = entrance ? .35 : 0;
    const end = exit ? .75 : 1;
    for (const value of [0, .125, .25, .5, .75, .875, 1]) {
      const frame = animationFrame(config, start + (end - start) * value);
      near(frame.imageReveal, value);
      assert.equal(frame.formation, 1);
      assert.equal(frame.opacity, 1, 'reveal itself never fades the composition');
    }
  }
});

test('image exit fades the revealed original rather than replacing it with the pattern', () => {
  const config = { animationModel: 'image', entrance: true, exit: true };
  assert.equal(animationFrame(config, .75).imageReveal, 1);
  assert.equal(animationFrame(config, .8).opacity, 1);
  assert.equal(animationFrame(config, .9).imageReveal, 1);
  near(animationFrame(config, .9).opacity, .5);
  assert.equal(animationFrame(config, 1).opacity, 0);
});

test('image loop alternates continuously with no repeated entrance or exit', () => {
  for (const entrance of [false, true]) {
    const config = { animationModel: 'image', entrance, exit: true, loop: true };
    const origin = entrance ? .35 : 0;
    near(animationFrame(config, origin).imageReveal, 0);
    near(animationFrame(config, origin + .5).imageReveal, 1);
    near(animationFrame(config, origin + 1).imageReveal, 0);
    near(animationFrame(config, origin + 1.5).imageReveal, 1);
    for (const p of [origin + .5, origin + 1, origin + 10]) {
      assert.equal(animationFrame(config, p).formation, 1);
      assert.equal(animationFrame(config, p).opacity, 1);
      assert.equal(animationFrame(config, p).finished, false);
    }
    near(animationFrame(config, origin + 1 - 1e-8).imageReveal, animationFrame(config, origin + 1 + 1e-8).imageReveal, 1e-12);
  }
});

test('image looping uses linear density in both directions instead of easing', () => {
  for (const entrance of [false, true]) {
    const config = { animationModel: 'image', entrance, exit: true, loop: true };
    const start = entrance ? .35 : 0;
    for (const [phase, reveal] of [[0, 0], [.125, .25], [.25, .5], [.375, .75], [.5, 1], [.625, .75], [.75, .5], [.875, .25], [1, 0]]) {
      const frame = animationFrame(config, start + phase);
      near(frame.imageReveal, reveal);
      assert.equal(frame.opacity, 1);
      assert.equal(frame.formation, 1);
      assert.equal(frame.finished, false);
    }
    near(animationFrame(config, start + 3.125).imageReveal, .25);
    near(animationFrame(config, start + 3.875).imageReveal, .25);
  }
});

test('frames are bounded, tolerate invalid progress and share the same clock for preview and export', () => {
  for (const animationModel of ['pattern', 'image']) for (const motion of ['fluid', 'symbols-loop']) {
    const config = { animationModel, motion, entrance: true, exit: true, rotateAfter: true, symbolPhase: .72 };
    for (const progress of [-100, NaN, 0, .35, .4, .6, .7, .8, 1, 10]) {
      const frame = animationFrame(config, progress);
      for (const key of ['formation', 'symbolPhase', 'symbolMix', 'imageReveal', 'opacity', 'rotation', 'timelineProgress']) {
        assert.ok(Number.isFinite(frame[key]) && frame[key] >= 0 && frame[key] <= 1, `${key} out of range`);
      }
      assert.deepEqual(animationFrame(config, progress), frame);
    }
  }
  const rotation = { entrance: true, rotateAfter: true };
  assert.equal(animationFrame(rotation, .64).formation, 1);
  assert.equal(animationFrame(rotation, .64).rotation, 0);
  assert.equal(animationFrame(rotation, 1).rotation, 1);
});

test('export span includes a whole cycle after its optional one-time entrance', () => {
  assert.equal(animationSpan({ loop: false, entrance: true }), 1);
  assert.equal(animationSpan({ loop: true, entrance: false }), 1);
  assert.equal(animationSpan({ loop: true, entrance: true }), 1.35);
  assert.equal(animationSpan({ loop: true }), 1.35);
  for (const animationModel of ['pattern', 'image']) {
    const config = { loop: true, entrance: true, animationModel, symbolPhase: .23 };
    const beginning = animationFrame(config, .35);
    const ending = animationFrame(config, animationSpan(config));
    near(ending.symbolPhase, beginning.symbolPhase);
    near(ending.imageReveal, beginning.imageReveal);
    assert.equal(ending.formation, 1);
    near(ending.timelineProgress, 0);
  }
});

test('seeking preserves the current loop and never replays a completed entrance', () => {
  for (const animationModel of ['pattern', 'image']) {
    const config = { loop: true, entrance: true, animationModel };
    for (const current of [.35, .9, 1.35, 2.35, 5.8]) {
      for (const value of [0, .1, .5, .9]) {
        const next = seekAnimationProgress(config, current, value);
        assert.ok(next >= .35);
        assert.equal(animationFrame(config, next).formation, 1);
        near(animationFrame(config, next).timelineProgress, value);
        assert.equal(Math.floor(next - .35 + 1e-9), Math.floor(current - .35 + 1e-9));
      }
    }
    near(seekAnimationProgress(config, .1, .5), .175);
    near(animationFrame(config, .175).timelineProgress, .5);
  }
  near(seekAnimationProgress({ loop: true, entrance: false }, 5.2, .8), 5.8);
  near(seekAnimationProgress({ loop: false }, 5.2, .8), .8);
  assert.equal(seekAnimationProgress({ loop: true, entrance: false }, NaN, NaN), 0);
});

test('image rotation reveals linearly once before the first spin with optional entrance', () => {
  for (const entrance of [false, true]) for (const loop of [false, true]) for (const exit of [false, true]) {
    const config = { animationModel: 'image', rotateAfter: true, entrance, loop, exit };
    const revealStart = entrance ? .35 : 0;
    const spinStart = imageRotationStart(config);
    for (const reveal of [0, .125, .25, .5, .75, .875, 1]) {
      const frame = animationFrame(config, revealStart + (spinStart - revealStart) * reveal);
      near(frame.imageReveal, reveal);
      assert.equal(frame.formation, 1);
      assert.equal(frame.opacity, 1);
      near(frame.rotation, 0);
    }
    if (entrance) {
      near(animationFrame(config, .175).formation, .5);
      assert.equal(animationFrame(config, .175).imageReveal, 0);
    }
  }
});

test('a revealed image remains revealed across every later rotation cycle and its exact seam', () => {
  for (const entrance of [false, true]) {
    const config = { animationModel: 'image', rotateAfter: true, entrance, loop: true, exit: true, symbolPhase: .23 };
    const origin = imageRotationStart(config);
    near(origin, (entrance ? .35 : 0) + .5);
    for (const offset of [0, .125, .5, .875, 1, 1.5, 2, 5.25, 100.875]) {
      const frame = animationFrame(config, origin + offset);
      assert.equal(frame.imageReveal, 1);
      assert.equal(frame.formation, 1);
      assert.equal(frame.opacity, 1);
      assert.equal(frame.finished, false);
      assert.equal(frame.phase, 'loop');
      near(frame.rotation, offset % 1);
    }
    for (const offset of [1, 2, 10]) {
      const left = animationFrame(config, origin + offset - 1e-8);
      const join = animationFrame(config, origin + offset);
      const right = animationFrame(config, origin + offset + 1e-8);
      assert.equal(join.imageReveal, 1);
      assert.equal(join.rotation, 0);
      assert.ok(circularDistance(left.rotation, right.rotation) < 1e-6);
      near(left.imageReveal, right.imageReveal);
      near(left.formation, right.formation);
      near(left.opacity, right.opacity);
    }
  }
});

test('finite image rotation finishes one full spin and preserves an explicitly selected exit', () => {
  for (const entrance of [false, true]) for (const exit of [false, true]) {
    const config = { animationModel: 'image', rotateAfter: true, entrance, loop: false, exit };
    const origin = imageRotationStart(config);
    const end = exit ? .8 : 1;
    near(origin, (entrance ? .35 : 0) + (end - (entrance ? .35 : 0)) / 2);
    for (const rotation of [0, .125, .5, .875, 1]) {
      const frame = animationFrame(config, origin + (end - origin) * rotation);
      near(frame.rotation, rotation);
      assert.equal(frame.imageReveal, 1);
      assert.equal(frame.opacity, 1);
      assert.equal(frame.formation, 1);
    }
    const final = animationFrame(config, animationSpan(config));
    assert.equal(animationSpan(config), 1);
    assert.equal(final.finished, true);
    assert.equal(final.imageReveal, 1);
    assert.equal(final.rotation, 1);
    assert.equal(final.opacity, exit ? 0 : 1);
    if (exit) {
      const fading = animationFrame(config, .9);
      assert.equal(fading.imageReveal, 1);
      assert.equal(fading.rotation, 1);
      near(fading.opacity, .5);
    }
  }
});

test('image rotation export span includes entrance, reveal and a complete first spin', () => {
  for (const entrance of [false, true]) {
    const config = { animationModel: 'image', rotateAfter: true, entrance, loop: true };
    const origin = imageRotationStart(config);
    const span = animationSpan(config);
    near(span, (entrance ? .35 : 0) + .5 + 1);
    const firstSpin = animationFrame(config, origin);
    const lastSpin = animationFrame(config, span);
    assert.equal(firstSpin.imageReveal, 1);
    assert.equal(lastSpin.imageReveal, 1);
    assert.equal(lastSpin.rotation, 0);
    assert.equal(lastSpin.timelineProgress, 0);
    assert.equal(lastSpin.finished, false);
    near(lastSpin.symbolPhase, firstSpin.symbolPhase);
  }
});

test('image rotation seeking stays in the active phase without replaying the reveal', () => {
  for (const entrance of [false, true]) for (const loop of [false, true]) for (const exit of [false, true]) {
    const config = { animationModel: 'image', rotateAfter: true, entrance, loop, exit };
    const revealStart = entrance ? .35 : 0;
    const origin = imageRotationStart(config);
    const rotationEnd = exit && !loop ? .8 : 1;
    for (const position of [0, .1, .5, .9]) {
      const revealSeek = seekAnimationProgress(config, (revealStart + origin) / 2, position);
      near(animationFrame(config, revealSeek).imageReveal, position);
      const current = loop ? origin + 3.4 : origin + (rotationEnd - origin) * .4;
      const next = seekAnimationProgress(config, current, position);
      assert.ok(next >= origin);
      const frame = animationFrame(config, next);
      assert.equal(frame.imageReveal, 1);
      near(frame.rotation, position);
      near(frame.timelineProgress, position);
      if (loop) assert.equal(Math.floor(next - origin + 1e-9), 3);
      if (entrance) near(seekAnimationProgress(config, .1, position), position * .35);
      if (exit && !loop) {
        const exitSeek = seekAnimationProgress(config, .9, position);
        assert.equal(animationFrame(config, exitSeek).imageReveal, 1);
        assert.equal(animationFrame(config, exitSeek).rotation, 1);
      }
    }
  }
});
