import { BAYER_8, getBitmapTile, normalizeTileIds, selectedMosaicTiles } from './mosaic-tiles.mjs';

const ARTBOARD = 960;
const MODEL_SCALE = 268.8;
const LATTICE_ORIGIN = [ARTBOARD / 2, ARTBOARD / 2, 0];
const MAX_ANCHORS = 200000;
const PATTERNS = new Set(['stipple', 'halftone', 'bayer', 'diffusion', 'grid', 'hatch', 'cloud', 'symbols']);
const MODEL_FILES = Object.freeze({
  relief: { file: 'paradigma-relief.glb', name: 'Paradigma 3D · Relevo' },
  bust: { file: 'paradigma-bust.glb', name: 'Paradigma 3D · Busto' },
});
const sourceCache = new Map();
const fieldCaches = new WeakMap();
const anchorCaches = new WeakMap();
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const finite = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;
const mod = (v, divisor) => (v % divisor + divisor) % divisor;

function hash(a, b, seed = 1) {
  let n = Math.imul((a | 0) ^ (seed | 0), 374761393) + Math.imul((b | 0) + 17, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function settingsFor(input = {}) {
  const characters = Array.from(String(input.characters ?? '.:-=+*#%@'))
    .filter(c => !/[\u0000-\u001f\u007f]/u.test(c)).slice(0, 32).join('');
  return {
    ...input,
    pattern: PATTERNS.has(input.pattern) ? input.pattern : 'stipple',
    shape: ['circle', 'square', 'diamond', 'dash', 'cross'].includes(input.shape) ? input.shape : 'circle',
    spacing: clamp(finite(input.spacing, 7), 1, 24),
    size: clamp(finite(input.size, 1), 0.2, 2.4),
    adaptiveSize: clamp(finite(input.adaptiveSize, 0)),
    contrast: clamp(finite(input.contrast, 1.15), 0.1, 3),
    exposure: clamp(finite(input.exposure, 0), -3, 3),
    gamma: clamp(finite(input.gamma, 1), 0.1, 4),
    invert: Boolean(input.invert),
    seed: finite(input.seed, 7) | 0,
    foreground: input.foreground || '#f5f5f5',
    background: input.background || '#080808',
    symbolSet: ['ascii', 'bitmap', 'tiles'].includes(input.symbolSet) ? input.symbolSet : 'geometric',
    characters: /\S/u.test(characters) ? characters : '.:-=+*#%@',
    tileIds: normalizeTileIds(input.tileIds),
    tileCoverage: clamp(finite(input.tileCoverage, 0.7), 0.2, 1),
  };
}

/** Construct a source from non-indexed WORLD-space triangles, without a DOM. */
export function meshSourceFromTriangles(input, { id = 'mesh', name = 'Malha 3D' } = {}) {
  const positions = input.positions || input;
  const normals = input.normals;
  const tones = input.tones || input.materialTones;
  if (!positions?.length || positions.length % 9 !== 0) throw new Error('A malha precisa conter triângulos completos.');
  const minimum = [Infinity, Infinity, Infinity], maximum = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const value = positions[i];
    if (!Number.isFinite(value)) throw new Error('A malha contém coordenadas inválidas.');
    minimum[i % 3] = Math.min(minimum[i % 3], value);
    maximum[i % 3] = Math.max(maximum[i % 3], value);
  }
  const worldHeight = maximum[1] - minimum[1];
  if (!(worldHeight > 1e-10)) throw new Error('A malha não possui altura utilizável.');
  const center = minimum.map((value, i) => (value + maximum[i]) / 2);
  const normalization = 3 / worldHeight;
  const p = new Float32Array(positions.length);
  const n = new Float32Array(positions.length);
  const t = new Float32Array(positions.length / 3);
  const triangleCount = positions.length / 9;
  const axes = new Uint8Array(triangleCount);
  const projectedAreas = new Float32Array(triangleCount);
  const curvature = new Float32Array(triangleCount);
  let totalProjectedArea = 0, totalArea = 0;
  for (let i = 0; i < positions.length; i += 3) {
    p[i] = 480 + (positions[i] - center[0]) * normalization * MODEL_SCALE;
    p[i + 1] = 480 - (positions[i + 1] - center[1]) * normalization * MODEL_SCALE;
    p[i + 2] = (positions[i + 2] - center[2]) * normalization * MODEL_SCALE;
    t[i / 3] = clamp(finite(tones?.[i / 3], 1));
  }
  for (let face = 0; face < triangleCount; face++) {
    const i = face * 9;
    const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
    const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
    const cross = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const length = Math.hypot(...cross);
    if (length < 1e-12) continue;
    const axis = Math.abs(cross[0]) > Math.abs(cross[1]) ? (Math.abs(cross[0]) > Math.abs(cross[2]) ? 0 : 2) : (Math.abs(cross[1]) > Math.abs(cross[2]) ? 1 : 2);
    axes[face] = axis;
    projectedAreas[face] = Math.abs(cross[axis]) / 2;
    totalProjectedArea += projectedAreas[face];
    totalArea += length / 2;
    for (let corner = 0; corner < 3; corner++) {
      const j = i + corner * 3;
      // Flipping Canvas Y reverses winding: negate the canonical cross when
      // an imported triangle has no supplied outward world-space normal.
      let nx = finite(normals?.[j], -cross[0] / length);
      let ny = normals ? -finite(normals[j + 1], 0) : -cross[1] / length;
      let nz = finite(normals?.[j + 2], -cross[2] / length);
      const normalLength = Math.hypot(nx, ny, nz) || 1;
      n[j] = nx / normalLength; n[j + 1] = ny / normalLength; n[j + 2] = nz / normalLength;
    }
    // The norm of the normal-field gradient is geometric curvature, independent
    // of a point's proximity to triangulation edges. A planar face stays zero.
    const g11 = ax * ax + ay * ay + az * az, g22 = bx * bx + by * by + bz * bz;
    const g12 = ax * bx + ay * by + az * bz, determinant = g11 * g22 - g12 * g12;
    if (determinant > 1e-15) {
      const du = [n[i + 3] - n[i], n[i + 4] - n[i + 1], n[i + 5] - n[i + 2]];
      const dv = [n[i + 6] - n[i], n[i + 7] - n[i + 1], n[i + 8] - n[i + 2]];
      const du2 = du[0] ** 2 + du[1] ** 2 + du[2] ** 2, dv2 = dv[0] ** 2 + dv[1] ** 2 + dv[2] ** 2;
      const duv = du[0] * dv[0] + du[1] * dv[1] + du[2] * dv[2];
      curvature[face] = Math.sqrt(Math.max(0, (g22 * du2 - 2 * g12 * duv + g11 * dv2) / determinant));
    }
  }
  if (!(totalArea > 0)) throw new Error('A malha não contém superfícies válidas.');
  const bounds = {
    x: 480 + (minimum[0] - center[0]) * normalization * MODEL_SCALE,
    y: 480 - (maximum[1] - center[1]) * normalization * MODEL_SCALE,
    width: (maximum[0] - minimum[0]) * normalization * MODEL_SCALE,
    height: 3 * MODEL_SCALE,
    zMin: (minimum[2] - center[2]) * normalization * MODEL_SCALE,
    zMax: (maximum[2] - center[2]) * normalization * MODEL_SCALE,
  };
  return { id, name, is3D: true, width: ARTBOARD, height: ARTBOARD, bounds,
    triangles: { positions: p, normals: n, tones: t, axes, projectedAreas, curvature, count: triangleCount },
    totalArea, totalProjectedArea, sourceTriangleCount: triangleCount };
}

function transformedPoint(x, y, z, e) {
  const w = e[3] * x + e[7] * y + e[11] * z + e[15];
  const inverseW = w && w !== 1 ? 1 / w : 1;
  return [(e[0] * x + e[4] * y + e[8] * z + e[12]) * inverseW,
    (e[1] * x + e[5] * y + e[9] * z + e[13]) * inverseW,
    (e[2] * x + e[6] * y + e[10] * z + e[14]) * inverseW];
}

function normalTransform(e) {
  const a = e[0], b = e[4], c = e[8], d = e[1], f = e[9], g = e[2], h = e[6], i = e[10], middle = e[5];
  const cofactor = [middle * i - f * h, f * g - d * i, d * h - middle * g,
    c * h - b * i, a * i - c * g, b * g - a * h,
    b * f - c * middle, c * d - a * f, a * middle - b * d];
  const determinant = a * cofactor[0] + b * cofactor[1] + c * cofactor[2];
  if (Math.abs(determinant) < 1e-15) throw new Error('A malha possui uma transformação singular.');
  return (x, y, z) => [
    (cofactor[0] * x + cofactor[1] * y + cofactor[2] * z) / determinant,
    (cofactor[3] * x + cofactor[4] * y + cofactor[5] * z) / determinant,
    (cofactor[6] * x + cofactor[7] * y + cofactor[8] * z) / determinant,
  ];
}

/** Flatten transformed GLTF scene geometry, including back faces and side walls. */
export function parseMeshSource(scene, options = {}) {
  scene.updateMatrixWorld?.(true);
  const positions = [], normals = [], tones = [];
  scene.traverse(object => {
    if (!object.isMesh || object.visible === false) return;
    const geometry = object.geometry, attribute = geometry?.attributes?.position;
    if (!attribute) return;
    const normal = geometry.attributes.normal, color = geometry.attributes.color;
    const indices = geometry.index;
    const e = object.matrixWorld?.elements || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const transformNormal = normalTransform(e);
    const count = indices ? indices.count : attribute.count;
    const start = Math.max(0, geometry.drawRange?.start || 0);
    const end = Math.min(count, start + (geometry.drawRange?.count ?? Infinity));
    for (let offset = start; offset + 2 < end; offset += 3) {
      const group = geometry.groups?.find(item => offset >= item.start && offset < item.start + item.count);
      const material = Array.isArray(object.material) ? object.material[group?.materialIndex || 0] : object.material;
      if (material?.visible === false || material?.opacity === 0) continue;
      const base = material?.color;
      const materialTone = base ? 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b : 1;
      const trianglePositions = [], triangleNormals = [];
      for (let corner = 0; corner < 3; corner++) {
        const vertex = indices ? indices.getX(offset + corner) : offset + corner;
        trianglePositions.push(transformedPoint(attribute.getX(vertex), attribute.getY(vertex), attribute.getZ(vertex), e));
        if (normal) triangleNormals.push(transformNormal(normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex)));
        const vertexTone = color ? 0.2126 * color.getX(vertex) + 0.7152 * color.getY(vertex) + 0.0722 * color.getZ(vertex) : 1;
        tones.push(clamp(materialTone * vertexTone));
      }
      if (!normal) {
        const a = trianglePositions[0], b = trianglePositions[1], c = trianglePositions[2];
        const u = b.map((value, index) => value - a[index]), v = c.map((value, index) => value - a[index]);
        const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
        triangleNormals.push([nx, ny, nz], [nx, ny, nz], [nx, ny, nz]);
      }
      for (let corner = 0; corner < 3; corner++) { positions.push(...trianglePositions[corner]); normals.push(...triangleNormals[corner]); }
    }
  });
  return meshSourceFromTriangles({ positions, normals, tones }, options);
}

export async function loadMeshSource(id) {
  if (!Object.hasOwn(MODEL_FILES, id)) throw new Error('Escolha um dos modelos 3D disponíveis.');
  if (sourceCache.has(id)) return sourceCache.get(id);
  const pending = (async () => {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(new URL(`./assets/models/${MODEL_FILES[id].file}`, import.meta.url).href);
    try { return parseMeshSource(gltf.scene, { id, name: MODEL_FILES[id].name }); }
    finally {
      const geometry = new Set(), materials = new Set();
      gltf.scene.traverse(object => {
        if (object.geometry) geometry.add(object.geometry);
        for (const item of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) materials.add(item);
      });
      for (const item of geometry) item.dispose();
      for (const item of materials) { for (const value of Object.values(item)) if (value?.isTexture) value.dispose(); item.dispose(); }
    }
  })();
  sourceCache.set(id, pending);
  try { return await pending; } catch (error) { sourceCache.delete(id); throw error; }
}

/** Surface grid with barycentric reconstruction: every anchor lies on a face. */
function surfaceAnchors(source, requestedStep, jitter, seed) {
  const step = Math.max(requestedStep, Math.sqrt(source.totalProjectedArea / (MAX_ANCHORS * 0.94)));
  const key = `${step}|${jitter}|${seed}`;
  const cached = anchorCaches.get(source);
  if (cached?.key === key) return cached;
  const { positions: p, normals: n, tones, axes, projectedAreas, count } = source.triangles;
  const samples = [], seen = new Set();
  let candidates = 0;
  for (let face = 0; face < count; face++) {
    if (projectedAreas[face] < 1e-10) continue;
    const axis = axes[face], ua = (axis + 1) % 3, va = (axis + 2) % 3, offset = face * 9;
    const originU = LATTICE_ORIGIN[ua], originV = LATTICE_ORIGIN[va];
    const group = axis * 2 + (n[offset + axis] + n[offset + 3 + axis] + n[offset + 6 + axis] < 0 ? 1 : 0);
    const u0 = p[offset + ua], v0 = p[offset + va];
    const u1 = p[offset + 3 + ua], v1 = p[offset + 3 + va];
    const u2 = p[offset + 6 + ua], v2 = p[offset + 6 + va];
    const det = (u1 - u0) * (v2 - v0) - (v1 - v0) * (u2 - u0);
    if (Math.abs(det) < 1e-12) continue;
    // Density scales signed surface cells around the model's true pivot rather
    // than around the upper-left artboard origin or a half-cell offset.
    const firstU = Math.ceil((Math.min(u0, u1, u2) - originU) / step - jitter / 2);
    const lastU = Math.floor((Math.max(u0, u1, u2) - originU) / step + jitter / 2);
    const firstV = Math.ceil((Math.min(v0, v1, v2) - originV) / step - jitter / 2);
    const lastV = Math.floor((Math.max(v0, v1, v2) - originV) / step + jitter / 2);
    for (let row = firstV; row <= lastV; row++) for (let col = firstU; col <= lastU; col++) {
      const central = col === 0 && row === 0;
      const jitterU = central ? 0 : (hash(col, row, seed + group * 1013) - 0.5) * jitter;
      const jitterV = central ? 0 : (hash(col, row, seed + group * 1013 + 31) - 0.5) * jitter;
      const u = originU + (col + jitterU) * step;
      const v = originV + (row + jitterV) * step;
      const b = ((u - u0) * (v2 - v0) - (v - v0) * (u2 - u0)) / det;
      const c = ((u1 - u0) * (v - v0) - (v1 - v0) * (u - u0)) / det;
      const a = 1 - b - c;
      if (a < -1e-7 || b < -1e-7 || c < -1e-7) continue;
      const x = a * p[offset] + b * p[offset + 3] + c * p[offset + 6];
      const y = a * p[offset + 1] + b * p[offset + 4] + c * p[offset + 7];
      const z = a * p[offset + 2] + b * p[offset + 5] + c * p[offset + 8];
      const identity = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      let nx = a * n[offset] + b * n[offset + 3] + c * n[offset + 6];
      let ny = a * n[offset + 1] + b * n[offset + 4] + c * n[offset + 7];
      let nz = a * n[offset + 2] + b * n[offset + 5] + c * n[offset + 8];
      const length = Math.hypot(nx, ny, nz) || 1;
      nx /= length; ny /= length; nz /= length;
      const materialTone = a * tones[face * 3] + b * tones[face * 3 + 1] + c * tones[face * 3 + 2];
      // The same signed cell keeps its random identity as spacing changes.
      const pointSeed = hash(col, row, seed + group * 1013 + 79);
      const sample = { x, y, z, nx, ny, nz, materialTone, detail: clamp(source.triangles.curvature[face] * 32), seed: pointSeed, col, row, axis, face,
        group, id: `m:${face}:${col}:${row}` };
      candidates++;
      if (samples.length < MAX_ANCHORS) samples.push(sample);
      else {
        // Bounded reservoir retains all surface regions if grid/boundary
        // alignment produces slightly more anchors than the area estimate.
        const replacement = Math.floor(hash(candidates, face, seed + 4099) * candidates);
        if (replacement < MAX_ANCHORS) samples[replacement] = sample;
      }
    }
  }
  const result = { key, samples, step, candidates };
  anchorCaches.set(source, result); // Only one anchor grid per loaded model.
  return result;
}

/** Generate native pattern marks directly on the complete imported surface. */
export function buildMeshField(source, settings = {}) {
  if (!source?.is3D || !source.triangles?.count) throw new Error('Escolha uma malha 3D válida.');
  const s = settingsFor(settings);
  const cacheKey = JSON.stringify([s.pattern, s.shape, s.spacing, s.size, s.adaptiveSize, s.contrast, s.exposure, s.gamma, s.invert, s.seed, s.symbolSet, s.characters, s.tileIds, s.tileCoverage]);
  let cache = fieldCaches.get(source);
  if (!cache) { cache = new Map(); fieldCaches.set(source, cache); }
  if (cache.has(cacheKey)) {
    const cached = cache.get(cacheKey);
    cache.delete(cacheKey); cache.set(cacheKey, cached);
    return { ...cached, settings: s };
  }
  const tiled = s.pattern === 'symbols' && (s.symbolSet === 'bitmap' || s.symbolSet === 'tiles');
  const jitter = s.pattern === 'stipple' ? 0.88 : s.pattern === 'cloud' ? 1.45 : 0;
  const anchors = surfaceAnchors(source, s.spacing * (tiled ? 4 : 1), jitter, s.seed);
  const step = anchors.step, glyphs = Array.from(s.characters), tiles = selectedMosaicTiles(s.tileIds);
  const tones = new Float32Array(anchors.samples.length);
  for (let i = 0; i < tones.length; i++) {
    const point = anchors.samples[i];
    // Bilateral base light gives both real sides a useful pattern distribution;
    // the renderer then lights/culls their rotated normals for the current view.
    let tone = point.materialTone * (0.28 + 0.72 * Math.abs(point.nx * -0.4 + point.ny * -0.55 + point.nz * 0.733));
    if (s.invert) tone = 1 - tone;
    tones[i] = Math.pow(clamp(((tone - 0.5) * s.contrast + 0.5) * 2 ** s.exposure), 1 / s.gamma);
  }
  const marks = [];
  const emit = (sample, tone, size, extra = {}) => {
    if (size < 0.14) return;
    size *= 1 - 0.75 * s.adaptiveSize * sample.detail;
    marks.push({ x: sample.x, y: sample.y, z: sample.z, nx: sample.nx, ny: sample.ny, nz: sample.nz,
      materialTone: sample.materialTone, tone, detail: sample.detail, size, shape: s.shape, angle: 0, alpha: 1,
      seed: sample.seed, depth: hash(sample.col, sample.row, s.seed + sample.axis * 271 + 211),
      id: sample.id, face: sample.face, ...extra });
  };

  if (s.pattern === 'diffusion') {
    // Sparse Floyd–Steinberg in each dominant-axis/orientation chart. No image
    // is rasterized: chart coordinates address actual barycentric mesh points.
    const order = Array.from({ length: anchors.samples.length }, (_, i) => i);
    order.sort((a, b) => { const p = anchors.samples[a], q = anchors.samples[b]; return p.group - q.group || p.row - q.row || p.col - q.col || p.z - q.z; });
    const keyFor = (p, col = p.col, row = p.row) => `${p.group}:${col}:${row}`;
    const cells = new Set(anchors.samples.map(p => keyFor(p)));
    const errors = new Map();
    for (const i of order) {
      const p = anchors.samples[i], key = keyFor(p), value = tones[i] + (errors.get(key) || 0);
      errors.delete(key);
      const quantized = value >= 0.5 ? 1 : 0;
      if (quantized) emit(p, tones[i], step * 0.88 * s.size);
      const error = value - quantized;
      for (const [dx, dy, weight] of [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]) {
        const next = keyFor(p, p.col + dx, p.row + dy);
        if (cells.has(next)) errors.set(next, (errors.get(next) || 0) + error * weight);
      }
    }
  } else for (let i = 0; i < anchors.samples.length; i++) {
    const point = anchors.samples[i], tone = tones[i], random = point.seed;
    if (tone < 0.012) continue;
    if (s.pattern === 'symbols') {
      if (tiled) {
        let tile, sizeScale = 1;
        if (s.symbolSet === 'bitmap') { tile = getBitmapTile(tone * s.tileCoverage * 64); if (!tile.coverage) continue; }
        else if (tiles.length === 1) { tile = tiles[0]; sizeScale = Math.sqrt(tone * s.tileCoverage); }
        else {
          const desired = tone * s.tileCoverage;
          let closest = Infinity;
          for (const tile of tiles) closest = Math.min(closest, Math.abs(tile.coverage - desired));
          const candidates = tiles.filter(tile => Math.abs(tile.coverage - desired) <= closest + 0.035);
          tile = candidates[Math.min(candidates.length - 1, Math.floor(random * candidates.length))];
          sizeScale = Math.sqrt(Math.min(1, desired / tile.coverage));
        }
        emit(point, tone, step * Math.min(1, s.size) * sizeScale, { shape: 'tile', tileId: tile.id, tileRects: tile.rects, tileDensity: tile.coverage });
      } else if (s.symbolSet === 'ascii') {
        const glyph = glyphs[Math.min(glyphs.length - 1, Math.floor(tone * glyphs.length))];
        if (/\S/u.test(glyph)) emit(point, tone, step * 1.3 * s.size, { shape: 'glyph', glyph });
      } else {
        const shape = ['circle', 'dash', 'cross', 'diamond', 'square'][Math.min(4, Math.floor(tone * 5))];
        const area = { circle: Math.PI / 4, dash: 0.22, cross: 0.51, diamond: 0.66125, square: 1 }[shape];
        emit(point, tone, step * Math.min(1.28, Math.sqrt(tone * 0.76 / area)) * s.size, { shape });
      }
    } else if (s.pattern === 'halftone') emit(point, tone, step * Math.sqrt(tone) * 1.04 * s.size);
    else if (s.pattern === 'bayer') { if (tone > (BAYER_8[mod(point.row, 8) * 8 + mod(point.col, 8)] + 0.5) / 64) emit(point, tone, step * 0.91 * s.size); }
    else if (s.pattern === 'grid') {
      const phase = mod((point.col & 1) + 2 * (point.row & 1) + mod((point.col >> 1) + (point.row >> 1), 2), 4);
      if (tone > (phase + 0.5) / 4) emit(point, tone, step * (0.52 + 0.33 * Math.sqrt(tone)) * s.size);
    } else if (s.pattern === 'hatch') {
      if (tone > random * 0.82) emit(point, tone, step * (0.35 + tone * 1.4) * s.size, { shape: 'dash', angle: Math.atan2(point.ny, point.nx) + Math.PI / 2, weight: 0.13 + tone * 0.12 });
      // A second cross-hatch stays at the exact same surface point.
      if (tone > 0.7 && (point.col + point.row) % 2 === 0) emit(point, tone, step * tone * 1.2 * s.size, { shape: 'dash', angle: Math.atan2(point.ny, point.nx) + Math.PI, weight: 0.12, id: `${point.id}:h` });
    } else if (s.pattern === 'cloud') {
      if (random < Math.pow(tone, 0.84)) { const depth = hash(point.col, point.row, s.seed + point.axis * 271 + 211); emit(point, tone, step * (0.26 + depth * 0.42) * s.size, { depth, alpha: 0.5 + depth * 0.5 }); }
    } else if (random < tone) emit(point, tone, step * (0.62 + hash(point.col, point.row, s.seed + 91) * 0.12) * s.size);
  }
  const field = { marks, width: ARTBOARD, height: ARTBOARD, bounds: source.bounds, pattern: s.pattern, settings: s, is3D: true,
    sourceId: source.id, sourceName: source.name, sourceTriangleCount: source.sourceTriangleCount,
    sampledSpacing: step, anchorCount: anchors.samples.length, densityLimited: step > s.spacing * (tiled ? 4 : 1) + 1e-8 };
  cache.set(cacheKey, field);
  if (cache.size > 2) cache.delete(cache.keys().next().value);
  return field;
}
