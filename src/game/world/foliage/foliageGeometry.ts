import * as THREE from 'three';
import {
  createRng,
  meadowGrassFactor,
  purpleFlowerMask,
  TERRAIN_HALF_SIZE,
  TERRAIN_SIZE,
  terrainHeightAt,
  yellowFlowerMask,
} from '../terrainHeight';

export const HEIGHT_SCALE = 3.0; // max terrain height ~2.36m, fits cleanly in [0..255] with ~1.2cm precision

/**
 * Bakes a 256×256 RGBA terrain DataTexture once at load time so the GPU grass clipmap
 * samples exact world height and biome masks in a single texture fetch:
 *   R = terrain height / HEIGHT_SCALE
 *   G = meadow grass density mask
 *   B = yellow buttercup mask
 *   A = lavender wildflower mask
 */
export function createTerrainDataTexture(): THREE.DataTexture {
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
export function createSlenderGrassTuftGeometry(): THREE.BufferGeometry {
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
export function createFlowerClumpGeometry(variant: 'yellow' | 'purple'): THREE.BufferGeometry {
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
export function createLeafyBushGeometry(): THREE.BufferGeometry {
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
