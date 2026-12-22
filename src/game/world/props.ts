import * as THREE from 'three';
import type { Collider } from '../physics';
import type { Pickup } from '../types';
import { terrainHeightAt } from './terrainHeight';

export function makeLootChest(group: THREE.Group, colliders: Collider[], x: number, z: number) {
  const groundY = terrainHeightAt(x, z);
  const chest = new THREE.Group();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.68, 0.78),
    new THREE.MeshStandardMaterial({ color: 0x95603a, roughness: 0.6, metalness: 0.12 }),
  );
  box.position.y = 0.46;
  box.castShadow = true;
  chest.add(box);
  const lid = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 0.23, 0.83),
    new THREE.MeshStandardMaterial({ color: 0xc18743, roughness: 0.5, metalness: 0.2 }),
  );
  lid.position.y = 0.9;
  lid.castShadow = true;
  chest.add(lid);
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.78, 0.86),
    new THREE.MeshStandardMaterial({ color: 0xe4cf79, metalness: 0.4, roughness: 0.35 }),
  );
  stripe.position.y = 0.59;
  chest.add(stripe);
  const glow = new THREE.PointLight(0xffd36a, 1.3, 4);
  glow.position.y = 1.2;
  chest.add(glow);
  chest.position.set(x, groundY + 0.05, z);
  group.add(chest);
  colliders.push({
    kind: 'box',
    x,
    z,
    halfX: 0.62,
    halfZ: 0.42,
    yaw: 0,
    minY: groundY,
    maxY: groundY + 1.05,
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
