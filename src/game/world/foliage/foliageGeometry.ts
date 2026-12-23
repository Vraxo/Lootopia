import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
 * Builds a lush clustered organic shrub with outward spherical normals and rich emerald shading
 * (no floating edge-on flat card slivers!).
 */
export function createLeafyBushGeometry(): THREE.BufferGeometry {
  const rng = createRng(6161);
  const darkCol = new THREE.Color(0x0f3b0e);
  const midCol = new THREE.Color(0x236c17);
  const sunCol = new THREE.Color(0x52aa26);
  const tmp = new THREE.Color();
  const parts: THREE.BufferGeometry[] = [];

  const lobes = 5;
  for (let l = 0; l < lobes; l++) {
    const isCenter = l === 0;
    const ang = (l / (lobes - 1)) * Math.PI * 2 + 0.3;
    const dist = isCenter ? 0 : 0.34 + rng() * 0.14;
    const r = isCenter ? 0.56 : 0.38 + rng() * 0.14;
    const lx = Math.cos(ang) * dist;
    const lz = Math.sin(ang) * dist;
    const ly = isCenter ? 0.44 : 0.28 + rng() * 0.16;

    const puff = new THREE.IcosahedronGeometry(r, 2);
    const pos = puff.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let px = pos.getX(i);
      let py = pos.getY(i);
      let pz = pos.getZ(i);
      const bump = 0.88 + 0.14 * Math.sin(px * 4.5 + l * 2.1 + pz * 3.8);
      px = px * bump + lx;
      py = Math.max(-0.02, py * bump * 0.82 + ly);
      pz = pz * bump + lz;
      pos.setXYZ(i, px, py, pz);
    }
    puff.computeVertexNormals();
    const norm = puff.getAttribute('normal') as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const outLen = Math.hypot(vx, vy + 0.2, vz) || 1;
      const bx = norm.getX(i) * 0.4 + (vx / outLen) * 0.6;
      const by = norm.getY(i) * 0.4 + ((vy + 0.2) / outLen) * 0.6;
      const bz = norm.getZ(i) * 0.4 + (vz / outLen) * 0.6;
      const bLen = Math.hypot(bx, by, bz) || 1;
      norm.setXYZ(i, bx / bLen, by / bLen, bz / bLen);
      const ht = Math.max(0, Math.min(1, vy / 0.96));
      if (ht < 0.5) tmp.copy(darkCol).lerp(midCol, ht * 2);
      else tmp.copy(midCol).lerp(sunCol, (ht - 0.5) * 2);
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    puff.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(puff);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}
