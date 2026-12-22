import * as THREE from 'three';
import type { Collider } from '../physics';
import { buildCoastalBluffs } from './backdrop';
import { buildDirtTrails, buildRoadFences, buildScenicRoad } from './roads';
import { buildSkyDome, SUN_POS } from './sky';
import {
  createTerrainGrid,
  fbm2D,
  purpleFlowerMask,
  ROAD_WIDTH,
  roadDistance,
  snowFactor,
  TERRAIN_HALF_SIZE,
  terrainNormalAt,
  trailDistance,
  yellowFlowerMask,
} from './terrainHeight';
import {
  createDirtAlbedoTexture,
  createGrassAlbedoTexture,
  createGrassNormalTexture,
  createSnowTexture,
} from './textures';

export { buildBackdrop } from './backdrop';

export interface TerrainScene {
  update: (dt: number, elapsed: number) => void;
}

/** Builds the daylight lighting rig aligned to the sky dome sun. */
function addDaylightRig(group: THREE.Group) {
  // Natural cool sky / warm olive-meadow hemisphere bounce (prevents crushed dark shadows)
  group.add(new THREE.HemisphereLight(0xaad6ff, 0x4b6e32, 1.35));
  const sun = new THREE.DirectionalLight(0xfff0d1, 2.85);
  sun.name = 'mainSun';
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

  // Subtle cool sky rim fill from the opposite side to keep shadowed foliage vibrant
  const rim = new THREE.DirectionalLight(0x88caff, 0.45);
  rim.position.set(36, 28, -34);
  group.add(rim);
}

/** Builds the multi-layer painterly terrain mesh on the shared physics grid. */
function createTerrainMesh(): THREE.Mesh {
  const { positions, indices } = createTerrainGrid();
  const vertexCount = positions.length / 3;
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(positions.length);
  const splat = new Float32Array(vertexCount * 4); // x=yellow, y=purple, z=dirt, w=snow

  // Macro splat colors calibrated for AgX tone mapping (matching Fortnite Chapter 4 olive-sage meadow):
  const deepGrass = new THREE.Color(0x284e22);
  const lushGrass = new THREE.Color(0x3f6e2b);
  const sunlitGrass = new THREE.Color(0x6c963b);
  const yellowBlush = new THREE.Color(0xead249);
  const purpleBlush = new THREE.Color(0xbd84d6);
  const dirtEdge = new THREE.Color(0x9e7e56);
  const snowCol = new THREE.Color(0xeef6fc);
  const cliffTint = new THREE.Color(0x9c9282);
  const color = new THREE.Color();

  for (let i = 0; i < vertexCount; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];

    // World-space UV tiling so painted grass strokes stay crisp everywhere
    uvs[i * 2] = (px + TERRAIN_HALF_SIZE) / 8.0;
    uvs[i * 2 + 1] = (pz + TERRAIN_HALF_SIZE) / 8.0;

    const macro = fbm2D(px * 0.042 + 4.1, pz * 0.042 - 7.3, 3);
    const elevT = Math.max(0, Math.min(1, py / 2.2));
    if (macro < 0.5) color.copy(deepGrass).lerp(lushGrass, macro * 2);
    else color.copy(lushGrass).lerp(sunlitGrass, (macro - 0.5) * 2 * (0.45 + 0.55 * elevT));

    const yf = yellowFlowerMask(px, pz);
    const pf = purpleFlowerMask(px, pz);

    const rd = roadDistance(px, pz);
    const roadShoulder = Math.max(0, Math.min(1, 1 - (rd - ROAD_WIDTH * 0.42) / 2.2));
    const td = trailDistance(px, pz);
    const trailShoulder = Math.max(0, Math.min(1, 1 - (td - 0.9) / 1.8));
    const dirtW = Math.max(roadShoulder * 0.85, trailShoulder * 0.72);

    const edgeDist = Math.hypot(px, pz);
    if (edgeDist > 75) {
      const cliffT = Math.max(0, Math.min(1, (edgeDist - 75) / 14));
      color.lerp(cliffTint, cliffT * 0.65);
    }

    const sf = snowFactor(px, pz);

    // Store true biome blend weights separately so texture detail NEVER multiplies dark×dark
    splat[i * 4] = yf;
    splat[i * 4 + 1] = pf;
    splat[i * 4 + 2] = dirtW;
    splat[i * 4 + 3] = sf;

    if (yf > 0.02) color.lerp(yellowBlush, yf * 0.08);
    if (pf > 0.02) color.lerp(purpleBlush, pf * 0.06);
    if (dirtW > 0.02) color.lerp(dirtEdge, dirtW * 0.25);
    if (sf > 0.01) color.lerp(snowCol, sf * 0.15);

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  // Build vertex normals from central terrain differences for silky-smooth hills
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < vertexCount; i++) {
    const px = positions[i * 3];
    const pz = positions[i * 3 + 2];
    const [nx, ny, nz] = terrainNormalAt(px, pz);
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
  }

  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrainGeometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  terrainGeometry.setAttribute('aTint', new THREE.BufferAttribute(colors, 3));
  terrainGeometry.setAttribute('aSplat', new THREE.BufferAttribute(splat, 4));
  terrainGeometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  terrainGeometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const grassAlbedo = createGrassAlbedoTexture();
  const grassNormal = createGrassNormalTexture();
  const dirtAlbedo = createDirtAlbedoTexture();
  const snowAlbedo = createSnowTexture();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassAlbedo,
    normalMap: grassNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.92,
    metalness: 0.0,
  });

  // True multi-layer painterly splatting inside Three.js PBR shader:
  // Preserves vibrant sunlit lime/emerald meadow, golden buttercup carpets,
  // lavender wildflowers, packed ochre dirt shoulders, rocky rim, and powdery snow.
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDirtMap = { value: dirtAlbedo };
    shader.uniforms.uSnowMap = { value: snowAlbedo };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 aSplat;
         attribute vec3 aTint;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainTint;
         varying vec4 vTerrainSplat;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainTint = aTint;
         vTerrainSplat = aSplat;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uDirtMap;
         uniform sampler2D uSnowMap;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainTint;
         varying vec4 vTerrainSplat;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec2 wUv = vTerrainWorldPos.xz * 0.14;
         vec4 snowSample = texture2D(uSnowMap, wUv * 0.72);
         vec4 dirtSample = texture2D(uDirtMap, wUv * 1.15);

         // Keep painterly blade detail from grass texture without crushing luminance (no green x green darkening!)
         float grassLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
         float bladeDetail = clamp(0.68 + grassLum * 1.45, 0.65, 1.38);
         vec3 meadowCol = vTerrainTint * bladeDetail;

         // Distant-visible sweeping buttercup-yellow & lavender wildflower carpets
         float yellowW = clamp(vTerrainSplat.x * 0.55, 0.0, 0.65);
         float purpleW = clamp(vTerrainSplat.y * 0.38, 0.0, 0.45);
         meadowCol = mix(meadowCol, vec3(0.92, 0.72, 0.05) * (0.78 + 0.35 * bladeDetail), yellowW);
         meadowCol = mix(meadowCol, vec3(0.55, 0.24, 0.70) * (0.82 + 0.28 * bladeDetail), purpleW);

         // Warm packed dirt along road & trail shoulders
         meadowCol = mix(meadowCol, dirtSample.rgb * 1.05, clamp(vTerrainSplat.z, 0.0, 1.0));

         // Outer rocky rim fade
         float rimW = smoothstep(74.0, 89.0, length(vTerrainWorldPos.xz));
         meadowCol = mix(meadowCol, dirtSample.rgb * 0.88, rimW * 0.68);

         // Crisp powdery snow biome around Frosty Peaks
         diffuseColor.rgb = mix(meadowCol, snowSample.rgb * 1.06, clamp(vTerrainSplat.w, 0.0, 1.0));`,
      );
  };

  const ground = new THREE.Mesh(terrainGeometry, terrainMat);
  ground.receiveShadow = true;
  ground.name = 'terrain';
  return ground;
}

/** Lights, sky, multi-layer painterly terrain, scenic roads, fences, and coastal bluffs. */
export function buildTerrain(group: THREE.Group, colliders: Collider[]): TerrainScene {
  addDaylightRig(group);
  const sky = buildSkyDome(group);
  group.add(createTerrainMesh());
  buildDirtTrails(group);
  buildScenicRoad(group);
  buildRoadFences(group, colliders);
  buildCoastalBluffs(group, colliders);

  return {
    update(_dt: number, elapsed: number) {
      sky.update(elapsed);
    },
  };
}
