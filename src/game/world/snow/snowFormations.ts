import * as THREE from 'three';

/** Smoothly sculpted snowdrift with cool periwinkle shadowed base -> bright white sunlit crest. */
export function createSnowDriftGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 18, 12);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const baseCol = new THREE.Color(0xa6c5e8);
  const topCol = new THREE.Color(0xf6fbff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const wave = 0.92 + 0.1 * Math.sin(x * 3.1 + z * 2.4);
    x *= wave;
    z *= wave;
    y = Math.max(-0.18, y * wave);
    pos.setXYZ(i, x, y, z);
    const t = Math.max(0, Math.min(1, (y + 0.12) / 1.05));
    tmp.copy(baseCol).lerp(topCol, t);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dramatic Fortnite Chapter 4 glacial ice monolith geometry:
 * faceted deep-cobalt lower base transitioning to luminous cerulean walls.
 */
export function createGlacierCliffGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.76, 1.08, 1.0, 7, 4);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i) + 0.5;
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const facet = 0.88 + 0.18 * Math.sin(ang * 3 + seed) + 0.08 * Math.cos(y * 5.2 + seed);
    x *= facet;
    z *= facet * 0.65;
    const ySlant = y + (y > 0.85 ? Math.sin(ang + seed) * 0.08 : 0);
    pos.setXYZ(i, x, ySlant, z);
  }
  geo.computeVertexNormals();
  const cols = new Float32Array(pos.count * 3);
  const deepCobalt = new THREE.Color(0x1158b8);
  const midCerulean = new THREE.Color(0x2d8ee6);
  const topFrost = new THREE.Color(0xa6e0ff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, pos.getY(i)));
    if (t < 0.55) tmp.copy(deepCobalt).lerp(midCerulean, t / 0.55);
    else tmp.copy(midCerulean).lerp(topFrost, (t - 0.55) / 0.45);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** Dark alpine basalt boulder heavily dusted with crisp snow on upward faces. */
export function createSnowRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 0.86 + 0.16 * Math.sin(x * 3.1 + z * 2.5) + 0.08 * Math.cos(y * 4.2 - x * 1.9);
    pos.setXYZ(i, x * n * 1.15, y * n * 0.72, z * n);
  }
  geo.computeVertexNormals();
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const basaltDark = new THREE.Color(0x3a4352);
  const basaltMid = new THREE.Color(0x5a6575);
  const snowCap = new THREE.Color(0xeef6ff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const hT = Math.max(0, Math.min(1, (pos.getY(i) + 0.6) / 1.2));
    tmp.copy(basaltDark).lerp(basaltMid, hT);
    const cap = Math.max(0, Math.min(1, (ny - 0.45) / 0.25));
    tmp.lerp(snowCap, cap * 0.94);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}
