import { drawField, symbolLoopSnapshot } from './engine.mjs';
import { createDensityRefinement, densityPlan, densityState, normalizedRotation } from './density-reveal.mjs';
import { patternScene } from './timeline.mjs';

const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));

/** Keep the source descriptor lazy. Refinement uses one procedural tree instead
 * of rebuilding entire distributions at multiple animation frames. */
export function buildDensityStages(source, field, settings) {
  return [{ field, settings: { ...settings }, source, refinement: !field?.is3D }];
}

function canvasFor(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Native pixels retain the same source fit as the static comparison view. */
export function fitOriginal(source, width, height) {
  const sourceWidth = source?.naturalWidth || source?.videoWidth || source?.width || 0;
  const sourceHeight = source?.naturalHeight || source?.videoHeight || source?.height || 0;
  if (!(sourceWidth > 0 && sourceHeight > 0)) return null;
  const scale = Math.min(width * .84 / sourceWidth, height * .84 / sourceHeight);
  return { x: (width - sourceWidth * scale) / 2, y: (height - sourceHeight * scale) / 2, width: sourceWidth * scale, height: sourceHeight * scale };
}

/**
 * A shared preview/export compositor. Its closure owns the frozen scene and its
 * raster caches. Return value is directly callable: render(ctx, config, frame).
 */
export function createPresentation({ source, field, sequence = [field], settings = {}, denseFields = [] }) {
  const contexts = new WeakMap();
  let entranceSnapshot = null;
  const descriptor = denseFields[0];

  const render = function render(ctx, config = {}, frame = {}, { transparent = false } = {}) {
    if (!ctx || !field) return;
    const { width, height } = ctx.canvas;
    const appearance = {
      ...settings,
      foreground: config.foreground ?? settings.foreground,
      background: config.background ?? settings.background,
      loopDensity: config.loopDensity ?? settings.loopDensity,
      turbulence: config.turbulence ?? settings.turbulence,
      duration: config.duration ?? settings.duration,
    };
    const opacity = frame.opacity == null ? 1 : clamp(frame.opacity);
    const imageReveal = field.is3D ? 0 : clamp(frame.imageReveal);
    const rotationY = normalizedRotation((Number(config.rotationY) || 0) + (Number(frame.rotation) || 0) * 360);
    // The settled image uses the original's direct rendering path. An extra
    // transparent raster layer changes antialiased edge pixels through alpha
    // rounding, even when that layer is composed at full opacity.
    if (imageReveal === 1 && rotationY === 0) {
      const plan = densityPlan(width, height, appearance.spacing);
      Object.assign(render.debug, { densityBudget: plan.finalCount, completedSplits: plan.totalSplits, densityProgress: 1, plan, rotationY });
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, width, height);
      if (!transparent) { ctx.fillStyle = appearance.background; ctx.fillRect(0, 0, width, height); }
      const bounds = fitOriginal(source, width, height);
      ctx.globalAlpha = opacity;
      if (bounds) ctx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height);
      ctx.restore();
      return;
    }
    const symbolMix = frame.symbolLoop ? clamp(frame.symbolMix ?? 1) : 0;
    const formation = frame.formation == null ? 1 : clamp(frame.formation);
    const time = Number.isFinite(frame.time) ? frame.time : (Number(frame.timelineProgress) || 0) * (Number(config.duration) || 6);
    const motion = config.motion === 'symbols-loop' ? 'fixed' : config.motion || 'fluid';
    const formingLoop = frame.phase === 'entrance' && config.animationModel !== 'image'
      && (config.loop === true || config.motion === 'symbols-loop');
    let destination = field;
    let journey = sequence;
    if (formingLoop) {
      const key = JSON.stringify([appearance.loopDensity, config.symbolPhase ?? 0]);
      if (entranceSnapshot?.key !== key) {
        const snapshot = symbolLoopSnapshot(field, appearance, config.symbolPhase ?? 0);
        entranceSnapshot = { key, field: snapshot, sequence: sequence.map(item => item === field ? snapshot : item) };
      }
      destination = entranceSnapshot.field;
      journey = entranceSnapshot.sequence;
    }
    const baseOptions = { progress: formation, time, motion, finalField: destination, loopSnapshot: formingLoop, symbolPhase: frame.symbolPhase ?? config.symbolPhase, cycleDuration: config.duration, turbulence: config.turbulence, transparent, cycleSymbols: config.cycleSymbols, links: config.links, formationSeconds: (frame.formationSpan ?? 1) * (Number(config.duration) || 6), rotationY, depth: config.depth };
    const scene = patternScene(journey, destination, { ...config, motion }, formation);
    const sceneOptions = { ...baseOptions, fromField: scene.previous, beforeField: scene.before, afterField: scene.after, morph: scene.morph, morphCurve: scene.morphCurve };

    const needsRefinement = !field.is3D && (config.animationModel === 'image' || imageReveal > 0);
    let cache = contexts.get(ctx);
    const key = JSON.stringify([appearance.foreground, appearance.background, transparent]);
    if (!cache || cache.width !== width || cache.height !== height) {
      cache = { width, height, key, layers: new Map() };
      contexts.set(ctx, cache);
    }
    if (cache.key !== key) { cache.refinement = null; cache.key = key; }
    if (needsRefinement && !cache.refinement) {
      const reference = canvasFor(width, height);
      drawField(reference.getContext('2d'), field, appearance, { ...baseOptions, progress: 1, motion: 'fixed', finalField: field, rotationY: 0, transparent });
      cache.refinement = createDensityRefinement({ source: descriptor?.source || source, base: reference, settings: appearance, transparent });
      // Upload textures and compile the shader before the one-time entrance or
      // recorder clock starts. Drawing frames never rebuilds a field.
      cache.refinement.warm();
      render.debug.gpuActive = true;
      render.debug.plan = cache.refinement.plan;
    }
    if (cache.refinement) {
      const state = densityState(cache.refinement.plan, imageReveal);
      Object.assign(render.debug, { densityBudget: state.count, completedSplits: state.completedSplits, densityProgress: imageReveal, rotationY });
    }

    if (opacity === 1 && imageReveal === 0 && (symbolMix === 0 || symbolMix === 1)) {
      if (symbolMix === 1) drawField(ctx, field, appearance, { ...baseOptions, progress: 1, motion: 'symbols-loop', cycleSymbols: true });
      else drawField(ctx, scene.target, appearance, sceneOptions);
      return;
    }

    const layer = name => {
      if (!cache.layers.has(name)) cache.layers.set(name, canvasFor(width, height));
      return cache.layers.get(name);
    };
    const clear = target => {
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.globalAlpha = 1;
      target.globalCompositeOperation = 'source-over';
      target.clearRect(0, 0, width, height);
    };
    // Linear premultiplied-alpha crossfades preserve the strength of individual
    // marks, including transparent exports and partially overlapping modules.
    const blend = (target, a, b, mix) => {
      clear(target);
      target.globalAlpha = 1 - mix;
      target.drawImage(a, 0, 0);
      target.globalAlpha = mix;
      target.globalCompositeOperation = 'lighter';
      target.drawImage(b, 0, 0);
      target.globalAlpha = 1;
      target.globalCompositeOperation = 'source-over';
    };
    const base = layer('base');
    const baseContext = base.getContext('2d');
    const composite = layer('composite');
    const compositeContext = composite.getContext('2d');
    let result;
    if (imageReveal > 0) {
      // Every partition replacement is geometric and fully opaque. No
      // source-image crossfade or progress-dependent layer alpha is involved.
      result = cache.refinement.render(imageReveal, { rotationY, depth: config.depth });
    } else {
      drawField(baseContext, scene.target, appearance, { ...sceneOptions, transparent: true });
      result = base;
      if (symbolMix > 0) {
        const loop = layer('loop');
        drawField(loop.getContext('2d'), field, appearance, { ...baseOptions, progress: 1, motion: 'symbols-loop', cycleSymbols: true, transparent: true });
        blend(compositeContext, base, loop, symbolMix);
        result = composite;
      }
    }
    ctx.save();
    clear(ctx);
    if (!transparent) { ctx.fillStyle = appearance.background; ctx.fillRect(0, 0, width, height); }
    ctx.globalAlpha = opacity;
    ctx.drawImage(result, 0, 0);
    ctx.restore();
  };
  render.debug = { gpuActive: false, densityBudget: null, completedSplits: 0, densityProgress: 0, plan: null, rotationY: 0 };
  return render;
}
