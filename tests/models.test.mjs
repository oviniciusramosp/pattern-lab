import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const componentTypes = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const dimensions = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

for (const model of ['bust', 'relief']) {
  test(`Paradigma ${model}: downloadable GLB contains valid, bounded 3D geometry`, async () => {
    const file = await readFile(new URL(`../src/assets/models/paradigma-${model}.glb`, import.meta.url));
    assert.equal(file.readUInt32LE(0), 0x46546c67, 'glTF magic');
    assert.equal(file.readUInt32LE(4), 2, 'glTF 2');
    assert.equal(file.readUInt32LE(8), file.length, 'complete download');
    assert.ok(file.length < 6 * 1024 * 1024, 'browser asset budget');
    const jsonLength = file.readUInt32LE(12);
    const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonLength));
    const binaryStart = 20 + jsonLength + 8;
    assert.equal(file.readUInt32LE(binaryStart - 4), 0x004e4942, 'embedded binary');
    assert.ok(gltf.buffers.every(buffer => !buffer.uri), 'no external runtime dependency');
    const readAccessor = index => {
      const accessor = gltf.accessors[index];
      const view = gltf.bufferViews[accessor.bufferView];
      const Type = componentTypes[accessor.componentType];
      const size = dimensions[accessor.type];
      assert.ok(Type && size, 'supported accessor');
      const start = binaryStart + (view.byteOffset || 0) + (accessor.byteOffset || 0);
      const stride = view.byteStride || size * Type.BYTES_PER_ELEMENT;
      assert.ok(start + (accessor.count - 1) * stride + size * Type.BYTES_PER_ELEMENT <= file.length);
      const values = [];
      for (let item = 0; item < accessor.count; item++) {
        const chunk = file.subarray(start + item * stride, start + item * stride + size * Type.BYTES_PER_ELEMENT);
        values.push(...new Type(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength)));
      }
      return { values, count: accessor.count, size };
    };
    let triangles = 0;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
      assert.equal(primitive.mode ?? 4, 4, 'triangle mesh');
      const positions = readAccessor(primitive.attributes.POSITION);
      assert.equal(positions.size, 3);
      positions.values.forEach((value, index) => {
        assert.ok(Number.isFinite(value));
        const axis = index % 3;
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
      });
      const indices = readAccessor(primitive.indices);
      assert.equal(indices.values.length % 3, 0);
      assert.ok(indices.values.every(index => index >= 0 && index < positions.count));
      triangles += indices.values.length / 3;
    }
    assert.ok(triangles > 1000 && triangles < 150001, 'useful geometry within face budget');
    assert.ok(Math.abs(max[1] - min[1] - 3) < .01, 'standardized Y-up height');
    assert.ok(max[2] - min[2] > .08, 'actual depth');
    assert.ok(max[0] - min[0] > .5, 'nonempty silhouette');
    const obj = await readFile(new URL(`../src/assets/models/paradigma-${model}.obj`, import.meta.url), 'utf8');
    assert.match(obj, /^v /m);
    assert.match(obj, /^f /m);
  });
}
