import * as THREE from 'three';
import {
  createRng,
  meadowGrassFactor,
  purpleFlowerMask,
  ROAD_WIDTH,
  roadDistance,
  TERRAIN_HALF_SIZE,
  TERRAIN_SIZE,
  terrainHeightAt,
  terrainNormalAt,
  trailDistance,
  yellowFlowerMask,
} from './terrainHeight';
import { createLeafClusterTexture, createRockTexture } from './textures';

export interface FoliageSystem {
  update: (elapsed: number, playerPos: THREE.Vector3 | null) => void;
}

const HEIGHT_SCALE = 3.0; // max terrain height ~2.36m, fits cleanly in [0..255] with ~1.2cm precision

/**
 * Bakes a 256×256 RGBA terrain DataTexture once at load time so the GPU grass clipmap
 * samples exact world height and biome masks in a single texture fetch:
 *   R = terrain height / HEIGHT_SCALE
 *   G = meadow grass density mask
 *   B = yellow buttercup mask
 *   A = lavender wildflower mask
 */
function createTerrainDataTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let iz = 0; iz < size; iz++) {
    const z = -TERRAIN_HALF_SIZE + (iz / (size - 1)) * TERRAIN_SIZE;
    for (let ix = 0; ix < size; ix++) {
      const x = -TERRAIN_HALF_SIZE + (ix / (size - 1)) * TERRAIN_SIZE;
      const off = (iz * size + ix) * 4;
      const h = Math.max(0, Math.min(1, terrainHeightAt(x, z) / HEIGHT_SCALE));
      const g = Math.max(0, Math.min(1, meadowGrassFactor(x, z)));
      const y = Math.max(0, Math.min(1, yellowFlowerMask(x, z)));
      const p = Math.max(0, Math.min(1, purpleFlowerMask(x, z)));
      data[off] = Math.round(h * 255);
      data[off + 1] = Math.round(g * 255);
      data[off + 2] = Math.round(y * 255);
      data[off + 3] = Math.round(p * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds an ultra-slender 3-blade curved grass tuft geometry with `aBladeH` in [0, 1]
 * for feathery, naturalistic meadow coverage (matching Fortnite Chapter 4 silhouettes).
 */
function createSlenderGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const bladeH: number[] = [];
  const indices: number[] = [];

  const bladeCount = 3;
  const segs = 3;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + 0.35;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ox = cos * 0.055;
    const oz = sin * 0.055;
    const tx = -sin;
    const tz = cos;
    const baseW = 0.032 + (b % 2) * 0.008;
    const height = 0.34 + (b % 3) * 0.085;
    const droop = 0.14 + (b % 2) * 0.075;

    const baseVertex = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = baseW * (1 - t * 0.92);
      const bend = droop * t * t;
      const cx = ox + cos * bend;
      const cy = height * t * (1 - 0.1 * t * t);
      const cz = oz + sin * bend;

      if (s < segs) {
        positions.push(cx - tx * w, cy, cz - tz * w);
        normals.push(0, 1, 0);
        bladeH.push(t);
        positions.push(cx + tx * w, cy, cz + tz * w);
        normals.push(0, 1, 0);
        bladeH.push(t);
      } else {
        positions.push(cx, cy, cz);
        normals.push(0, 1, 0);
        bladeH.push(1.0);
      }
    }

    for (let s = 0; s < segs - 1; s++) {
      const i0 = baseVertex + s * 2;
      indices.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
    }
    const lastRow = baseVertex + (segs - 1) * 2;
    indices.push(lastRow, lastRow + 1, lastRow + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aBladeH', new THREE.Float32BufferAttribute(bladeH, 1));
  geo.setIndex(indices);
  return geo;
}

/** Stylized wildflower clump geometry using MeshStandardMaterial so it receives real shadows. */
function createFlowerClumpGeometry(variant: 'yellow' | 'purple'): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const heightAttr: number[] = [];
  const indices: number[] = [];

  const blooms = variant === 'yellow' ? 5 : 4;
  const stemCol = new THREE.Color(variant === 'yellow' ? 0x3a6e24 : 0x316228);
  const centerCol = new THREE.Color(variant === 'yellow' ? 0xd98a18 : 0xe9b8f5);
  const petalCol = new THREE.Color(variant === 'yellow' ? 0xf6df56 : 0xd07ee8);

  for (let i = 0; i < blooms; i++) {
    const a = (i / blooms) * Math.PI * 2 + 0.35;
    const dist = variant === 'yellow' ? 0.14 + (i % 2) * 0.08 : 0.11 + (i % 2) * 0.07;
    const bx = Math.cos(a) * dist;
    const bz = Math.sin(a) * dist;
    const h = (variant === 'yellow' ? 0.32 : 0.4) + (i % 3) * 0.08;

    const sw = 0.015;
    const sv = positions.length / 3;
    positions.push(bx - sw, 0, bz, bx + sw, 0, bz, bx - sw * 0.7, h, bz, bx + sw * 0.7, h, bz);
    for (let k = 0; k < 4; k++) {
      colors.push(stemCol.r, stemCol.g, stemCol.b);
      heightAttr.push(k < 2 ? 0.0 : 0.9);
    }
    indices.push(sv, sv + 1, sv + 2, sv + 1, sv + 3, sv + 2);

    const petals = variant === 'yellow' ? 6 : 5;
    const rOuter = variant === 'yellow' ? 0.125 + (i % 2) * 0.032 : 0.098 + (i % 2) * 0.025;
    const tiltX = Math.cos(a) * 0.25;
    const tiltZ = Math.sin(a) * 0.25;
    const cv = positions.length / 3;
    positions.push(bx, h + 0.012, bz);
    colors.push(centerCol.r, centerCol.g, centerCol.b);
    heightAttr.push(1.0);

    for (let p = 0; p < petals; p++) {
      const pa = (p / petals) * Math.PI * 2;
      const px = bx + Math.cos(pa) * rOuter;
      const pz = bz + Math.sin(pa) * rOuter;
      const py = h + 0.038 + Math.cos(pa) * tiltX * rOuter + Math.sin(pa) * tiltZ * rOuter;
      positions.push(px, py, pz);
      colors.push(petalCol.r, petalCol.g, petalCol.b);
      heightAttr.push(1.0);
    }
    for (let p = 0; p < petals; p++) {
      indices.push(cv, cv + 1 + p, cv + 1 + ((p + 1) % petals));
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aBladeH', new THREE.Float32BufferAttribute(heightAttr, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a lush spherical leaf-card bush geometry with outward-bent normals
 * (matches the iconic round leafy bush in Fortnite Chapter 4!).
 */
function createLeafyBushGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rng = createRng(6161);
  const darkCol = new THREE.Color(0x285420);
  const midCol = new THREE.Color(0x4f892f);
  const sunCol = new THREE.Color(0x90be45);
  const tmp = new THREE.Color();

  const cardCount = 22;
  const centerY = 0.56;
  const dummy = new THREE.Object3D();
  const v = new THREE.Vector3();

  for (let i = 0; i < cardCount; i++) {
    // Fibonacci sphere distribution for uniform lush volume from every viewing angle
    const phi = Math.acos(1 - (2 * (i + 0.5)) / cardCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const rad = 0.24 + rng() * 0.22;
    const cx = Math.sin(phi) * Math.cos(theta) * rad * 1.15;
    const cy = Math.max(0.18, centerY + Math.cos(phi) * rad * 0.92);
    const cz = Math.sin(phi) * Math.sin(theta) * rad * 1.15;

    dummy.position.set(cx, cy, cz);
    dummy.lookAt(cx * 2, cy + (cy - centerY) * 1.5, cz * 2);
    dummy.rotateZ(rng() * Math.PI * 2);
    dummy.updateMatrix();

    const s = 0.42 + rng() * 0.22;
    const baseIdx = positions.length / 3;
    const corners: Array<[number, number, number, number]> = [
      [-s, -s, 0, 0],
      [s, -s, 1, 0],
      [-s, s, 0, 1],
      [s, s, 1, 1],
    ];
    for (const [lx, ly, u, uvY] of corners) {
      v.set(lx, ly, 0).applyMatrix4(dummy.matrix);
      positions.push(v.x, v.y, v.z);
      // Outward spherical bent normal for silky sunlit shading wrap
      const nx = v.x;
      const ny = Math.max(0.15, v.y - centerY * 0.5);
      const nz = v.z;
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);
      uvs.push(u, uvY);

      const ht = Math.max(0, Math.min(1, v.y / 1.18));
      if (ht < 0.5) tmp.copy(darkCol).lerp(midCol, ht * 2);
      else tmp.copy(midCol).lerp(sunCol, (ht - 0.5) * 2);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 1, baseIdx + 3, baseIdx + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds:
 *  - Dense shadow-receiving GPU grass clipmap (~76,800 slender blades following the player)
 *  - Shadow-receiving buttercup yellow & lavender wildflower drifts
 *  - Alpha-cutout leaf-card shrubs with outward spherical normals
 *  - Scattered 3D sandstone pebbles along dirt trails and road shoulders
 */
export function buildFoliage(group: THREE.Group): FoliageSystem {
  const rng = createRng(202604);
  const terrainDataTex = createTerrainDataTexture();
  const uTime = { value: 0 };
  const uPlayerPos = { value: new THREE.Vector3(0, -100, 0) };
  const uCenterXZ = { value: new THREE.Vector2(0, 0) };

  // -------------------------------------------------------------------------
  // 1) SHADOW-RECEIVING CAMERA-CENTERED GRASS CLIPMAP (160×160 = 25,600 tufts = 76,800 blades!)
  // -------------------------------------------------------------------------
  const GRID = 160;
  const PATCH_SIZE = 44.0;
  const PATCH_HALF = PATCH_SIZE * 0.5;
  const CELL = PATCH_SIZE / GRID;
  const TUFTS = GRID * GRID;

  const gridOffsets = new Float32Array(TUFTS * 4); // x, z, scale, rot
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
    shader.uniforms.uTime = uTime;
    shader.uniforms.uPlayerPos = uPlayerPos;
    shader.uniforms.uCenterXZ = uCenterXZ;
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
         // Toroidal wrap keeps maximum blade density centered right around the player
         vec2 rel = mod(aGrid.xy - uCenterXZ + uPatchHalf, uPatchSize) - uPatchHalf;
         vec2 wXZ = uCenterXZ + rel;
         vec2 tUv = (wXZ / uTerrainSize) + 0.5;
         vec4 data = texture2D(uDataMap, clamp(tUv, 0.0, 1.0));

         float mask = data.g;
         float edgeFade = 1.0 - smoothstep(uPatchHalf * 0.62, uPatchHalf * 0.98, length(rel));
         float hScale = aGrid.z * smoothstep(0.18, 0.48, mask) * edgeFade;

         // Rotate local blade tuft randomly around Y
         float cs = cos(aGrid.w);
         float sn = sin(aGrid.w);
         vec3 p = position * hScale;
         vec3 rotP = vec3(p.x * cs - p.z * sn, p.y, p.x * sn + p.z * cs);

         // Rolling wind wave sweeping across the meadow
         float windPhase = uTime * 1.65 + wXZ.x * 0.19 + wXZ.y * 0.14;
         float gust = sin(windPhase) * 0.65 + sin(windPhase * 2.4 + wXZ.y * 0.35) * 0.35;
         float sway = gust * 0.11 * aBladeH * aBladeH * hScale;

         // Subtle player push-aside interaction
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
         // Naturalistic Fortnite Chapter 4 olive-emerald roots -> warm sunlit sage/golden tips
         float macro = sin(vGrassXZ.x * 0.09 + 1.2) * cos(vGrassXZ.y * 0.08 - 0.5) * 0.5 + 0.5;
         vec3 rootCol = mix(vec3(0.055, 0.145, 0.032), vec3(0.075, 0.165, 0.035), macro);
         vec3 midCol  = mix(vec3(0.115, 0.275, 0.048), vec3(0.185, 0.315, 0.055), macro);
         vec3 tipCol  = mix(vec3(0.26, 0.42, 0.075), vec3(0.42, 0.46, 0.095), macro);
         // Subtle golden-tan grass tips matching the warm field in 1402-02-26-3.png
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

  // -------------------------------------------------------------------------
  // 2) SHADOW-RECEIVING WILDFLOWERS (buttercup yellow & lavender-pink)
  // -------------------------------------------------------------------------
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const normVec = new THREE.Vector3();
  const qTilt = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const cTmp = new THREE.Color();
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
      shader.uniforms.uTime = uTime;
      shader.uniforms.uPlayerPos = uPlayerPos;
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

  // -------------------------------------------------------------------------
  // 3) ALPHA-CUTOUT LEAF-CARD BUSHES (outward spherical bent normals)
  // -------------------------------------------------------------------------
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
  if (bushList.length > 0) {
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

  // -------------------------------------------------------------------------
  // 4) SCATTERED 3D TRAIL & ROADSIDE PEBBLES (like 1402-02-26-3.png foreground!)
  // -------------------------------------------------------------------------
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
  if (pebbles.length > 0) {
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

  return {
    update(elapsed: number, playerPos: THREE.Vector3 | null) {
      uTime.value = elapsed;
      if (playerPos) {
        uPlayerPos.value.copy(playerPos);
        uCenterXZ.value.set(playerPos.x, playerPos.z);
      }
    },
  };
}
