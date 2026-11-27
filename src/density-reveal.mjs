import { getBitmapTile, selectedMosaicTiles } from './mosaic-tiles.mjs';

const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));
const nextPower = value => 2 ** Math.ceil(Math.log2(Math.max(1, value)));

/** A split replaces one parent by four children, adding exactly three leaves. */
export function densityPlan(width, height, spacing = 7) {
  const finalSide = Math.max(4, nextPower(Math.max(width, height)));
  const rootSide = Math.min(finalSide / 2, nextPower(960 / Math.max(1, spacing)));
  const rootCount = rootSide * rootSide;
  const finalCount = finalSide * finalSide;
  return { width, height, rootSide, rootCount, finalSide, finalCount, depth: Math.round(Math.log2(finalSide / rootSide)), totalSplits: (finalCount - rootCount) / 3 };
}

export function densityState(plan, progress) {
  const p = clamp(progress);
  // Equal time intervals add equal octaves of detail. Linear leaf counts
  // otherwise spend nearly every visible size change in the first frames.
  const targetCount = plan.rootCount * 4 ** (plan.depth * p);
  const completedSplits = Math.min(plan.totalSplits, Math.floor((targetCount - plan.rootCount) / 3 + 1e-8));
  const count = plan.rootCount + completedSplits * 3;
  const level = Math.min(plan.depth, Math.floor(Math.log(count / plan.rootCount) / Math.log(4) + 1e-9));
  const side = plan.rootSide * 2 ** level;
  const coarseCount = side * side;
  return { progress: p, count, completedSplits, level, side, coarseCount, splits: (count - coarseCount) / 3, bits: Math.round(Math.log2(coarseCount)) };
}

/** Reversing the bit order is bijective and distributes each prefix spatially. */
export function splitRank(index, bits) {
  const sideBits = bits / 2;
  const side = 2 ** sideBits;
  const x = index % side, y = Math.floor(index / side);
  let result = 0;
  for (let bit = 0; bit < sideBits; bit++) {
    result = result * 2 + ((x >>> bit) & 1);
    result = result * 2 + ((y >>> bit) & 1);
  }
  return result;
}

export function densityLeaf(plan, progress, x, y) {
  const state = densityState(plan, progress);
  let side = state.side;
  const cx = Math.min(side - 1, Math.max(0, Math.floor(x / plan.width * side)));
  const cy = Math.min(side - 1, Math.max(0, Math.floor(y / plan.height * side)));
  const subdivided = splitRank(cx + cy * side, state.bits) < state.splits;
  if (subdivided) side *= 2;
  const col = Math.min(side - 1, Math.max(0, Math.floor(x / plan.width * side)));
  const row = Math.min(side - 1, Math.max(0, Math.floor(y / plan.height * side)));
  return { col, row, side, x: col * plan.width / side, y: row * plan.height / side, width: plan.width / side, height: plan.height / side, base: state.level === 0 && !subdivided };
}

export function sourceBounds(source, width, height) {
  const sw = source?.naturalWidth || source?.videoWidth || source?.width || 0;
  const sh = source?.naturalHeight || source?.videoHeight || source?.height || 0;
  if (!(sw > 0 && sh > 0)) return null;
  const fit = Math.min(width * .84 / sw, height * .84 / sh);
  return { x: (width - sw * fit) / 2, y: (height - sh * fit) / 2, width: sw * fit, height: sh * fit };
}

export function normalizedRotation(value) {
  const number = Number(value);
  const degrees = ((Number.isFinite(number) ? number : 0) % 360 + 360) % 360;
  return degrees < 1e-8 || 360 - degrees < 1e-8 ? 0 : degrees;
}

/** Same front-relative camera as raster-pattern projection, with smooth tonal
 * relief instead of the particle distribution's per-mark depth jitter. */
export function projectReliefPoint(x, y, tone, { rotationY = 0, depth = .55 } = {}) {
  const angle = normalizedRotation(rotationY);
  const z = (clamp(tone) - .5) * 180 * clamp(depth);
  if (!angle) return { x, y, z, perspective: 1 };
  const radians = angle * Math.PI / 180, sine = Math.sin(radians), cosine = Math.cos(radians);
  const dx = x - 480, dy = y - 480;
  const turnedX = dx * cosine + z * sine;
  const turnedZ = -dx * sine + z * cosine;
  const perspective = (1400 - z) / Math.max(200, 1400 - turnedZ);
  return { x: 480 + turnedX * perspective, y: 480 + dy * perspective, z: turnedZ, perspective };
}

function canvas(width, height = width) {
  const image = document.createElement('canvas');
  image.width = width; image.height = height;
  return image;
}

/** Height is independent of display color/background. Transparent margins stay
 * on the neutral plane, while the source's alpha and luminance raise its face. */
export function reliefTone(red, green, blue, alpha) {
  const luminance = (.2126 * red + .7152 * green + .0722 * blue) / 255;
  return .5 + clamp(alpha / 255) * (.15 + .35 * clamp(luminance));
}

function smoothReliefMap(source, width, height) {
  const sampled = canvas(width, height);
  const ctx = sampled.getContext('2d', { willReadFrequently: true });
  const bounds = sourceBounds(source, width, height);
  if (bounds) ctx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height);
  const pixels = ctx.getImageData(0, 0, width, height);
  for (let at = 0; at < pixels.data.length; at += 4) {
    const gray = Math.round(reliefTone(pixels.data[at], pixels.data[at + 1], pixels.data[at + 2], pixels.data[at + 3]) * 255);
    pixels.data[at] = pixels.data[at + 1] = pixels.data[at + 2] = gray;
    pixels.data[at + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  const relief = canvas(width, height);
  const target = relief.getContext('2d');
  target.fillStyle = '#808080'; target.fillRect(0, 0, width, height);
  target.filter = `blur(${24 * Math.max(width, height) / 960}px)`;
  target.drawImage(sampled, 0, 0);
  target.filter = 'none';
  return relief;
}

function repertoire(settings) {
  if (settings.pattern !== 'symbols') return [{ shape: settings.pattern === 'hatch' ? 'dash' : settings.shape || 'circle' }];
  if (settings.symbolSet === 'ascii') return Array.from(settings.characters || '.:-=+*#%@').filter(char => /\S/u.test(char)).map(glyph => ({ glyph }));
  if (settings.symbolSet === 'bitmap') return Array.from({ length: 64 }, (_, index) => ({ tile: getBitmapTile(index + 1) }));
  if (settings.symbolSet === 'tiles') return selectedMosaicTiles(settings.tileIds).map(tile => ({ tile }));
  return ['circle', 'dash', 'cross', 'diamond', 'square'].map(shape => ({ shape }));
}

function paintSymbol(ctx, item, size) {
  const pad = size * .12, inner = size - pad * 2, mid = size / 2;
  ctx.fillStyle = '#ffffff';
  if (item.tile) { for (const [x, y, width, height] of item.tile.rects) ctx.fillRect(pad + x * inner, pad + y * inner, width * inner, height * inner); return; }
  if (item.glyph) { ctx.font = `400 ${inner}px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(item.glyph, mid, mid + inner * .34); return; }
  ctx.beginPath();
  if (item.shape === 'circle') ctx.arc(mid, mid, inner / 2, 0, Math.PI * 2);
  else if (item.shape === 'diamond') { ctx.moveTo(mid, pad); ctx.lineTo(size - pad, mid); ctx.lineTo(mid, size - pad); ctx.lineTo(pad, mid); ctx.closePath(); }
  else if (item.shape === 'cross') { ctx.rect(pad, mid - inner * .15, inner, inner * .3); ctx.rect(mid - inner * .15, pad, inner * .3, inner); }
  else if (item.shape === 'dash') ctx.rect(pad, mid - inner * .12, inner, inner * .24);
  else ctx.rect(pad, pad, inner, inner);
  ctx.fill();
}

/** Unsigned outside distance lets the geometry expand into a fully packed cell. */
function distanceAtlas(settings) {
  const items = repertoire(settings);
  const tileSize = 64, columns = 8, rows = Math.ceil(items.length / columns);
  const atlas = canvas(columns * tileSize, rows * tileSize);
  const ctx = atlas.getContext('2d', { willReadFrequently: true });
  const tile = canvas(tileSize), tctx = tile.getContext('2d', { willReadFrequently: true });
  const output = ctx.createImageData(atlas.width, atlas.height);
  for (let n = 0; n < items.length; n++) {
    tctx.clearRect(0, 0, tileSize, tileSize);
    paintSymbol(tctx, items[n], tileSize);
    const alpha = tctx.getImageData(0, 0, tileSize, tileSize).data;
    const distances = new Float32Array(tileSize * tileSize);
    for (let i = 0; i < distances.length; i++) distances[i] = alpha[i * 4 + 3] > 96 ? 0 : tileSize * 2;
    for (let y = 0; y < tileSize; y++) for (let x = 0; x < tileSize; x++) {
      const i = x + y * tileSize;
      if (x) distances[i] = Math.min(distances[i], distances[i - 1] + 1);
      if (y) distances[i] = Math.min(distances[i], distances[i - tileSize] + 1);
      if (x && y) distances[i] = Math.min(distances[i], distances[i - tileSize - 1] + Math.SQRT2);
      if (x < tileSize - 1 && y) distances[i] = Math.min(distances[i], distances[i - tileSize + 1] + Math.SQRT2);
    }
    for (let y = tileSize - 1; y >= 0; y--) for (let x = tileSize - 1; x >= 0; x--) {
      const i = x + y * tileSize;
      if (x < tileSize - 1) distances[i] = Math.min(distances[i], distances[i + 1] + 1);
      if (y < tileSize - 1) distances[i] = Math.min(distances[i], distances[i + tileSize] + 1);
      if (x < tileSize - 1 && y < tileSize - 1) distances[i] = Math.min(distances[i], distances[i + tileSize + 1] + Math.SQRT2);
      if (x && y < tileSize - 1) distances[i] = Math.min(distances[i], distances[i + tileSize - 1] + Math.SQRT2);
      const target = ((Math.floor(n / columns) * tileSize + y) * atlas.width + n % columns * tileSize + x) * 4;
      output.data[target] = Math.min(255, Math.round(distances[i] / tileSize * 255));
      output.data[target + 3] = 255;
    }
  }
  ctx.putImageData(output, 0, 0);
  return { canvas: atlas, count: items.length, columns, rows, items };
}

const vertexShader = `#version 300 es
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }`;
const fragmentShader = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D baseImage;
uniform sampler2D sourceImage;
uniform sampler2D symbolAtlas;
uniform vec2 resolution;
uniform vec4 background;
uniform float gridSide;
uniform float rootSide;
uniform float splitPhase;
uniform float progress;
uniform vec3 atlasSize;
out vec4 color;
uint reverseBits(uint x) {
  x = ((x >> 1u) & 0x55555555u) | ((x & 0x55555555u) << 1u);
  x = ((x >> 2u) & 0x33333333u) | ((x & 0x33333333u) << 2u);
  x = ((x >> 4u) & 0x0f0f0f0fu) | ((x & 0x0f0f0f0fu) << 4u);
  x = ((x >> 8u) & 0x00ff00ffu) | ((x & 0x00ff00ffu) << 8u);
  return (x >> 16u) | (x << 16u);
}
uint spreadBits(uint v) {
  v = (v | (v << 8u)) & 0x00ff00ffu;
  v = (v | (v << 4u)) & 0x0f0f0f0fu;
  v = (v | (v << 2u)) & 0x33333333u;
  return (v | (v << 1u)) & 0x55555555u;
}
vec4 moduleAt(vec2 uv, float side, float growth, out float covered) {
  covered = 0.0;
  vec2 at = floor(uv * side);
  // A child grows inside its own cell. No alpha ramp or image crossfade.
  vec2 local = (fract(uv * side) - .5) / growth + .5;
  if (any(lessThan(local, vec2(0))) || any(greaterThan(local, vec2(1)))) return vec4(0);
  vec2 center = (at + .5) / side;
  // Sampling moves inside the same tiny cell at the end. This resolves native
  // detail as geometry reaches pixel scale, without blending two images.
  float resolve = smoothstep(.82, 1.0, progress);
  vec4 sampleColor = texture(sourceImage, mix(center, uv, resolve));
  float tone = dot(sampleColor.rgb, vec3(.2126, .7152, .0722));
  float glyph = min(atlasSize.x - 1.0, floor(tone * atlasSize.x));
  vec2 atlasUV = (vec2(mod(glyph, atlasSize.y), floor(glyph / atlasSize.y)) + clamp(local, .008, .992)) / atlasSize.yz;
  float outsideDistance = texture(symbolAtlas, atlasUV).r;
  // This threshold moves the contour outwards. Interior modules stay fully
  // opaque. Only a one-pixel geometric edge is antialiased.
  float expansion = 1.01 * progress * progress * progress * progress;
  float edge = max(.001, side / min(resolution.x, resolution.y) * .28 / growth);
  covered = 1.0 - smoothstep(expansion, expansion + edge, outsideDistance);
  return vec4(sampleColor.rgb * sampleColor.a, sampleColor.a) * covered;
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x / resolution.x, 1.0 - gl_FragCoord.y / resolution.y);
  vec4 base = texture(baseImage, uv);
  vec3 premult = base.rgb * base.a;
  float alpha = base.a;
  float side = rootSide;
  // Retaining every ancestor avoids a replacement pop at the octave joins.
  // The last child finishes exactly when the next octave begins at size0.
  for (int level = 0; level < 12; level++) {
    if (side > gridSide) break;
    float phase = side == gridSide ? splitPhase : 1.0;
    if (phase <= 0.0) break;
    uvec2 cell = uvec2(floor(uv * side));
    uint index = spreadBits(cell.x) | (spreadBits(cell.y) << 1u);
    uint bits = uint(round(log2(side * side)));
    uint rank = reverseBits(index) >> (32u - bits);
    float order = float(rank) / (side * side);
    float growth = smoothstep(0.0, 1.0, clamp((phase - order * .82) / .18, 0.0, 1.0));
    if (growth > .00001) {
      // Geometry replaces a region, including transparent source pixels.
      float coverage;
      vec4 module = moduleAt(uv, side * 2.0, growth, coverage);
      premult = module.rgb + premult * (1.0 - coverage);
      alpha = module.a + alpha * (1.0 - coverage);
    }
    side *= 2.0;
  }
  color = vec4(alpha > .00001 ? premult / alpha : vec3(0), alpha);
}`;

const reliefVertexShader = `#version 300 es
precision highp float;
in vec2 surfaceUV;
uniform sampler2D reliefImage;
uniform float angle;
uniform float depth;
out vec2 imageUV;
void main() {
  imageUV = surfaceUV;
  vec4 sampleColor = texture(reliefImage, surfaceUV);
  float tone = sampleColor.r;
  float z = (tone - .5) * 180.0 * depth;
  vec2 centered = (surfaceUV - .5) * 960.0;
  float turnedX = centered.x * cos(angle) + z * sin(angle);
  float turnedZ = -centered.x * sin(angle) + z * cos(angle);
  float relativeW = max(200.0, 1400.0 - turnedZ) / (1400.0 - z);
  gl_Position = vec4(turnedX / 480.0, -centered.y / 480.0, -turnedZ / 1500.0 * relativeW, relativeW);
}`;
const reliefFragmentShader = `#version 300 es
precision highp float;
uniform sampler2D surfaceImage;
uniform bool flipSurface;
in vec2 imageUV;
out vec4 color;
void main() {
  color = texture(surfaceImage, vec2(imageUV.x, flipSurface ? 1.0 - imageUV.y : imageUV.y));
  if (color.a <= .00001) discard;
}`;

function surfaceGrid(divisions = 128) {
  const values = new Float32Array(divisions * divisions * 12);
  let at = 0;
  for (let y = 0; y < divisions; y++) for (let x = 0; x < divisions; x++) {
    for (const [dx, dy] of [[0,0],[1,0],[0,1],[0,1],[1,0],[1,1]]) {
      values[at++] = (x + dx) / divisions;
      values[at++] = (y + dy) / divisions;
    }
  }
  return values;
}

let device;
function webGLDevice() {
  if (device?.gl && !device.gl.isContextLost()) return device;
  const image = canvas(1);
  const gl = image.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true, depth: true, stencil: false });
  if (!gl?.createShader) return null;
  const compile = (kind, source) => { const shader = gl.createShader(kind); gl.shaderSource(shader, source); gl.compileShader(shader); if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)); return shader; };
  const link = (vertexSource, fragmentSource) => {
    const result = gl.createProgram();
    const vertex = compile(gl.VERTEX_SHADER, vertexSource), fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(result, vertex); gl.attachShader(result, fragment); gl.linkProgram(result);
    gl.deleteShader(vertex); gl.deleteShader(fragment);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result));
    return result;
  };
  const program = link(vertexShader, fragmentShader);
  const reliefProgram = link(reliefVertexShader, reliefFragmentShader);
  gl.useProgram(program);
  const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
  const location = gl.getAttribLocation(program, 'position'); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  const uniforms = Object.fromEntries(['baseImage','sourceImage','symbolAtlas','resolution','background','gridSide','rootSide','splitPhase','progress','atlasSize'].map(name => [name, gl.getUniformLocation(program, name)]));
  const textures = Array.from({ length: 3 }, (_, unit) => { const texture = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return texture; });
  gl.uniform1i(uniforms.baseImage, 0); gl.uniform1i(uniforms.sourceImage, 1); gl.uniform1i(uniforms.symbolAtlas, 2);
  const reliefUniforms = Object.fromEntries(['reliefImage','surfaceImage','angle','depth','flipSurface'].map(name => [name, gl.getUniformLocation(reliefProgram, name)]));
  const grid = surfaceGrid();
  const reliefBuffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, reliefBuffer); gl.bufferData(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW);
  const reliefLocation = gl.getAttribLocation(reliefProgram, 'surfaceUV');
  const targetTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, targetTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const heightTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, heightTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const framebuffer = gl.createFramebuffer();
  device = { image, gl, program, uniforms, textures, buffer, location, reliefProgram, reliefUniforms, reliefBuffer, reliefLocation, reliefCount: grid.length / 2, targetTexture, heightTexture, framebuffer, targetWidth: 0, targetHeight: 0, owner: null };
  return device;
}

const rgb = value => /^#[0-9a-f]{6}$/i.test(value || '') ? [1,3,5].map(index => parseInt(value.slice(index, index + 2), 16) / 255) : [0,0,0];

/** One fullscreen GPU draw evaluates a real parent→four-child partition. */
export function createDensityRefinement({ source, base, settings, transparent = false }) {
  const width = base.width, height = base.height;
  const plan = densityPlan(width, height, settings.spacing);
  const background = [...rgb(settings.background), transparent ? 0 : 1];
  const owner = {};
  let original, atlas, relief, gpu;
  const prepare = () => {
    if (!original) {
      original = canvas(width, height);
      const ctx = original.getContext('2d');
      if (!transparent) { ctx.fillStyle = settings.background; ctx.fillRect(0, 0, width, height); }
      const bounds = sourceBounds(source, width, height);
      if (bounds) ctx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height);
      atlas = distanceAtlas(settings);
      relief = smoothReliefMap(source, width, height);
    }
    gpu = webGLDevice();
    if (!gpu) return false;
    if (gpu.owner !== owner) {
      gpu.image.width = width; gpu.image.height = height;
      const { gl, textures } = gpu;
      for (const [unit, image] of [base, original, atlas.canvas].entries()) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, textures[unit]); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); }
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, gpu.heightTexture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, relief);
      gpu.owner = owner;
    }
    return true;
  };
  return {
    plan,
    warm() { this.render(0, { rotationY: .001 }); return this.render(0); },
    render(progress, { rotationY = 0, depth = .55 } = {}) {
      const state = densityState(plan, progress);
      if (!prepare()) throw new Error('A revelação por densidade precisa de aceleração gráfica neste navegador.');
      const { gl, uniforms, image } = gpu;
      const yaw = normalizedRotation(rotationY);
      gl.viewport(0, 0, width, height); gl.useProgram(gpu.program); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffer); gl.enableVertexAttribArray(gpu.location); gl.vertexAttribPointer(gpu.location, 2, gl.FLOAT, false, 0, 0);
      if (yaw && state.progress < 1) {
        if (gpu.targetWidth !== width || gpu.targetHeight !== height) {
          gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, gpu.targetTexture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gpu.targetWidth = width; gpu.targetHeight = height;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gpu.targetTexture, 0);
      } else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.uniform2f(uniforms.resolution, width, height);
      gl.uniform4f(uniforms.background, ...background);
      gl.uniform1f(uniforms.gridSide, state.side); gl.uniform1f(uniforms.rootSide, plan.rootSide);
      gl.uniform1f(uniforms.splitPhase, state.splits / state.coarseCount);
      gl.uniform1f(uniforms.progress, state.progress); gl.uniform3f(uniforms.atlasSize, atlas.count, atlas.columns, atlas.rows);
      if (!yaw || state.progress < 1) gl.drawArrays(gl.TRIANGLES, 0, 6);
      if (yaw) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clearColor(...background); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(gpu.reliefProgram); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
        gl.bindBuffer(gl.ARRAY_BUFFER, gpu.reliefBuffer); gl.enableVertexAttribArray(gpu.reliefLocation); gl.vertexAttribPointer(gpu.reliefLocation, 2, gl.FLOAT, false, 0, 0);
        const u = gpu.reliefUniforms;
        gl.uniform1i(u.reliefImage, 4); gl.uniform1i(u.surfaceImage, state.progress === 1 ? 1 : 3);
        gl.uniform1i(u.flipSurface, state.progress === 1 ? 0 : 1);
        gl.uniform1f(u.angle, yaw * Math.PI / 180); gl.uniform1f(u.depth, clamp(depth));
        gl.drawArrays(gl.TRIANGLES, 0, gpu.reliefCount);
        gl.disable(gl.DEPTH_TEST);
      }
      return image;
    },
  };
}
