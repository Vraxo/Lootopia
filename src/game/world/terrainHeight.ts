export const TERRAIN_SIZE = 240;
export const TERRAIN_HALF_SIZE = TERRAIN_SIZE / 2;
export const TERRAIN_SEGMENTS = 120;

const POI_CENTERS: ReadonlyArray<readonly [number, number]> = [
  [-31, -19],
  [31, 20],
  [4, -39],
  [-34, 34],
  [36, -32],
];

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distanceToSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSq)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** Smooth profile sampled into the shared visual and collision mesh. */
function terrainProfileAt(x: number, z: number) {
  let flatness = 1;
  for (const [px, pz] of POI_CENTERS) {
    flatness = Math.min(flatness, smoothstep(13, 25, Math.hypot(x - px, z - pz)));
    // Keep the handcrafted trails level with their POI pads while the
    // surrounding land rolls into low, walkable hills.
    flatness = Math.min(flatness, smoothstep(1.5, 5, distanceToSegment(x, z, 0, 0, px, pz)));
  }

  const rolling =
    0.9 * (1 - Math.cos(x * 0.04) * Math.cos(z * 0.04)) +
    0.25 * (1 - Math.cos((x - z) * 0.09)) +
    0.12 * (1 - Math.cos((x + z) * 0.13));
  return rolling * flatness;
}

/** Exact piecewise-linear height of the triangulated terrain surface. */
export function terrainHeightAt(x: number, z: number) {
  const step = TERRAIN_SIZE / TERRAIN_SEGMENTS;
  const gx = (x + TERRAIN_HALF_SIZE) / step;
  const gz = (z + TERRAIN_HALF_SIZE) / step;
  const ix = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(gx)));
  const iz = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(gz)));
  const fx = Math.max(0, Math.min(1, gx - ix));
  const fz = Math.max(0, Math.min(1, gz - iz));
  const x0 = -TERRAIN_HALF_SIZE + ix * step;
  const z0 = -TERRAIN_HALF_SIZE + iz * step;
  const a = terrainProfileAt(x0, z0);
  const b = terrainProfileAt(x0 + step, z0);
  const c = terrainProfileAt(x0, z0 + step);
  const d = terrainProfileAt(x0 + step, z0 + step);
  return fx + fz <= 1
    ? a * (1 - fx - fz) + b * fx + c * fz
    : b * (1 - fz) + c * (1 - fx) + d * (fx + fz - 1);
}

/** Triangle mesh data; use the same grid for rendering and Rapier collision. */
export function createTerrainGrid() {
  const side = TERRAIN_SEGMENTS + 1;
  const positions = new Float32Array(side * side * 3);
  const indices = new Uint32Array(TERRAIN_SEGMENTS * TERRAIN_SEGMENTS * 6);
  const step = TERRAIN_SIZE / TERRAIN_SEGMENTS;

  for (let iz = 0; iz < side; iz++) {
    const z = -TERRAIN_HALF_SIZE + iz * step;
    for (let ix = 0; ix < side; ix++) {
      const x = -TERRAIN_HALF_SIZE + ix * step;
      const vertex = iz * side + ix;
      const offset = vertex * 3;
      positions[offset] = x;
      positions[offset + 1] = terrainProfileAt(x, z);
      positions[offset + 2] = z;
    }
  }

  let cursor = 0;
  for (let iz = 0; iz < TERRAIN_SEGMENTS; iz++) {
    for (let ix = 0; ix < TERRAIN_SEGMENTS; ix++) {
      const a = iz * side + ix;
      const b = a + 1;
      const c = a + side;
      const d = c + 1;
      // Counter-clockwise when viewed from above (upward-facing normals).
      indices[cursor++] = a;
      indices[cursor++] = c;
      indices[cursor++] = b;
      indices[cursor++] = b;
      indices[cursor++] = c;
      indices[cursor++] = d;
    }
  }

  return { positions, indices, side };
}
