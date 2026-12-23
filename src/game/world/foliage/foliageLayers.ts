import * as THREE from 'three';
import {
  meadowGrassFactor,
  purpleFlowerMask,
  ROAD_WIDTH,
  roadDistance,
  TERRAIN_SIZE,
  terrainHeightAt,
  terrainNormalAt,
  trailDistance,
  yellowFlowerMask,
} from '../terrainHeight';
import { createLeafClusterTexture, createRockTexture } from '../textures';
import {
  createFlowerClumpGeometry,
  createLeafyBushGeometry,
  createSlenderGrassTuftGeometry,
  createTerrainDataTexture,
  HEIGHT_SCALE,
} from './foliageGeometry';

export interface FoliageUniforms {
  uTime: { value: number };
  uPlayerPos: { value: THREE.Vector3 };
  uCenterXZ: { value: THREE.Vector2 };
}

/** Shadow-receiving toroidal GPU grass clipmap (160×160 = 25,600 tufts / 76,800 blades). */
export function buildGrassClipmap(
  group: THREE.Group,
  rng: () => number,
  uniforms: FoliageUniforms,
) {
  const terrainDataTex = createTerrainDataTexture();
  const GRID = 160;
  const PATCH_SIZE = 44.0;
  const PATCH_HALF = PATCH_SIZE * 0.5;
  const CELL = PATCH_SIZE / GRID;
  const TUFTS = GRID * GRID;

  const gridOffsets = new Float32Array(TUFTS * 4);
  let gi = 0;
  for (let iz = 0; iz < GRID; iz++) {
    for (let ix = 0; ix < GRID; ix++) {
      gridOffsets[gi * 4] = -PATCH_HALF + (ix + rng() * 0.92) * CELL;
      gridOffsets[gi * 4 + 1] = -PATCH_HALF + (iz + rng() * 0.92) * CELL;
      gridOffsets[gi * 4 + 2] = 0.68 + rng() * 0.78;
      gridOffsets[gi * 4 + 3] = rng() * Math.PI * 2;
      gi++;
    }
  }

  const grassGeo = createSlenderGrassTuftGeometry();
  grassGeo.setAttribute('aGrid', new THREE.InstancedBufferAttribute(gridOffsets, 4));

  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uPlayerPos = uniforms.uPlayerPos;
    shader.uniforms.uCenterXZ = uniforms.uCenterXZ;
    shader.uniforms.uDataMap = { value: terrainDataTex };
    shader.uniforms.uPatchSize = { value: PATCH_SIZE };
    shader.uniforms.uPatchHalf = { value: PATCH_HALF };
    shader.uniforms.uTerrainSize = { value: TERRAIN_SIZE };
    shader.uniforms.uHeightScale = { value: HEIGHT_SCALE };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aBladeH;
         attribute vec4 aGrid;
         uniform float uTime;
         uniform vec3 uPlayerPos;
         uniform vec2 uCenterXZ;
         uniform sampler2D uDataMap;
         uniform float uPatchSize;
         uniform float uPatchHalf;
         uniform float uTerrainSize;
         uniform float uHeightScale;
         varying float vBladeH;
         varying vec2 vGrassXZ;
         varying float vGrassSeed;`,
      )
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(0.0, 1.0, 0.0);`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec2 rel = mod(aGrid.xy - uCenterXZ + uPatchHalf, uPatchSize) - uPatchHalf;
         vec2 wXZ = uCenterXZ + rel;
         vec2 tUv = (wXZ / uTerrainSize) + 0.5;
         vec4 data = texture2D(uDataMap, clamp(tUv, 0.0, 1.0));

         float mask = data.g;
         float edgeFade = 1.0 - smoothstep(uPatchHalf * 0.62, uPatchHalf * 0.98, length(rel));
         float hScale = aGrid.z * smoothstep(0.18, 0.48, mask) * edgeFade;

         float cs = cos(aGrid.w);
         float sn = sin(aGrid.w);
         vec3 p = position * hScale;
         vec3 rotP = vec3(p.x * cs - p.z * sn, p.y, p.x * sn + p.z * cs);

         float windPhase = uTime * 1.65 + wXZ.x * 0.19 + wXZ.y * 0.14;
         float gust = sin(windPhase) * 0.65 + sin(windPhase * 2.4 + wXZ.y * 0.35) * 0.35;
         float sway = gust * 0.11 * aBladeH * aBladeH * hScale;

         vec2 toBlade = wXZ - uPlayerPos.xz;
         float pDist = length(toBlade);
         float push = (1.0 - smoothstep(0.35, 1.75, pDist)) * aBladeH * 0.36;
         vec2 pushDir = pDist > 0.01 ? (toBlade / pDist) : vec2(1.0, 0.0);

         float groundY = data.r * uHeightScale;
         transformed = vec3(
           wXZ.x + rotP.x + sway + pushDir.x * push,
           groundY - 0.025 + rotP.y - push * 0.25,
           wXZ.y + rotP.z + sway * 0.55 + pushDir.y * push
         );
         vBladeH = aBladeH;
         vGrassXZ = wXZ;
         vGrassSeed = aGrid.z;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying float vBladeH;
         varying vec2 vGrassXZ;
         varying float vGrassSeed;`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float macro = sin(vGrassXZ.x * 0.09 + 1.2) * cos(vGrassXZ.y * 0.08 - 0.5) * 0.5 + 0.5;
         vec3 rootCol = mix(vec3(0.055, 0.145, 0.032), vec3(0.075, 0.165, 0.035), macro);
         vec3 midCol  = mix(vec3(0.115, 0.275, 0.048), vec3(0.185, 0.315, 0.055), macro);
         vec3 tipCol  = mix(vec3(0.26, 0.42, 0.075), vec3(0.42, 0.46, 0.095), macro);
         if (vGrassSeed > 1.22) tipCol = mix(tipCol, vec3(0.48, 0.39, 0.11), 0.55);
         vec3 col = mix(rootCol, midCol, smoothstep(0.0, 0.55, vBladeH));
         col = mix(col, tipCol, smoothstep(0.48, 1.0, vBladeH));
         diffuseColor.rgb = col;`,
      );
  };

  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, TUFTS);
  grassMesh.frustumCulled = false;
  grassMesh.receiveShadow = true;
  grassMesh.castShadow = false;
  grassMesh.name = 'grassClipmap';
  const identity = new THREE.Matrix4();
  for (let i = 0; i < TUFTS; i++) grassMesh.setMatrixAt(i, identity);
  grassMesh.instanceMatrix.needsUpdate = true;
  group.add(grassMesh);
}

/** Shadow-receiving buttercup yellow & lavender-pink wildflower drifts. */
export function buildWildflowerLayers(
  group: THREE.Group,
  rng: () => number,
  uniforms: FoliageUniforms,
  dummy: THREE.Object3D,
  cTmp: THREE.Color,
) {
  const up = new THREE.Vector3(0, 1, 0);
  const normVec = new THREE.Vector3();
  const qTilt = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const half = 76;

  const makeFlowerLayer = (
    variant: 'yellow' | 'purple',
    maxCount: number,
    step: number,
    maskFn: (x: number, z: number) => number,
    palette: number[],
  ) => {
    const list: Array<{ x: number; y: number; z: number; s: number; rot: number; col: number }> =
      [];
    for (let gx = -half; gx <= half; gx += step) {
      for (let gz = -half; gz <= half; gz += step) {
        if (list.length >= maxCount) break;
        const x = gx + (rng() - 0.5) * step * 0.9;
        const z = gz + (rng() - 0.5) * step * 0.9;
        const m = maskFn(x, z);
        if (m < 0.16) continue;
        if (rng() > m * 1.35) continue;
        list.push({
          x,
          y: terrainHeightAt(x, z) - 0.015,
          z,
          s: (0.76 + rng() * 0.62) * (0.7 + m * 0.42),
          rot: rng() * Math.PI * 2,
          col: palette[Math.floor(rng() * palette.length)],
        });
      }
    }
    if (list.length === 0) return;

    const geo = createFlowerClumpGeometry(variant);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uPlayerPos = uniforms.uPlayerPos;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute float aBladeH;
           uniform float uTime;
           uniform vec3 uPlayerPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
           float wind = sin(uTime * 1.85 + instOrigin.x * 0.18 + instOrigin.z * 0.13) * 0.08;
           transformed.x += wind * aBladeH;
           vec2 toF = instOrigin.xz - uPlayerPos.xz;
           float pd = length(toF);
           float push = (1.0 - smoothstep(0.35, 1.65, pd)) * aBladeH * 0.28;
           vec2 pdDir = pd > 0.01 ? (toF / pd) : vec2(1.0, 0.0);
           transformed.x += pdDir.x * push;
           transformed.z += pdDir.y * push;`,
        );
    };

    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = variant === 'yellow' ? 'yellowWildflowers' : 'purpleWildflowers';
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const [nx, ny, nz] = terrainNormalAt(f.x, f.z);
      normVec.set(nx, ny, nz).lerp(up, 0.65).normalize();
      qTilt.setFromUnitVectors(up, normVec);
      qYaw.setFromAxisAngle(up, f.rot);
      dummy.quaternion.copy(qTilt).multiply(qYaw);
      dummy.position.set(f.x, f.y, f.z);
      dummy.scale.setScalar(f.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(f.col);
      mesh.setColorAt(i, cTmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  };

  makeFlowerLayer('yellow', 5800, 0.9, yellowFlowerMask, [0xffffff, 0xfff1c0, 0xffe48f, 0xfff9e2]);
  makeFlowerLayer('purple', 1600, 1.25, purpleFlowerMask, [0xffffff, 0xf2c6ff, 0xffd1e8, 0xd8b4ff]);
}

/** Alpha-cutout leaf-card shrubs with outward spherical bent normals. */
export function buildLeafyBushes(
  group: THREE.Group,
  rng: () => number,
  dummy: THREE.Object3D,
  cTmp: THREE.Color,
) {
  const bushList: Array<{ x: number; y: number; z: number; sx: number; sy: number; rot: number }> =
    [];
  for (let i = 0; i < 180; i++) {
    const x = (rng() - 0.5) * 140;
    const z = (rng() - 0.5) * 140;
    if (Math.hypot(x, z) < 10.5) continue;
    if (meadowGrassFactor(x, z) < 0.72) continue;
    const s = 0.85 + rng() * 0.95;
    bushList.push({
      x,
      y: terrainHeightAt(x, z) - 0.06,
      z,
      sx: s * (0.9 + rng() * 0.35),
      sy: s * (0.8 + rng() * 0.32),
      rot: rng() * Math.PI * 2,
    });
  }
  if (bushList.length === 0) return;

  const bushGeo = createLeafyBushGeometry();
  const bushMat = new THREE.MeshStandardMaterial({
    map: createLeafClusterTexture(),
    alphaTest: 0.42,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  bushMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
    );
  };
  const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, bushList.length);
  bushMesh.castShadow = true;
  bushMesh.receiveShadow = true;
  bushMesh.name = 'leafyBushes';
  const bPalette = [0xffffff, 0xe6f2c2, 0xcce8b4, 0xf3f0c4];
  for (let i = 0; i < bushList.length; i++) {
    const b = bushList[i];
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.rot, 0);
    dummy.scale.set(b.sx, b.sy, b.sx);
    dummy.updateMatrix();
    bushMesh.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(bPalette[Math.floor(rng() * bPalette.length)]);
    bushMesh.setColorAt(i, cTmp);
  }
  bushMesh.instanceMatrix.needsUpdate = true;
  if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
  group.add(bushMesh);
}

/** Scattered 3D sandstone pebbles along dirt trails and road shoulders. */
export function buildTrailPebbles(
  group: THREE.Group,
  rng: () => number,
  dummy: THREE.Object3D,
  cTmp: THREE.Color,
) {
  const pebbles: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rot: number;
    col: number;
  }> = [];
  const pPalette = [0xb8aa96, 0x9e907c, 0xc9bca6, 0x8a7d6a];
  for (let i = 0; i < 420; i++) {
    const x = (rng() - 0.5) * 124;
    const z = (rng() - 0.5) * 124;
    const rd = roadDistance(x, z);
    const td = trailDistance(x, z);
    const onShoulder = (rd > ROAD_WIDTH * 0.4 && rd < ROAD_WIDTH * 0.88) || (td > 0.7 && td < 2.1);
    if (!onShoulder) continue;
    const s = 0.08 + rng() * 0.16;
    pebbles.push({
      x,
      y: terrainHeightAt(x, z) + s * 0.25,
      z,
      sx: s * (1.0 + rng() * 0.7),
      sy: s * (0.45 + rng() * 0.35),
      sz: s * (0.85 + rng() * 0.6),
      rot: rng() * Math.PI * 2,
      col: pPalette[Math.floor(rng() * pPalette.length)],
    });
  }
  if (pebbles.length === 0) return;

  const pebbleGeo = new THREE.IcosahedronGeometry(1, 1);
  const pebbleMat = new THREE.MeshStandardMaterial({
    map: createRockTexture(),
    roughness: 0.9,
    metalness: 0.0,
  });
  const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbles.length);
  pebbleMesh.castShadow = true;
  pebbleMesh.receiveShadow = true;
  pebbleMesh.name = 'trailPebbles';
  for (let i = 0; i < pebbles.length; i++) {
    const p = pebbles[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(p.sx, p.sy, p.sz);
    dummy.updateMatrix();
    pebbleMesh.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(p.col);
    pebbleMesh.setColorAt(i, cTmp);
  }
  pebbleMesh.instanceMatrix.needsUpdate = true;
  if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true;
  group.add(pebbleMesh);
}
