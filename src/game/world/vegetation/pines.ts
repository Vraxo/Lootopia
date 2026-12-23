import * as THREE from 'three';
import type { Collider } from '../../physics';
import { terrainHeightAt } from '../terrainHeight';
import { createBarkTexture } from '../textures';

/**
 * Builds a drooping, fluted snow-laden spruce tier geometry with vertex-colored
 * alpine teal-spruce undersides, cool periwinkle snow shadows, and bright white snow tops.
 */
function createSnowPineTierGeometry(radius: number, height: number, branches: number) {
  const geo = new THREE.ConeGeometry(radius, height, branches * 2, 4, false);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (y + height / 2) / height));
    const ang = Math.atan2(z, x);
    const lobe = Math.cos(ang * branches);
    const flare = (1 - t) * (1 - t) * 0.28;
    const radialScale = 1 + (0.24 * lobe + flare) * (1 - t * 0.85);
    x *= radialScale;
    z *= radialScale;
    y -= (0.18 + 0.14 * Math.max(0, lobe)) * height * (1 - t) * (1 - t);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const spruceDark = new THREE.Color(0x0f3b36);
  const spruceMid = new THREE.Color(0x1b5a4e);
  const snowShadow = new THREE.Color(0x8db6e4);
  const snowBright = new THREE.Color(0xf2f9ff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (py + height / 2) / height));
    const ang = Math.atan2(pz, px);
    const lobe = Math.cos(ang * branches) * 0.5 + 0.5;
    const snowAmt = Math.max(0, Math.min(1, ny * 1.15 + t * 0.42 + lobe * 0.28 - 0.18));
    tmp.copy(spruceDark).lerp(spruceMid, t * 0.75 + lobe * 0.25);
    if (snowAmt > 0.25) {
      const st = Math.min(1, (snowAmt - 0.25) / 0.52);
      const snowCol = snowShadow.clone().lerp(snowBright, Math.min(1, st * 0.85 + ny * 0.3));
      tmp.lerp(snowCol, st);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

const snowPineMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.86,
  metalness: 0.0,
});
const snowPineBarkMat = new THREE.MeshStandardMaterial({
  map: createBarkTexture(),
  color: 0x8f6b4e,
  roughness: 0.94,
});
const snowAoGeo = new THREE.CircleGeometry(1, 16);
snowAoGeo.rotateX(-Math.PI / 2);
const snowAoMat = new THREE.MeshBasicMaterial({
  color: 0x4b74a8,
  transparent: true,
  opacity: 0.22,
  depthWrite: false,
});

export function makePine(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  s: number,
) {
  const groundY = terrainHeightAt(x, z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16 * s, 0.3 * s, 2.3 * s, 7),
    new THREE.MeshStandardMaterial({ color: 0x6f4a2e, roughness: 0.95 }),
  );
  trunk.position.set(x, groundY + 1.15 * s, z);
  trunk.castShadow = true;
  group.add(trunk);
  const greens = [0x225c2e, 0x2f7539, 0x458e3f];
  for (let j = 0; j < 3; j++) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry((1.48 - j * 0.25) * s, (2.6 - j * 0.15) * s, 9),
      new THREE.MeshStandardMaterial({
        color: greens[j],
        roughness: 0.88,
      }),
    );
    cone.position.set(x, groundY + (2.05 + j * 0.9) * s, z);
    cone.rotation.y = j * 0.7;
    cone.castShadow = true;
    cone.receiveShadow = true;
    group.add(cone);
  }
  colliders.push(
    { kind: 'cylinder', x, z, r: 0.32 * s, minY: groundY, maxY: groundY + 2.3 * s },
    {
      kind: 'cylinder',
      x,
      z,
      r: 1.25 * s,
      minY: groundY + 1.9 * s,
      maxY: groundY + 4.9 * s,
    },
  );
}

export function makeSnowPine(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  s: number,
) {
  const groundY = terrainHeightAt(x, z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14 * s, 0.34 * s, 2.4 * s, 8),
    snowPineBarkMat,
  );
  trunk.position.set(x, groundY + 1.15 * s, z);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  const tiers = [
    { r: 1.72, h: 2.15, y: 1.65, b: 8, rot: 0.1 },
    { r: 1.42, h: 2.0, y: 2.55, b: 7, rot: 0.52 },
    { r: 1.08, h: 1.85, y: 3.45, b: 7, rot: 0.94 },
    { r: 0.72, h: 1.55, y: 4.3, b: 6, rot: 0.35 },
  ];
  for (const tier of tiers) {
    const mesh = new THREE.Mesh(
      createSnowPineTierGeometry(tier.r * s, tier.h * s, tier.b),
      snowPineMat,
    );
    mesh.position.set(x, groundY + tier.y * s, z);
    mesh.rotation.y = tier.rot + (x + z) * 0.1;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const ao = new THREE.Mesh(snowAoGeo, snowAoMat);
  ao.position.set(x, groundY + 0.032, z);
  ao.scale.setScalar(1.95 * s);
  group.add(ao);

  colliders.push(
    { kind: 'cylinder', x, z, r: 0.32 * s, minY: groundY, maxY: groundY + 2.2 * s },
    {
      kind: 'cylinder',
      x,
      z,
      r: 1.25 * s,
      minY: groundY + 1.8 * s,
      maxY: groundY + 5.1 * s,
    },
  );
}
