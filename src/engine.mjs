import { BAYER_8, MOSAIC_TILES, getBitmapTile, getMosaicTile, getMosaicSprite, normalizeTileIds, selectedMosaicTiles } from './mosaic-tiles.mjs';
import { normalizeCyclePhase } from './timeline.mjs';

/** Image-to-mark rendering. All positions and mark diameters use a 960 px artboard. */
export const PATTERNS = Object.freeze([
  { id: 'dust', name: 'Poeira', description: 'Pontos de mesmo tamanho. A luz muda só a distância entre eles.' },
  { id: 'stipple', name: 'Pontilhado', description: 'Pontos distribuídos pela intensidade da imagem.' },
  { id: 'halftone', name: 'Retícula', description: 'Uma grade de marcas com tamanhos que revelam a luz.' },
  { id: 'bayer', name: 'Bayer', description: 'Padrões geométricos de oito por oito para formar os tons.' },
  { id: 'diffusion', name: 'Difusão', description: 'Difusão de erro para uma textura granular e irregular.' },
  { id: 'grid', name: 'Grade', description: 'Pequenas unidades alinhadas que variam em densidade.' },
  { id: 'hatch', name: 'Hachuras', description: 'Traços orientados e sobrepostos nas áreas mais claras.' },
  { id: 'cloud', name: 'Nuvem', description: 'Uma distribuição solta de partículas com profundidade.' },
  { id: 'symbols', name: 'Mosaico de Símbolos', shortName: 'Mosaico', description: 'Módulos ou caracteres diferentes escolhidos pela luminosidade.' },
]);

const ARTBOARD = 960;
const TAU = Math.PI * 2;
const DEFAULT_CHARACTERS = '.:-=+*#%@';
const GLYPH_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
const GLYPH_BASELINE = 0.34;
const BITMAP_CYCLE_OFFSETS = [-8, -4, 0, 4, 8, 2, -2];
const nativeProjectionCache = new WeakMap();
const graphHubCache = new WeakMap();
const GRAPH_CELL = 104;
// The ring pull starts 2.4 capture distances out, as in the sliding magnet.
const RING_FAR = 1 / 2.4 ** 2;

const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const modulo = (value, divisor) => ((value % divisor) + divisor) % divisor;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };
const finite = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;

function symbolRepertoire(s, keepAnchorsVisible = false) {
  if (s.pattern === 'hatch') return ['dash', 'cross', 'dash', 'dash'];
  if (s.pattern !== 'symbols') return ['circle', 'dash', 'cross', 'diamond', 'square'];
  if (s.symbolSet === 'ascii') return Array.from(s.characters).filter(character => !keepAnchorsVisible || /\S/u.test(character));
  if (s.symbolSet === 'tiles' || s.symbolSet === 'bitmap') {
    const selected = selectedMosaicTiles(s.tileIds);
    return (selected.length === 1 ? MOSAIC_TILES : selected).map(tile => tile.id);
  }
  return ['circle', 'dash', 'cross', 'diamond', 'square'];
}

function cycleSymbolId(s, repertoire, tileId, tone, index) {
  if (s.pattern !== 'symbols' || s.symbolSet !== 'bitmap') return repertoire[index % repertoire.length];
  const level = Number(tileId.slice(7)) || Math.round(tone * s.tileCoverage * 64);
  return getBitmapTile(clamp(level + BITMAP_CYCLE_OFFSETS[index % BITMAP_CYCLE_OFFSETS.length], 1, 64)).id;
}

function loopSymbolPosition(s, repertoire, seed, phase) {
  const length = s.pattern === 'symbols' && s.symbolSet === 'bitmap' ? BITMAP_CYCLE_OFFSETS.length : repertoire.length;
  // Every anchor advances by an integer number of symbols each cycle, so the
  // seam is identical even though anchors have independent starting phases.
  return normalizeCyclePhase(phase) * length + seed * 17;
}

/** A travelling density wave stays tied to canonical anchors, never the camera. */
function loopDensityWave(mark, seed, phase) {
  return .5 + .5 * Math.sin(TAU * (normalizeCyclePhase(phase) + mark.x * .0012 + mark.y * .0015 + finite(mark.z, 0) * .001 + seed * .18));
}
const loopSizeFactor = (amount, wave) => 1 + amount * (wave * .65 - .45);
const loopAlphaFactor = (amount, wave) => 1 - amount * .45 * (1 - wave);
const loopWeightFactor = (amount, wave) => 1 + amount * .4 * (wave - .5);

/** The exact paused loop frame, also used by the editable vector exporter. */
export function symbolLoopSnapshot(field, settings = {}, phase = 0) {
  const s = normalizedSettings({ ...field.settings, ...settings });
  const repertoire = symbolRepertoire(s, true);
  const marks = [];
  for (let i = 0; i < field.marks.length; i++) {
    const mark = field.marks[i];
    const seed = mark.seed ?? randomAt(i, 3, s.seed);
    const position = loopSymbolPosition(s, repertoire, seed, phase);
    const index = Math.floor(position);
    const blend = smooth(((position - index) - .72) / .28);
    const a = cycleSymbolId(s, repertoire, mark.tileId || '', mark.tone ?? .5, index);
    const b = cycleSymbolId(s, repertoire, mark.tileId || '', mark.tone ?? .5, index + 1);
    for (const [id, weight] of a === b ? [[a, 1]] : [[a, 1 - blend], [b, blend]]) {
      if (!(weight > 0)) continue;
      const wave = s.loopDensity > 0 ? loopDensityWave(mark, seed, phase) : 0;
      const variant = { ...mark, size: mark.size * loopSizeFactor(s.loopDensity, wave), alpha: (mark.alpha ?? 1) * loopAlphaFactor(s.loopDensity, wave) * weight };
      if (s.pattern === 'hatch') variant.weight = (mark.weight ?? .22) * loopWeightFactor(s.loopDensity, wave);
      if (s.pattern === 'symbols' && s.symbolSet === 'ascii') { variant.shape = 'glyph'; variant.glyph = id; }
      else if (s.pattern === 'symbols' && (s.symbolSet === 'tiles' || s.symbolSet === 'bitmap')) { variant.shape = 'tile'; variant.tileId = id; variant.tileRects = getMosaicTile(id).rects; }
      else variant.shape = id;
      marks.push(variant);
    }
  }
  return { ...field, marks };
}

export const loopFieldSnapshot = symbolLoopSnapshot;

/** Uniform Catmull–Rom keeps the velocity shared by adjoining field segments. */
function splinePosition(p0, p1, p2, p3, t) {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

/** A repeatable hash avoids crawling or sparkling when controls are adjusted. */
function randomAt(x, y, seed = 1) {
  let h = Math.imul((x | 0) ^ (seed | 0), 374761393) + Math.imul((y | 0) + 17, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function newCanvas(width, height = width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function normalizedSettings(settings = {}) {
  const characters = Array.from(String(settings.characters ?? DEFAULT_CHARACTERS))
    .filter(character => !/[\u0000-\u001f\u007f]/.test(character)).slice(0, 32).join('');
  return {
    ...settings,
    pattern: PATTERNS.some(p => p.id === settings.pattern) ? settings.pattern : 'stipple',
    shape: ['circle', 'square', 'diamond', 'dash', 'cross'].includes(settings.shape) ? settings.shape : 'circle',
    spacing: clamp(finite(settings.spacing, 7), 1, 24),
    size: clamp(finite(settings.size, 1), 0.2, 2.4),
    contrast: clamp(finite(settings.contrast, 1.15), 0.1, 3),
    exposure: clamp(finite(settings.exposure, 0), -3, 3),
    gamma: clamp(finite(settings.gamma, 1), 0.1, 4),
    invert: Boolean(settings.invert),
    seed: finite(settings.seed, 7) | 0,
    foreground: settings.foreground || '#f5f5f5',
    background: settings.background || '#080808',
    symbolSet: ['ascii', 'bitmap', 'tiles'].includes(settings.symbolSet) ? settings.symbolSet : 'geometric',
    characters: /\S/u.test(characters) ? characters : DEFAULT_CHARACTERS,
    tileIds: normalizeTileIds(settings.tileIds),
    tileCoverage: clamp(finite(settings.tileCoverage, 0.7), 0.2, 1),
    // Missing values retain the original symbol-only loop. The UI supplies its
    // chosen default explicitly, and old saved projects remain reproducible.
    loopDensity: clamp(finite(settings.loopDensity, 0)),
    adaptiveSize: clamp(finite(settings.adaptiveSize, 0)),
  };
}

/** Returns a tone-preserving distribution of editable marks for a source image. */
export function buildField(sourceCanvas, settings = {}) {
  const s = normalizedSettings(settings);
  const width = ARTBOARD;
  const height = ARTBOARD;
  const canvas = newCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !sourceCanvas) throw new Error('A imagem não pôde ser preparada.');
  const sw = sourceCanvas.naturalWidth || sourceCanvas.videoWidth || sourceCanvas.width;
  const sh = sourceCanvas.naturalHeight || sourceCanvas.videoHeight || sourceCanvas.height;
  if (!(sw > 0 && sh > 0)) throw new Error('A imagem está vazia ou não foi carregada.');
  const fit = Math.min(width * 0.84 / sw, height * 0.84 / sh);
  const bounds = { x: (width - sw * fit) / 2, y: (height - sh * fit) / 2, width: sw * fit, height: sh * fit };
  ctx.drawImage(sourceCanvas, bounds.x, bounds.y, bounds.width, bounds.height);
  const data = ctx.getImageData(0, 0, width, height).data;
  // A black transparent logo has no visible lightness to sample. Detect that
  // specific case inside the image bounds, excluding the artboard's own margin,
  // and use the original alpha silhouette instead of silently losing the logo.
  let transparentPixels = 0, opaquePixels = 0, opaqueTone = 0, brightestOpaque = 0, scannedPixels = 0;
  for (let y = Math.ceil(bounds.y); y < bounds.y + bounds.height; y += 3) {
    for (let x = Math.ceil(bounds.x); x < bounds.x + bounds.width; x += 3) {
      const i = (y * width + x) * 4;
      scannedPixels++;
      if (data[i + 3] < 245) transparentPixels++;
      if (data[i + 3] > 127) {
        const tone = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
        opaqueTone += tone;
        brightestOpaque = Math.max(brightestOpaque, tone);
        opaquePixels++;
      }
    }
  }
  const alphaSilhouette = transparentPixels > scannedPixels * 0.015 && opaquePixels > 0
    && opaqueTone / opaquePixels < 0.13 && brightestOpaque < 0.24;
  const exposure = Math.pow(2, s.exposure);
  const invGamma = 1 / s.gamma;
  const toneAt = (x, y) => {
    const px = clamp(Math.round(x), 0, width - 1);
    const py = clamp(Math.round(y), 0, height - 1);
    const i = (py * width + px) * 4;
    const alpha = data[i + 3] / 255;
    if (alpha === 0) return 0;
    let luminance = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    if (alphaSilhouette && !s.invert) luminance = 1;
    if (s.invert) luminance = 1 - luminance;
    luminance = Math.pow(clamp(((luminance - 0.5) * s.contrast + 0.5) * exposure), invGamma);
    return luminance * alpha;
  };

  const tileMode = s.pattern === 'symbols' && (s.symbolSet === 'bitmap' || s.symbolSet === 'tiles');
  const step = s.spacing * (tileMode ? 4 : 1);
  const halfColumns = Math.max(0, Math.ceil(width / (2 * step)) - 1);
  const halfRows = Math.max(0, Math.ceil(height / (2 * step)) - 1);
  const columns = halfColumns * 2 + 1;
  const rows = halfRows * 2 + 1;
  const left = width / 2 - halfColumns * step;
  const top = height / 2 - halfRows * step;
  const marks = [];
  const glyphs = Array.from(s.characters);
  const tiles = selectedMosaicTiles(s.tileIds);
  const detailRadius = Math.max(1, step * .75);
  const detailAt = (x, y, centerTone) => {
    let minimum = centerTone, maximum = centerTone, sum = centerTone, squares = centerTone * centerTone;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const value = toneAt(x + dx * detailRadius, y + dy * detailRadius);
      minimum = Math.min(minimum, value); maximum = Math.max(maximum, value);
      sum += value; squares += value * value;
    }
    if (maximum - minimum < 1e-8) return 0;
    const deviation = Math.sqrt(Math.max(0, squares / 9 - (sum / 9) ** 2));
    return clamp((maximum - minimum) * 1.3 + deviation * .5);
  };
  const makeMark = (x, y, size, col, row, extra = {}, suffix = '', seedOffset = 0) => {
    if (size < 0.14) return;
    const seed = randomAt(col, row, s.seed + seedOffset);
    const tone = extra.tone ?? toneAt(x, y);
    const detail = detailAt(x, y, tone);
    marks.push({ x, y, size: size * (1 - s.adaptiveSize * .75 * detail), angle: 0, shape: s.shape, alpha: 1, tone, seed, depth: randomAt(col, row, s.seed + 211 + seedOffset), id: `${col}:${row}${suffix}`, ...extra, detail });
  };

  // Variable-radius dart throwing (blue noise): a dot is accepted only when no
  // earlier dot lies closer than the spacing its own tone allows.
  if (s.pattern === 'dust') {
    const near = Math.max(2, s.spacing * .62);
    const cell = near / Math.SQRT2;
    const gridWidth = Math.ceil(width / cell), gridHeight = Math.ceil(height / cell);
    const grid = new Int32Array(gridWidth * gridHeight).fill(-1);
    const xs = [], ys = [];
    let state = s.seed | 0;
    const random = () => {
      let t = state = (state + 0x6D2B79F5) | 0;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // ponytail: plain dart throwing, capped. Lloyd relaxation if spacing must be even more regular.
    const tries = Math.min(2_000_000, Math.round(14 * bounds.width * bounds.height / (near * near)));
    for (let attempt = 0; attempt < tries && xs.length < 150_000; attempt++) {
      const x = bounds.x + random() * bounds.width, y = bounds.y + random() * bounds.height;
      const chance = random();
      const tone = toneAt(x, y);
      // Dark areas need few dots, so they also receive few candidates.
      if (tone < 0.012 || chance > tone) continue;
      const radius = near / Math.sqrt(Math.max(tone, 1 / 64));
      const reach = Math.ceil(radius / cell);
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
      let free = true;
      for (let gy = Math.max(0, cy - reach); free && gy <= Math.min(gridHeight - 1, cy + reach); gy++) {
        for (let gx = Math.max(0, cx - reach); gx <= Math.min(gridWidth - 1, cx + reach); gx++) {
          const other = grid[gy * gridWidth + gx];
          if (other >= 0 && (xs[other] - x) ** 2 + (ys[other] - y) ** 2 < radius * radius) { free = false; break; }
        }
      }
      if (!free) continue;
      grid[cy * gridWidth + cx] = xs.length;
      xs.push(x); ys.push(y);
      makeMark(x, y, near * .8 * s.size, xs.length, 0, { tone });
    }
  } else if (s.pattern === 'diffusion') {
    // Floyd–Steinberg carries quantization error to four unvisited neighbours.
    const values = new Float32Array(columns * rows);
    const exists = new Uint8Array(columns * rows);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const x = left + col * step, y = top + row * step;
        const value = toneAt(x, y);
        values[row * columns + col] = value;
        // Opaque black cells still carry error onward; only transparent pixels
        // and the artboard padding are outside the diffusion domain.
        const alphaIndex = (Math.round(y) * width + Math.round(x)) * 4 + 3;
        exists[row * columns + col] = data[alphaIndex] > 0 ? 1 : 0;
      }
    }
    const add = (col, row, error, weight) => {
      if (col < 0 || col >= columns || row < 0 || row >= rows) return;
      const i = row * columns + col;
      if (exists[i]) values[i] += error * weight;
    };
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const i = row * columns + col;
        if (!exists[i]) continue;
        const old = values[i];
        const quantized = old >= 0.5 ? 1 : 0;
        if (quantized) makeMark(left + col * step, top + row * step, step * 0.88 * s.size, col - halfColumns, row - halfRows);
        const error = old - quantized;
        add(col + 1, row, error, 7 / 16);
        add(col - 1, row + 1, error, 3 / 16);
        add(col, row + 1, error, 5 / 16);
        add(col + 1, row + 1, error, 1 / 16);
      }
    }
  } else {
    for (let rawRow = 0; rawRow < rows; rawRow++) {
      const row = rawRow - halfRows;
      for (let rawCol = 0; rawCol < columns; rawCol++) {
        const col = rawCol - halfColumns;
        const baseX = width / 2 + col * step;
        const baseY = height / 2 + row * step;
        const r = randomAt(col, row, s.seed);
        const ry = randomAt(col, row, s.seed + 31);
        let x = baseX, y = baseY;
        if ((s.pattern === 'stipple' || s.pattern === 'cloud') && (col !== 0 || row !== 0)) {
          const jitter = s.pattern === 'cloud' ? 1.45 : 0.88;
          x += (r - 0.5) * step * jitter;
          y += (ry - 0.5) * step * jitter;
        }
        const tone = toneAt(x, y);
        if (tone < 0.012) continue;
        if (s.pattern === 'symbols') {
          if (tileMode) {
            let tile;
            let sizeScale = 1;
            if (s.symbolSet === 'bitmap') {
              tile = getBitmapTile(tone * s.tileCoverage * 64);
              if (!tile.coverage) continue;
            } else if (tiles.length === 1) {
              tile = tiles[0];
              // A chosen texture stays visible even on flat logos; tone changes
              // its occupied area instead of replacing it with a solid module.
              sizeScale = Math.sqrt(tone * s.tileCoverage);
            } else {
              const desired = tone * s.tileCoverage;
              const closest = Math.min(...tiles.map(candidate => Math.abs(candidate.coverage - desired)));
              const candidates = tiles.filter(candidate => Math.abs(candidate.coverage - desired) <= closest + 0.035);
              tile = candidates[Math.min(candidates.length - 1, Math.floor(r * candidates.length))];
              sizeScale = Math.sqrt(Math.min(1, desired / tile.coverage));
            }
            // A module may fill its cell, but overlapping cells would erase its
            // negative-space geometry, especially for checkerboard patterns.
            const diameter = step * Math.min(1, s.size) * sizeScale;
            makeMark(x, y, diameter, col, row, { shape: 'tile', tileId: tile.id, tileRects: tile.rects, tileDensity: tile.coverage, tone });
          } else if (s.symbolSet === 'ascii') {
            const glyph = glyphs[Math.min(glyphs.length - 1, Math.floor(tone * glyphs.length))];
            // A leading space in the ramp is a real blank tone, never a mark.
            if (/\S/u.test(glyph)) makeMark(x, y, step * 1.3 * s.size, col, row, { shape: 'glyph', glyph, tone });
          } else {
            const shapes = ['circle', 'dash', 'cross', 'diamond', 'square'];
            const shape = shapes[Math.min(4, Math.floor(tone * 5))];
            // Match filled area between primitive families so the repertoire
            // changes without destroying the source image's volume and tones.
            const area = { circle: Math.PI / 4, dash: 0.22, cross: 0.51, diamond: 0.66125, square: 1 }[shape];
            const diameter = step * Math.min(1.28, Math.sqrt(tone * 0.76 / area)) * s.size;
            makeMark(x, y, diameter, col, row, { shape, tone });
          }
        } else if (s.pattern === 'halftone') {
          makeMark(x, y, step * Math.sqrt(tone) * 1.04 * s.size, col, row, { tone });
        } else if (s.pattern === 'bayer') {
          const threshold = (BAYER_8[modulo(row, 8) * 8 + modulo(col, 8)] + 0.5) / 64;
          if (tone > threshold) makeMark(x, y, step * 0.91 * s.size, col, row, { tone });
        } else if (s.pattern === 'grid') {
          // A coarser four-phase occupancy sequence keeps aligned negative space.
          const phase = modulo((col & 1) + 2 * (row & 1) + modulo((col >> 1) + (row >> 1), 2), 4);
          if (tone > (phase + 0.5) / 4) makeMark(x, y, step * (0.52 + 0.33 * Math.sqrt(tone)) * s.size, col, row, { tone });
        } else if (s.pattern === 'hatch') {
          if (tone < 0.07) continue;
          const dx = toneAt(x + step, y) - toneAt(x - step, y);
          const dy = toneAt(x, y + step) - toneAt(x, y - step);
          const angle = Math.abs(dx) + Math.abs(dy) > 0.025 ? Math.atan2(dy, dx) + Math.PI / 2 : -Math.PI / 4;
          if (tone > r * 0.82) makeMark(x, y, step * (0.35 + tone * 1.4) * s.size, col, row, { shape: 'dash', angle, tone, weight: 0.13 + tone * 0.12 });
          if (tone > 0.7 && modulo(col + row, 2) === 0) makeMark(x, y, step * tone * 1.2 * s.size, col, row, { shape: 'dash', angle: angle + Math.PI / 2, tone, weight: 0.12 }, ':h', 313);
        } else if (s.pattern === 'cloud') {
          if (randomAt(col, row, s.seed + 79) < Math.pow(tone, 0.84)) {
            const depth = randomAt(col, row, s.seed + 211);
            makeMark(x, y, step * (0.26 + depth * 0.42) * s.size, col, row, { tone, depth, alpha: 0.5 + 0.5 * depth });
          }
        } else if (randomAt(col, row, s.seed + 79) < tone) {
          makeMark(x, y, step * (0.62 + randomAt(col, row, s.seed + 91) * 0.12) * s.size, col, row, { tone });
        }
      }
    }
  }
  return { marks, width, height, bounds, pattern: s.pattern, settings: s, alphaSilhouette };
}

function markPath(ctx, shape, x, y, size, angle = 0, weight = 0.22, glyph = '', tileId = '') {
  const r = size * 0.5;
  if (shape === 'tile') {
    const tile = getMosaicTile(tileId);
    if (!tile) return;
    const sprite = typeof ctx.drawImage === 'function' ? getMosaicSprite(tileId, ctx.fillStyle) : null;
    if (sprite) {
      if (angle) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.drawImage(sprite.canvas, sprite.sx, sprite.sy, sprite.size, sprite.size, -r, -r, size, size);
        ctx.restore();
      } else ctx.drawImage(sprite.canvas, sprite.sx, sprite.sy, sprite.size, sprite.size, x - r, y - r, size, size);
    } else {
      ctx.save();
      ctx.translate(x, y);
      if (angle) ctx.rotate(angle);
      ctx.beginPath();
      for (const [rx, ry, rw, rh] of tile.rects) ctx.rect((rx - 0.5) * size, (ry - 0.5) * size, rw * size, rh * size);
      ctx.fill();
      ctx.restore();
    }
  } else if (shape === 'glyph') {
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.font = `400 ${size}px ${GLYPH_FONT}`;
    ctx.textAlign = 'center';
    // An explicit alphabetic baseline offset matches SVG text exactly instead
    // of relying on different Canvas/SVG interpretations of a middle baseline.
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(glyph, 0, size * GLYPH_BASELINE);
    ctx.restore();
  } else if (shape === 'circle') {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  } else if (shape === 'square') {
    ctx.rect(x - r, y - r, size, size);
  } else if (shape === 'diamond') {
    ctx.moveTo(x, y - r * 1.15);
    ctx.lineTo(x + r * 1.15, y);
    ctx.lineTo(x, y + r * 1.15);
    ctx.lineTo(x - r * 1.15, y);
    ctx.closePath();
  } else if (shape === 'cross') {
    const t = size * 0.15;
    if (angle) { ctx.save(); ctx.translate(x, y); ctx.rotate(angle); }
    ctx.rect((angle ? 0 : x) - r, (angle ? 0 : y) - t, size, t * 2);
    ctx.rect((angle ? 0 : x) - t, (angle ? 0 : y) - r, t * 2, size);
    if (angle) ctx.restore();
  } else {
    const dx = Math.cos(angle) * r, dy = Math.sin(angle) * r;
    const nx = -Math.sin(angle) * size * weight * 0.5;
    const ny = Math.cos(angle) * size * weight * 0.5;
    ctx.moveTo(x - dx + nx, y - dy + ny);
    ctx.lineTo(x + dx + nx, y + dy + ny);
    ctx.lineTo(x + dx - nx, y + dy - ny);
    ctx.lineTo(x - dx - nx, y - dy - ny);
    ctx.closePath();
  }
}

/** Under-damped spring residual: 1 while waiting, overshoots, then rests at 0. */
function springResidual(t, damping, frequency) {
  if (t <= 0) return 1;
  const damped = frequency * Math.sqrt(1 - damping * damping);
  return Math.exp(-damping * frequency * t) * (Math.cos(damped * t) + damping * frequency / damped * Math.sin(damped * t));
}

/** Each mark joins its nearest jittered hub, like notes gathered around a topic.
 * Stored per mark: own hub x, y, seed, then the second-nearest hub x, y, seed. */
function graphHubs(marks, seed) {
  const cached = graphHubCache.get(marks);
  if (cached?.seed === seed) return cached.values;
  const values = new Float32Array(marks.length * 6);
  for (let i = 0; i < marks.length; i++) {
    const { x, y } = marks[i];
    const gx = Math.floor(x / GRAPH_CELL), gy = Math.floor(y / GRAPH_CELL);
    let best = Infinity, second = Infinity;
    for (let cy = gy - 1; cy <= gy + 1; cy++) for (let cx = gx - 1; cx <= gx + 1; cx++) {
      const hx = (cx + randomAt(cx, cy, seed + 401)) * GRAPH_CELL;
      const hy = (cy + randomAt(cx, cy, seed + 409)) * GRAPH_CELL;
      const distance = (hx - x) ** 2 + (hy - y) ** 2;
      if (distance >= second) continue;
      const slot = i * 6 + (distance < best ? 0 : 3);
      if (distance < best) { values.copyWithin(i * 6 + 3, i * 6, i * 6 + 3); second = best; best = distance; } else second = distance;
      values[slot] = hx; values[slot + 1] = hy; values[slot + 2] = randomAt(cx, cy, seed + 419);
    }
  }
  graphHubCache.set(marks, { seed, values });
  return values;
}

/** A divergence-free trigonometric field: velocity = curl of a scalar potential. */
function fluidVelocity(x, y, time) {
  const a = x * 0.008 + time * 0.65;
  const b = y * 0.008 - time * 0.43;
  const c = (x + y) * 0.004 - time * 0.26;
  return {
    x: Math.sin(a) * Math.cos(b) + 0.45 * Math.cos(c),
    y: -Math.cos(a) * Math.sin(b) - 0.45 * Math.cos(c),
  };
}

function normalizedAngle(value) {
  const angle = ((finite(value, 0) % 360) + 360) % 360;
  return angle < 1e-8 || 360 - angle < 1e-8 ? 0 : angle;
}

/** Mesh points use their actual XYZ. Raster sources keep the legacy relief. */
function makeProjection(options = {}, width = ARTBOARD, height = ARTBOARD) {
  const yaw = normalizedAngle(options.rotationY);
  const pitch = normalizedAngle(options.rotationX);
  const roll = normalizedAngle(options.rotationZ);
  const native3D = Boolean(options.is3D);
  if (yaw === 0 && pitch === 0 && roll === 0 && !native3D) return null;
  const ry = yaw * Math.PI / 180, rx = pitch * Math.PI / 180, rz = roll * Math.PI / 180;
  const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  const depth = clamp(finite(options.depth, 0.55));
  const centerX = width / 2, centerY = height / 2, focal = 1400;
  return (x, y, size, mark, toneValue = mark.tone, depthValue = mark.depth, zValue = mark.z, nxValue = mark.nx, nyValue = mark.ny, nzValue = mark.nz) => {
    const tone = clamp(finite(toneValue, 0.5));
    const jitter = clamp(finite(depthValue, finite(mark.seed, 0.5)));
    const z = native3D ? finite(zValue, 0) : ((tone - 0.5) * 180 + (jitter - 0.5) * 100) * depth;
    const dx = x - centerX, dy = y - centerY;
    const turnedX = dx * cy + z * sy;
    const turnedZ = -dx * sy + z * cy;
    const turnedY = dy * cx - turnedZ * sx;
    const finalZ = dy * sx + turnedZ * cx;
    const finalX = turnedX * cz - turnedY * sz;
    const finalY = turnedX * sz + turnedY * cz;
    if (native3D) {
      const normalLength = Math.hypot(finite(nxValue, 0), finite(nyValue, 0), finite(nzValue, 1)) || 1;
      const nx = finite(nxValue, 0) / normalLength, ny = finite(nyValue, 0) / normalLength, nz = finite(nzValue, 1) / normalLength;
      const turnedNX = nx * cy + nz * sy, turnedNZ = -nx * sy + nz * cy;
      const turnedNY = ny * cx - turnedNZ * sx;
      const finalNZ = ny * sx + turnedNZ * cx;
      const finalNX = turnedNX * cz - turnedNY * sz, finalNY = turnedNX * sz + turnedNY * cz;
      const sourceLight = .28 + .72 * Math.abs(-nx * .4 - ny * .55 + nz * .733);
      const light = .28 + .72 * Math.max(0, -finalNX * .4 - finalNY * .55 + finalNZ * .733);
      // Family sampling already includes materialTone. Adjust its original
      // illumination rather than multiplying albedo a second time (dark glass).
      const lightingSize = Math.sqrt(clamp(light / sourceLight, .28, 2));
      return { x: centerX + finalX, y: centerY + finalY, z: finalZ, nx: finalNX, ny: finalNY, nz: finalNZ, visible: finalNZ > .02, light, size: size * lightingSize };
    }
    // Relative-to-front perspective keeps the unrotated source pixel-identical.
    const perspective = clamp((focal - z) / Math.max(200, focal - finalZ), 0.25, 4);
    return { x: centerX + finalX * perspective, y: centerY + finalY * perspective, size: size * perspective };
  };
}

/** Canonical anchors need projecting once per view, including during a loop. */
function cachedNativeProjection(field, options, projection) {
  const key = `${normalizedAngle(options.rotationY)}:${normalizedAngle(options.rotationX)}:${normalizedAngle(options.rotationZ)}:${finite(options.depth, .55)}`;
  const existing = nativeProjectionCache.get(field);
  if (existing?.key === key && existing.marks === field.marks) return existing.values;
  const values = new Float64Array(field.marks.length * 3);
  for (let i = 0; i < field.marks.length; i++) {
    const mark = field.marks[i];
    const point = projection(mark.x, mark.y, 1, mark);
    values[i * 3] = point.x;
    values[i * 3 + 1] = point.y;
    values[i * 3 + 2] = point.visible === false ? 0 : point.size;
  }
  nativeProjectionCache.set(field, { key, marks: field.marks, values });
  return values;
}

/** Project one canonical mark; useful for exports and numerical verification. */
export function projectMark(mark, options = {}) {
  const projection = makeProjection({ ...options, is3D: options.is3D ?? Number.isFinite(mark.z) }, finite(options.width, ARTBOARD), finite(options.height, ARTBOARD));
  return projection ? { ...mark, ...projection(mark.x, mark.y, mark.size, mark) } : { ...mark };
}

/**
 * Draw a static field or a coherent formation. morphCurve='spline' uses raw
 * segment progress and optional beforeField/afterField position controls.
 * Other mark attributes retain the legacy smooth interpolation at each segment.
 */
export function drawField(ctx, field, settings = {}, options = {}) {
  if (!ctx || !field) return;
  const s = normalizedSettings({ ...field.settings, ...settings });
  const motion = options.motion || s.motion || 'fluid';
  const symbolLoop = motion === 'symbols-loop';
  const progress = symbolLoop ? 1 : clamp(finite(options.progress, 1));
  const rawMorph = clamp(finite(options.morph, 1));
  const graph = motion === 'graph';
  const morph = options.fromField && motion !== 'fixed' && !graph && !symbolLoop ? smooth(rawMorph) : 1;
  const spline = options.morphCurve === 'spline';
  const time = finite(options.time, 0);
  const turbulence = clamp(finite(options.turbulence, 0.6), 0, 2);
  const symbolPhase = options.symbolPhase ?? s.symbolPhase ?? time / Math.max(.001, finite(options.cycleDuration ?? s.duration, 6));
  const projection = makeProjection({ ...options, is3D: field.is3D }, field.width, field.height);
  const nativeView = field.is3D && progress === 1 && morph === 1 ? cachedNativeProjection(field, options, projection) : null;
  const finalField = options.finalField || field;
  const finalMarks = finalField.marks;
  // The final adaptive diameters belong to the particles from their first
  // frame. Moving positions, changing families and revealing marks never scale
  // them; camera projection uses the canonical final anchors as its reference.
  const finalView = !symbolLoop && projection && finalMarks.length
    ? cachedNativeProjection(finalField, options, makeProjection({ ...options, is3D: finalField.is3D }, finalField.width, finalField.height)) : null;
  const frameScale = Math.min(ctx.canvas.width / field.width, ctx.canvas.height / field.height) * clamp(finite(options.scale, 1), 0.1, 4);
  const ox = (ctx.canvas.width - field.width * frameScale) / 2;
  const oy = (ctx.canvas.height - field.height * frameScale) / 2;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!options.transparent) {
    ctx.fillStyle = s.background;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  ctx.translate(ox, oy);
  ctx.scale(frameScale, frameScale);
  ctx.fillStyle = s.foreground;
  const tiledSymbols = s.pattern === 'symbols' && (s.symbolSet === 'bitmap' || s.symbolSet === 'tiles');
  if (tiledSymbols) ctx.imageSmoothingEnabled = false;
  const target = field.marks;
  const previous = motion === 'fixed' || graph || symbolLoop ? undefined : options.fromField?.marks;
  const count = previous && morph < 1 ? Math.max(target.length, previous.length) : target.length;
  const motionProgress = progress;
  const settle = smooth(motionProgress);
  const remaining = 1 - settle;
  const remainingTime = 1 - progress;
  const amplitude = remaining * (100 + 250 * turbulence);
  // Magnetic follows the model of ToonRombaut/magnetic-elements: a magnet that
  // moves, an area around it where the pull acts, and an offset towards the
  // magnet's current position. Here the magnet is the whole drawing gliding in
  // from the left over a haze of resting filings. Each spot on the magnet
  // picks its filing up as it passes over it, so the leading side of the
  // drawing fills first and the trailing side last.
  const magneticReach = 60 + 100 * turbulence;        // how far a filing is scattered
  const magneticCapture = 1.1 * magneticReach;        // gap at which a filing is on the magnet
  const magneticField = 2.4 * magneticCapture;        // gap at which it starts to feel the pull
  const magneticFar = 1 / magneticField ** 2, magneticSpan = 1 / magneticCapture ** 2 - magneticFar;
  const magneticFrame = field.bounds || { x: 0, width: field.width };
  // Filings of the leading edge rest this much farther back along the path.
  const magneticSweep = .55 * magneticFrame.width, magneticLead = .3 * magneticReach;
  // The approach takes real seconds (1.6 s), after a short rest that covers the
  // fade-in. Only a formation too short to hold it compresses it.
  const formationSeconds = Math.max(.1, finite(options.formationSeconds, 6));
  const magnetTime = clamp((progress - .1) * formationSeconds / Math.min(1.6, .84 * formationSeconds));
  const magnetAway = Math.pow(1 - magnetTime, 1.6);   // 1 while the magnet is far, 0 once it has arrived
  const magnetGap = (magneticLead + magneticSweep + magneticReach + magneticField + 20) * magnetAway;
  // Magnetic ring: the filings wait on a ring, above the drawing, which rises
  // towards them from underneath. Seen from above the rising magnet grows to
  // its final size and its pull reaches farther and farther across the ring.
  const ringRadius = .44 * Math.min(field.width, field.height);
  // The ring is held for 1.5 s (when the formation has room) so that its slow
  // breathing can be seen before the magnet starts to rise.
  const ringRest = clamp(1.5 / formationSeconds, .1, .3);
  const ringAway = Math.pow(1 - clamp((progress - ringRest) * formationSeconds / Math.min(1.6, (.94 - ringRest) * formationSeconds)), 1.6);
  const ringScale = 1 - .45 * ringAway;
  const ringReach = Math.max(1e-6, 1.35 * ringRadius * (1 - ringAway));
  const centerX = field.width / 2, centerY = field.height / 2;
  const cycleSymbols = symbolLoop || (s.pattern === 'symbols' && (options.cycleSymbols ?? s.cycleSymbols ?? true) && remaining > 0);
  const repertoire = symbolRepertoire(s, symbolLoop);
  const hubs = graph && remaining > 0 ? graphHubs(target, s.seed) : null;
  const links = hubs && (options.links ?? s.links ?? true) && typeof ctx.stroke === 'function' ? [] : null;
  const graphDamping = .6 - .2 * Math.min(1, turbulence);
  // Where a hub is right now, and how far it is still turning around the centre.
  // Results land in these three variables: no per-mark allocation in the loop.
  let hubX = 0, hubY = 0, hubSwirl = 0;
  const hubAt = (hx, hy, hubSeed) => {
    const rest = remainingTime * springResidual(progress - .05 * hubSeed, graphDamping, 15 + 6 * hubSeed);
    hubSwirl = rest * (.35 + (hubSeed - .5) * 1.5) * turbulence;
    const cos = Math.cos(hubSwirl) * (1 - rest), sin = Math.sin(hubSwirl) * (1 - rest);
    hubX = centerX + (hx - centerX) * cos - (hy - centerY) * sin;
    hubY = centerY + (hx - centerX) * sin + (hy - centerY) * cos;
  };

  // Batch opaque static marks in one path. Animated/depth marks preserve alpha.
  const batch = !symbolLoop && !options.loopSnapshot && !field.is3D && remaining === 0 && morph === 1 && s.pattern !== 'cloud'
    && s.pattern !== 'symbols' && !target.some(mark => mark.shape === 'glyph' || mark.shape === 'tile');
  if (batch) ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const next = target[i];
    const before = previous?.[i];
    const current = next || before;
    if (!current) continue;
    const finalIndex = finalMarks.length ? i % finalMarks.length : -1;
    const finalMark = !symbolLoop && finalIndex >= 0 ? finalMarks[finalIndex] : current;
    let x = current.x, y = current.y, size = finalMark.size;
    let alpha = current.alpha ?? 1;
    let angle = current.angle || 0;
    let weight = current.weight;
    let shape = current.shape;
    let glyph = current.glyph || '';
    let tileId = current.tileId || '';
    let seed = current.seed ?? randomAt(i, 3, s.seed);
    let motionDepth = current.depth ?? 0.5;
    let modelZ = current.z, modelNX = current.nx, modelNY = current.ny, modelNZ = current.nz;
    let tone = clamp(finite(current.tone, 0.5));
    // The relief's historical fallback is seed; fluid movement falls back to .5.
    let reliefDepth = clamp(finite(current.depth, finite(current.seed, 0.5)));
    let linkX = NaN, linkY = 0, pulse = 1;
    if (previous && morph < 1) {
      if (next && before) {
        const fallbackSeed = before.seed == null || next.seed == null ? randomAt(i, 3, s.seed) : 0;
        if (spline) {
          const p0 = options.beforeField?.marks[i] || before;
          const p3 = options.afterField?.marks[i] || next;
          x = splinePosition(p0.x, before.x, next.x, p3.x, rawMorph);
          y = splinePosition(p0.y, before.y, next.y, p3.y, rawMorph);
        } else {
          x = lerp(before.x, next.x, morph);
          y = lerp(before.y, next.y, morph);
        }
        alpha = lerp(before.alpha ?? 1, next.alpha ?? 1, morph);
        angle = lerp(before.angle || 0, next.angle || 0, morph);
        shape = morph < 0.5 ? before.shape : next.shape;
        glyph = (morph < 0.5 ? before.glyph : next.glyph) || '';
        tileId = (morph < 0.5 ? before.tileId : next.tileId) || '';
        seed = lerp(before.seed ?? fallbackSeed, next.seed ?? fallbackSeed, morph);
        motionDepth = lerp(before.depth ?? 0.5, next.depth ?? 0.5, morph);
        if (field.is3D) {
          const beforeZ = finite(before.z, 0), nextZ = finite(next.z, 0);
          modelZ = spline ? splinePosition(finite(options.beforeField?.marks[i]?.z, beforeZ), beforeZ, nextZ, finite(options.afterField?.marks[i]?.z, nextZ), rawMorph) : lerp(beforeZ, nextZ, morph);
          modelNX = lerp(finite(before.nx, 0), finite(next.nx, 0), morph);
          modelNY = lerp(finite(before.ny, 0), finite(next.ny, 0), morph);
          modelNZ = lerp(finite(before.nz, 1), finite(next.nz, 1), morph);
        }
        tone = lerp(clamp(finite(before.tone, 0.5)), clamp(finite(next.tone, 0.5)), morph);
        reliefDepth = lerp(
          clamp(finite(before.depth, finite(before.seed, 0.5))),
          clamp(finite(next.depth, finite(next.seed, 0.5))),
          morph,
        );
      } else if (next) {
        alpha *= morph;
      } else {
        alpha *= 1 - morph;
      }
    }
    if (remaining > 0 && motion === 'fixed') {
      const reveal = smooth((settle - seed * 0.88) / 0.12);
      alpha *= reveal;
    } else if (remaining > 0) {
      if (motion === 'magnetic') {
        // Where this filing rests: behind its place along the magnet's path,
        // farther back the closer its place is to the leading edge.
        const near = .25 + .75 * seed;
        const heading = (motionDepth * 7 + seed * 13) * TAU;
        const front = clamp((x - magneticFrame.x) / magneticFrame.width);
        let fromX = Math.abs(x - magneticLead - magneticSweep * front + Math.cos(heading) * near * magneticReach);
        let fromY = Math.abs(y + Math.sin(heading) * near * magneticReach * .8);
        // A filing that would lie off the table is folded back into view.
        fromX = field.width - Math.abs(field.width - fromX);
        fromY = field.height - Math.abs(field.height - fromY);
        // Its spot on the magnet is still `ahead` px short of passing over it.
        // A far magnet barely moves the filing; as the gap closes it leaps out
        // to meet the magnet, sticks, and stays stuck once the spot has passed.
        const spotX = x - magnetGap, ahead = Math.max(0, fromX - spotX), gapY = y - fromY;
        // Squared: iron feels almost nothing until the magnet is close, then leaps.
        const pull = clamp((1 / (ahead * ahead + gapY * gapY) - magneticFar) / magneticSpan) ** 2;
        x = fromX + (spotX - fromX) * pull;
        y = fromY + gapY * pull;
        // Loose filings lie at any angle and line up once the magnet has them.
        alpha *= .6 + .4 * pull;
        angle += (1 - pull) * (motionDepth - .5) * Math.PI;
      } else if (motion === 'magnetic-ring') {
        // Each filing waits on the ring in the direction of its own place, so
        // it runs straight in. Turbulence widens the ring and loosens the aim.
        const ax = x - centerX, ay = y - centerY, radius = Math.hypot(ax, ay);
        const aim = (radius > 1 ? Math.atan2(ay, ax) : seed * TAU) + (motionDepth - .5) * (.1 + .5 * turbulence);
        const ring = ringRadius * (1 + (seed - .5) * (.06 + .14 * turbulence));
        const fromX = centerX + Math.cos(aim) * ring, fromY = centerY + Math.sin(aim) * ring;
        // Its spot on the magnet, at the size the rising magnet shows right now.
        const spotX = centerX + ax * ringScale, spotY = centerY + ay * ringScale;
        // Same pull as Magnetic, measured against how far the field reaches so
        // far. The rim of the drawing is nearest the ring and fills first; the
        // centre is farthest and fills last. A caught filing rides the magnet.
        const gap = Math.abs(ring - radius * ringScale) / ringReach;
        const pull = clamp((1 / (gap * gap) - RING_FAR) / (1 - RING_FAR)) ** 2;
        x = fromX + (spotX - fromX) * pull;
        y = fromY + (spotY - fromY) * pull;
        // While it waits on the ring a filing breathes, slightly, in size and
        // opacity: the loop's own travelling wave, fading out as it is caught.
        const breath = .3 * (1 - pull), wave = loopDensityWave(current, seed, time / 1.8);
        pulse = loopSizeFactor(breath, wave);
        alpha *= (.6 + .4 * pull) * loopAlphaFactor(breath, wave);
        angle += (1 - pull) * (motionDepth - .5) * Math.PI;
      } else if (graph) {
        // Hubs burst out of the centre first; their marks then unfold around
        // them. The (1 - progress) window lands every spring on its anchor.
        const hx = hubs[i * 6], hy = hubs[i * 6 + 1];
        hubAt(hx, hy, hubs[i * 6 + 2]);
        const ownRest = remainingTime * springResidual(progress - .07 - .2 * seed, graphDamping, 14 + 7 * motionDepth);
        const twist = hubSwirl + ownRest * (seed - .5) * 2.2 * turbulence;
        const drift = fluidVelocity(x, y, progress * 2.4 + hubs[i * 6 + 2]);
        const calm = remainingTime * remainingTime * 16 * turbulence;
        const ox = x - hx, oy = y - hy, spread = 1 - .82 * ownRest;
        x = hubX + (ox * Math.cos(twist) - oy * Math.sin(twist)) * spread + drift.x * calm;
        y = hubY + (ox * Math.sin(twist) + oy * Math.cos(twist)) * spread + drift.y * calm;
        // A few marks bridge to the neighbouring hub: the long edges of a graph.
        if (links && seed < .3) {
          if (seed < .03) hubAt(hubs[i * 6 + 3], hubs[i * 6 + 4], hubs[i * 6 + 5]);
          linkX = hubX; linkY = hubY;
        }
      } else if (motion === 'vortex') {
        const dx = x - 480, dy = y - 480;
        const radius = Math.hypot(dx, dy);
        const turn = remaining * (2.8 + turbulence * 3 + seed) + time * remaining * 0.28;
        const theta = Math.atan2(dy, dx) + turn;
        const expanded = radius + amplitude * (0.25 + motionDepth * 0.75);
        x = 480 + Math.cos(theta) * expanded;
        y = 480 + Math.sin(theta) * expanded * (0.7 + 0.3 * settle);
      } else if (motion === 'wave') {
        x += remaining * Math.sin(y * 0.011 + time * 1.8 + motionDepth * 2) * (140 + turbulence * 140);
        y += remaining * Math.sin(x * 0.009 - time * 1.3) * (70 + turbulence * 80);
        x += remaining * (seed - 0.5) * 180;
      } else {
        const velocity = fluidVelocity(x + motionDepth * 270, y, time + seed * 0.4);
        x += amplitude * velocity.x + remaining * (seed - 0.5) * 220;
        y += amplitude * velocity.y + remaining * (motionDepth - 0.5) * 160;
      }
      if (motion !== 'magnetic' && motion !== 'magnetic-ring') {
        // Expansion reveals the movement from the first frame, without a fade-in.
        alpha *= 0.6 + settle * 0.4;
        if (s.pattern !== 'hatch') angle += remaining * Math.sin(time + seed * TAU) * 1.2;
      }
    }
    if (symbolLoop && s.loopDensity > 0) {
      const wave = loopDensityWave(current, seed, symbolPhase);
      size *= loopSizeFactor(s.loopDensity, wave);
      alpha *= loopAlphaFactor(s.loopDensity, wave);
      if (s.pattern === 'hatch') weight = (weight ?? .22) * loopWeightFactor(s.loopDensity, wave);
    }
    if (nativeView) {
      const lightingSize = nativeView[i * 3 + 2];
      if (!lightingSize) continue;
      x = nativeView[i * 3]; y = nativeView[i * 3 + 1]; size *= lightingSize;
    } else if (projection) {
      const projected = projection(x, y, size, current, tone, reliefDepth, modelZ, modelNX, modelNY, modelNZ);
      if (projected.visible === false) continue;
      x = projected.x; y = projected.y; size = projected.size;
    }
    if (!symbolLoop) size = finalMark.size * (finalView && finalIndex >= 0 ? finalView[finalIndex * 3 + 2] : 1) * pulse;
    if (size < 0.1 || alpha < (options.loopSnapshot ? 0 : 0.005)) continue;
    if (linkX === linkX) {
      const hub = projection ? projection(linkX, linkY, size, current, tone, reliefDepth, modelZ, modelNX, modelNY, modelNZ) : { x: linkX, y: linkY };
      links.push(x, y, hub.x, hub.y);
    }
    if (cycleSymbols) {
      const cycleWeight = symbolLoop ? 1 : 1 - smooth((motionProgress - .9) / .1);
      const phase = symbolLoop ? loopSymbolPosition(s, repertoire, seed, symbolPhase) : Math.max(0, time) * (1.8 + seed * 0.8) + seed * 17;
      const index = Math.floor(phase);
      const blend = smooth(((phase - index) - 0.72) / 0.28);
      const paintSymbol = (variantShape, variantGlyph, opacity, variantTileId = tileId) => {
        if (!(opacity > 0) || (!symbolLoop && opacity < 0.005) || (variantShape === 'glyph' && !/\S/u.test(variantGlyph))) return;
        ctx.globalAlpha = clamp(alpha * opacity);
        ctx.beginPath();
        markPath(ctx, variantShape, x, y, size, angle, weight, variantGlyph, variantTileId);
        if (variantShape !== 'glyph' && variantShape !== 'tile') ctx.fill();
      };
      // Crossfade neighbouring modules independently for each particle. Near
      // completion their contribution smoothly gives way to its final symbol.
      paintSymbol(shape, glyph, 1 - cycleWeight);
      const a = cycleSymbolId(s, repertoire, tileId, tone, index);
      const b = cycleSymbolId(s, repertoire, tileId, tone, index + 1);
      const asciiSymbols = s.pattern === 'symbols' && s.symbolSet === 'ascii';
      paintSymbol(tiledSymbols ? 'tile' : asciiSymbols ? 'glyph' : a, asciiSymbols ? a : '', cycleWeight * (a === b ? 1 : 1 - blend), tiledSymbols ? a : tileId);
      if (a !== b) paintSymbol(tiledSymbols ? 'tile' : asciiSymbols ? 'glyph' : b, asciiSymbols ? b : '', cycleWeight * blend, tiledSymbols ? b : tileId);
      continue;
    }
    if (!batch) {
      ctx.globalAlpha = clamp(alpha);
      ctx.beginPath();
    }
    markPath(ctx, shape, x, y, size, angle, weight, glyph, tileId);
    if (!batch && shape !== 'tile') ctx.fill();
  }
  if (batch) ctx.fill();
  if (links?.length) {
    // Edges of the graph: visible while it unfolds, gone before it settles.
    ctx.globalAlpha = .3 * (1 - smooth((progress - .4) / .5));
    ctx.strokeStyle = s.foreground;
    ctx.lineWidth = .7;
    ctx.beginPath();
    for (let i = 0; i < links.length; i += 4) { ctx.moveTo(links[i], links[i + 1]); ctx.lineTo(links[i + 2], links[i + 3]); }
    ctx.stroke();
  }
  ctx.restore();
}

const xmlEscape = value => String(value).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const f = value => Number(value.toFixed(3));

/** Export individual vector marks; the result is editable in vector design apps. */
export function buildSVG(field, settings = {}, { transparent = false, width = 1920, rotationY = 0, rotationX = 0, rotationZ = 0, depth = 0.55, motion = settings.motion, symbolPhase = settings.symbolPhase ?? 0 } = {}) {
  const s = normalizedSettings({ ...field.settings, ...settings });
  if (motion === 'symbols-loop') field = symbolLoopSnapshot(field, s, symbolPhase);
  const outputWidth = Math.round(clamp(finite(width, 1920), 64, 8192));
  const outputHeight = Math.round(outputWidth * field.height / field.width);
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${outputWidth}" height="${outputHeight}" viewBox="0 0 ${field.width} ${field.height}">`, '<title>Composição de padrões — Matéria</title>'];
  const tileIds = [...new Set(field.marks.filter(mark => mark.shape === 'tile').map(mark => mark.tileId))];
  if (tileIds.length) {
    parts.push('<defs>');
    for (const id of tileIds) {
      const tile = getMosaicTile(id);
      if (!tile) continue;
      parts.push(`<symbol id="mosaic-${xmlEscape(id)}" viewBox="0 0 1 1" shape-rendering="crispEdges">`);
      for (const [x, y, width, height] of tile.rects) parts.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}"/>`);
      parts.push('</symbol>');
    }
    parts.push('</defs>');
  }
  if (!transparent) parts.push(`<rect width="${field.width}" height="${field.height}" fill="${xmlEscape(s.background)}"/>`);
  parts.push(`<g fill="${xmlEscape(s.foreground)}">`);
  const projection = makeProjection({ rotationY, rotationX, rotationZ, depth, is3D: field.is3D }, field.width, field.height);
  for (const original of field.marks) {
    const mark = projection ? { ...original, ...projection(original.x, original.y, original.size, original) } : original;
    if (mark.visible === false || mark.size < .1 || (mark.alpha ?? 1) < .005) continue;
    const x = f(mark.x), y = f(mark.y), size = f(mark.size), r = f(mark.size / 2);
    const alpha = mark.alpha != null && mark.alpha < 1 ? ` opacity="${f(mark.alpha)}"` : '';
    if (mark.shape === 'tile') {
      const angle = (mark.angle || 0) * 180 / Math.PI;
      const transform = angle ? ` transform="rotate(${f(angle)} ${x} ${y})"` : '';
      parts.push(`<use href="#mosaic-${xmlEscape(mark.tileId)}" x="${f(mark.x - mark.size / 2)}" y="${f(mark.y - mark.size / 2)}" width="${size}" height="${size}"${transform}${alpha}/>`);
    } else if (mark.shape === 'glyph') {
      const angle = (mark.angle || 0) * 180 / Math.PI;
      const transform = angle ? ` transform="rotate(${f(angle)} ${x} ${y})"` : '';
      parts.push(`<text x="${x}" y="${f(mark.y + mark.size * GLYPH_BASELINE)}" font-family="${xmlEscape(GLYPH_FONT)}" font-size="${size}" font-weight="400" text-anchor="middle"${transform}${alpha}>${xmlEscape(mark.glyph || '')}</text>`);
    } else if (mark.shape === 'circle') {
      parts.push(`<circle cx="${x}" cy="${y}" r="${r}"${alpha}/>`);
    } else if (mark.shape === 'square') {
      parts.push(`<rect x="${f(x - r)}" y="${f(y - r)}" width="${size}" height="${size}"${alpha}/>`);
    } else if (mark.shape === 'diamond') {
      const d = f(r * 1.15);
      parts.push(`<path d="M${x} ${f(y - d)}L${f(x + d)} ${y}L${x} ${f(y + d)}L${f(x - d)} ${y}Z"${alpha}/>`);
    } else if (mark.shape === 'cross') {
      const t = f(size * 0.15);
      const transform = mark.angle ? ` transform="rotate(${f(mark.angle * 180 / Math.PI)} ${x} ${y})"` : '';
      parts.push(`<path d="M${f(x - r)} ${f(y - t)}h${f(r - t)}v${f(t - r)}h${f(t * 2)}v${f(r - t)}h${f(r - t)}v${f(t * 2)}h${f(t - r)}v${f(r - t)}h${f(-t * 2)}v${f(t - r)}h${f(t - r)}Z"${transform}${alpha}/>`);
    } else {
      const thickness = f(size * (mark.weight ?? 0.22));
      parts.push(`<rect x="${f(x - r)}" y="${f(y - thickness / 2)}" width="${size}" height="${thickness}" transform="rotate(${f((mark.angle || 0) * 180 / Math.PI)} ${x} ${y})"${alpha}/>`);
    }
  }
  parts.push('</g></svg>');
  return parts.join('\n');
}

/** Built-in sources are procedurally drawn, so the lab works without downloads. */
export function generateDemo(kind = 'volume', size = 960) {
  const outputSize = Math.round(clamp(finite(size, 960), 64, 2048));
  const canvas = newCanvas(outputSize);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, outputSize, outputSize);
  if (kind === 'symbol') {
    // Three stepped bars produce a distinct, brand-neutral, dimensional monogram.
    const unit = outputSize / 10;
    ctx.save();
    ctx.translate(outputSize * 0.5, outputSize * 0.5);
    ctx.rotate(-Math.PI / 8);
    const gradient = ctx.createLinearGradient(-unit * 3, -unit * 3, unit * 3, unit * 3);
    gradient.addColorStop(0, '#fff');
    gradient.addColorStop(0.46, '#dedede');
    gradient.addColorStop(1, '#737373');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(-unit * 3, -unit * 2.6);
    ctx.lineTo(unit * 1.1, -unit * 2.6);
    ctx.lineTo(unit * 3, -unit * 0.7);
    ctx.lineTo(unit * 3, unit * 2.6);
    ctx.lineTo(unit * 1.4, unit * 2.6);
    ctx.lineTo(unit * 1.4, -unit * 0.2);
    ctx.lineTo(unit * 0.3, -unit * 1.3);
    ctx.lineTo(-unit * 3, -unit * 1.3);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-unit * 3, -unit * 0.4, unit * 3.2, unit * 1.3);
    ctx.fillRect(-unit * 3, unit * 1.3, unit * 3.2, unit * 1.3);
    ctx.restore();
    return canvas;
  }

  // Ray-marched ceramic torus: real surface normals preserve a continuous tone
  // source, exposing the differences between density and size-based patterns.
  const renderSize = Math.min(outputSize, 640);
  const render = newCanvas(renderSize);
  const renderCtx = render.getContext('2d');
  const pixels = renderCtx.createImageData(renderSize, renderSize);
  const cx = Math.cos(0.82), sx = Math.sin(0.82);
  const cy = Math.cos(-0.28), sy = Math.sin(-0.28);
  const cz = Math.cos(-0.42), sz = Math.sin(-0.42);
  function distance(x, y, z) {
    const zx = x * cz - y * sz, zy = x * sz + y * cz;
    const yx = zx * cy + z * sy, yz = -zx * sy + z * cy;
    const xy = zy * cx - yz * sx, xz = zy * sx + yz * cx;
    const phi = Math.atan2(xy, yx);
    const bend = 0.08 * Math.sin(phi * 3);
    const qx = Math.hypot(yx, xy) - 0.64;
    return Math.hypot(qx, xz - bend) - (0.27 + 0.025 * Math.cos(phi * 3));
  }
  const light = [-0.42, 0.58, 0.7];
  for (let py = 0; py < renderSize; py++) {
    for (let px = 0; px < renderSize; px++) {
      const i = (py * renderSize + px) * 4;
      pixels.data[i + 3] = 255;
      const u = ((px + 0.5) / renderSize * 2 - 1) * 0.355;
      const v = (1 - (py + 0.5) / renderSize * 2) * 0.355;
      const inv = 1 / Math.hypot(u, v, 1);
      const dx = u * inv, dy = v * inv, dz = -inv;
      let t = 2.05, hit = false, x = 0, y = 0, z = 0;
      for (let iteration = 0; iteration < 64 && t < 4.55; iteration++) {
        x = dx * t; y = dy * t; z = 3.3 + dz * t;
        const d = distance(x, y, z);
        if (d < 0.0014) { hit = true; break; }
        t += Math.max(d * 0.86, 0.001);
      }
      if (!hit) continue;
      const epsilon = 0.002;
      let nx = distance(x + epsilon, y, z) - distance(x - epsilon, y, z);
      let ny = distance(x, y + epsilon, z) - distance(x, y - epsilon, z);
      let nz = distance(x, y, z + epsilon) - distance(x, y, z - epsilon);
      const norm = 1 / Math.max(Math.hypot(nx, ny, nz), 0.00001);
      nx *= norm; ny *= norm; nz *= norm;
      const diffuse = Math.max(0, nx * light[0] + ny * light[1] + nz * light[2]);
      const facing = Math.max(0, -(nx * dx + ny * dy + nz * dz));
      const rim = Math.pow(1 - facing, 3) * 0.14;
      const fill = Math.max(0, nx * 0.65 - ny * 0.2 + nz * 0.3) * 0.13;
      const reflection = Math.pow(Math.max(0, nx * -0.25 + ny * 0.32 + nz * 0.915), 26) * 0.22;
      const luminance = clamp(0.065 + diffuse * 0.78 + fill + rim + reflection);
      const gray = Math.round(Math.pow(luminance, 0.85) * 255);
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = gray;
    }
  }
  renderCtx.putImageData(pixels, 0, 0);
  ctx.drawImage(render, 0, 0, outputSize, outputSize);
  return canvas;
}
