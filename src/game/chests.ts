// Loot chests: press E once to open. The lid swings open over OPEN_TIME and
// two items pop out of the front, arc onto the ground, then wait for E.
import * as THREE from 'three';
import { audio } from '../audio';
import { buildPickupMesh } from './world/props';
import { terrainHeightAt } from './world/terrainHeight';
import type { LootChest, Pickup } from './types';

export const CHEST_RANGE = 2.6;
const OPEN_TIME = 0.4;
const OPEN_ANGLE = 1.9;
const ITEM_COUNT = 2;
const ITEM_DELAY = 0.2;
const ITEM_STAGGER = 0.08;
const FLIGHT_TIME = 0.55;
const ARC_HEIGHT = 0.9;

export function openChest(chest: LootChest) {
  if (chest.state !== 'closed') return;
  chest.state = 'opening';
  chest.elapsed = 0;
  chest.glow.visible = false;
  audio.play('chest', 0.8);
  for (let i = 0; i < ITEM_COUNT; i++) {
    const kind: Pickup['kind'] = Math.random() < 0.5 ? 'ammo' : 'shield';
    const mesh = buildPickupMesh(kind);
    mesh.visible = false;
    // Items land in front of the chest (the lock side), spread left and right.
    const side = i % 2 === 0 ? -1 : 1;
    const tx = chest.x + side * (0.45 + Math.random() * 0.35);
    const tz = chest.z + 1.0 + Math.random() * 0.5;
    const to = new THREE.Vector3(tx, terrainHeightAt(tx, tz) + 1, tz);
    const from = chest.root.position.clone().add(new THREE.Vector3(0, 0.95, 0));
    mesh.position.copy(from);
    chest.parent.add(mesh);
    const pickup: Pickup = {
      mesh,
      kind,
      available: false,
      phase: Math.random() * Math.PI * 2,
      transient: true,
    };
    chest.pickups.push(pickup);
    chest.launches.push({
      pickup,
      from,
      to,
      delay: ITEM_DELAY + i * ITEM_STAGGER,
    });
  }
}

/** Advance lid swings and item flights for every chest. Call once per frame. */
export function updateLootChests(chests: LootChest[], dt: number) {
  for (const chest of chests) {
    if (chest.state !== 'closed') chest.elapsed += dt;
    if (chest.state === 'opening' && chest.elapsed >= OPEN_TIME) chest.state = 'opened';
    const t = Math.min(1, chest.elapsed / OPEN_TIME);
    chest.lid.rotation.x = -OPEN_ANGLE * (1 - Math.pow(1 - t, 3));
    for (let i = chest.launches.length - 1; i >= 0; i--) {
      const launch = chest.launches[i];
      const k = (chest.elapsed - launch.delay) / FLIGHT_TIME;
      if (k < 0) continue;
      const mesh = launch.pickup.mesh;
      mesh.visible = true;
      if (k >= 1) {
        mesh.position.copy(launch.to);
        mesh.userData.baseY = launch.to.y;
        launch.pickup.available = true;
        chest.launches.splice(i, 1);
        continue;
      }
      mesh.position.lerpVectors(launch.from, launch.to, k);
      mesh.position.y += ARC_HEIGHT * 4 * k * (1 - k);
      mesh.rotation.y += dt * 6;
    }
  }
}

/** Return every chest to closed. Loot spawned by chests is removed (not revived). */
export function resetChests(chests: LootChest[]) {
  for (const chest of chests) {
    chest.state = 'closed';
    chest.elapsed = 0;
    chest.launches.length = 0;
    chest.lid.rotation.x = 0;
    chest.glow.visible = true;
  }
}
