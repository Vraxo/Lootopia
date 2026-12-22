import * as THREE from 'three';
import { audio } from '../audio';
import type { CharacterFactory } from './characters';
import { clamp, distance } from './math';
import type { PhysicsWorld } from './physics';
import type { Actor, Pickup } from './types';

export interface CombatHost {
  active: boolean;
  player: Actor | null;
  actors: Actor[];
  characters: CharacterFactory;
  physics: PhysicsWorld | null;
  scene: THREE.Scene;
  aim: THREE.Vector3;
  camera: THREE.PerspectiveCamera;
  yaw: number;
  cameraPitch: number;
  aiming: boolean;
  fireHeld: boolean;
  weapon: number;
  ammo: number;
  reserve: number;
  shotgunAmmo: number;
  shotgunReserve: number;
  potions: number;
  lastShot: number;
  elims: number;
  shield: number;
  pickups: Pickup[];
  networkSend: ((message: Record<string, unknown>) => void) | null;
  onEvent: (kind: 'hit' | 'elim' | 'damage' | 'reload' | 'storm', message: string) => void;
  syncHUD(): void;
  finish(won: boolean): void;
  updateElimUI(): void;
}

export function selectWeapon(host: CombatHost, slot: number) {
  host.weapon = slot;
  if (host.player) host.characters.setWeaponVisual(host.player, slot);
  document
    .querySelectorAll('.weapon-slot')
    .forEach((el, i) => el.classList.toggle('active', i === slot));
  const ammo = document.getElementById('ammo-count'),
    reserve = document.getElementById('reserve-count');
  if (ammo)
    ammo.textContent =
      slot === 0
        ? String(host.ammo)
        : slot === 1
          ? String(host.shotgunAmmo)
          : slot === 2
            ? String(host.potions)
            : '—';
  if (reserve)
    reserve.textContent =
      slot === 0 ? String(host.reserve) : slot === 1 ? String(host.shotgunReserve) : '—';
  // Fortnite-style selected-item readout + per-slot counts. Every
  // ammo/potion mutation funnels back through selectWeapon(), so
  // refreshing the counts here keeps the whole hotbar in sync.
  const names = ['STRIKER AR', 'TACTICAL', 'SHIELD POTION', 'EMPTY SLOT', 'EMPTY SLOT'];
  const readoutName = document.getElementById('readout-name');
  if (readoutName) readoutName.textContent = names[slot] ?? '';
  document.getElementById('hotbar-readout')?.classList.toggle('no-reserve', slot >= 2);
  const counts = [host.ammo, host.shotgunAmmo, host.potions];
  document.querySelectorAll<HTMLElement>('[data-count-for]').forEach((el) => {
    const i = Number(el.dataset.countFor);
    if (counts[i] !== undefined) el.textContent = String(counts[i]);
  });
}
export function reload(host: CombatHost) {
  if (host.weapon === 0 && host.ammo < 30 && host.reserve > 0) {
    const amount = Math.min(30 - host.ammo, host.reserve);
    host.ammo += amount;
    host.reserve -= amount;
  } else if (host.weapon === 1 && host.shotgunAmmo < 8 && host.shotgunReserve > 0) {
    const amount = Math.min(8 - host.shotgunAmmo, host.shotgunReserve);
    host.shotgunAmmo += amount;
    host.shotgunReserve -= amount;
  } else return;
  if (host.player) host.characters.dipWeapon(host.player);
  host.onEvent('reload', 'RELOADED');
  selectWeapon(host, host.weapon);
}
export function shoot(host: CombatHost) {
  if (!host.active || !host.player || host.weapon >= 2) return;
  const now = performance.now();
  if (now - host.lastShot < (host.weapon === 0 ? 140 : 650)) return;
  host.lastShot = now;
  if (host.weapon === 0) {
    if (host.ammo <= 0) {
      host.onEvent('reload', 'OUT OF AMMO · PRESS R');
      return;
    }
    host.ammo--;
  } else {
    if (host.shotgunAmmo <= 0) {
      host.onEvent('reload', 'OUT OF AMMO · PRESS R');
      return;
    }
    host.shotgunAmmo--;
  }
  selectWeapon(host, host.weapon);
  const origin = host.player.root.position,
    eye = new THREE.Vector3(origin.x, origin.y + 1.08, origin.z),
    viewDirection = host.camera.getWorldDirection(new THREE.Vector3()),
    sightPoint = host.camera.position.clone().addScaledVector(viewDirection, 120);
  host.aim.copy(sightPoint.sub(eye).normalize());
  const shotYaw = Math.atan2(host.aim.x, host.aim.z),
    shotPitch = Math.asin(clamp(host.aim.y, -1, 1)),
    maxRange = host.weapon === 0 ? 67 : 27;
  let target: Actor | null = null;
  let best = maxRange;
  for (const actor of host.actors) {
    if (!actor.alive || actor === host.player || actor.remote) continue;
    const toTarget = new THREE.Vector3(
        actor.root.position.x,
        actor.root.position.y + 1.02,
        actor.root.position.z,
      ).sub(eye),
      along = toTarget.dot(host.aim);
    if (along < 1 || along > maxRange) continue;
    const perpendicular = toTarget.addScaledVector(host.aim, -along).length();
    const hitRadius = host.aiming
      ? host.weapon === 0
        ? 1.05
        : 2.1
      : host.weapon === 0
        ? 1.4
        : 2.5;
    if (perpendicular < hitRadius && along < best) {
      best = along;
      target = actor;
    }
  }
  // Cover blocks shots: world geometry hit before the candidate
  // actor turns the shot into an impact on the obstacle.
  let wallDist: number | null = null;
  if (target) {
    wallDist = host.physics!.raycast(eye, host.aim, best);
    if (wallDist !== null) target = null;
  }
  const muzzlePos = new THREE.Vector3();
  const flashPos = host.characters.getMuzzleWorld(host.player, muzzlePos)
    ? muzzlePos
    : new THREE.Vector3(
        origin.x + host.aim.x * 1.2,
        origin.y + 1.25 + host.aim.y * 1.2,
        origin.z + host.aim.z * 1.2,
      );
  host.characters.kickWeapon(host.player);
  const beamLen = target
    ? Math.min(best, 12)
    : wallDist !== null
      ? Math.min(Math.max(wallDist - 0.4, 1.5), 12)
      : 12;
  makeMuzzle(host, flashPos, host.aim, true, host.weapon === 1, 1, beamLen);
  if (target) {
    audio.play('impact', 0.42);
    const damage = host.weapon === 0 ? 26 : 70;
    target.health -= damage;
    host.onEvent('hit', '');
    if (target.health <= 0) {
      target.alive = false;
      target.root.visible = false;
      host.elims++;
      host.onEvent('elim', `${target.name} ELIMINATED`);
      host.updateElimUI();
      if (host.actors.filter((a) => a.bot && a.alive).length === 0 && !host.networkSend)
        host.finish(true);
    }
  }
  host.networkSend?.({ type: 'shoot', yaw: shotYaw, pitch: shotPitch, weapon: host.weapon });
  host.syncHUD();
}
export function makeMuzzle(
  host: { scene: THREE.Scene },
  pos: THREE.Vector3,
  dir: THREE.Vector3,
  audible = true,
  shotgun = false,
  volume = 1,
  length = 12,
) {
  if (audible) audio.playGunshot(shotgun, volume);
  const flash = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xffeab0 }),
  );
  flash.position.copy(pos);
  host.scene.add(flash);
  setTimeout(() => {
    host.scene.remove(flash);
    flash.geometry.dispose();
    (flash.material as THREE.Material).dispose();
  }, 70);
  const end = pos.clone().addScaledVector(dir, length);
  const geom = new THREE.BufferGeometry().setFromPoints([pos, end]);
  const beam = new THREE.Line(
    geom,
    new THREE.LineBasicMaterial({ color: 0xffd868, transparent: true, opacity: 0.5 }),
  );
  host.scene.add(beam);
  setTimeout(() => {
    host.scene.remove(beam);
    geom.dispose();
    (beam.material as THREE.Material).dispose();
  }, 70);
}
export function usePotion(host: CombatHost) {
  if (host.weapon !== 2) return;
  if (host.potions <= 0) {
    host.onEvent('damage', 'NO SHIELD POTIONS LEFT');
    return;
  }
  if (host.shield >= 100) {
    host.onEvent('damage', 'SHIELD IS FULL');
    return;
  }
  host.shield = Math.min(100, host.shield + 50);
  host.potions--;
  host.onEvent('reload', 'SHIELD +50');
  selectWeapon(host, 0);
  host.syncHUD();
}
export function collectPickup(host: CombatHost) {
  if (!host.player) return;
  const p = host.player.root.position;
  let chosen: Pickup | null = null,
    best = 3.1;
  for (const pickup of host.pickups) {
    if (!pickup.available) continue;
    const d = distance(p, pickup.mesh.position);
    if (d < best) {
      best = d;
      chosen = pickup;
    }
  }
  if (!chosen) return;
  if (chosen.kind === 'ammo') {
    if (host.shotgunReserve >= 48) {
      host.onEvent('damage', 'SHOTGUN AMMO IS FULL');
      return;
    }
    host.shotgunReserve = Math.min(48, host.shotgunReserve + 12);
    host.onEvent('reload', 'TACTICAL AMMO +12');
  } else {
    if (host.potions >= 2) {
      host.onEvent('damage', 'SHIELD POUCH IS FULL');
      return;
    }
    host.potions++;
    host.onEvent('reload', 'SHIELD POTION +1');
  }
  chosen.available = false;
  chosen.mesh.visible = false;
  selectWeapon(host, host.weapon);
  host.syncHUD();
}
export function updatePickupPrompt(host: CombatHost) {
  const hint = document.getElementById('pickup-hint');
  if (!hint) return;
  let nearest: Pickup | null = null,
    range = 3.1;
  if (host.active && host.player) {
    for (const pickup of host.pickups) {
      if (!pickup.available) continue;
      const d = distance(host.player.root.position, pickup.mesh.position);
      if (d < range) {
        range = d;
        nearest = pickup;
      }
    }
  }
  hint.classList.toggle('hidden', !nearest);
  if (nearest)
    hint.textContent = `E · PICK UP ${nearest.kind === 'ammo' ? 'TACTICAL AMMO' : 'SHIELD POTION'}`;
}
