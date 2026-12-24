export const TERRAIN_SIZE = 240;
export const TERRAIN_HALF_SIZE = TERRAIN_SIZE / 2;
export const TERRAIN_SEGMENTS = 240;
/** Mean sea level; the island inside the first storm eye always sits above it. */
export const SEA_LEVEL = -2.4;
/** Characters wade at most this deep: past the shore they walk on a shallow shelf. */
export const WADE_DEPTH = 1.05;
/**
 * Trees and crags are solid out to here. Nothing stops a player beyond it; the storm
 * eliminates anyone running outwards well before they arrive (see stormRules.ts).
 */
export const SOLID_RADIUS = 190;

export const POI_CENTERS: ReadonlyArray<readonly [number, number]> = [
  [-31, -19],
  [31, 20],
  [4, -39],
  [-34, 34],
  [36, -32],
];

/** Trodden path from the pond shore to the cabin at Frosty Peaks. */
export const SNOW_PATH: ReadonlyArray<readonly [number, number]> = [
  [22.6, -18.2],
  [27.4, -21.5],
  [32.4, -25.2],
  [35.2, -28.2],
  [37.4, -30.6],
  [39.6, -33.2],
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

const TRAIL_BEND = [1.5, -1.7, 0.7, 1.9, 1.6];
let cachedTrails: Array<Array<[number, number]>> | null = null;

/** Meandering centerlines of the footpaths that run from the spawn meadow to each POI. */
export function getTrailPaths(): ReadonlyArray<ReadonlyArray<readonly [number, number]>> {
  if (cachedTrails) return cachedTrails;
  cachedTrails = POI_CENTERS.map(([px, pz], t) => {
    const len = Math.hypot(px, pz);
    const nx = -pz / len;
    const nz = px / len;
    const points: Array<[number, number]> = [];
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const taper = smoothstep(0, 0.25, u) * (1 - smoothstep(0.72, 1, u));
      const off = Math.sin(u * Math.PI * 2.2 + t * 0.7) * TRAIL_BEND[t] * taper;
      points.push([px * u + nx * off, pz * u + nz * off]);
    }
    return points;
  });
  return cachedTrails;
}

/** Distance from (x, z) to the nearest dirt trail leading to a POI. */
export function trailDistance(x: number, z: number) {
  let best = Infinity;
  for (const path of getTrailPaths()) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const d = distanceToSegment(x, z, a[0], a[1], b[0], b[1]);
      if (d < best) best = d;
    }
  }
  return best;
}

/** Trodden courtyard mask (0..1) with an irregular edge around each village. */
export function poiYardFactor(x: number, z: number) {
  let yard = 0;
  for (let i = 0; i < POI_CENTERS.length; i++) {
    const [px, pz] = POI_CENTERS[i];
    if (px === SNOW_CENTER[0] && pz === SNOW_CENTER[1]) continue;
    const d = Math.hypot(x - px, z - pz);
    if (d > 17) continue;
    const ragged = (fbm2D(x * 0.21 + i * 9.1, z * 0.21 - i * 4.3, 3) - 0.5) * 7;
    yard = Math.max(yard, 1 - smoothstep(6.5, 11.5, d + ragged));
  }
  return yard;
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
  return meadowGrassFactorFrom(x, z, roadDistance(x, z), trailDistance(x, z));
}

/** Same mask for callers that already know the road/trail distances (baked maps). */
export function meadowGrassFactorFrom(x: number, z: number, road: number, trail: number) {
  let factor = 1 - snowFactor(x, z);
  factor *= smoothstep(ROAD_WIDTH * 0.55, ROAD_WIDTH * 0.86, road);
  factor *= smoothstep(0.75, 2.1, trail);
  factor *= 1 - poiYardFactor(x, z);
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

/** Coastline: the sea lies to the south-west, rolling hill country everywhere else. */
const SEA_DIR_X = -0.52;
const SEA_DIR_Z = -0.854;

/** Signed distance out to sea (negative inland). */
export function seaDistance(x: number, z: number) {
  const along = x * SEA_DIR_Z - z * SEA_DIR_X;
  const shore = 93 + (fbm2D(along * 0.017 + 3.7, 1.3, 3) - 0.5) * 34 + along * along * 0.0009;
  return x * SEA_DIR_X + z * SEA_DIR_Z - shore;
}

/** Country around the central meadows: shore, foothills and far ridgelines. */
function sceneryHeightAt(x: number, z: number) {
  const r = Math.hypot(x, z);
  const broad = fbm2D(x * 0.0072 + 13.1, z * 0.0072 - 5.7, 4);
  const detail = fbm2D(x * 0.031 - 2.2, z * 0.031 + 8.4, 4);
  const lift = smoothstep(84, 290, r);
  const amp = 6 + 88 * lift * (0.45 + 0.55 * smoothstep(0.3, 0.7, broad));
  let h = 0.8 + amp * Math.pow(Math.max(0, broad * 0.78 + detail * 0.22 - 0.16), 1.55) * 1.7;
  // Weathered crags break the skyline of the nearer foothills.
  const crag = smoothstep(0.6, 0.76, fbm2D(x * 0.045 + 31.7, z * 0.045 + 2.9, 3));
  h += crag * (1.5 + 5 * detail) * smoothstep(84, 100, r) * (1 - 0.4 * lift);
  // Long, worn ridgelines close the view behind the hills.
  const range = smoothstep(240, 640, r);
  if (range > 0) {
    const n = fbm2D(x * 0.0031 + 41.2, z * 0.0031 - 17.6, 3) * 2 - 1;
    const crest = 1 - Math.sqrt(n * n + 0.012);
    h += range * (6 + 74 * crest * (0.35 + 0.95 * broad));
  }
  const sea = seaDistance(x, z);
  const cliff = smoothstep(0.45, 0.62, fbm2D(x * 0.024 - 8.1, z * 0.024 + 4.4, 2));
  const shoreT = smoothstep(-20 + cliff * 14, 14 - cliff * 6, sea);
  h = h * (1 - shoreT) + (SEA_LEVEL - 5) * shoreT;
  // Headlands on the far side of the bay close the horizon.
  const across = smoothstep(175, 300, sea);
  h += across * (6 + 78 * Math.pow(broad, 1.4));
  return h;
}

/** Natural ground before the road bed is graded into it. */
function naturalHeightAt(x: number, z: number) {
  const r = Math.hypot(x, z);
  let poiFlat = 1;
  let poiNear = Infinity;
  for (const [px, pz] of POI_CENTERS) {
    const d = Math.hypot(x - px, z - pz);
    poiNear = Math.min(poiNear, d);
    poiFlat = Math.min(poiFlat, smoothstep(13, 25, d));
  }
  const trail = r < 110 ? trailDistance(x, z) : 99;
  // Trails stay level with the POI yards while the land beside them rolls into hills.
  const flatness = Math.min(poiFlat, smoothstep(1.5, 5.5, trail));
  const rolling =
    0.9 * (1 - Math.cos(x * 0.04) * Math.cos(z * 0.04)) +
    0.25 * (1 - Math.cos((x - z) * 0.09)) +
    0.12 * (1 - Math.cos((x + z) * 0.13));
  const open = smoothstep(16, 32, poiNear) * smoothstep(4, 15, trail) * smoothstep(10, 26, r);
  const knoll = smoothstep(0.4, 0.78, fbm2D(x * 0.036 + 5.3, z * 0.036 + 19.4, 3));
  const lumps = (fbm2D(x * 0.17 - 4.1, z * 0.17 + 7.7, 3) - 0.35) * 0.5;
  const inner = Math.max(0, rolling * flatness + open * (knoll * 3.1 + lumps));
  const outer = smoothstep(77, 97, r);
  return outer <= 0 ? inner : inner * (1 - outer) + sceneryHeightAt(x, z) * outer;
}

let roadProfile: Float64Array | null = null;

/** Smoothed elevation of the road centerline, so the carriageway never undulates with the turf. */
function getRoadProfile() {
  if (roadProfile) return roadProfile;
  const samples = getRoadSamples(200);
  let heights = Float64Array.from(samples, ([x, z]) => naturalHeightAt(x, z));
  for (let pass = 0; pass < 14; pass++) {
    const next = new Float64Array(heights.length);
    for (let i = 0; i < heights.length; i++) {
      const l = heights[(i - 1 + heights.length) % heights.length];
      const r = heights[(i + 1) % heights.length];
      next[i] = heights[i] * 0.4 + (l + r) * 0.3;
    }
    heights = next;
  }
  // Level crossings: the road meets footpaths and village greens at their own grade.
  for (let i = 0; i < heights.length; i++) {
    const [x, z] = samples[i];
    let level = smoothstep(2.5, 10, trailDistance(x, z));
    for (const [px, pz] of POI_CENTERS) {
      level = Math.min(level, smoothstep(13, 24, Math.hypot(x - px, z - pz)));
    }
    heights[i] *= level;
  }
  roadProfile = heights;
  return heights;
}

/** Terrain profile sampled into the shared visual and gameplay grid. */
export function terrainProfileAt(x: number, z: number) {
  const natural = naturalHeightAt(x, z);
  if (Math.abs(x) > 40 || Math.abs(z) > 48) return natural;
  const samples = getRoadSamples(200);
  const heights = getRoadProfile();
  let best = Infinity;
  let bed = 0;
  for (let i = 0; i < samples.length; i++) {
    const j = (i + 1) % samples.length;
    const [ax, az] = samples[i];
    const dx = samples[j][0] - ax;
    const dz = samples[j][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) {
      best = d;
      bed = heights[i] * (1 - t) + heights[j] * t;
    }
  }
  const grade = smoothstep(2.9, 6.2, best);
  return bed * (1 - grade) + natural * grade;
}

let heightGrid: Float32Array | null = null;

/** Lazily evaluated 1 m height lattice shared by rendering, placement and physics queries. */
export function getHeightGrid() {
  if (heightGrid) return heightGrid;
  const side = TERRAIN_SEGMENTS + 1;
  const step = TERRAIN_SIZE / TERRAIN_SEGMENTS;
  const grid = new Float32Array(side * side);
  for (let iz = 0; iz < side; iz++) {
    for (let ix = 0; ix < side; ix++) {
      grid[iz * side + ix] = terrainProfileAt(
        -TERRAIN_HALF_SIZE + ix * step,
        -TERRAIN_HALF_SIZE + iz * step,
      );
    }
  }
  heightGrid = grid;
  return grid;
}

/** Same surface on the coarser rings around the 1 m lattice (see buildTerrainMeshes). */
function ringHeightAt(x: number, z: number, reach: number) {
  const step = reach < TERRAIN_SIZE ? 4 : reach < TERRAIN_SIZE * 2 ? 8 : 16;
  const x0 = Math.floor(x / step) * step;
  const z0 = Math.floor(z / step) * step;
  const fx = (x - x0) / step;
  const fz = (z - z0) / step;
  const b = terrainProfileAt(x0 + step, z0);
  const c = terrainProfileAt(x0, z0 + step);
  return fx + fz <= 1
    ? terrainProfileAt(x0, z0) * (1 - fx - fz) + b * fx + c * fz
    : b * (1 - fz) + c * (1 - fx) + terrainProfileAt(x0 + step, z0 + step) * (fx + fz - 1);
}

/** Exact piecewise-linear height of the triangulated terrain surface. */
export function terrainHeightAt(x: number, z: number) {
  const reach = Math.max(Math.abs(x), Math.abs(z));
  if (reach > TERRAIN_HALF_SIZE) return ringHeightAt(x, z, reach);
  const grid = heightGrid ?? getHeightGrid();
  const side = TERRAIN_SEGMENTS + 1;
  const step = TERRAIN_SIZE / TERRAIN_SEGMENTS;
  const gx = (x + TERRAIN_HALF_SIZE) / step;
  const gz = (z + TERRAIN_HALF_SIZE) / step;
  const ix = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(gx)));
  const iz = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(gz)));
  const fx = Math.max(0, Math.min(1, gx - ix));
  const fz = Math.max(0, Math.min(1, gz - iz));
  const row = iz * side + ix;
  const b = grid[row + 1];
  const c = grid[row + side];
  return fx + fz <= 1
    ? grid[row] * (1 - fx - fz) + b * fx + c * fz
    : b * (1 - fz) + c * (1 - fx) + grid[row + side + 1] * (fx + fz - 1);
}

/** Height characters stand at: the terrain, or a wading shelf where it drops into the sea. */
export function walkHeightAt(x: number, z: number) {
  return Math.max(terrainHeightAt(x, z), SEA_LEVEL - WADE_DEPTH);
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
