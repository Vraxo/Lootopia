import * as THREE from 'three';
import type { Collider } from '../physics';
import { buildRoadFences, buildScenicRoad } from './roads';
import { buildSkyDome, SUN_POS } from './sky';
import { createTerrainMaterial } from './surface/terrainMaterial';
import {
  getHeightGrid,
  TERRAIN_HALF_SIZE,
  TERRAIN_SEGMENTS,
  TERRAIN_SIZE,
  terrainProfileAt,
} from './terrainHeight';

export { buildBackdrop } from './backdrop';

export interface TerrainScene {
  update: (dt: number, elapsed: number, camera: THREE.Camera | null) => void;
}

/** Sky/ground bounce fill and the fallback sun (superseded by the cascaded sun). */
function addDaylightRig(group: THREE.Group) {
  // The sky environment map carries most ambient light; this only lifts deep shade slightly.
  group.add(new THREE.HemisphereLight(0x9cc4ff, 0x5a5a34, 0.18));
  const sun = new THREE.DirectionalLight(0xffe7c0, 4.2);
  sun.userData.isMainSun = true;
  sun.position.copy(SUN_POS);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -88;
  sun.shadow.camera.right = 88;
  sun.shadow.camera.top = 88;
  sun.shadow.camera.bottom = -88;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 180;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.035;
  group.add(sun);
}

/** Regular height-field patch; normals come from the profile so patches never seam. */
function createPatch(
  x0: number,
  z0: number,
  cells: number,
  step: number,
  heightAt: (x: number, z: number) => number,
  skirtOuter: number,
) {
  const side = cells + 1;
  const pad = side + 2;
  const heights = new Float32Array(pad * pad);
  for (let iz = 0; iz < pad; iz++) {
    for (let ix = 0; ix < pad; ix++) {
      heights[iz * pad + ix] = heightAt(x0 + (ix - 1) * step, z0 + (iz - 1) * step);
    }
  }
  const positions = new Float32Array(side * side * 3);
  const normals = new Float32Array(side * side * 3);
  for (let iz = 0; iz < side; iz++) {
    for (let ix = 0; ix < side; ix++) {
      const at = (iz + 1) * pad + ix + 1;
      const o = (iz * side + ix) * 3;
      const x = x0 + ix * step;
      const z = z0 + iz * step;
      let y = heights[at];
      // Outer borders sample the next ring's coarser lattice to keep the join watertight.
      if (skirtOuter > 0) {
        const c = skirtOuter;
        const edgeX = Math.abs(Math.abs(x) - c) < 1e-3;
        const edgeZ = Math.abs(Math.abs(z) - c) < 1e-3;
        if (edgeX || edgeZ) {
          const coarse = step === 1 ? 4 : step * 2;
          const v = edgeX ? z : x;
          const a = Math.floor(v / coarse) * coarse;
          const t = (v - a) / coarse;
          const at2 = (w: number) => (edgeX ? terrainProfileAt(x, w) : terrainProfileAt(w, z));
          y = t < 1e-6 ? at2(a) : at2(a) * (1 - t) + at2(a + coarse) * t;
        }
      }
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z;
      const nx = heights[at - 1] - heights[at + 1];
      const nz = heights[at - pad] - heights[at + pad];
      const inv = 1 / Math.hypot(nx, 2 * step, nz);
      normals[o] = nx * inv;
      normals[o + 1] = 2 * step * inv;
      normals[o + 2] = nz * inv;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geometry;
}

function patchIndex(cells: number) {
  const side = cells + 1;
  const index = new Uint16Array(cells * cells * 6);
  let c = 0;
  for (let iz = 0; iz < cells; iz++) {
    for (let ix = 0; ix < cells; ix++) {
      const a = iz * side + ix;
      index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], c);
      c += 6;
    }
  }
  return new THREE.BufferAttribute(index, 1);
}

/**
 * Chunked terrain: a 1 m gameplay lattice split into 40 m tiles, wrapped by three coarser
 * rings that carry the same profile out to the far ridgelines. Every chunk culls on its own.
 */
function buildTerrainMeshes(group: THREE.Group) {
  const material = createTerrainMaterial();
  const add = (geometry: THREE.BufferGeometry, name: string) => {
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  };

  const grid = getHeightGrid();
  const side = TERRAIN_SEGMENTS + 1;
  const cached = (x: number, z: number) => {
    const ix = Math.round(x + TERRAIN_HALF_SIZE);
    const iz = Math.round(z + TERRAIN_HALF_SIZE);
    if (ix < 0 || iz < 0 || ix >= side || iz >= side) return terrainProfileAt(x, z);
    return grid[iz * side + ix];
  };
  const chunk = 40;
  const chunkIndex = patchIndex(chunk);
  for (let cz = 0; cz < TERRAIN_SIZE / chunk; cz++) {
    for (let cx = 0; cx < TERRAIN_SIZE / chunk; cx++) {
      const geometry = createPatch(
        -TERRAIN_HALF_SIZE + cx * chunk,
        -TERRAIN_HALF_SIZE + cz * chunk,
        chunk,
        1,
        cached,
        TERRAIN_HALF_SIZE,
      );
      geometry.setIndex(chunkIndex);
      add(geometry, 'terrain');
    }
  }

  // Rings: 120-240 m at 4 m, 240-480 m at 8 m, 480-960 m at 16 m, twelve square tiles each.
  let inner = TERRAIN_HALF_SIZE;
  for (const step of [4, 8, 16]) {
    const cells = inner / step;
    const index = patchIndex(cells);
    for (let tz = -2; tz < 2; tz++) {
      for (let tx = -2; tx < 2; tx++) {
        if (tx >= -1 && tx < 1 && tz >= -1 && tz < 1) continue;
        const geometry = createPatch(
          tx * inner,
          tz * inner,
          cells,
          step,
          terrainProfileAt,
          step < 16 ? inner * 2 : 0,
        );
        geometry.setIndex(index);
        add(geometry, 'terrainFar');
      }
    }
    inner *= 2;
  }
}

/** Lights, sky, layered PBR terrain, scenic road and fences. */
export function buildTerrain(group: THREE.Group, colliders: Collider[]): TerrainScene {
  addDaylightRig(group);
  const sky = buildSkyDome(group);
  buildTerrainMeshes(group);
  buildScenicRoad(group);
  buildRoadFences(group, colliders);

  return {
    update(_dt: number, elapsed: number, camera: THREE.Camera | null) {
      sky.update(elapsed, camera);
    },
  };
}
