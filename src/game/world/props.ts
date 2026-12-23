import * as THREE from 'three';
import type { Collider } from '../physics';
import type { Pickup } from '../types';
import { terrainHeightAt } from './terrainHeight';
import { createWoodTexture } from './textures';

const chestWoodTex = createWoodTexture();

/**
 * Returns the chest resting surface height, accounting for raised POI dirt pads
 * (radius 12, top y = 0.325) so chests inside villages never sink into the pad.
 */
function chestSurfaceY(x: number, z: number): number {
  const groundY = terrainHeightAt(x, z);
  const poiCenters: Array<[number, number]> = [
    [-31, -19],
    [31, 20],
    [4, -39],
    [-34, 34],
  ];
  for (const [px, pz] of poiCenters) {
    if (Math.hypot(x - px, z - pz) < 12.1) return Math.max(groundY, 0.325);
  }
  return groundY;
}

/**
 * Grounded stylized golden Fortnite-style loot chest (base sits flush on terrain —
 * fixes the floating box look from earlier builds).
 */
export function makeLootChest(group: THREE.Group, colliders: Collider[], x: number, z: number) {
  const groundY = chestSurfaceY(x, z);
  const chest = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    map: chestWoodTex,
    color: 0xb56d2a,
    roughness: 0.58,
    metalness: 0.14,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x3b3835,
    roughness: 0.45,
    metalness: 0.65,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf7c948,
    emissive: 0x8f5d00,
    emissiveIntensity: 0.42,
    roughness: 0.28,
    metalness: 0.72,
  });

  // Lower timber chest base resting cleanly at y = 0
  const baseH = 0.56;
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.16, baseH, 0.76), bodyMat);
  box.position.y = baseH / 2;
  box.castShadow = true;
  box.receiveShadow = true;
  chest.add(box);

  // Curved barrel-top lid
  const lidGeo = new THREE.CylinderGeometry(0.39, 0.39, 1.18, 12, 1, false, 0, Math.PI);
  lidGeo.rotateZ(Math.PI / 2);
  const lid = new THREE.Mesh(lidGeo, bodyMat);
  lid.position.y = baseH;
  lid.castShadow = true;
  lid.receiveShadow = true;
  chest.add(lid);

  // Forged metal rim & side straps wrapping the lid and base
  const rim = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.08, 0.82), goldMat);
  rim.position.y = baseH;
  rim.castShadow = true;
  chest.add(rim);

  for (const sx of [-0.46, 0.46]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.09, baseH + 0.02, 0.8), ironMat);
    strap.position.set(sx, baseH / 2, 0);
    chest.add(strap);

    const lidStrap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.41, 0.41, 0.09, 12, 1, false, 0, Math.PI),
      ironMat,
    );
    lidStrap.rotation.z = Math.PI / 2;
    lidStrap.position.set(sx, baseH, 0);
    chest.add(lidStrap);
  }

  // Glowing golden front clasp & warm seam
  const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.09), goldMat);
  lockPlate.position.set(0, baseH - 0.02, 0.4);
  chest.add(lockPlate);

  const glow = new THREE.PointLight(0xffcb52, 2.2, 5.5);
  glow.position.set(0, 0.9, 0.2);
  chest.add(glow);

  // Subtle grounded golden shimmer ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.68, 0.82, 28),
    new THREE.MeshBasicMaterial({
      color: 0xfad256,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  chest.add(ring);

  // Sink slightly (-0.03) so slopes never leave an air gap beneath the corner
  chest.position.set(x, groundY - 0.03, z);
  group.add(chest);
  colliders.push({
    kind: 'box',
    x,
    z,
    halfX: 0.62,
    halfZ: 0.42,
    yaw: 0,
    minY: groundY,
    maxY: groundY + 0.98,
  });
}

export function makePickup(
  group: THREE.Group,
  pickups: Pickup[],
  x: number,
  z: number,
  kind: 'ammo' | 'shield',
) {
  const mesh = new THREE.Group();
  const color = kind === 'ammo' ? 0xffc35e : 0x63c9ff;
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.34, 1),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.42,
      metalness: 0.3,
      roughness: 0.28,
    }),
  );
  core.castShadow = true;
  mesh.add(core);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.035, 6, 24),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 }),
  );
  ring.rotation.x = Math.PI / 2;
  mesh.add(ring);
  const light = new THREE.PointLight(color, 1.6, 5);
  mesh.add(light);
  const groundY = terrainHeightAt(x, z);
  mesh.position.set(x, groundY + 1, z);
  mesh.userData.baseY = groundY + 1;
  group.add(mesh);
  pickups.push({ mesh, kind, available: true, phase: Math.random() * Math.PI * 2 });
}
