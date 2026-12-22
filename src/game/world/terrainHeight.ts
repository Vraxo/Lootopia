export const TERRAIN_SIZE = 240;
export const TERRAIN_HALF_SIZE = TERRAIN_SIZE / 2;
export const TERRAIN_SEGMENTS = 120;

export const POI_CENTERS: ReadonlyArray<readonly [number, number]> = [
  [-31, -19],
  [31, 20],
  [4, -39],
  [-34, 34],
  [36, -32],
];

export const SNOW_CENTER: readonly [number, number] = [36, -32];

/** Scenic winding loop road weaving between POIs across the rolling meadow. */
export const ROAD_WIDTH = 5.4;
export const ROAD_CONTROL_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0, -17],
  [16, -21],
  [21, -8],
  [14, 10],
  [14, 24],
  [4, 34],
  [-15, 29],
  [-16, 12],
  [-16, -6],
  [-12, -21],
];

export function smoothstep(edge0: number, edge1: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Deterministic fast hash in [0, 1) for repeatable world layout. */
export function hash2D(x: number, z: number) {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

/** Smooth 2D value noise in [0, 1]. */
export function valueNoise2D(x: number, z: number) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Multi-octave fractional Brownian motion in [0, 1]. */
export function fbm2D(x: number, z: number, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Deterministic PRNG (Mulberry32) so flora & trees always place cleanly. */
export function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

let cachedRoadSamples: Array<[number, number]> | null = null;

/** Closed loop sampled centerline points of the scenic asphalt road. */
export function getRoadSamples(segments = 200): ReadonlyArray<readonly [number, number]> {
  if (cachedRoadSamples && segments === 200) return cachedRoadSamples;
  const pts = ROAD_CONTROL_POINTS;
  const n = pts.length;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < segments; i++) {
    const u = (i / segments) * n;
    const seg = Math.floor(u) % n;
    const t = u - Math.floor(u);
    const p0 = pts[(seg - 1 + n) % n];
    const p1 = pts[seg];
    const p2 = pts[(seg + 1) % n];
    const p3 = pts[(seg + 2) % n];
    out.push([
      catmullRom(p0[0], p1[0], p2[0], p3[0], t),
      catmullRom(p0[1], p1[1], p2[1], p3[1], t),
    ]);
  }
  if (segments === 200) cachedRoadSamples = out;
  return out;
}

function distanceToSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSq)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** Distance from (x, z) to the centerline of the curving asphalt road. */
export function roadDistance(x: number, z: number) {
  const samples = getRoadSamples(200);
  let best = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    const d = distanceToSegment(x, z, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

/** Distance from (x, z) to the nearest radial dirt trail leading to a POI. */
export function trailDistance(x: number, z: number) {
  let best = Infinity;
  for (const [px, pz] of POI_CENTERS) {
    const d = distanceToSegment(x, z, 0, 0, px, pz);
    if (d < best) best = d;
  }
  return best;
}

/** Snow biome mask: 1 inside Frosty Peaks, fading smoothly to 0 around radius 19. */
export function snowFactor(x: number, z: number) {
  const d = Math.hypot(x - SNOW_CENTER[0], z - SNOW_CENTER[1]);
  return 1 - smoothstep(13, 21.5, d);
}

/** Distance to the nearest POI center (excluding Frosty Peaks if needed). */
export function nearestPoiDistance(x: number, z: number) {
  let best = Infinity;
  for (const [px, pz] of POI_CENTERS) {
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Returns 0 inside cleared POI pads / snow / road core, and 1 in lush open meadow.
 * Used to keep grass and wildflowers naturally framing buildings and paths.
 */
export function meadowGrassFactor(x: number, z: number) {
  const r = Math.hypot(x, z);
  let factor = 1 - smoothstep(69, 80, r);
  factor *= 1 - snowFactor(x, z);
  factor *= smoothstep(ROAD_WIDTH * 0.48, ROAD_WIDTH * 0.72, roadDistance(x, z));
  factor *= smoothstep(1.0, 2.35, trailDistance(x, z));
  // Clear core of non-snow POI pads softly so flowers creep right up to edges
  for (let i = 0; i < 4; i++) {
    const [px, pz] = POI_CENTERS[i];
    factor *= smoothstep(10.5, 15.2, Math.hypot(x - px, z - pz));
  }
  return factor;
}

/**
 * Broad sweeping golden-yellow buttercup drift strength (0..1),
 * echoing the iconic lush flower meadows of Fortnite Chapter 4.
 */
export function yellowFlowerMask(x: number, z: number) {
  const n = fbm2D(x * 0.055 + 11.3, z * 0.055 - 4.7, 3);
  const patch = smoothstep(0.47, 0.67, n);
  return patch * meadowGrassFactor(x, z);
}

/** Secondary clusters of lavender/pink-violet wildflowers (0..1). */
export function purpleFlowerMask(x: number, z: number) {
  const n = fbm2D(x * 0.085 - 23.1, z * 0.085 + 17.9, 3);
  const patch = smoothstep(0.58, 0.74, n);
  return patch * meadowGrassFactor(x, z);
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

/** Unit surface normal at (x, z) via central differences. */
export function terrainNormalAt(x: number, z: number): [number, number, number] {
  const eps = 0.6;
  const hl = terrainHeightAt(x - eps, z);
  const hr = terrainHeightAt(x + eps, z);
  const hd = terrainHeightAt(x, z - eps);
  const hu = terrainHeightAt(x, z + eps);
  const nx = hl - hr;
  const ny = 2 * eps;
  const nz = hd - hu;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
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
