import * as THREE from 'three';
import { woodlandFactor } from './biomes';
import {
  fbm2D,
  getRoadSamples,
  getTrailPaths,
  meadowGrassFactorFrom,
  poiYardFactor,
  ROAD_WIDTH,
  SNOW_PATH,
  seaDistance,
  smoothstep,
  snowFactor,
  TERRAIN_HALF_SIZE,
  TERRAIN_SIZE,
  terrainHeightAt,
  valueNoise2D,
} from './terrainHeight';

const CONTROL_SIZE = 1024;
const FOLIAGE_SIZE = 480;
const REACH = 9;

/** Distance field to a set of polylines, evaluated only within REACH metres of them. */
function bakeDistanceField(
  lines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  closed: boolean,
) {
  const field = new Float32Array(CONTROL_SIZE * CONTROL_SIZE).fill(REACH);
  const texel = TERRAIN_SIZE / CONTROL_SIZE;
  const toIndex = (v: number) => (v + TERRAIN_HALF_SIZE) / texel - 0.5;
  for (const line of lines) {
    const segments = closed ? line.length : line.length - 1;
    for (let i = 0; i < segments; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[(i + 1) % line.length];
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz || 1;
      const x0 = Math.max(0, Math.floor(toIndex(Math.min(ax, bx) - REACH)));
      const x1 = Math.min(CONTROL_SIZE - 1, Math.ceil(toIndex(Math.max(ax, bx) + REACH)));
      const z0 = Math.max(0, Math.floor(toIndex(Math.min(az, bz) - REACH)));
      const z1 = Math.min(CONTROL_SIZE - 1, Math.ceil(toIndex(Math.max(az, bz) + REACH)));
      for (let iz = z0; iz <= z1; iz++) {
        const z = (iz + 0.5) * texel - TERRAIN_HALF_SIZE - az;
        for (let ix = x0; ix <= x1; ix++) {
          const x = (ix + 0.5) * texel - TERRAIN_HALF_SIZE - ax;
          const t = Math.max(0, Math.min(1, (x * dx + z * dz) / lenSq));
          const d = Math.hypot(x - dx * t, z - dz * t);
          const at = iz * CONTROL_SIZE + ix;
          if (d < field[at]) field[at] = d;
        }
      }
    }
  }
  return field;
}

/** Irregular offset (m) applied to path and road margins so they never run parallel. */
function edgeWander(x: number, z: number) {
  const coarse = valueNoise2D(x * 0.42 + 7, z * 0.42 - 3) - 0.5;
  const fine = valueNoise2D(x * 1.9 - 11, z * 1.9 + 5) - 0.5;
  return coarse * 1.5 + fine * 0.6;
}

export interface GroundMaps {
  /** RGBA8: dirt, gravel, forest litter, snow. */
  control: THREE.DataTexture;
  /** RGBA16F: ground height, grass density, woodland shade, tall-grass drift. */
  foliage: THREE.DataTexture;
}

let cached: GroundMaps | null = null;

/** Bakes the ground cover masks once; terrain, road verge and grass all sample the same maps. */
export function getGroundMaps(): GroundMaps {
  if (cached) return cached;
  const road = bakeDistanceField([getRoadSamples(200)], true);
  const trail = bakeDistanceField(getTrailPaths(), false);
  const snowPath = bakeDistanceField([SNOW_PATH], false);
  const texel = TERRAIN_SIZE / CONTROL_SIZE;
  const control = new Uint8Array(CONTROL_SIZE * CONTROL_SIZE * 4);
  const asphalt = ROAD_WIDTH * 0.5;
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);

  for (let iz = 1; iz < CONTROL_SIZE - 1; iz++) {
    const z = (iz + 0.5) * texel - TERRAIN_HALF_SIZE;
    for (let ix = 1; ix < CONTROL_SIZE - 1; ix++) {
      const x = (ix + 0.5) * texel - TERRAIN_HALF_SIZE;
      const at = iz * CONTROL_SIZE + ix;
      const o = at * 4;
      const rd = road[at];
      const td = trail[at];
      if (rd < REACH || td < REACH) {
        const wander = edgeWander(x, z);
        const path = 1 - smoothstep(0.55, 1.75, td + wander * 0.7);
        const verge = 1 - smoothstep(asphalt + 0.35, asphalt + 1.9, rd + wander);
        control[o] = byte(Math.max(path, verge));
        const shoulder = 1 - smoothstep(asphalt + 0.05, asphalt + 1.05, rd + wander * 0.55);
        const grit = path * smoothstep(0.55, 0.8, valueNoise2D(x * 0.7 + 31, z * 0.7)) * 0.46;
        control[o + 1] = byte(Math.max(shoulder, grit));
      }
      const yard = poiYardFactor(x, z);
      if (yard > 0) {
        control[o] = Math.max(control[o], byte(yard));
        const grit = smoothstep(0.52, 0.8, fbm2D(x * 0.33 + 3, z * 0.33 + 9, 2)) * yard;
        control[o + 1] = Math.max(control[o + 1], byte(grit * 0.5));
      }
      const wood = woodlandFactor(x, z);
      if (wood > 0) {
        const litter = fbm2D(x * 0.24 - 6, z * 0.24 + 14, 3);
        control[o + 2] = byte(smoothstep(0.12, 0.7, wood) * smoothstep(0.38, 0.64, litter) * 0.92);
      }
      const drift = (fbm2D(x * 0.3 + 2, z * 0.3 + 40, 3) - 0.5) * 7;
      const snow = snowFactor(x + drift, z + drift);
      if (snow > 0) {
        const ragged = (valueNoise2D(x * 1.6 + 3, z * 1.6) - 0.5) * 0.9;
        const trod = 1 - smoothstep(0.25, 1.05, snowPath[at] + ragged);
        control[o + 3] = byte(snow * (1 - trod * 0.7));
        if (trod > 0) {
          control[o] = Math.max(control[o], byte(trod * 0.75));
          control[o + 1] = Math.max(control[o + 1], byte(trod * 0.35));
        }
      }
    }
  }

  const foliage = new Uint16Array(FOLIAGE_SIZE * FOLIAGE_SIZE * 4);
  const half = THREE.DataUtils.toHalfFloat;
  const cell = TERRAIN_SIZE / FOLIAGE_SIZE;
  for (let iz = 0; iz < FOLIAGE_SIZE; iz++) {
    const z = (iz + 0.5) * cell - TERRAIN_HALF_SIZE;
    for (let ix = 0; ix < FOLIAGE_SIZE; ix++) {
      const x = (ix + 0.5) * cell - TERRAIN_HALF_SIZE;
      const o = (iz * FOLIAGE_SIZE + ix) * 4;
      const at =
        Math.floor((z + TERRAIN_HALF_SIZE) / texel) * CONTROL_SIZE +
        Math.floor((x + TERRAIN_HALF_SIZE) / texel);
      const r = Math.hypot(x, z);
      const h = terrainHeightAt(x, z);
      // Blades follow the same wandering margin as the painted path, but never cross the kerb.
      const wander = edgeWander(x, z);
      let density = meadowGrassFactorFrom(x, z, road[at] + wander, trail[at] + wander * 0.7 + 0.3);
      density *= smoothstep(asphalt + 0.15, asphalt + 0.6, road[at]);
      if (r > 80) density *= smoothstep(-4, -14, seaDistance(x, z)) * smoothstep(-0.4, 0.8, h);
      const wood = woodlandFactor(x, z);
      const litter = control[at * 4 + 2] / 255;
      density *= 1 - litter * 0.6;
      foliage[o] = half(h);
      foliage[o + 1] = half(density);
      foliage[o + 2] = half(wood);
      foliage[o + 3] = half(smoothstep(0.5, 0.7, fbm2D(x * 0.062 - 3.3, z * 0.062 + 27.1, 3)));
    }
  }

  const controlTex = new THREE.DataTexture(control, CONTROL_SIZE, CONTROL_SIZE, THREE.RGBAFormat);
  controlTex.minFilter = THREE.LinearMipmapLinearFilter;
  controlTex.magFilter = THREE.LinearFilter;
  controlTex.generateMipmaps = true;
  controlTex.needsUpdate = true;
  const foliageTex = new THREE.DataTexture(
    foliage,
    FOLIAGE_SIZE,
    FOLIAGE_SIZE,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  foliageTex.minFilter = THREE.LinearFilter;
  foliageTex.magFilter = THREE.LinearFilter;
  foliageTex.needsUpdate = true;
  cached = { control: controlTex, foliage: foliageTex };
  return cached;
}
