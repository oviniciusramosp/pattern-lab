import test from 'node:test';
import assert from 'node:assert/strict';
import { recordAnimation } from '../src/exporters.mjs';
import { animationFrame, animationSpan } from '../src/timeline.mjs';

function recordingBrowser() {
  const keys = ['document', 'HTMLCanvasElement', 'MediaRecorder', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'];
  const original = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let now = 0, serial = 0, stopped = 0;
  const callbacks = new Map();
  const track = { requestFrame() {}, stop() { stopped++; } };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  class Canvas {
    getContext() { return { canvas: this }; }
    captureStream() { return stream; }
  }
  class Recorder {
    static isTypeSupported() { return true; }
    constructor(_, options) { this.mimeType = options.mimeType; this.state = 'inactive'; }
    start() { this.state = 'recording'; this.onstart?.(); }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['recorded-frame'], { type: this.mimeType }) });
      this.onstop?.();
    }
  }
  const globals = {
    document: { hidden: false, createElement: () => new Canvas(), addEventListener() {}, removeEventListener() {} },
    HTMLCanvasElement: Canvas,
    MediaRecorder: Recorder,
    performance: { now: () => now },
    requestAnimationFrame: callback => { callbacks.set(++serial, callback); return serial; },
    cancelAnimationFrame: id => callbacks.delete(id),
  };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  return {
    step(ms) {
      now = ms;
      const [id, callback] = callbacks.entries().next().value || [];
      assert.ok(callback, 'recording should request its next frame');
      callbacks.delete(id);
      callback(now);
    },
    get stopped() { return stopped; },
    restore() {
      for (const key of keys) {
        if (original[key]) Object.defineProperty(globalThis, key, original[key]);
        else delete globalThis[key];
      }
    },
  };
}

test('recording progress follows elapsed seconds without an accelerated ending or added hold', async () => {
  const browser = recordingBrowser();
  try {
    const frames = [];
    const result = recordAnimation({ duration: 6, renderFrame: (_, progress, time) => frames.push({ progress, time }) });
    browser.step(3000);
    browser.step(5500);
    browser.step(6000);
    await result;
    assert.deepEqual(frames, [{ progress: 0, time: 0 }, { progress: .5, time: 3 }, { progress: 5.5 / 6, time: 5.5 }, { progress: 1, time: 6 }]);
    assert.equal(browser.stopped, 1);
  } finally { browser.restore(); }
});

test('a fifteen-second loop retains its full 20.25-second entrance-plus-cycle export', async () => {
  const browser = recordingBrowser();
  try {
    const config = { duration: 15, entrance: true, loop: true, animationModel: 'image' };
    const span = animationSpan(config);
    const frames = [];
    const result = recordAnimation({ duration: config.duration * span, renderFrame: (_, progress, time) => frames.push({ progress, time, frame: animationFrame(config, progress * span) }) });
    browser.step(5250);
    browser.step(12750);
    browser.step(15000);
    browser.step(20250);
    await result;
    assert.equal(frames.at(-1).time, 20.25);
    assert.equal(frames.at(-1).progress, 1);
    assert.equal(frames.at(-1).frame.formation, 1);
    assert.equal(frames.at(-1).frame.imageReveal, 0);
    assert.equal(frames.at(-1).frame.finished, false);
    assert.equal(frames.find(frame => frame.time === 12.75).frame.imageReveal, 1);
    assert.equal(browser.stopped, 1);
  } finally { browser.restore(); }
});

test('a half-second recording keeps its exact duration and midpoint', async () => {
  const browser = recordingBrowser();
  try {
    const frames = [];
    const result = recordAnimation({ duration: .5, renderFrame: (_, progress, time) => frames.push({ progress, time }) });
    browser.step(250);
    browser.step(500);
    const output = await result;
    assert.deepEqual(frames, [{ progress: 0, time: 0 }, { progress: .5, time: .25 }, { progress: 1, time: .5 }]);
    assert.ok(output.blob.size > 0);
    assert.equal(browser.stopped, 1);
  } finally { browser.restore(); }
});

test('a twenty-second loop exports all twenty-seven seconds including its entrance', async () => {
  const browser = recordingBrowser();
  try {
    const config = { duration: 20, entrance: true, loop: true, animationModel: 'image' };
    const span = animationSpan(config);
    assert.equal(config.duration * span, 27);
    const frames = [];
    const result = recordAnimation({ duration: config.duration * span, renderFrame: (_, progress, time) => frames.push({ progress, time, frame: animationFrame(config, progress * span) }) });
    browser.step(7000);
    browser.step(17000);
    browser.step(20000);
    browser.step(27000);
    await result;
    assert.equal(frames.at(-1).time, 27);
    assert.equal(frames.at(-1).progress, 1);
    assert.equal(frames.at(-1).frame.formation, 1);
    assert.equal(frames.at(-1).frame.imageReveal, 0);
    assert.equal(frames.at(-1).frame.finished, false);
    assert.equal(frames.find(frame => frame.time === 17).frame.imageReveal, 1);
    assert.equal(browser.stopped, 1);
  } finally { browser.restore(); }
});
