import { PATTERNS, buildField, drawField, buildSVG, generateDemo } from './engine.mjs';
import { downloadBlob, canvasToBlob, videoSupport, recordAnimation } from './exporters.mjs';
import { patternScene, normalizeCyclePhase, animationFrame, seekAnimationProgress, animationSpan, imageRotationStart } from './timeline.mjs';
import { createPresentation, buildDensityStages } from './presentation.mjs';
import { MOSAIC_TILES } from './mosaic-tiles.mjs';
import { loadMeshSource, buildMeshField } from './mesh-field.mjs';
import { enhanceDropdowns } from './dropdowns.mjs';

const $ = id => document.getElementById(id);
const canvas = $('artboard');
const ctx = canvas.getContext('2d');
const shapeNames = { circle: 'Círculo', square: 'Quadrado', diamond: 'Losango', dash: 'Traço', cross: 'Cruz' };
const repertoireNames = { geometric: 'Geométrico', ascii: 'ASCII', bitmap: 'Bitmap Tonal', tiles: 'Tramas Modulares' };
const isTileMosaic = () => config.pattern === 'symbols' && ['bitmap', 'tiles'].includes(config.symbolSet);
const isSymbolLoop = () => config.motion === 'symbols-loop';
const defaults = { pattern: 'stipple', shape: 'circle', density: 65, size: .9, adaptiveSize: .7, contrast: 1.2, exposure: 0, gamma: 1, invert: false, seed: 37, foreground: '#e8e8e8', background: '#080808', motion: 'fluid', turbulence: .6, duration: 6, evolve: true, entrance: true, exit: false, animationModel: 'pattern', loop: false, loopDensity: .5, resolution: 1080, transparent: false, symbolSet: 'geometric', characters: '.:-=+*#%@', tileIds: [], tileCoverage: .7, tileSize: .9, cycleSymbols: true, symbolPhase: 0, rotationY: 0, depth: .55, rotateAfter: false, links: true };
let config = { ...defaults };
let source = null;
let meshSource = null;
let sourceName = 'Paradigma Gradiente';
let sourceStudy = null;
let presentation = null;
let dropdowns = null;
let sourceDataURL = '';
let field = null;
let sequence = [];
let variations = [];
let formation = 1;
let mode = 'static';
let playing = false;
let original = false;
let frameId = 0;
let rebuildId = 0;
let lastTimestamp = 0;
let saveTimer = 0;
let notificationTimer = 0;
let importSerial = 0;
let activeExport = null;
let storageFailureReported = false;
let sceneRevision = 0;
let playbackProgress = 1;
let playbackStartAngle = 0;
let spinning = false;
let spinFrameId = 0;
let spinStartedAt = 0;
let spinBaseAngle = 0;
// Two fixed looks drawn side by side. They share source, tone, density,
// colours, movement and the playback clock, so only the look itself differs.
const compareLooks = [
  { name: 'Pontilhismo', overrides: { pattern: 'dust', shape: 'circle' } },
  { name: 'Bitmap', overrides: { pattern: 'bayer', shape: 'square', adaptiveSize: 0 } },
];
const compareContexts = Array.from(document.querySelectorAll('#compare canvas'), element => element.getContext('2d'));
let comparing = false;
let compareScene = null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const qaMode = new URLSearchParams(location.search).has('qa');
const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// __DEBUG_LOG__ Keep animation diagnostics until the user confirms the fix.
let animationTrace = null;
function debugAnimation(stage, fields = {}) {
  // __DEBUG_LOG__ Structured summaries avoid logging once per particle.
  console.debug(`[DEBUG:animation:playback] ${stage} | t=${Date.now()} | ${JSON.stringify(fields)}`);
}
function finishAnimationTrace(reason) {
  if (!animationTrace) return;
  const trace = animationTrace;
  animationTrace = null;
  const groups = Array.from({ length: 5 }, (_, phase) => {
    const frames = trace.frames.filter(frame => Math.min(4, Math.floor(frame.progress * 5)) === phase);
    const ordered = frames.map(frame => frame.renderMs).sort((a, b) => a - b);
    return { phase, count: frames.length, meanMs: +(ordered.reduce((a, b) => a + b, 0) / Math.max(1, ordered.length)).toFixed(2), p95Ms: +(ordered[Math.floor(ordered.length * .95)] || 0).toFixed(2), maxIntervalMs: +Math.max(0, ...frames.map(frame => frame.intervalMs)).toFixed(2) };
  });
  // __DEBUG_LOG__ End-to-end timing includes browser scheduling and drawing.
  debugAnimation('EXIT', { reason, elapsedMs: +(performance.now() - trace.startedAt).toFixed(1), frames: trace.frames.length, expectedMs: config.duration * 1000, groups, config: trace.config });
}

function notify(message, { persist = false, action, label = 'Desfazer' } = {}) {
  clearTimeout(notificationTimer);
  $('notification-text').textContent = message;
  const actionButton = $('notification-action');
  actionButton.hidden = !action;
  actionButton.textContent = label;
  actionButton.onclick = action ? () => { action(); $('notification').classList.remove('show'); } : null;
  $('notification').classList.add('show');
  if (!persist) notificationTimer = setTimeout(() => $('notification').classList.remove('show'), action ? 8000 : 4200);
}

function settings(overrides = {}) {
  const spacing = config.density <= 100 ? 18 - config.density * .14 : 400 / config.density;
  return { ...config, size: isTileMosaic() ? config.tileSize : config.size, spacing, ...overrides };
}

function sourceField(value) {
  return meshSource ? buildMeshField(meshSource, value) : buildField(source, value);
}

function normalizeDuration(value, fallback = 6) {
  const number = value == null || String(value).trim() === '' ? NaN : Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? Math.round(clamp(number, .5, 20) * 10) / 10 : fallback;
}

function normalizeConfig(value) {
  const result = { ...defaults };
  if (!value || typeof value !== 'object') return result;
  for (const [key, min, max] of [['density', 0, 300], ['size', .4, 1.8], ['adaptiveSize', 0, 1], ['contrast', .5, 2], ['exposure', -1, 1], ['gamma', .4, 2], ['turbulence', 0, 1], ['loopDensity', 0, 1], ['seed', 0, 2147483647], ['rotationY', 0, 360], ['depth', 0, 1], ['tileCoverage', .2, 1], ['tileSize', .4, 1]]) {
    if (Number.isFinite(Number(value[key]))) result[key] = clamp(Number(value[key]), min, max);
  }
  if (PATTERNS.some(p => p.id === value.pattern)) result.pattern = value.pattern;
  if (Object.hasOwn(shapeNames, value.shape)) result.shape = value.shape;
  if (['fixed', 'fluid', 'wave', 'vortex', 'magnetic', 'magnetic-ring', 'graph', 'symbols-loop'].includes(value.motion)) result.motion = value.motion;
  result.symbolPhase = normalizeCyclePhase(value.symbolPhase);
  if (Object.hasOwn(repertoireNames, value.symbolSet)) result.symbolSet = value.symbolSet;
  if (Array.isArray(value.tileIds)) result.tileIds = [...new Set(value.tileIds.filter(id => MOSAIC_TILES.some(tile => tile.id === id)))];
  if (typeof value.characters === 'string' && value.characters.trim()) result.characters = Array.from(value.characters).slice(0, 32).join('');
  for (const key of ['foreground', 'background']) if (/^#[0-9a-f]{6}$/i.test(value[key])) result[key] = value[key];
  for (const key of ['invert', 'evolve', 'entrance', 'exit', 'loop', 'transparent', 'cycleSymbols', 'rotateAfter', 'links']) if (typeof value[key] === 'boolean') result[key] = value[key];
  if ([1080, 1920, 2160].includes(Number(value.resolution))) result.resolution = Number(value.resolution);
  result.seed = Math.round(result.seed);
  result.duration = normalizeDuration(value.duration);
  if (['pattern', 'image'].includes(value.animationModel)) result.animationModel = value.animationModel;
  if (result.motion === 'symbols-loop') {
    result.cycleSymbols = true; result.rotateAfter = false;
    // Old projects used this movement as an always-running settled composition.
    if (typeof value.entrance !== 'boolean') { result.entrance = false; result.loop = true; }
  }
  if (result.loop) result.exit = false;
  return result;
}

function syncRange(id) {
  const el = $(id);
  const fraction = (Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min));
  el.style.setProperty('--v', `${fraction * 100}%`);
  const valueField = document.querySelector(`[data-value-for="${id}"]`);
  if (valueField && document.activeElement !== valueField) valueField.value = rangeFormats[id]?.(Number(el.value)) ?? el.value;
}

const rangeFormats = {
  density: v => percent.format(v / 100),
  'mark-size': v => `${fmt.format(v / 100)}×`,
  contrast: v => `${fmt.format(v / 100)}×`,
  exposure: v => `${v > 0 ? '+' : ''}${fmt.format(v / 100)}`,
  gamma: v => `${fmt.format(v / 100)}×`,
  turbulence: v => percent.format(v / 100),
  'rotation-angle': v => `${integer.format(v)}°`,
  depth: v => percent.format(v / 100),
  'tile-coverage': v => percent.format(v / 100),
  'loop-density': v => percent.format(v / 100),
  'adaptive-size': v => percent.format(v / 100),
};

function syncControls() {
  const symbolLoop = isSymbolLoop() && config.animationModel !== 'image';
  $('mark-size').max = isTileMosaic() ? '100' : '180';
  for (const [id, value] of Object.entries({ density: config.density, 'mark-size': (isTileMosaic() ? config.tileSize : config.size) * 100, 'adaptive-size': config.adaptiveSize * 100, contrast: config.contrast * 100, exposure: config.exposure * 100, gamma: config.gamma * 100, turbulence: config.turbulence * 100, 'loop-density': config.loopDensity * 100, 'rotation-angle': config.rotationY, depth: config.depth * 100, 'tile-coverage': config.tileCoverage * 100 })) {
    $(id).value = Math.round(value);
    syncRange(id);
  }
  for (const key of ['motion', 'duration', 'resolution', 'foreground', 'background']) $(key).value = config[key];
  for (const key of ['evolve', 'entrance', 'exit', 'loop', 'transparent', 'links']) $(key).checked = config[key];
  $('animation-model').value = config.animationModel;
  $('animation-model').querySelector('[value="image"]').disabled = Boolean(meshSource);
  $('exit').disabled = config.loop;
  $('exit-label').title = config.loop ? 'A saída fica desativada durante o looping' : '';
  $('symbol-set').value = config.symbolSet;
  if (document.activeElement !== $('characters')) $('characters').value = config.characters;
  $('cycle-symbols').checked = config.cycleSymbols;
  $('cycle-symbols').disabled = symbolLoop;
  $('rotate-after').checked = config.rotateAfter;
  $('rotate-after').closest('label').querySelector('span').textContent = config.animationModel === 'image' ? 'Após a Revelação' : 'Após a Formação';
  $('rotate-after').disabled = symbolLoop;
  $('rotate').disabled = symbolLoop && !meshSource;
  $('restart').disabled = false;
  $('rotation-angle').disabled = symbolLoop && !meshSource;
  document.querySelector('[data-value-for="rotation-angle"]').disabled = symbolLoop && !meshSource;
  $('depth-field').hidden = Boolean(meshSource);
  $('rotation-type').textContent = meshSource ? 'Superfície 3D Completa' : config.animationModel === 'image' ? 'Relevo da imagem' : 'Relevo de partículas';
  $('original-toggle').hidden = Boolean(meshSource);
  $('loop-density-field').hidden = !symbolLoop && !config.loop;
  $('formation').disabled = false;
  $('formation').setAttribute('aria-label', 'Posição da animação');
  $('loop').disabled = false;
  $('loop').closest('label').hidden = false;
  document.querySelector('label[for="formation"]').textContent = 'Animação';
  document.querySelector('label[for="duration"]').textContent = symbolLoop ? 'Ciclo' : 'Duração';
  $('shape-options').hidden = config.pattern === 'symbols';
  $('symbol-options').hidden = config.pattern !== 'symbols';
  $('character-field').hidden = config.symbolSet !== 'ascii';
  $('tile-library').hidden = config.symbolSet !== 'tiles';
  $('tile-coverage-field').hidden = !['bitmap', 'tiles'].includes(config.symbolSet);
  $('tile-auto').setAttribute('aria-pressed', config.tileIds.length === 0);
  document.querySelectorAll('[data-tile]').forEach(button => button.setAttribute('aria-pressed', config.tileIds.includes(button.dataset.tile)));
  $('tile-name').textContent = config.tileIds.length === 1 ? MOSAIC_TILES.find(tile => tile.id === config.tileIds[0])?.name || 'Mistura Tonal' : 'Mistura Tonal';
  $('turbulence-field').hidden = config.motion === 'fixed' || symbolLoop;
  $('evolve-label').hidden = ['fixed', 'magnetic', 'magnetic-ring', 'graph'].includes(config.motion) || config.pattern === 'symbols';
  $('links-label').hidden = config.motion !== 'graph';
  document.querySelectorAll('[data-pattern]').forEach(b => b.setAttribute('aria-pressed', b.dataset.pattern === config.pattern));
  document.querySelectorAll('[data-shape]').forEach(b => b.setAttribute('aria-pressed', b.dataset.shape === config.shape));
  dropdowns?.sync();
  syncStudy();
  syncMode();
}

function syncStudy() {
  document.querySelector('.source-section').classList.toggle('has-source', Boolean(source));
  const selected = document.querySelector(`[data-study="${sourceStudy}"]`);
  $('study-value').textContent = selected?.querySelector('span')?.textContent || 'Imagem Selecionada';
  document.querySelectorAll('[data-study]').forEach(option => {
    const active = option.dataset.study === sourceStudy;
    option.setAttribute('aria-selected', String(active));
    option.tabIndex = active ? 0 : -1;
  });
}

function syncMode() {
  const animated = mode === 'animated';
  document.querySelectorAll('[data-animation-only]').forEach(element => { element.hidden = !animated; });
  if (!animated) for (const id of ['animation-model-popover', 'motion-popover']) {
    const popover = $(id);
    if (popover?.matches(':popover-open')) popover.hidePopover();
  }
  const group = $('mode-control');
  group.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  const selected = group.querySelector('[aria-pressed="true"]');
  const thumb = group.querySelector('.seg-thumb');
  thumb.style.width = `${selected.offsetWidth}px`;
  thumb.style.transform = `translateX(${selected.offsetLeft}px)`;
  $('play').querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  $('play').dataset.tip = playing ? 'Pausar' : 'Reproduzir';
  $('play').setAttribute('aria-label', playing ? 'Pausar animação' : 'Reproduzir animação');
  $('rotate').querySelector('span').textContent = spinning || (playing && config.animationModel === 'image' && config.rotateAfter) ? 'Parar Giro' : 'Girar 360°';
}

function syncTimeline() {
  const position = mode === 'static' ? 1 : animationFrame(config, playbackProgress).timelineProgress;
  $('formation').value = Math.round(position * 1000);
  syncRange('formation');
  $('formation-value').textContent = percent.format(position);
  $('time-value').textContent = `${fmt.format(position * config.duration)} s`;
}

function drawOriginal(targetContext) {
  const { width, height } = targetContext.canvas;
  targetContext.clearRect(0, 0, width, height);
  targetContext.fillStyle = config.background;
  targetContext.fillRect(0, 0, width, height);
  const fit = Math.min(width * .84 / source.width, height * .84 / source.height);
  targetContext.drawImage(source, (width - source.width * fit) / 2, (height - source.height * fit) / 2, source.width * fit, source.height * fit);
}

function sceneAt(progress) {
  return patternScene(sequence, field, config, progress);
}

function invalidatePresentation() { presentation = null; }

function getPresentation() {
  if (!presentation) {
    const currentSettings = settings();
    const denseFields = config.animationModel === 'image' && !meshSource ? buildDensityStages(source, field, currentSettings) : [];
    presentation = createPresentation({ source, field, sequence, settings: currentSettings, denseFields });
  }
  return presentation;
}

function renderTo(targetContext, progress = playbackProgress, time = progress * config.duration, transparent = false, staticOnly = false) {
  if (mode === 'static') {
    drawField(targetContext, field, settings(), { progress: 1, time: 0, motion: 'fixed', cycleSymbols: false, transparent, rotationY: 0, depth: config.depth });
    return;
  }
  if (staticOnly) {
    const snapshotFrame = animationFrame(config, playbackProgress);
    const phase = mode === 'animated' ? snapshotFrame.symbolPhase : config.symbolPhase;
    const snapshotMotion = mode === 'animated' && snapshotFrame.symbolLoop ? 'symbols-loop' : config.motion;
    drawField(targetContext, field, settings(), { progress: 1, time, motion: snapshotMotion, symbolPhase: phase, transparent, rotationY: config.rotationY, depth: config.depth });
    return;
  }
  const frame = animationFrame(config, progress);
  formation = frame.formation;
  getPresentation()(targetContext, config.rotateAfter ? { ...config, rotationY: playbackStartAngle } : config, { ...frame, time }, { transparent });
}

function renderCompare() {
  if (compareScene?.revision !== sceneRevision) {
    // ponytail: each side goes straight to its own look. Evolving through other families is left to the single view.
    compareScene = { revision: sceneRevision, views: compareLooks.map(look => {
      const lookSettings = settings(look.overrides);
      const lookField = sourceField(lookSettings);
      return { settings: lookSettings, field: lookField, presentation: createPresentation({ source, field: lookField, sequence: [lookField], settings: lookSettings }) };
    }) };
    $('mark-count').textContent = compareScene.views.map((view, index) => `${compareLooks[index].name} ${integer.format(view.field.marks.length)}`).join(' · ') + ' marcas';
  }
  const frame = animationFrame(config, playbackProgress);
  formation = frame.formation;
  compareScene.views.forEach((view, index) => {
    const look = { ...config, ...compareLooks[index].overrides, ...(config.rotateAfter ? { rotationY: playbackStartAngle } : {}) };
    if (mode === 'static') drawField(compareContexts[index], view.field, { ...view.settings, foreground: config.foreground, background: config.background }, { progress: 1, time: 0, motion: 'fixed', cycleSymbols: false, rotationY: 0, depth: config.depth });
    else view.presentation(compareContexts[index], look, { ...frame, time: playbackProgress * config.duration });
  });
}

function setComparing(value, { refresh = true } = {}) {
  comparing = value;
  compareScene = null;
  $('compare').hidden = !comparing;
  $('compare-toggle').setAttribute('aria-pressed', String(comparing));
  if (refresh) rebuild({ persist: false });
}

function render() {
  if (!source || !field) return;
  if (comparing) renderCompare();
  else if (original) drawOriginal(ctx);
  else renderTo(ctx);
  const debugUiStart = performance.now(); // __DEBUG_LOG__
  syncTimeline();
  $('stage').style.backgroundColor = config.background;
  const moduleName = config.pattern === 'symbols' ? repertoireNames[config.symbolSet] : shapeNames[config.shape];
  $('stage-label').textContent = original ? 'Imagem Original' : `${PATTERNS.find(p => p.id === config.pattern).name} · ${moduleName}${meshSource ? ' · 3D' : ''}`;
  $('artboard').setAttribute('aria-label', meshSource ? 'Modelo 3D composto de marcas sobre sua superfície' : 'Imagem convertida em um padrão de marcas');
  if (animationTrace) animationTrace.uiMs = performance.now() - debugUiStart; // __DEBUG_LOG__
}

function prepareSequence() {
  if (!source || !field) return;
  const debugStart = performance.now(); // __DEBUG_LOG__
  const evolves = config.evolve && !['fixed', 'magnetic', 'magnetic-ring', 'graph', 'symbols-loop'].includes(config.motion) && config.pattern !== 'symbols';
  const ids = evolves ? ['cloud', 'stipple', 'bayer'].filter(id => id !== config.pattern).concat(config.pattern) : [config.pattern];
  sequence = ids.map(pattern => pattern === config.pattern ? field : sourceField(settings({ pattern })));
  invalidatePresentation();
  debugAnimation('TIMING', { operation: 'prepareSequence', durationMs: +(performance.now() - debugStart).toFixed(2), ids, counts: sequence.map(f => f.marks.length) }); // __DEBUG_LOG__
}

function rebuild({ persist = true } = {}) {
  if (!source) return;
  try {
    field = sourceField(settings());
    sequence = [field];
    invalidatePresentation();
    sceneRevision++;
    if (mode === 'animated' && formation < 1) prepareSequence();
    const pattern = PATTERNS.find(p => p.id === config.pattern);
    $('active-pattern').textContent = comparing ? 'Comparação' : pattern.name;
    $('pattern-description').textContent = pattern.description;
    $('mark-count').textContent = `${integer.format(field.marks.length)} marcas`;
    syncControls();
    render();
    if (persist) scheduleSave();
  } catch (error) { notify(error.message || 'Não foi possível converter a imagem.', { persist: true }); }
}

function scheduleRebuild() {
  cancelAnimationFrame(rebuildId);
  rebuildId = requestAnimationFrame(() => rebuild());
}

function pause() {
  const savePhase = playing;
  finishAnimationTrace('pause'); // __DEBUG_LOG__
  playing = false;
  lastTimestamp = 0;
  cancelAnimationFrame(frameId);
  stopSpin();
  syncMode();
  if (savePhase) scheduleSave();
}

function syncRotationControls() {
  $('rotation-angle').value = Math.round(config.rotationY);
  syncRange('rotation-angle');
}

function stopSpin() {
  spinning = false;
  cancelAnimationFrame(spinFrameId);
  $('rotate').querySelector('span').textContent = 'Girar 360°';
}

function spinTick(timestamp) {
  if (!spinning) return;
  if (!spinStartedAt) spinStartedAt = timestamp;
  const progress = Math.min(1, (timestamp - spinStartedAt) / (config.duration * 1000));
  config.rotationY = progress >= 1 ? spinBaseAngle : (spinBaseAngle + progress * 360) % 360;
  syncRotationControls();
  render();
  if (progress >= 1) { stopSpin(); scheduleSave(); return; }
  spinFrameId = requestAnimationFrame(spinTick);
}

function spin() {
  if (config.animationModel === 'image' && !meshSource) {
    if (playing && config.rotateAfter) { pause(); scheduleSave(); return; }
    const revealed = mode === 'animated' && animationFrame(config, playbackProgress).imageReveal === 1;
    const angle = config.rotationY;
    pause();
    mode = 'animated';
    config.rotateAfter = true;
    config.loop = true;
    config.exit = false;
    playbackProgress = revealed ? imageRotationStart(config) : 0;
    playbackStartAngle = angle;
    syncControls();
    play();
    scheduleSave();
    return;
  }
  if (isSymbolLoop() && !meshSource) return;
  if (spinning) { stopSpin(); scheduleSave(); return; }
  pause();
  formation = 1;
  playbackProgress = 1;
  original = false;
  $('original-toggle').setAttribute('aria-pressed', 'false');
  spinBaseAngle = config.rotationY;
  spinStartedAt = 0;
  spinning = true;
  $('rotate').querySelector('span').textContent = 'Parar Giro';
  spinFrameId = requestAnimationFrame(spinTick);
}

function tick(timestamp) {
  if (!playing) return;
  const intervalMs = lastTimestamp ? Math.max(0, timestamp - lastTimestamp) : 0;
  if (lastTimestamp) playbackProgress += intervalMs / (config.duration * 1000);
  lastTimestamp = timestamp;
  const frame = animationFrame(config, playbackProgress);
  formation = frame.formation;
  if (config.rotateAfter) {
    config.rotationY = (playbackStartAngle + frame.rotation * 360) % 360;
    syncRotationControls();
  }
  const started = performance.now(); // __DEBUG_LOG__
  render();
  if (animationTrace) { // __DEBUG_LOG__
    animationTrace.frames.push({ progress: frame.timelineProgress, renderMs: performance.now() - started, intervalMs });
    if (animationTrace.frames.length > 1200) finishAnimationTrace('continuous-cycle');
  }
  if (frame.finished) { playbackProgress = 1; pause(); scheduleSave(); return; }
  frameId = requestAnimationFrame(tick);
}

function play({ restart = false } = {}) {
  if (!field) return;
  if (playing && !restart) { pause(); return; }
  stopSpin();
  const wasStatic = mode === 'static';
  mode = 'animated';
  original = false;
  $('original-toggle').setAttribute('aria-pressed', 'false');
  prepareSequence();
  if (restart || (playbackProgress >= 1 && !config.loop) || wasStatic) { playbackProgress = 0; playbackStartAngle = config.rotationY; }
  formation = animationFrame(config, playbackProgress).formation;
  playing = true;
  animationTrace = { startedAt: performance.now(), frames: [], bucket: -1, config: { ...config, marks: field.marks.length, sourceWidth: source.width, sourceHeight: source.height } }; // __DEBUG_LOG__
  debugAnimation('ENTRY', { restart, formation, config: animationTrace.config }); // __DEBUG_LOG__
  lastTimestamp = 0;
  syncMode();
  render();
  cancelAnimationFrame(frameId);
  frameId = requestAnimationFrame(tick);
}

function setMode(next) {
  pause();
  mode = next;
  playbackProgress = next === 'static' ? 1 : 0;
  formation = next === 'static' ? 1 : animationFrame(config, 0).formation;
  if (next === 'animated') prepareSequence();
  playbackStartAngle = config.rotationY;
  original = false;
  $('original-toggle').setAttribute('aria-pressed', 'false');
  syncMode(); render();
  scheduleSave();
}

function updateThumbnail() {
  const thumb = $('source-thumb');
  const tctx = thumb.getContext('2d');
  tctx.clearRect(0, 0, 96, 96);
  tctx.fillStyle = '#080808';
  tctx.fillRect(0, 0, 96, 96);
  const fit = Math.min(88 / source.width, 88 / source.height);
  tctx.drawImage(source, (96 - source.width * fit) / 2, (96 - source.height * fit) / 2, source.width * fit, source.height * fit);
  $('source-name').textContent = sourceName;
  $('source-size').textContent = meshSource ? 'Geometria 3D' : `${integer.format(source.width)} × ${integer.format(source.height)}`;
}

async function decodeSource(url) {
  if (typeof url !== 'string' || !/^data:image\/(png|jpeg|webp|svg\+xml)[;,]/i.test(url)) throw new Error('O projeto não contém uma imagem válida.');
  const image = new Image();
  image.src = url;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('A imagem está vazia.');
  if (image.naturalWidth * image.naturalHeight > 80_000_000) throw new Error('A imagem é muito grande. Reduza para até 80 megapixels.');
  const resize = Math.min(1, 1536 / Math.max(image.naturalWidth, image.naturalHeight));
  const result = document.createElement('canvas');
  result.width = Math.max(1, Math.round(image.naturalWidth * resize));
  result.height = Math.max(1, Math.round(image.naturalHeight * resize));
  result.getContext('2d').drawImage(image, 0, 0, result.width, result.height);
  // Rasterize and verify origin cleanliness before replacing the current project.
  result.getContext('2d').getImageData(0, 0, 1, 1);
  return result;
}

function setSource(newSource, name, { persist = true, model = null, study = null } = {}) {
  pause();
  meshSource = model;
  source = newSource;
  sourceName = String(name === 'Paradigma com Gradiente' ? 'Paradigma Gradiente' : name || 'Imagem').slice(0, 200);
  sourceStudy = study;
  if (model && config.animationModel === 'image') config.animationModel = 'pattern';
  sourceDataURL = source.toDataURL('image/png');
  formation = 1;
  playbackProgress = 1;
  mode = 'static';
  original = false;
  $('original-toggle').setAttribute('aria-pressed', 'false');
  updateThumbnail();
  rebuild({ persist });
  $('boot-status').hidden = true;
}

function setGeometrySource(model, name, { persist = true } = {}) {
  // This small render is only an inspector thumbnail. Every pattern is rebuilt
  // from model triangles by sourceField(), including lateral and rear surfaces.
  const thumbnail = document.createElement('canvas');
  thumbnail.width = thumbnail.height = 256;
  const thumbnailSettings = settings({ pattern: 'stipple', shape: 'circle', spacing: 5, size: .9, motion: 'fixed', foreground: '#e8e8e8', background: '#080808' });
  const thumbnailField = buildMeshField(model, thumbnailSettings);
  drawField(thumbnail.getContext('2d'), thumbnailField, thumbnailSettings, { progress: 1, rotationY: 0, depth: 1, motion: 'fixed' });
  setSource(thumbnail, name || model.name || 'Paradigma 3D', { persist, model });
}

async function openImage(file) {
  if (!file) return;
  const serial = ++importSerial;
  try {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type) && !/\.(png|jpe?g|webp|svg)$/i.test(file.name)) throw new Error('Escolha uma imagem PNG, JPG, WebP ou SVG.');
    if (file.size > 20 * 1024 * 1024) throw new Error('A imagem deve ter até 20 MB.');
    const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    const loaded = await decodeSource(data);
    if (serial !== importSerial) return;
    setSource(loaded, file.name || 'Imagem Colada');
    notify('Imagem convertida');
  } catch (error) { if (serial === importSerial) notify(error.message || 'Não foi possível abrir a imagem. Tente outro arquivo.', { persist: true }); }
  finally { $('image-input').value = ''; }
}

function playbackSnapshot() {
  return { progress: playbackProgress, mode, rotationBase: playbackStartAngle };
}

function projectSnapshot() {
  return { type: 'materia-project', version: 1, config: { ...config }, playback: playbackSnapshot(), source: { name: sourceName, study: sourceStudy, dataURL: sourceDataURL, ...(meshSource ? { type: 'mesh', modelId: meshSource.id } : {}) }, variations: variations.map(v => ({ ...v, config: { ...v.config } })) };
}

const database = new Promise(resolve => {
  try {
    const request = indexedDB.open('materia-pattern-lab', 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('projects')) request.result.createObjectStore('projects'); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  } catch { resolve(null); }
});

async function readLocalProject() {
  const db = await database;
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const request = db.transaction('projects').objectStore('projects').get('current');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

function scheduleSave() {
  if (qaMode) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const db = await database;
    if (!db) return reportStorageFailure();
    try {
      const transaction = db.transaction('projects', 'readwrite');
      transaction.objectStore('projects').put(projectSnapshot(), 'current');
      transaction.onabort = transaction.onerror = reportStorageFailure;
    } catch { reportStorageFailure(); }
  }, 500);
}

function reportStorageFailure() {
  if (storageFailureReported) return;
  storageFailureReported = true;
  notify('O navegador não salvou o rascunho. Use Salvar Projeto para guardar seu trabalho.', { persist: true });
}

async function restoreProject(project, { persist = true, serial = ++importSerial } = {}) {
  if (project?.type !== 'materia-project' || project.version !== 1 || !project.source || (!project.source.dataURL && project.source.type !== 'mesh')) throw new Error('Este arquivo não é um projeto do Laboratório de Padrões.');
  const model = project.source.type === 'mesh' ? await loadMeshSource(project.source.modelId) : null;
  const loaded = model ? null : await decodeSource(project.source.dataURL);
  const restored = [];
  if (project.variations != null && !Array.isArray(project.variations)) throw new Error('A lista de variações do projeto é inválida.');
  for (const v of project.variations || []) {
    if (!v || typeof v !== 'object' || !/^data:image\/png;base64,/.test(v.preview) || !/^data:image\/png;base64,/.test(v.sourceDataURL)) throw new Error('Uma das variações do projeto está incompleta.');
    if (v.sourceModelId != null && !['relief', 'bust'].includes(v.sourceModelId)) throw new Error('Uma das variações usa um modelo desconhecido.');
    restored.push({ id: crypto.randomUUID(), name: String(v.name || 'Variação').slice(0, 100), sourceName: String(v.sourceName || 'Imagem').slice(0, 200), sourceDataURL: v.sourceDataURL, sourceStudy: v.sourceStudy, sourceModelId: v.sourceModelId, preview: v.preview, config: normalizeConfig(v.config), playback: v.playback });
  }
  if (serial !== importSerial) return false;
  config = normalizeConfig(project.config);
  variations = restored;
  if (model) setGeometrySource(model, project.source.name, { persist });
  else setSource(loaded, project.source.name, { persist, study: project.source.study ?? ({ 'Estudo de Volume': 'volume', 'Estudo de Símbolo': 'symbol', 'Paradigma': 'paradigma', 'Paradigma com Gradiente': 'paradigma-gradient', 'Paradigma Gradiente': 'paradigma-gradient' })[project.source.name] ?? null });
  if (project.playback?.mode === 'animated' && Number.isFinite(project.playback.progress)) {
    mode = 'animated'; playbackProgress = Math.max(0, Math.min(1e6, project.playback.progress));
    // The saved angle is the visible orientation, including projects whose
    // image sequence used the earlier reveal/rotation clock.
    playbackStartAngle = config.rotateAfter
      ? ((config.rotationY - animationFrame(config, playbackProgress).rotation * 360) % 360 + 360) % 360
      : Number.isFinite(project.playback.rotationBase) ? project.playback.rotationBase : config.rotationY;
    prepareSequence(); syncControls(); render();
  }
  renderVariations();
  return true;
}

function renderVariations() {
  const container = $('variations');
  // The variation interface is commented out for now. Keep its stored data.
  if (!container) return;
  container.replaceChildren();
  if (!variations.length) {
    const empty = document.createElement('p');
    empty.className = 'variation-empty';
    empty.textContent = 'Nenhuma variação salva';
    container.append(empty);
  }
  for (const v of variations) {
    const item = document.createElement('div');
    item.className = 'variation';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'variation-restore';
    button.setAttribute('aria-label', `Abrir ${v.name}`);
    const image = new Image();
    image.src = v.preview;
    image.alt = '';
    const label = document.createElement('span');
    label.textContent = v.name;
    button.append(image, label);
    button.addEventListener('click', async () => {
      const serial = ++importSerial;
      try {
        const model = v.sourceModelId ? await loadMeshSource(v.sourceModelId) : null;
        const loaded = model ? null : await decodeSource(v.sourceDataURL);
        if (serial !== importSerial) return;
        config = normalizeConfig(v.config);
        if (model) setGeometrySource(model, v.sourceName);
        else setSource(loaded, v.sourceName, { study: v.sourceStudy ?? null });
        if (v.playback?.mode === 'animated' && Number.isFinite(v.playback.progress)) {
          mode = 'animated'; playbackProgress = Math.max(0, v.playback.progress); playbackStartAngle = config.rotateAfter ? ((config.rotationY - animationFrame(config, playbackProgress).rotation * 360) % 360 + 360) % 360 : v.playback.rotationBase ?? config.rotationY; prepareSequence(); syncControls(); render();
        }
        notify('Variação restaurada');
      } catch { if (serial === importSerial) notify('Não foi possível restaurar esta variação.', { persist: true }); }
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button variation-remove';
    remove.setAttribute('aria-label', `Remover ${v.name}`);
    remove.innerHTML = '<svg class="icon"><use href="#i-close"/></svg>';
    remove.addEventListener('click', () => {
      const position = variations.indexOf(v);
      variations.splice(position, 1);
      renderVariations();
      scheduleSave();
      notify('Variação removida', { action: () => { variations.splice(position, 0, v); renderVariations(); scheduleSave(); } });
    });
    item.append(button, remove);
    container.append(item);
  }
  $('variations-hint').textContent = variations.length ? `${integer.format(variations.length)} ${variations.length === 1 ? 'variação salva' : 'variações salvas'}` : 'Uma seleção para comparar';
}

function saveVariation() {
  const preview = document.createElement('canvas');
  preview.width = preview.height = 240;
  renderTo(preview.getContext('2d'), 1, 0, false, true);
  const moduleName = config.pattern === 'symbols' ? repertoireNames[config.symbolSet] : shapeNames[config.shape];
  const name = `${PATTERNS.find(p => p.id === config.pattern).name} · ${moduleName}`;
  variations.push({ id: crypto.randomUUID(), name, sourceName, sourceStudy, sourceDataURL, sourceModelId: meshSource?.id, config: { ...config }, playback: playbackSnapshot(), preview: preview.toDataURL('image/png') });
  renderVariations();
  scheduleSave();
  notify('Variação salva');
}

function filename(extension) {
  const base = sourceName.replace(/\.[a-z0-9]{2,5}$/i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'composicao';
  return `${base}-${config.pattern}.${extension}`;
}

async function exportPNG() {
  try {
    if (isSymbolLoop() || config.loop) pause();
    const image = document.createElement('canvas');
    image.width = image.height = config.resolution;
    renderTo(image.getContext('2d'), 1, 0, config.transparent, true);
    downloadBlob(await canvasToBlob(image), filename('png'));
    notify('PNG exportado');
  } catch { notify('Não foi possível exportar o PNG. Tente uma resolução menor.', { persist: true }); }
}

function exportSVG() {
  try {
    if (isSymbolLoop() || config.loop) pause();
    const svg = buildSVG(field, settings(), { transparent: config.transparent, width: config.resolution, rotationY: mode === 'static' ? 0 : config.rotationY, depth: config.depth, motion: mode === 'static' ? 'fixed' : animationFrame(config, playbackProgress).symbolLoop ? 'symbols-loop' : config.motion, symbolPhase: mode === 'animated' ? animationFrame(config, playbackProgress).symbolPhase : config.symbolPhase });
    downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), filename('svg'));
    notify('SVG editável exportado');
  } catch (error) { notify(error.message, { persist: true }); }
}

async function exportVideo() {
  if (activeExport) return;
  if (!videoSupport().supported) { notify('A gravação de vídeo não está disponível neste navegador. Abra no Chrome, Edge ou Safari atualizado.', { persist: true }); return; }
  pause();
  prepareSequence();
  // Freeze a scene snapshot so editing controls cannot change a recording mid-frame.
  const exportConfig = { ...config };
  const exportUnits = animationSpan(exportConfig);
  const exportSettings = settings();
  const exportField = field;
  const exportSequence = sequence.slice();
  const denseFields = exportConfig.animationModel === 'image' && !meshSource ? buildDensityStages(source, exportField, exportSettings) : [];
  const renderPresentation = createPresentation({ source, field: exportField, sequence: exportSequence, settings: exportSettings, denseFields });
  activeExport = new AbortController();
  $('recording').hidden = false;
  $('recording-progress').textContent = '0%';
  $('recording-bar').value = 0;
  $('export-video').disabled = true;
  const outputName = filename(videoSupport().extension);
  try {
    const result = await recordAnimation({
      width: exportConfig.resolution, duration: exportConfig.duration * exportUnits, signal: activeExport.signal,
      renderFrame: (targetContext, progress, time) => {
        renderPresentation(targetContext, exportConfig, { ...animationFrame(exportConfig, progress * exportUnits), time }, { transparent: false });
      },
      onProgress: progress => { $('recording-progress').textContent = percent.format(progress); $('recording-bar').value = progress; },
    });
    downloadBlob(result.blob, outputName.replace(/\.[^.]+$/, `.${result.extension}`));
    notify(`Vídeo ${result.extension.toUpperCase()} exportado`);
  } catch (error) { notify(error.name === 'AbortError' ? 'Exportação cancelada' : error.message || 'Não foi possível exportar o vídeo.', { persist: error.name !== 'AbortError' }); }
  finally { activeExport = null; $('recording').hidden = true; $('export-video').disabled = false; }
}

function createPatternOptions() {
  const sample = document.createElement('canvas');
  sample.width = sample.height = 320;
  const sctx = sample.getContext('2d');
  const gradient = sctx.createLinearGradient(0, 0, 320, 320);
  gradient.addColorStop(0, '#fafafa'); gradient.addColorStop(1, '#080808');
  sctx.fillStyle = gradient; sctx.fillRect(0, 0, 320, 320);
  for (const p of PATTERNS) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'pattern-button'; button.dataset.pattern = p.id;
    button.setAttribute('aria-pressed', p.id === config.pattern);
    const swatch = document.createElement('canvas');
    swatch.width = swatch.height = 56; swatch.setAttribute('aria-hidden', 'true');
    const swatchSettings = { ...defaults, pattern: p.id, spacing: 105, size: 1.35, contrast: 1, foreground: '#e8e8e8', background: '#1f1f1f' };
    // Downsample a real distribution; the swatches share the renderer's exact rules.
    const sampleField = buildField(sample, { ...swatchSettings, spacing: 105 });
    drawField(swatch.getContext('2d'), sampleField, swatchSettings, { progress: 1, scale: 4 });
    const label = document.createElement('span'); label.textContent = p.shortName || p.name;
    button.setAttribute('aria-label', p.name);
    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); check.classList.add('icon', 'selected-check');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '#i-check'); check.append(use);
    button.append(swatch, label, check);
    button.addEventListener('click', () => {
      config.pattern = p.id; original = false; $('original-toggle').setAttribute('aria-pressed', 'false'); setComparing(false, { refresh: false }); rebuild();
    });
    $('pattern-options').append(button);
  }

}

const constructionPreviews = new Map();
let constructionSample = null;
function renderConstructionPreview(target, selectId, symbolSet) {
  if (selectId !== 'symbol-set') return;
  const key = JSON.stringify([symbolSet, config.characters, config.tileIds, config.tileCoverage]);
  let preview = constructionPreviews.get(key);
  if (!preview) {
    if (!constructionSample) {
      constructionSample = document.createElement('canvas');
      constructionSample.width = constructionSample.height = 320;
      const sampleContext = constructionSample.getContext('2d');
      const gradient = sampleContext.createLinearGradient(0, 0, 320, 0);
      gradient.addColorStop(0, '#303030'); gradient.addColorStop(1, '#ffffff');
      sampleContext.fillStyle = gradient; sampleContext.fillRect(0, 0, 320, 320);
    }
    const previewSettings = { ...defaults, pattern: 'symbols', symbolSet, characters: config.characters, tileIds: config.tileIds, tileCoverage: config.tileCoverage, spacing: 12, size: .9, adaptiveSize: 0, contrast: 1, foreground: '#e8e8e8', background: '#202020' };
    const sampleField = buildField(constructionSample, previewSettings);
    const step = previewSettings.spacing * (['bitmap', 'tiles'].includes(symbolSet) ? 4 : 1);
    const marks = [];
    const tones = [.18, .4, .65, .3, .75, .98];
    for (let index = 0; index < tones.length; index++) {
      const mark = sampleField.marks.reduce((best, item) => !best || Math.abs(item.tone - tones[index]) < Math.abs(best.tone - tones[index]) ? item : best, null);
      if (mark) marks.push({ ...mark, x: (index % 3 + .5) * 32, y: (Math.floor(index / 3) + .5) * 32, size: mark.size * 32 / step });
    }
    preview = document.createElement('canvas'); preview.width = 192; preview.height = 128;
    drawField(preview.getContext('2d'), { ...sampleField, width: 96, height: 64, marks }, previewSettings, { progress: 1 });
    if (constructionPreviews.size > 32) constructionPreviews.clear();
    constructionPreviews.set(key, preview);
  }
  const targetContext = target.getContext('2d');
  targetContext.clearRect(0, 0, target.width, target.height);
  targetContext.imageSmoothingEnabled = false;
  const scale = Math.min(target.width / preview.width, target.height / preview.height);
  targetContext.drawImage(preview, (target.width - preview.width * scale) / 2, (target.height - preview.height * scale) / 2, preview.width * scale, preview.height * scale);
}

function createTileOptions() {
  for (const tile of MOSAIC_TILES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tile-button';
    button.dataset.tile = tile.id;
    button.dataset.tip = tile.name;
    button.setAttribute('aria-label', tile.name);
    button.setAttribute('aria-pressed', 'false');
    const swatch = document.createElement('canvas');
    swatch.width = swatch.height = 64;
    swatch.setAttribute('aria-hidden', 'true');
    const context = swatch.getContext('2d');
    context.fillStyle = '#e8e8e8';
    for (const [x, y, width, height] of tile.rects) context.fillRect(4 + x * 56, 4 + y * 56, width * 56, height * 56);
    button.append(swatch);
    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    check.classList.add('icon');
    check.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-check');
    check.append(use);
    button.append(check);
    button.addEventListener('click', () => { config.tileIds = [tile.id]; rebuild(); });
    $('tile-options').append(button);
  }
}

async function loadStudy(kind, serial = ++importSerial) {
  try {
    if (kind === 'volume' || kind === 'symbol') {
      if (serial === importSerial) setSource(generateDemo(kind), kind === 'volume' ? 'Estudo de Volume' : 'Estudo de Símbolo', { study: kind });
      return;
    }
    const gradient = kind === 'paradigma-gradient';
    const response = await fetch(new URL(`./assets/${gradient ? 'paradigma-gradiente.svg' : 'paradigma.svg'}`, import.meta.url));
    if (!response.ok) throw new Error('Não foi possível abrir o logo da Paradigma. Tente novamente.');
    const loaded = await decodeSource(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(await response.text())}`);
    if (serial === importSerial) setSource(loaded, gradient ? 'Paradigma Gradiente' : 'Paradigma', { study: kind });
  } catch (error) {
    if (serial === importSerial) notify(error.message || 'Não foi possível abrir o estudo.', { persist: true });
  }
}

function bindWorkspace() {
  const toggle = $('sidebar-toggle');
  const apply = collapsed => {
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    $('inspector').inert = collapsed;
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? 'Mostrar Controles' : 'Recolher Controles');
    toggle.dataset.tip = collapsed ? 'Mostrar Controles' : 'Recolher Controles';
  };
  let preference = null;
  try { preference = localStorage.getItem('materia-sidebar-collapsed'); } catch {}
  apply(preference === null ? matchMedia('(max-width:600px)').matches : preference === 'true');
  toggle.addEventListener('click', () => {
    const collapsed = !document.body.classList.contains('sidebar-collapsed');
    apply(collapsed);
    try { localStorage.setItem('materia-sidebar-collapsed', String(collapsed)); } catch {}
  });
  document.addEventListener('pointerdown', event => {
    if (matchMedia('(max-width:600px)').matches && !document.body.classList.contains('sidebar-collapsed') && !event.target.closest('#inspector,#sidebar-toggle,#study-popover,[data-dropdown-popover]')) apply(true);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.querySelector(':popover-open') && matchMedia('(max-width:600px)').matches && !document.body.classList.contains('sidebar-collapsed')) { apply(true); toggle.focus(); }
  });
  bindPopover('export-trigger', 'export-popover');
  bindPopover('study-trigger', 'study-popover', { align: 'start', matchWidth: true });
}

function bindPopover(triggerId, popoverId, { align = 'end', matchWidth = false, minWidth = 224 } = {}) {
  const popover = $(popoverId);
  const trigger = $(triggerId);
  const options = () => Array.from(popover.querySelectorAll('[role="option"]')).filter(option => !option.disabled && !option.hidden);
  const selectedOption = () => options().find(option => option.getAttribute('aria-selected') === 'true') || options()[0];
  const place = () => {
    const r = trigger.getBoundingClientRect();
    if (matchWidth) popover.style.width = `${Math.min(innerWidth - 16, Math.max(minWidth, r.width))}px`;
    const w = popover.offsetWidth, h = popover.offsetHeight;
    popover.style.left = `${clamp(align === 'start' ? r.left : r.right - w, 8, innerWidth - w - 8)}px`;
    popover.style.top = `${clamp(r.bottom + 8 + h <= innerHeight - 8 ? r.bottom + 8 : r.top - h - 8, 8, innerHeight - h - 8)}px`;
    popover.style.right = 'auto'; popover.style.bottom = 'auto';
  };
  popover.addEventListener('toggle', event => {
    const open = event.newState === 'open'; trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      $('tooltip').classList.remove('show'); place();
      if (options().length) selectedOption().focus();
    }
  });
  trigger.addEventListener('keydown', event => {
    if (options().length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      if (!popover.matches(':popover-open')) popover.showPopover();
      selectedOption().focus();
    }
  });
  popover.addEventListener('keydown', event => {
    const available = options();
    if (!available.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = available.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + available.length) % available.length;
    available[next].focus();
  });
  const reposition = () => {
    if (!popover.matches(':popover-open')) return;
    const r = trigger.getBoundingClientRect();
    const pane = trigger.closest('.inspector,.studio');
    const bounds = pane?.getBoundingClientRect() || { top: 0, bottom: innerHeight };
    if (r.bottom <= Math.max(0, bounds.top) || r.top >= Math.min(innerHeight, bounds.bottom)) popover.hidePopover();
    else place();
  };
  addEventListener('resize', reposition);
  document.addEventListener('scroll', reposition, true);
}

function bindControls() {
  const ranges = { density: ['density', 1], 'mark-size': ['size', .01], 'adaptive-size': ['adaptiveSize', .01], contrast: ['contrast', .01], exposure: ['exposure', .01], gamma: ['gamma', .01], turbulence: ['turbulence', .01], 'loop-density': ['loopDensity', .01], 'rotation-angle': ['rotationY', 1], depth: ['depth', .01], 'tile-coverage': ['tileCoverage', .01] };
  for (const [id, [key, multiplier]] of Object.entries(ranges)) {
    $(id).addEventListener('input', () => {
      config[id === 'mark-size' && isTileMosaic() ? 'tileSize' : key] = Number($(id).value) * multiplier;
      syncRange(id);
      if (id === 'rotation-angle') {
        pause();
        const spinPhase = animationFrame(config, playbackProgress).rotation;
        playbackStartAngle = ((config.rotationY - spinPhase * 360) % 360 + 360) % 360;
        render(); scheduleSave();
      }
      else if (id === 'turbulence' || id === 'depth' || id === 'loop-density') { render(); scheduleSave(); }
      else scheduleRebuild();
    });
    const valueField = document.querySelector(`[data-value-for="${id}"]`);
    let cancelled = false;
    valueField.addEventListener('focus', () => { cancelled = false; valueField.select(); });
    valueField.addEventListener('keydown', e => { if (e.key === 'Escape') { cancelled = true; valueField.blur(); } else if (e.key === 'Enter') valueField.blur(); });
    valueField.addEventListener('blur', () => {
      const clean = valueField.value.replace(/[%×°\s]/g, '').replace(',', '.');
      let value = clean === '' ? NaN : Number(clean);
      if (['mark-size', 'contrast', 'gamma', 'exposure'].includes(id)) value *= 100;
      if (!cancelled && Number.isFinite(value)) { $(id).value = clamp(value, Number($(id).min), Number($(id).max)); $(id).dispatchEvent(new Event('input')); }
      syncRange(id);
    });
  }
  document.querySelectorAll('[data-shape]').forEach(b => b.addEventListener('click', () => { config.shape = b.dataset.shape; setComparing(false, { refresh: false }); rebuild(); }));
  $('compare-toggle').addEventListener('click', () => setComparing(!comparing));
  document.querySelectorAll('[data-look]').forEach(b => b.addEventListener('click', () => { Object.assign(config, compareLooks[b.dataset.look].overrides); setComparing(false, { refresh: false }); rebuild(); }));
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('symbol-set').addEventListener('change', () => { config.symbolSet = $('symbol-set').value; rebuild(); });
  $('tile-auto').addEventListener('click', () => { config.tileIds = []; rebuild(); });
  $('characters').addEventListener('input', () => { config.characters = $('characters').value.trim() ? Array.from($('characters').value).slice(0, 32).join('') : defaults.characters; scheduleRebuild(); });
  $('cycle-symbols').addEventListener('change', () => { config.cycleSymbols = isSymbolLoop() || $('cycle-symbols').checked; $('cycle-symbols').checked = config.cycleSymbols; render(); scheduleSave(); });
  $('rotate-after').addEventListener('change', () => { pause(); config.rotateAfter = $('rotate-after').checked; playbackProgress = 0; playbackStartAngle = config.rotationY; syncControls(); render(); scheduleSave(); });
  $('rotate').addEventListener('click', spin);
  for (const key of ['evolve', 'entrance', 'exit', 'loop', 'transparent', 'links']) $(key).addEventListener('change', () => {
    config[key] = $(key).checked;
    if (key === 'loop' && config.loop) config.exit = false;
    if (['entrance', 'exit', 'loop'].includes(key)) { pause(); playbackProgress = 0; }
    if (key === 'evolve') prepareSequence();
    syncControls(); render(); scheduleSave();
  });
  $('animation-model').addEventListener('change', () => {
    pause(); config.animationModel = meshSource ? 'pattern' : $('animation-model').value;
    playbackProgress = 0; mode = 'animated'; prepareSequence(); syncControls(); render(); scheduleSave();
  });
  for (const key of ['foreground', 'background']) $(key).addEventListener('input', () => { config[key] = $(key).value; invalidatePresentation(); render(); scheduleSave(); });
  $('resolution').addEventListener('change', () => { config.resolution = Number($('resolution').value); scheduleSave(); });
  $('motion').addEventListener('change', () => {
    pause(); config.motion = $('motion').value;
    if (isSymbolLoop()) { config.cycleSymbols = true; config.rotateAfter = false; }
    else if (config.pattern === 'symbols') config.cycleSymbols = true;
    playbackProgress = 0; original = false;
    $('original-toggle').setAttribute('aria-pressed', 'false');
    prepareSequence(); syncControls(); render(); scheduleSave();
  });
  const durationInput = $('duration');
  let durationBefore = config.duration;
  const applyDuration = () => {
    const next = normalizeDuration(durationInput.value, config.duration);
    durationInput.value = next;
    if (next === config.duration) return;
    config.duration = next; syncTimeline(); render(); scheduleSave();
  };
  durationInput.addEventListener('focus', () => { durationBefore = config.duration; durationInput.select(); });
  durationInput.addEventListener('change', applyDuration);
  durationInput.addEventListener('blur', applyDuration);
  durationInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') durationInput.blur();
    if (event.key === 'Escape') { durationInput.value = durationBefore; applyDuration(); durationInput.blur(); }
  });
  $('formation').addEventListener('input', () => { pause(); if (mode !== 'animated') { mode = 'animated'; prepareSequence(); } playbackProgress = seekAnimationProgress(config, playbackProgress, Number($('formation').value) / 1000); playbackStartAngle = (config.rotationY - animationFrame(config, playbackProgress).rotation * 360 + 360) % 360; original = false; $('original-toggle').setAttribute('aria-pressed', 'false'); syncMode(); render(); scheduleSave(); });
  $('play').addEventListener('click', () => play());
  $('restart').addEventListener('click', () => { pause(); mode = 'animated'; playbackProgress = 0; playbackStartAngle = config.rotationY; prepareSequence(); syncMode(); render(); scheduleSave(); });
  $('original-toggle').addEventListener('click', () => { pause(); original = !original; $('original-toggle').setAttribute('aria-pressed', original); render(); });
  $('reseed').addEventListener('click', () => { config.seed = (config.seed + 7919) % 2147483647; rebuild(); });
  document.querySelectorAll('[data-study]').forEach(option => option.addEventListener('click', () => {
    $('study-popover').hidePopover(); $('study-trigger').focus(); loadStudy(option.dataset.study);
  }));
  $('change-image').addEventListener('click', () => $('image-input').click());
  bindWorkspace();
  $('image-input').addEventListener('change', e => openImage(e.target.files[0]));
  for (const area of [$('upload-zone'), $('stage')]) {
    area.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); area.classList.add('over'); } });
    area.addEventListener('dragleave', e => { if (!area.contains(e.relatedTarget)) area.classList.remove('over'); });
    area.addEventListener('drop', e => { e.preventDefault(); area.classList.remove('over'); openImage(e.dataTransfer?.files[0]); });
  }
  document.addEventListener('paste', e => { const item = Array.from(e.clipboardData?.items || []).find(item => item.type.startsWith('image/')); if (item) { e.preventDefault(); openImage(item.getAsFile()); } });
  $('save-variation')?.addEventListener('click', saveVariation);
  $('export-png').addEventListener('click', () => { $('export-popover').hidePopover(); exportPNG(); });
  $('export-svg').addEventListener('click', () => { $('export-popover').hidePopover(); exportSVG(); });
  $('export-video').addEventListener('click', () => { $('export-popover').hidePopover(); exportVideo(); });
  $('cancel-recording').addEventListener('click', () => activeExport?.abort());
  $('save-project').addEventListener('click', () => { try { downloadBlob(new Blob([JSON.stringify(projectSnapshot())], { type: 'application/json' }), filename('materia.json')); notify('Projeto salvo'); } catch (error) { notify(error.message, { persist: true }); } });
  $('project-input').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    const serial = ++importSerial;
    try { if (file.size > 64 * 1024 * 1024) throw new Error('O projeto deve ter até 64 MB.'); const restored = await restoreProject(JSON.parse(await file.text()), { serial }); if (restored) notify('Projeto restaurado'); }
    catch (error) { if (serial === importSerial) notify(error.message || 'Não foi possível abrir o projeto.', { persist: true }); }
    finally { $('project-input').value = ''; }
  });
  $('dismiss-notification').addEventListener('click', () => $('notification').classList.remove('show'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  document.addEventListener('pointerdown', e => { const b = e.target.closest('button,.button'); if (b) b.style.setProperty('--press', String(1 - Math.min(.04, 8 / b.offsetWidth))); }, true);
  document.addEventListener('keydown', e => { if (e.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'SUMMARY'].includes(document.activeElement.tagName)) { e.preventDefault(); play(); } });
  new ResizeObserver(syncMode).observe($('mode-control'));
  bindTooltips();
}

function bindTooltips() {
  const tooltip = $('tooltip');
  let timer;
  const hide = () => { clearTimeout(timer); tooltip.classList.remove('show'); };
  const show = target => {
    hide();
    if (document.querySelector(':popover-open')) return;
    timer = setTimeout(() => {
      tooltip.textContent = target.dataset.tip;
      const r = target.getBoundingClientRect();
      tooltip.classList.add('show');
      tooltip.style.left = `${clamp(r.left + (r.width - tooltip.offsetWidth) / 2, 8, innerWidth - tooltip.offsetWidth - 8)}px`;
      tooltip.style.top = `${r.top - tooltip.offsetHeight - 8 > 8 ? r.top - tooltip.offsetHeight - 8 : r.bottom + 8}px`;
    }, 400);
  };
  document.addEventListener('pointerover', e => { const target = e.target.closest('[data-tip]'); if (target) show(target); });
  document.addEventListener('focusin', e => { const target = e.target.closest('[data-tip]'); if (target && target.matches(':focus-visible')) show(target); });
  document.addEventListener('pointerout', e => { if (e.target.closest('[data-tip]')) hide(); });
  document.addEventListener('focusout', hide);
  document.addEventListener('scroll', hide, true);
}

async function start() {
  try {
    createPatternOptions();
    createTileOptions();
    dropdowns = enhanceDropdowns(document.querySelectorAll('select'), { bindPopover, renderPreview: renderConstructionPreview });
    bindControls();
    const startupSerial = ++importSerial;
    const project = qaMode ? null : await readLocalProject();
    if (startupSerial !== importSerial) return;
    if (project) {
      try { await restoreProject(project, { persist: false, serial: startupSerial }); }
      catch { if (startupSerial === importSerial) notify('O rascunho anterior não pôde ser restaurado. Abra um projeto salvo.', { persist: true }); }
    }
    if (startupSerial !== importSerial) return;
    {
      let transfer;
      try {
        const savedView = sessionStorage.getItem('materia-model-transfer');
        if (savedView) {
          sessionStorage.removeItem('materia-model-transfer');
          transfer = JSON.parse(savedView);
        }
        if (transfer?.type === 'materia-model-geometry') {
          const model = await loadMeshSource(transfer.modelId);
          if (startupSerial !== importSerial) return;
          config.rotationY = ((Number(transfer.rotationY) || 0) % 360 + 360) % 360;
          config.depth = 1;
          setGeometrySource(model, String(transfer.name || 'Paradigma 3D'));
        }
      } catch (error) {
        notify('Não foi possível abrir a geometria 3D. Escolha o modelo novamente.', { persist: true });
        console.error(error);
      }
    }
    if (startupSerial !== importSerial) return;
    if (!source) await loadStudy('paradigma-gradient', startupSerial);
    $('boot-status').hidden = true;
    syncTimeline();
    if (reducedMotion.matches) config.loop = false;
    syncControls();
  } catch (error) {
    $('boot-status').textContent = 'Não foi possível iniciar o laboratório. Recarregue esta página.';
    console.error(error);
  }
}

start();
