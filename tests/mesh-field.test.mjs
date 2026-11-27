import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMeshField, loadMeshSource, meshSourceFromTriangles, parseMeshSource } from '../src/mesh-field.mjs';

function cubeSource() {
  const quads = [
    [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]],
    [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]],
    [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
    [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]],
    [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]],
  ];
  const positions = [];
  for (const quad of quads) for (const index of [0, 1, 2, 0, 2, 3]) positions.push(...quad[index]);
  return meshSourceFromTriangles({ positions }, { id: 'cube', name: 'Test Cube' });
}

const cube = cubeSource();
const basic = { spacing: 18, size: 1, contrast: 1, gamma: 1, exposure: 0, seed: 37 };

function assertOnCube(mark) {
  const distance = Math.min(Math.abs(mark.x - 76.8), Math.abs(mark.x - 883.2), Math.abs(mark.y - 76.8), Math.abs(mark.y - 883.2), Math.abs(mark.z - 403.2), Math.abs(mark.z + 403.2));
  assert.ok(distance < 1e-3, `Point left the mesh surface: ${distance}`);
  assert.ok(Math.abs(Math.hypot(mark.nx, mark.ny, mark.nz) - 1) < 1e-5);
}

test('normalization preserves actual 3D geometry, centered at artboard 480', () => {
  assert.equal(cube.is3D, true);
  assert.equal(cube.triangles.count, 12);
  assert.equal(cube.bounds.height, 806.4000000000001);
  assert.ok(Math.abs(cube.bounds.x - 76.8) < 1e-9);
  assert.ok(Math.abs(cube.bounds.zMax - 403.2) < 1e-9);
});

test('all native families sample front, back and side faces on the real mesh', () => {
  for (const pattern of ['stipple', 'halftone', 'bayer', 'diffusion', 'grid', 'hatch', 'cloud', 'symbols']) {
    const field = buildMeshField(cube, { ...basic, pattern });
    assert.ok(field.marks.length > 50, pattern);
    assert.equal(field.is3D, true);
    assert.equal(field.sourceId, 'cube');
    assert.ok(field.marks.some(mark => mark.nz > 0.9), `${pattern}: front`);
    assert.ok(field.marks.some(mark => mark.nz < -0.9), `${pattern}: back`);
    assert.ok(field.marks.some(mark => mark.nx > 0.9), `${pattern}: side`);
    for (const mark of field.marks) assertOnCube(mark);
  }
});

test('surface density scales around the real model center in every dominant plane', () => {
  const plane = meshSourceFromTriangles({ positions: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0] });
  const origins = [480, 480, 0];
  for (const source of [cube, plane]) for (const spacing of [18, 13, 9]) {
    const field = buildMeshField(source, { ...basic, pattern: 'halftone', spacing });
    const central = field.marks.filter(mark => mark.id.endsWith(':0:0'));
    assert.equal(central.length, source === cube ? 6 : 1);
    assert.ok(field.marks.some(mark => Number(mark.id.split(':')[2]) > 0));
    assert.ok(field.marks.some(mark => Number(mark.id.split(':')[2]) < 0));
    for (const mark of field.marks) {
      const [, face, col, row] = mark.id.split(':');
      const axis = source.triangles.axes[Number(face)], ua = (axis + 1) % 3, va = (axis + 2) % 3;
      const position = [mark.x, mark.y, mark.z];
      assert.ok(Math.abs((position[ua] - origins[ua]) / field.sampledSpacing - Number(col)) < 1e-7);
      assert.ok(Math.abs((position[va] - origins[va]) / field.sampledSpacing - Number(row)) < 1e-7);
      if (Number(col) === 0 && Number(row) === 0) {
        assert.ok(Math.abs(position[ua] - origins[ua]) < 1e-6);
        assert.ok(Math.abs(position[va] - origins[va]) < 1e-6);
      }
    }
  }
});

test('centered cell identities and jitter remain stable across density changes', () => {
  const origins = [480, 480, 0];
  for (const pattern of ['halftone', 'stipple', 'cloud']) {
    const sparse = buildMeshField(cube, { ...basic, pattern, spacing: 18 });
    const dense = buildMeshField(cube, { ...basic, pattern, spacing: 11 });
    const byId = new Map(dense.marks.map(mark => [mark.id, mark]));
    let shared = 0;
    for (const a of sparse.marks) {
      const b = byId.get(a.id);
      if (!b) continue;
      shared++;
      assert.equal(a.seed, b.seed);
      const axis = cube.triangles.axes[a.face], ua = (axis + 1) % 3, va = (axis + 2) % 3;
      const ap = [a.x, a.y, a.z], bp = [b.x, b.y, b.z];
      for (const component of [ua, va]) {
        assert.ok(Math.abs((ap[component] - origins[component]) / sparse.sampledSpacing - (bp[component] - origins[component]) / dense.sampledSpacing) < 1e-7);
      }
    }
    assert.ok(shared > 100, `${pattern}: meaningful stable signed-cell coverage`);
  }
});

test('jitter remains on triangles, repeats deterministically and has finite marks', () => {
  for (const pattern of ['stipple', 'cloud']) {
    const a = buildMeshField(cube, { ...basic, pattern });
    const b = buildMeshField(cube, { ...basic, pattern });
    assert.strictEqual(a.marks, b.marks);
    assert.ok(a.marks.every(mark => [mark.x, mark.y, mark.z, mark.nx, mark.ny, mark.nz, mark.tone, mark.seed, mark.size].every(Number.isFinite)));
    for (const mark of a.marks) assertOnCube(mark);
    const c = buildMeshField(cube, { ...basic, pattern, seed: 38 });
    assert.notDeepEqual(a.marks[0], c.marks[0]);
  }
});

test('adaptive size follows normal curvature without changing anchors or alpha', () => {
  const flat = buildMeshField(cube, { ...basic, pattern: 'halftone', adaptiveSize: 0 });
  const flatAdaptive = buildMeshField(cube, { ...basic, pattern: 'halftone', adaptiveSize: 1 });
  assert.ok(flat.marks.every(mark => mark.detail === 0));
  assert.deepEqual(flat.marks.map(mark => mark.size), flatAdaptive.marks.map(mark => mark.size));
  const curved = meshSourceFromTriangles({
    positions: [-1, -1, 0, 1, -1, 0, 0, 1, 0],
    normals: [0, 0, 1, 0.8, 0, 0.6, 0, 0.8, 0.6],
  });
  const base = buildMeshField(curved, { ...basic, pattern: 'halftone', adaptiveSize: 0 });
  const adaptive = buildMeshField(curved, { ...basic, pattern: 'halftone', adaptiveSize: 1 });
  assert.equal(base.marks.length, adaptive.marks.length);
  assert.ok(adaptive.marks.every(mark => mark.detail > 0));
  for (let i = 0; i < base.marks.length; i++) {
    const a = base.marks[i], b = adaptive.marks[i];
    assert.deepEqual([a.x, a.y, a.z, a.alpha, a.id], [b.x, b.y, b.z, b.alpha, b.id]);
    assert.ok(b.size < a.size);
    assert.ok(Math.abs(b.size - a.size * (1 - 0.75 * b.detail)) < 1e-10);
  }
  assert.equal(buildMeshField(curved, basic).settings.adaptiveSize, 0);
});

test('Mosaic supports geometric, ASCII, bitmap and selected tile repertoires', () => {
  const fields = Object.fromEntries(['geometric', 'ascii', 'bitmap', 'tiles'].map(symbolSet => [symbolSet,
    buildMeshField(cube, { ...basic, pattern: 'symbols', symbolSet, characters: ' .#@', tileIds: ['checker-4'] })]));
  assert.ok(new Set(fields.geometric.marks.map(mark => mark.shape)).size > 1);
  assert.ok(fields.ascii.marks.every(mark => mark.shape === 'glyph' && /\S/u.test(mark.glyph)));
  for (const type of ['bitmap', 'tiles']) {
    assert.ok(fields[type].marks.every(mark => mark.shape === 'tile' && mark.tileId && mark.tileRects.length));
    assert.ok(fields[type].marks.every(mark => mark.size <= fields[type].sampledSpacing + 1e-7));
  }
  assert.ok(fields.tiles.marks.every(mark => mark.tileId === 'checker-4'));
});

test('density up to 300% is accepted and anchor memory stays bounded', () => {
  const sparse = buildMeshField(cube, { ...basic, pattern: 'halftone', spacing: 12 });
  const dense = buildMeshField(cube, { ...basic, pattern: 'halftone', spacing: 4 / 3 });
  assert.equal(dense.settings.spacing, 4 / 3);
  assert.ok(dense.marks.length > sparse.marks.length);
  assert.ok(dense.anchorCount <= 200000);
  assert.ok(dense.densityLimited);
});

function attribute(values, itemSize = 3) {
  return { count: values.length / itemSize, getX: index => values[index * itemSize], getY: index => values[index * itemSize + 1], getZ: index => values[index * itemSize + 2] };
}

test('scene parsing applies node transforms and inverse-transpose normal transforms', () => {
  const rotation = [0, 0, -2, 0, 0, 3, 0, 0, 4, 0, 0, 0, 10, -5, 7, 1];
  const mesh = { isMesh: true, visible: true, matrixWorld: { elements: rotation },
    geometry: { attributes: { position: attribute([-1, -1, 0, 1, -1, 0, 0, 1, 0]), normal: attribute([0, 0, 1, 0, 0, 1, 0, 0, 1]) }, groups: [] },
    material: { color: { r: 0.8, g: 0.8, b: 0.8 } } };
  const source = parseMeshSource({ updateMatrixWorld() {}, traverse(callback) { callback(mesh); } }, { id: 'transformed' });
  const normals = source.triangles.normals;
  assert.ok(normals[0] > 0.999, 'world +Z became world +X after the node rotation');
  assert.ok(Math.abs(normals[1]) < 1e-6 && Math.abs(normals[2]) < 1e-6);
  assert.ok(source.triangles.tones.every(value => Math.abs(value - 0.8) < 1e-6));
  assert.ok(source.triangles.positions.every(Number.isFinite));
  assert.equal(source.bounds.width, 0);
});

test('invalid models and non-allowlisted loads reject before importing Three', async () => {
  assert.throws(() => meshSourceFromTriangles({ positions: [1, 2, 3] }), /triângulos/);
  assert.throws(() => meshSourceFromTriangles({ positions: [0, 0, 0, 1, 0, 0, 2, 0, 0] }), /altura/);
  await assert.rejects(loadMeshSource('../private'), /modelos 3D/);
});
