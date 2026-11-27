import test from 'node:test';
import assert from 'node:assert/strict';
import { drawField } from '../src/engine.mjs';
import { animationFrame } from '../src/timeline.mjs';
import { createPresentation, buildDensityStages, fitOriginal } from '../src/presentation.mjs';

const contexts = [];
const gpuCalls = [];
const mockGPU = new Proxy({}, {
  get(_target, name) {
    if (name === 'isContextLost') return () => false;
    if (name === 'getShaderParameter' || name === 'getProgramParameter') return () => true;
    if (name === 'getAttribLocation') return () => 0;
    if (name === 'getUniformLocation') return (_program, uniform) => uniform;
    if (String(name).startsWith('create')) return () => ({});
    if (/^[A-Z_0-9]+$/.test(String(name))) return 0;
    return (...args) => gpuCalls.push({ name, args });
  },
});
function canvas(width = 960, height = 960) {
  const image = { width, height };
  const ctx = { canvas: image, calls: [], globalAlpha: 1, globalCompositeOperation: 'source-over' };
  for (const name of ['save', 'restore', 'setTransform', 'clearRect', 'fillRect', 'translate', 'scale', 'rotate', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'rect', 'fill', 'arc', 'fillText']) ctx[name] = (...args) => ctx.calls.push({ name, args, alpha: ctx.globalAlpha, operation: ctx.globalCompositeOperation });
  ctx.drawImage = (...args) => ctx.calls.push({ name: 'drawImage', args, alpha: ctx.globalAlpha, operation: ctx.globalCompositeOperation });
  ctx.createImageData = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
  ctx.getImageData = (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h });
  ctx.putImageData = (...args) => ctx.calls.push({ name: 'putImageData', args });
  image.getContext = kind => kind === 'webgl2' ? mockGPU : ctx;
  contexts.push(ctx);
  return image;
}
const documentBefore = globalThis.document;
globalThis.document = { createElement: () => canvas() };
test.after(() => { globalThis.document = documentBefore; });

const settings = { pattern: 'stipple', shape: 'circle', spacing: 8, size: .9, foreground: '#e8e8e8', background: '#080808' };
const field = { width: 960, height: 960, settings, pattern: 'stipple', marks: [{ x: 480, y: 480, size: 12, shape: 'circle', alpha: 1, tone: 1, seed: 0 }] };
const config = { ...settings, motion: 'fixed', duration: 6, cycleSymbols: true, rotationY: 0, depth: 0 };

function renderer(overrides = {}) {
  return createPresentation({ source: { width: 400, height: 200 }, field, sequence: [field], settings, ...overrides });
}

test('source fit preserves the original aspect ratio and 84% artboard fit at export sizes', () => {
  assert.deepEqual(fitOriginal({ width: 400, height: 200 }, 1000, 1000), { x: 80, y: 290, width: 840, height: 420 });
  assert.deepEqual(fitOriginal({ width: 200, height: 400 }, 2000, 2000), { x: 580, y: 160, width: 840, height: 1680 });
  assert.equal(fitOriginal(null, 1080, 1080), null);
});

test('the ordinary formation path draws directly with final mark diameters', () => {
  const target = canvas();
  const before = contexts.length;
  renderer()(target.getContext('2d'), config, { formation: .6, opacity: 1, imageReveal: 0, symbolLoop: false });
  assert.equal(contexts.length, before, 'common path does not allocate intermediate surfaces');
  const arcs = target.getContext('2d').calls.filter(call => call.name === 'arc');
  assert.equal(arcs.length, 1);
  assert.equal(arcs[0].args[2], 6);
});

test('symbol-loop entrance respects formation instead of forcing a complete image', () => {
  const target = canvas();
  renderer()(target.getContext('2d'), { ...config, motion: 'symbols-loop' }, { formation: 0, symbolLoop: false, opacity: 1 });
  assert.equal(target.getContext('2d').calls.filter(call => call.name === 'arc').length, 0);
});

test('density preparation retains a lazy source descriptor and never rebuilds a field', () => {
  const source = { width: 400, height: 200 };
  const stages = buildDensityStages(source, field, settings);
  assert.equal(stages.length, 1);
  assert.equal(stages[0].source, source);
  assert.equal(stages[0].field, field);
  assert.equal(stages[0].refinement, true);
});

test('settled image can exit at the requested opacity, with no reveal-dependent layer alpha', () => {
  const target = canvas(1000, 1000);
  const source = { width: 400, height: 200 };
  renderer({ source })(target.getContext('2d'), config, { formation: 1, imageReveal: 1, opacity: .45 });
  const ctx = target.getContext('2d');
  const output = ctx.calls.filter(call => call.name === 'drawImage').at(-1);
  assert.equal(output.alpha, .45, 'opacity belongs only to the timeline exit');
  assert.deepEqual(output.args, [source, 80, 290, 840, 420]);
  assert.equal(ctx.calls.filter(call => call.name === 'fillRect').length, 1);
});

test('mesh scenes never generate density from their thumbnail', () => {
  const mesh = { ...field, is3D: true };
  const stages = buildDensityStages({ width: 1, height: 1 }, mesh, settings);
  assert.equal(stages.length, 1);
  assert.equal(stages[0].field, mesh);
});

test('fully revealed original renders directly to avoid a second alpha rasterization', () => {
  for (const transparent of [false, true]) {
    const target = canvas(1000, 1000);
    const source = { width: 400, height: 200 };
    const before = contexts.length;
    renderer({ source })(target.getContext('2d'), config, { formation: 1, imageReveal: 1, opacity: 1 }, { transparent });
    assert.equal(contexts.length, before, 'endpoint never allocates an intermediate image');
    const calls = target.getContext('2d').calls;
    const image = calls.filter(call => call.name === 'drawImage');
    assert.equal(image.length, 1);
    assert.deepEqual(image[0].args, [source, 80, 290, 840, 420]);
    assert.equal(image[0].alpha, 1);
    assert.equal(calls.filter(call => call.name === 'fillRect').length, transparent ? 0 : 1);
  }
});

test('partial symbol transition uses complementary alpha layers without resizing marks', () => {
  const target = canvas();
  const from = contexts.length;
  renderer()(target.getContext('2d'), config, { formation: 1, symbolLoop: true, symbolMix: .25, symbolPhase: .1, opacity: 1 });
  const blending = contexts.slice(from).flatMap(context => context.calls).filter(call => call.name === 'drawImage' && call.operation === 'lighter');
  assert.equal(blending.length, 1);
  assert.equal(blending[0].alpha, .25);
  const base = contexts.slice(from).flatMap(context => context.calls).find(call => call.name === 'arc');
  assert.equal(base.args[2], 6);
});


test('the presentation forms into the exact initial loop appearance', () => {
  const target = canvas();
  const loop = canvas();
  const live = { ...config, entrance: true, loop: true, loopDensity: 1, symbolPhase: .375 };
  const render = renderer();
  const first = animationFrame(live, .35);
  render(target.getContext('2d'), live, { ...first, phase: 'entrance', formation: 1, symbolLoop: false, symbolMix: 0 });
  drawField(loop.getContext('2d'), field, { ...settings, loopDensity: 1 }, { progress: 1, motion: 'symbols-loop', symbolPhase: .375, rotationY: 0, depth: 0 });
  assert.deepEqual(target.getContext('2d').calls, loop.getContext('2d').calls);
});


test('density refinement outputs solid modules without a reveal-dependent image fade', () => {
  const target = canvas(1080, 1080);
  const source = { width: 400, height: 200 };
  const render = renderer({ source });
  const imageConfig = { ...config, animationModel: 'image' };
  render(target.getContext('2d'), imageConfig, { formation: .2, phase: 'entrance', imageReveal: 0, opacity: 1 });
  assert.equal(render.debug.gpuActive, true, 'GPU is warmed before the reveal begins');
  const uploads = gpuCalls.filter(call => call.name === 'texImage2D').length;
  const destination = target.getContext('2d');
  destination.calls.length = 0;
  const budgets = [];
  for (const progress of [.1, .25, .5, .75, .9]) {
    render(destination, imageConfig, { formation: 1, imageReveal: progress, opacity: 1 });
    budgets.push(render.debug.densityBudget);
  }
  assert.equal(gpuCalls.filter(call => call.name === 'texImage2D').length, uploads, 'drawing does not rebuild or upload the image per frame');
  const outputs = destination.calls.filter(call => call.name === 'drawImage');
  assert.equal(outputs.length, 5);
  assert.ok(outputs.every(call => call.alpha === 1 && call.args[0] !== source));
  assert.ok(budgets.every((budget, index) => !index || budget > budgets[index - 1]));
  render(destination, imageConfig, { formation: 1, imageReveal: .25, opacity: 1 });
  assert.equal(render.debug.densityBudget, budgets[1], 'seeking reuses the same geometric partition');
});

test('the revealed source keeps rotating while its GPU textures and density tree remain cached', () => {
  const target = canvas(1080, 1080);
  const source = { width: 400, height: 200 };
  const render = renderer({ source });
  const imageConfig = { ...config, animationModel: 'image', rotationY: 30, depth: .55 };
  const destination = target.getContext('2d');
  render(destination, imageConfig, { formation: 1, imageReveal: 1, opacity: 1 });
  const uploads = gpuCalls.filter(call => call.name === 'texImage2D').length;
  const firstPlan = render.debug.plan;
  destination.calls.length = 0;
  for (const angle of [45, 90, 180, 270]) {
    render(destination, { ...imageConfig, rotationY: angle }, { formation: 1, imageReveal: 1, opacity: 1 });
    assert.equal(render.debug.rotationY, angle);
    assert.equal(render.debug.plan, firstPlan);
  }
  render(destination, { ...imageConfig, rotationY: 90, depth: .9 }, { formation: 1, imageReveal: 1, opacity: 1 });
  assert.equal(gpuCalls.filter(call => call.name === 'texImage2D').length, uploads, 'angle and depth changes update uniforms rather than re-uploading the source');
  assert.ok(destination.calls.filter(call => call.name === 'drawImage').every(call => call.args[0] !== source));
  render(destination, { ...imageConfig, rotationY: 360 }, { formation: 1, imageReveal: 1, opacity: 1 });
  assert.equal(destination.calls.filter(call => call.name === 'drawImage').at(-1).args[0], source, 'a full turn returns to the exact native source path');
});
