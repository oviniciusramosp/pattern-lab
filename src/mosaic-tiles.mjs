/** Pixel modules share one normalized, editable geometry for Canvas and SVG. */
export const BAYER_8 = Object.freeze([
  0, 48, 12, 60, 3, 51, 15, 63,
  32, 16, 44, 28, 35, 19, 47, 31,
  8, 56, 4, 52, 11, 59, 7, 55,
  40, 24, 36, 20, 43, 27, 39, 23,
  2, 50, 14, 62, 1, 49, 13, 61,
  34, 18, 46, 30, 33, 17, 45, 29,
  10, 58, 6, 54, 9, 57, 5, 53,
  42, 26, 38, 22, 41, 25, 37, 21,
]);

function gridTile(id, name, side, isFilled) {
  const rects = [];
  let occupied = 0;
  for (let y = 0; y < side; y++) {
    let start = -1;
    for (let x = 0; x <= side; x++) {
      const filled = x < side && Boolean(isFilled(x, y));
      if (filled) occupied++;
      if (filled && start < 0) start = x;
      if (!filled && start >= 0) {
        rects.push(Object.freeze([start / side, y / side, (x - start) / side, 1 / side]));
        start = -1;
      }
    }
  }
  return Object.freeze({ id, name, rects: Object.freeze(rects), coverage: occupied / (side * side), side });
}

export const MOSAIC_TILES = Object.freeze([
  gridTile('solid', 'Bloco', 1, () => true),
  gridTile('checker-2', 'Xadrez 2', 2, (x, y) => (x + y) % 2 === 0),
  gridTile('checker-4', 'Xadrez 4', 4, (x, y) => (x + y) % 2 === 0),
  gridTile('checker-8', 'Xadrez 8', 8, (x, y) => (x + y) % 2 === 0),
  gridTile('cross', 'Cruz', 8, (x, y) => x === 3 || x === 4 || y === 3 || y === 4),
  gridTile('cross-grid', 'Cruzes', 8, (x, y) => x % 4 < 3 && y % 4 < 3 && (x % 4 === 1 || y % 4 === 1)),
  gridTile('microgrid', 'Micrograde', 16, (x, y) => x % 4 === 0 || y % 4 === 0),
  gridTile('dots', 'Pontos', 8, (x, y) => x % 4 < 2 && y % 4 < 2),
  gridTile('dots-fine', 'Pontos Finos', 8, (x, y) => x % 4 === 1 && y % 4 === 1),
  gridTile('stripes-horizontal', 'Faixas Horizontais', 8, (_x, y) => y % 4 < 2),
  gridTile('stripes-vertical', 'Faixas Verticais', 8, x => x % 4 < 2),
  gridTile('woven', 'Trama', 8, (x, y) => x % 4 < 2 ? y % 4 < 3 : y % 4 > 0),
  gridTile('steps', 'Escada', 8, (x, y) => (x - y + 8) % 8 < 2),
  gridTile('steps-reverse', 'Escada Inversa', 8, (x, y) => (x + y) % 8 < 2),
  gridTile('scatter', 'Dispersão', 8, (x, y) => ((x * 19 + y * 37 + x * y * 11 + 13) % 53) < 20),
  gridTile('nested-squares', 'Quadrados Concêntricos', 8, (x, y) => Math.min(x, y, 7 - x, 7 - y) % 2 === 0),
  gridTile('blocks', 'Blocos Deslocados', 8, (x, y) => (x < 3 && y < 6) || (y < 3 && x < 6) || (x >= 5 && y >= 5)),
  gridTile('diamonds', 'Losango', 8, (x, y) => Math.abs(x - 3.5) + Math.abs(y - 3.5) <= 3),
]);

const tilesById = new Map(MOSAIC_TILES.map(tile => [tile.id, tile]));
const bitmapTiles = Array.from({ length: 65 }, (_, level) => gridTile(`bitmap-${level}`, `Bitmap ${level}/64`, 8, (x, y) => BAYER_8[y * 8 + x] < level));
const allTiles = [...MOSAIC_TILES, ...bitmapTiles];
for (const tile of bitmapTiles) tilesById.set(tile.id, tile);

export function normalizeTileIds(ids) {
  return Array.isArray(ids) ? [...new Set(ids.filter(id => MOSAIC_TILES.some(tile => tile.id === id)))] : [];
}

export function selectedMosaicTiles(ids) {
  const selected = normalizeTileIds(ids);
  return selected.length ? selected.map(id => tilesById.get(id)) : MOSAIC_TILES;
}

export function getMosaicTile(id) { return tilesById.get(id) || null; }

export function getBitmapTile(level) {
  return bitmapTiles[Math.max(0, Math.min(64, Math.round(Number(level) || 0)))];
}

/** Paint unit rectangles directly; useful for native UI swatches and atlas setup. */
export function paintMosaicTile(ctx, tileOrId, { x = 0, y = 0, size = 96, color } = {}) {
  const tile = typeof tileOrId === 'string' ? getMosaicTile(tileOrId) : tileOrId;
  if (!tile) return;
  if (color) ctx.fillStyle = color;
  for (const [rx, ry, rw, rh] of tile.rects) ctx.fillRect(x + rx * size, y + ry * size, rw * size, rh * size);
}

// One atlas contains 18 modules and 65 bitmap levels. Four color variants cap
// backing storage at about 13 MiB, independent of mark count or playback time.
const SPRITE_SIZE = 96;
const ATLAS_COLUMNS = 8;
const atlasCache = new Map();

export function getMosaicSprite(id, color = '#ffffff') {
  if (!getMosaicTile(id)) return null;
  let atlas = atlasCache.get(color);
  if (atlas) {
    atlasCache.delete(color);
    atlasCache.set(color, atlas);
    return atlas.sprites.get(id);
  }
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE * ATLAS_COLUMNS;
  canvas.height = SPRITE_SIZE * Math.ceil(allTiles.length / ATLAS_COLUMNS);
  const ctx = canvas.getContext('2d');
  if (!ctx?.fillRect) return null;
  ctx.fillStyle = color;
  ctx.imageSmoothingEnabled = false;
  const sprites = new Map();
  for (let i = 0; i < allTiles.length; i++) {
    const tile = allTiles[i];
    const sx = (i % ATLAS_COLUMNS) * SPRITE_SIZE;
    const sy = Math.floor(i / ATLAS_COLUMNS) * SPRITE_SIZE;
    paintMosaicTile(ctx, tile, { x: sx, y: sy, size: SPRITE_SIZE });
    sprites.set(tile.id, { canvas, sx, sy, size: SPRITE_SIZE });
  }
  atlas = { canvas, sprites };
  atlasCache.set(color, atlas);
  if (atlasCache.size > 4) atlasCache.delete(atlasCache.keys().next().value);
  return sprites.get(id);
}
