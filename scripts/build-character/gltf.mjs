import { readFileSync } from 'node:fs';

/**
 * Minimal GLB parser: reads the mannequin JSON + binary chunk and
 * provides accessor decoding used by the character build pipeline.
 */
export const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
export const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function loadGlb(path) {
  const file = readFileSync(path);
  const jsonLen = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = file.readUInt32LE(binStart);
  const bin = file.subarray(binStart + 8, binStart + 8 + binLen);
  const binView = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);

  function readAccessor(idx) {
    const acc = json.accessors[idx];
    const bv = json.bufferViews[acc.bufferView];
    const size = COMP_SIZE[acc.componentType];
    const n = TYPE_COUNT[acc.type];
    const stride = bv.byteStride ?? n * size;
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Float32Array(acc.count * n);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < n; c++) {
        const o = base + i * stride + c * size;
        out[i * n + c] =
          acc.componentType === 5126
            ? binView.getFloat32(o, true)
            : acc.componentType === 5123
              ? binView.getUint16(o, true)
              : acc.componentType === 5125
                ? binView.getUint32(o, true)
                : acc.componentType === 5121
                  ? binView.getUint8(o)
                  : binView.getInt16(o, true);
      }
    }
    return out;
  }
  return { json, bin, binView, binLen, readAccessor };
}
