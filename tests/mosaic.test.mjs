import test from 'node:test';
import assert from 'node:assert/strict';
import { buildField, drawField, buildSVG, projectMark } from '../src/engine.mjs';
import { BAYER_8, MOSAIC_TILES, getMosaicTile, getBitmapTile, getMosaicSprite, normalizeTileIds } from '../src/mosaic-tiles.mjs';

// Native browser QA checks the final raster. These fixtures check the exact
// shared geometry, source sampling, atlas reuse and draw-command behavior.
const originalDocument = globalThis.document;
let canvasSerial = 0;
globalThis.document = {
  createElement() {
    const canvas = { id: ++canvasSerial, width: 960, height: 960, fills: [] };
    let image, bounds;
    const ctx = {
      drawImage(source, x, y, width, height) { image = source; bounds = { x, y, width, height }; },
      fillRect(...args) { canvas.fills.push(args); },
      getImageData() {
        const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
          if (x < bounds.x || x >= bounds.x + bounds.width || y < bounds.y || y >= bounds.y + bounds.height) continue;
          data.set(image.pixel(x, y), (y * canvas.width + x) * 4);
        }
        return { data };
      },
    };
    canvas.getContext = () => ctx;
    return canvas;
  },
};
test.after(() => { globalThis.document = originalDocument; });

const common = { pattern: 'symbols', spacing: 7, size: 1, contrast: 1, exposure: 0, gamma: 1, seed: 37, foreground: '#ffffff', background: '#000000', tileCoverage: 0.7 };
const white = { width: 960, height: 960, pixel: () => [255, 255, 255, 255] };
const gradient = { width: 960, height: 960, pixel: x => { const tone = Math.round((x - 77) / 806 * 255); return [tone, tone, tone, 255]; } };

function draw(field, options = {}) {
  const ctx = { canvas: { width: 960, height: 960 }, calls: [] };
  for (const method of ['save', 'restore', 'setTransform', 'clearRect', 'fillRect', 'translate', 'scale', 'rotate', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'rect', 'arc', 'fill']) {
    ctx[method] = (...args) => ctx.calls.push([method, ...args]);
  }
  ctx.drawImage = (image, ...args) => ctx.calls.push(['drawImage', image.id, ...args, ctx.globalAlpha]);
  drawField(ctx, field, field.settings, options);
  return ctx.calls;
}

test('all 18 modules have distinct finite geometry and exact coverage', () => {
  assert.equal(MOSAIC_TILES.length, 18);
  assert.equal(new Set(MOSAIC_TILES.map(tile => tile.id)).size, 18);
  assert.equal(new Set(MOSAIC_TILES.map(tile => JSON.stringify(tile.rects))).size, 18);
  for (const tile of MOSAIC_TILES) {
    assert.ok(tile.coverage > 0 && tile.coverage <= 1, tile.id);
    let area = 0;
    for (const [x, y, width, height] of tile.rects) {
      assert.ok([x, y, width, height].every(Number.isFinite), tile.id);
      assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1, tile.id);
      area += width * height;
    }
    assert.ok(Math.abs(area - tile.coverage) < 1e-12, tile.id);
    for (let i = 0; i < tile.rects.length; i++) for (let j = i + 1; j < tile.rects.length; j++) {
      const [ax, ay, aw, ah] = tile.rects[i], [bx, by, bw, bh] = tile.rects[j];
      const overlap = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) * Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
      assert.ok(overlap < 1e-12, tile.id);
    }
  }
});

test('bitmap levels are exact nested 8x8 Bayer occupancy masks', () => {
  for (const level of [0, 1, 8, 16, 32, 45, 63, 64]) {
    const tile = getBitmapTile(level);
    assert.equal(tile.coverage, level / 64);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const px = (x + 0.5) / 8, py = (y + 0.5) / 8;
      const filled = tile.rects.some(([rx, ry, rw, rh]) => px >= rx && px < rx + rw && py >= ry && py < ry + rh);
      assert.equal(filled, BAYER_8[y * 8 + x] < level, `level ${level}, cell ${x},${y}`);
    }
  }
});

test('bitmap source conversion uses aligned texture cells and retains negative space', () => {
  const field = buildField(gradient, { ...common, symbolSet: 'bitmap' });
  assert.ok(field.marks.length > 100);
  assert.ok(field.marks.every(mark => mark.shape === 'tile' && mark.tileId.startsWith('bitmap-')));
  assert.ok(new Set(field.marks.map(mark => mark.tileId)).size > 20);
  const pitch = common.spacing * 4;
  const anchorX = field.marks[0].x, anchorY = field.marks[0].y;
  for (const mark of field.marks) {
    assert.ok(Math.abs((mark.x - anchorX) / pitch - Math.round((mark.x - anchorX) / pitch)) < 1e-9);
    assert.ok(Math.abs((mark.y - anchorY) / pitch - Math.round((mark.y - anchorY) / pitch)) < 1e-9);
    assert.ok(mark.size <= pitch);
    assert.ok(mark.tileDensity <= 45 / 64);
  }
  const logo = buildField(white, { ...common, symbolSet: 'bitmap' });
  assert.deepEqual(new Set(logo.marks.map(mark => mark.tileId)), new Set(['bitmap-45']));
  assert.equal(getMosaicTile(logo.marks[0].tileId).coverage, 45 / 64);
});

test('every module can be selected alone and keeps its texture on a white logo', () => {
  for (const tile of MOSAIC_TILES) {
    const field = buildField(white, { ...common, symbolSet: 'tiles', tileIds: [tile.id] });
    assert.ok(field.marks.length > 100, tile.id);
    assert.deepEqual(new Set(field.marks.map(mark => mark.tileId)), new Set([tile.id]));
    assert.ok(field.marks.every(mark => mark.tileRects === tile.rects && mark.size < common.spacing * 4), tile.id);
    const sample = { ...field, marks: field.marks.slice(0, 4) };
    const commands = draw(sample, { progress: 1, rotationY: 35 });
    assert.equal(commands.filter(call => call[0] === 'drawImage').length, 4, tile.id);
    for (const command of commands.filter(call => call[0] === 'drawImage')) assert.ok(command.slice(2).every(Number.isFinite), tile.id);
    const svg = buildSVG(sample);
    assert.ok(svg.includes(`<symbol id="mosaic-${tile.id}"`), tile.id);
    assert.equal((svg.match(/<use /g) || []).length, 4, tile.id);
    assert.ok(!svg.includes('<image') && !svg.includes('NaN'), tile.id);
  }
});

test('single-module volume changes with source tone and mixed modules use tonal coverage', () => {
  const selected = buildField(gradient, { ...common, symbolSet: 'tiles', tileIds: ['checker-4'] });
  assert.ok(new Set(selected.marks.map(mark => mark.size.toFixed(3))).size > 20);
  const left = selected.marks.filter(mark => mark.tone < 0.3);
  const right = selected.marks.filter(mark => mark.tone > 0.8);
  assert.ok(Math.max(...left.map(mark => mark.size)) < Math.min(...right.map(mark => mark.size)));
  const mixture = buildField(gradient, { ...common, symbolSet: 'tiles', tileIds: [] });
  assert.ok(new Set(mixture.marks.map(mark => mark.tileId)).size >= 10);
  assert.ok(mixture.marks.every(mark => mark.tileId !== 'solid'));
  assert.deepEqual(normalizeTileIds(['checker-4', 'checker-4', 'no-such-tile', 'dots']), ['checker-4', 'dots']);
});

test('atlas rectangles come from the same geometry and repeated rendering reuses sprites', () => {
  const tile = getMosaicTile('checker-4');
  const sprite = getMosaicSprite(tile.id, '#ddeeff');
  const rects = sprite.canvas.fills.filter(([x, y, w, h]) => x >= sprite.sx && y >= sprite.sy && x + w <= sprite.sx + sprite.size && y + h <= sprite.sy + sprite.size)
    .map(([x, y, w, h]) => [(x - sprite.sx) / sprite.size, (y - sprite.sy) / sprite.size, w / sprite.size, h / sprite.size]);
  assert.deepEqual(rects, tile.rects);
  assert.equal(getMosaicSprite(tile.id, '#ddeeff'), sprite);
  const field = buildField(white, { ...common, symbolSet: 'bitmap', foreground: '#ddeeff' });
  const countBefore = canvasSerial;
  const commands = draw(field, { progress: 1 });
  assert.equal(canvasSerial, countBefore, 'drawing every mark must not allocate new canvases');
  assert.equal(commands.filter(call => call[0] === 'drawImage').length, field.marks.length);
  assert.equal(commands.filter(call => call[0] === 'rect').length, 0, 'microrects must not be painted individually every frame');
  const firstColor = getMosaicSprite('dots', '#110000');
  for (const color of ['#220000', '#330000', '#440000', '#550000']) getMosaicSprite('dots', color);
  assert.notEqual(getMosaicSprite('dots', '#110000').canvas, firstColor.canvas, 'the oldest atlas is evicted after four color entries');
});

test('bitmap and selected module symbols alternate, keep fixed anchors and settle exactly', () => {
  for (const symbolSet of ['bitmap', 'tiles']) {
    const built = buildField(white, { ...common, symbolSet, tileIds: ['checker-4'] });
    const mark = { ...built.marks[0], seed: 0.2 };
    const field = { ...built, marks: [mark] };
    const forming = { progress: 0.7, motion: 'fixed', cycleSymbols: true };
    const commandsA = draw(field, { ...forming, time: 0 });
    const commandsB = draw(field, { ...forming, time: 1 });
    assert.notDeepEqual(commandsA, commandsB, symbolSet);
    for (const command of [...commandsA, ...commandsB].filter(call => call[0] === 'drawImage')) {
      assert.ok(Math.abs(command[6] + command[8] / 2 - mark.x) < 1e-10, symbolSet);
      assert.ok(Math.abs(command[7] + command[9] / 2 - mark.y) < 1e-10, symbolSet);
    }
    assert.deepEqual(draw(field, { ...forming, cycleSymbols: false, time: 0 }), draw(field, { ...forming, cycleSymbols: false, time: 1 }));
    assert.deepEqual(draw(field, { progress: 1, time: 0 }), draw(field, { progress: 1, time: 100 }));
    assert.equal(draw(field, { progress: 1 }).filter(call => call[0] === 'drawImage').length, 1);
  }
});

test('SVG repeated modules preserve projection and never embed raster images', () => {
  const field = buildField(white, { ...common, symbolSet: 'tiles', tileIds: ['nested-squares'] });
  const sample = { ...field, marks: field.marks.slice(0, 3) };
  const svg = buildSVG(sample, common, { rotationY: 37, depth: 0.8, transparent: true });
  assert.equal((svg.match(/<symbol /g) || []).length, 1);
  assert.equal((svg.match(/<rect /g) || []).length, getMosaicTile('nested-squares').rects.length);
  assert.equal((svg.match(/<use /g) || []).length, 3);
  assert.ok(!svg.includes('<image') && !svg.includes('base64') && !svg.includes('NaN'));
  const projected = projectMark(sample.marks[0], { rotationY: 37, depth: 0.8 });
  const x = Number((projected.x - projected.size / 2).toFixed(3));
  const y = Number((projected.y - projected.size / 2).toFixed(3));
  assert.ok(svg.includes(`x="${x}" y="${y}" width="${Number(projected.size.toFixed(3))}"`));
  assert.equal(buildSVG(sample, common, { rotationY: 0 }), buildSVG(sample, common, { rotationY: 360 }));
});
