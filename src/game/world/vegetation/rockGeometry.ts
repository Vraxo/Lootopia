import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRng } from '../terrainHeight';

/**
 * Rock geometry generation: boulders carved from a dense sphere by soft
 * fracture planes, then weathered with 3-D noise. Pure geometry — materials
 * and world placement live in rocks.ts.
 */

export interface RockShape {
  seed: number;
  cuts: number;
  /** Depth of the fracture planes: larger = more angular. */
  bite: number;
  squash: [number, number, number];
  rough: number;
}

export const SHAPES: ReadonlyArray<RockShape> = [
  { seed: 11, cuts: 15, bite: 0.2, squash: [1.08, 0.78, 0.94], rough: 0.05 },
  { seed: 47, cuts: 11, bite: 0.3, squash: [1.3, 0.56, 0.9], rough: 0.06 },
  { seed: 83, cuts: 18, bite: 0.26, squash: [0.9, 1.06, 0.84], rough: 0.055 },
  { seed: 129, cuts: 9, bite: 0.34, squash: [1.18, 0.7, 1.05], rough: 0.05 },
];

/** Smooth 3-D value noise for sculpting. */
function noise3(x: number, y: number, z: number, seed: number) {
  const h = (a: number, b: number, c: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + seed * 19.19) * 43758.5453;
    return s - Math.floor(s);
  };
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const fx = f(x - ix);
  const fy = f(y - iy);
  const fz = f(z - iz);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const layer = (k: number) =>
    mix(
      mix(h(ix, iy, iz + k), h(ix + 1, iy, iz + k), fx),
      mix(h(ix, iy + 1, iz + k), h(ix + 1, iy + 1, iz + k), fx),
      fy,
    );
  return mix(layer(0), layer(1), fz);
}

/**
 * Boulder carved from a dense sphere by soft fracture planes, then weathered with noise:
 * flat facets, worn edges and ledges rather than a lumpy ball.
 */
export function createRock(shape: RockShape, detail: number) {
  const rng = createRng(shape.seed);
  const planes = Array.from({ length: shape.cuts }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / shape.cuts + (rng() - 0.5) * 0.3;
    const a = i * 2.39996 + rng() * 0.8;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    return {
      n: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize(),
      d: 1 - shape.bite * (0.35 + rng() * 0.9),
    };
  });
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('uv');
  base.deleteAttribute('normal');
  const geometry = mergeVertices(base, 1e-4);
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    const dir = p.clone();
    let r = 1;
    for (const plane of planes) {
      const c = dir.dot(plane.n);
      if (c <= 0.05) continue;
      const cut = plane.d / c;
      // Smooth minimum rounds the arrises like weathered stone
      const k = 0.055;
      const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (cut - r)) / k));
      r = cut * (1 - h) + r * h - k * h * (1 - h);
    }
    const big = noise3(dir.x * 2.1 + 5, dir.y * 2.1, dir.z * 2.1, shape.seed) - 0.5;
    const mid = noise3(dir.x * 5.3, dir.y * 7.5 + 9, dir.z * 5.3, shape.seed + 1) - 0.5;
    const fine = noise3(dir.x * 13, dir.y * 16, dir.z * 13 + 4, shape.seed + 2) - 0.5;
    r *= 1 + big * shape.rough * 2.2 + mid * shape.rough * 1.1 + fine * shape.rough * 0.5;
    p.copy(dir)
      .multiplyScalar(r)
      .multiply(new THREE.Vector3(...shape.squash));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
