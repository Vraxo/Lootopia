import * as THREE from 'three';
import { audio } from '../audio';
import { $$, findEl, setHidden } from '../engine/core/dom';
import { basicMaterial } from '../engine/render/mesh';
import { applySlideSpread } from '../shared/slideKick';
import { applySpread, spreadRadius } from './spread';
import type { CharacterFactory } from './characters';
import { clamp, distance } from './math';
import type { PhysicsWorld } from './physics';
import type { Actor, LootChest, Pickup } from './types';
import { CHEST_RANGE, openChest } from './chests';
import { ammoOf, reserveOf, setAmmo, setReserve, weaponDef, type AmmoState } from './weapons';

export interface CombatHost extends AmmoState {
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
  /** 0 = hip, 1 = fully aimed; rises over the weapon's ADS time. */
  adsAmount: number;
  /** Seconds left on the current reload, 0 when not reloading. */
  reloadRemaining: number;
  fireHeld: boolean;
  weapon: number;
  lastShot: number;
  elims: number;
  shield: number;
  pickups: Pickup[];
  chests: LootChest[];
  networkSend: ((message: Record<string, unknown>) => void) | null;
  onEvent: (kind: 'hit' | 'elim' | 'damage' | 'reload' | 'storm', message: string) => void;
  syncHUD(): void;
  finish(won: boolean): void;
  updateElimUI(): void;
}

export function selectWeapon(host: CombatHost, slot: number) {
  // Swapping weapons cancels a reload in progress.
  if (slot !== host.weapon) host.reloadRemaining = 0;
  host.weapon = slot;
  const def = weaponDef(slot);
  if (host.player) host.characters.setWeaponVisual(host.player, slot);
  $$('.weapon-slot').forEach((el, i) => el.classList.toggle('active', i === slot));
  const ammo = document.getElementById('ammo-count'),
    reserve = document.getElementById('reserve-count');
  if (ammo) ammo.textContent = def.kind === 'empty' ? '—' : String(ammoOf(host, slot));
  if (reserve) reserve.textContent = def.kind === 'firearm' ? String(reserveOf(host, slot)) : '—';
  // Fortnite-style selected-item readout + per-slot counts. Every
  // ammo/potion mutation funnels back through selectWeapon(), so
  // refreshing the counts here keeps the whole hotbar in sync.
  const readoutName = document.getElementById('readout-name');
  if (readoutName) readoutName.textContent = def.name;
  document.getElementById('hotbar-readout')?.classList.toggle('no-reserve', slot >= 2);
  $$<HTMLElement>('[data-count-for]').forEach((el) => {
    const i = Number(el.dataset.countFor);
    if (i >= 0 && i < 3) el.textContent = String(ammoOf(host, i));
  });
}
/** Start a timed reload. Ammo is moved into the magazine when the reload completes. */
export function reload(host: CombatHost) {
  const def = weaponDef(host.weapon);
  if (def.kind !== 'firearm' || host.reloadRemaining > 0) return;
  const loaded = ammoOf(host, host.weapon),
    reserve = reserveOf(host, host.weapon);
  if (loaded >= def.capacity || reserve <= 0) return;
  host.reloadRemaining = def.reloadTime;
  if (host.player) host.characters.dipWeapon(host.player);
  host.onEvent('reload', 'RELOADING');
}

function finishReload(host: CombatHost) {
  const def = weaponDef(host.weapon);
  const loaded = ammoOf(host, host.weapon),
    reserve = reserveOf(host, host.weapon);
  const amount = Math.max(0, Math.min(def.capacity - loaded, reserve));
  setAmmo(host, host.weapon, loaded + amount);
  setReserve(host, host.weapon, reserve - amount);
  host.onEvent('reload', 'RELOADED');
  selectWeapon(host, host.weapon);
}

/** Advance the reload timer and ease ADS in and out. Call once per frame. */
export function updateAimTimers(host: CombatHost, dt: number) {
  if (host.reloadRemaining > 0) {
    host.reloadRemaining = Math.max(0, host.reloadRemaining - dt);
    if (host.reloadRemaining === 0) finishReload(host);
  }
  const def = weaponDef(host.weapon);
  const target = host.aiming ? 1 : 0;
  // Raising takes the weapon's ADS time; lowering is quick.
  const rate =
    target > host.adsAmount ? (def.adsTime > 0 ? 1 / def.adsTime : Infinity) : 1 / ADS_RELEASE_TIME;
  const step = rate * dt;
  const diff = target - host.adsAmount;
  host.adsAmount += Math.max(-step, Math.min(step, diff));
}

/** Seconds to lower the sights again when aiming stops. */
const ADS_RELEASE_TIME = 0.12;
// Scratch vectors for shoot(): reused across calls (shoot is never re-entered
// mid-call, and makeMuzzle copies the vectors it is handed), so firing — even
// a full-auto hold with a lobby full of bots — allocates nothing.
const _eye = new THREE.Vector3();
const _viewDirection = new THREE.Vector3();
const _sightPoint = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _muzzlePos = new THREE.Vector3();
const _fallbackMuzzle = new THREE.Vector3();

export function shoot(host: CombatHost) {
  const def = weaponDef(host.weapon);
  if (!host.active || !host.player || def.kind !== 'firearm') return;
  if (host.reloadRemaining > 0) return;
  const now = performance.now();
  if (now - host.lastShot < def.fireIntervalMs) return;
  host.lastShot = now;
  const loaded = ammoOf(host, host.weapon);
  if (loaded <= 0) {
    host.onEvent('reload', 'OUT OF AMMO · PRESS R');
    return;
  }
  setAmmo(host, host.weapon, loaded - 1);
  selectWeapon(host, host.weapon);
  const origin = host.player.root.position,
    eye = _eye.set(origin.x, origin.y + 1.08, origin.z),
    viewDirection = host.camera.getWorldDirection(_viewDirection),
    sightPoint = _sightPoint.copy(host.camera.position).addScaledVector(viewDirection, 120);
  host.aim.copy(sightPoint.sub(eye).normalize());
  // Spread: tighter when aimed or crouched, wider when moving or in the air.
  applySpread(
    host.aim,
    spreadRadius(def.spread, def.adsSpreadScale, {
      adsAmount: host.adsAmount,
      crouched: host.player.crouched,
      moving: host.player.walk,
      airborne: host.player.airborne,
    }),
  );
  // A shot fired from a slide is inaccurate: jitter the aim a little.
  if (host.player.sliding) applySlideSpread(host.aim);
  const shotYaw = Math.atan2(host.aim.x, host.aim.z),
    shotPitch = Math.asin(clamp(host.aim.y, -1, 1)),
    maxRange = def.range;
  let target: Actor | null = null;
  let best = maxRange;
  for (const actor of host.actors) {
    if (!actor.alive || actor === host.player || actor.remote) continue;
    const toTarget = _toTarget
        .set(actor.root.position.x, actor.root.position.y + 1.02, actor.root.position.z)
        .sub(eye),
      along = toTarget.dot(host.aim);
    if (along < 1 || along > maxRange) continue;
    const perpendicular = toTarget.addScaledVector(host.aim, -along).length();
    const hitRadius = host.adsAmount >= 0.5 ? def.hitRadiusAiming : def.hitRadius;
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
  const flashPos = host.characters.getMuzzleWorld(host.player, _muzzlePos)
    ? _muzzlePos
    : _fallbackMuzzle.set(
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
  makeMuzzle(host, flashPos, host.aim, true, def.slot === 1, 1, beamLen);
  if (target) {
    audio.play('impact', 0.42);
    target.health -= def.damage;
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
/**
 * Muzzle flash + tracer pool, one per scene: shared geometry/materials and
 * meshes recycled across shots. This used to allocate a sphere, a line
 * geometry and two materials per shot and dispose them 70 ms later — a
 * steady churn of GPU buffers and GC pressure in every firefight. Pooled
 * objects stay in the scene graph while idle (invisible, so they cost no
 * draw calls) and return to the pool when their flash lifetime expires;
 * the pool only grows to the peak number of simultaneous shots. Shared
 * geometries/materials are never disposed: they live as long as the scene.
 */
interface MuzzlePool {
  flashes: THREE.Mesh[];
  beams: THREE.Line[];
  flashGeometry: THREE.SphereGeometry;
  flashMaterial: THREE.MeshBasicMaterial;
  beamMaterial: THREE.LineBasicMaterial;
}

const muzzlePools = new WeakMap<THREE.Scene, MuzzlePool>();
const MUZZLE_LIFETIME_MS = 70;

function muzzlePool(scene: THREE.Scene): MuzzlePool {
  let pool = muzzlePools.get(scene);
  if (!pool) {
    pool = {
      flashes: [],
      beams: [],
      flashGeometry: new THREE.SphereGeometry(0.12, 6, 6),
      flashMaterial: basicMaterial({ color: 0xffeab0 }),
      beamMaterial: new THREE.LineBasicMaterial({
        color: 0xffd868,
        transparent: true,
        opacity: 0.5,
      }),
    };
    muzzlePools.set(scene, pool);
  }
  return pool;
}

function retire(object: THREE.Object3D, release: () => void) {
  setTimeout(() => {
    object.visible = false;
    release();
  }, MUZZLE_LIFETIME_MS);
}

const _beamEnd = new THREE.Vector3();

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
  const pool = muzzlePool(host.scene);
  const flash =
    pool.flashes.pop() ??
    (() => {
      const mesh = new THREE.Mesh(pool.flashGeometry, pool.flashMaterial);
      mesh.visible = false;
      host.scene.add(mesh);
      return mesh;
    })();
  flash.position.copy(pos);
  flash.visible = true;
  retire(flash, () => pool.flashes.push(flash));

  const beam =
    pool.beams.pop() ??
    (() => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(6, 3).setUsage(THREE.DynamicDrawUsage),
      );
      const line = new THREE.Line(geometry, pool.beamMaterial);
      // Points are rewritten per shot in world space; a computed bounding
      // sphere would go stale, so never cull pooled beams.
      line.frustumCulled = false;
      line.visible = false;
      host.scene.add(line);
      return line;
    })();
  _beamEnd.copy(pos).addScaledVector(dir, length);
  const positions = beam.geometry.getAttribute('position') as THREE.BufferAttribute;
  positions.setXYZ(0, pos.x, pos.y, pos.z);
  positions.setXYZ(1, _beamEnd.x, _beamEnd.y, _beamEnd.z);
  positions.needsUpdate = true;
  beam.visible = true;
  retire(beam, () => pool.beams.push(beam));
}
export function usePotion(host: CombatHost) {
  if (weaponDef(host.weapon).kind !== 'consumable') return;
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

/** Nearest available pickup within interaction range, or null. */
function nearestPickup(host: CombatHost): Pickup | null {
  if (!host.player) return null;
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
  return chosen;
}

type Interactable = { kind: 'chest'; chest: LootChest } | { kind: 'pickup'; pickup: Pickup };

/** The closest thing E would act on: a closed chest in range, or a ground pickup. */
function nearestInteractable(host: CombatHost): Interactable | null {
  if (!host.player) return null;
  const p = host.player.root.position;
  let best: Interactable | null = null,
    bestDist = Infinity;
  for (const chest of host.chests) {
    if (chest.state !== 'closed') continue;
    const d = distance(p, chest.root.position);
    if (d < CHEST_RANGE && d < bestDist) {
      bestDist = d;
      best = { kind: 'chest', chest };
    }
  }
  const pickup = nearestPickup(host);
  if (pickup && distance(p, pickup.mesh.position) < bestDist) best = { kind: 'pickup', pickup };
  return best;
}

export function collectPickup(host: CombatHost) {
  const target = nearestInteractable(host);
  if (!target) return;
  if (target.kind === 'chest') {
    openChest(target.chest);
    return;
  }
  const chosen = target.pickup;
  if (chosen.kind === 'ammo') {
    const def = weaponDef(1),
      reserve = reserveOf(host, 1);
    if (reserve >= def.reserveCapacity) {
      host.onEvent('damage', 'SHOTGUN AMMO IS FULL');
      return;
    }
    setReserve(host, 1, Math.min(def.reserveCapacity, reserve + 12));
    host.onEvent('reload', 'TACTICAL AMMO +12');
  } else {
    if (host.potions >= weaponDef(2).capacity) {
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

// Resolved once: this runs every frame, so it must not query the DOM per frame.
let pickupHintEl: HTMLElement | null | undefined;

export function updatePickupPrompt(host: CombatHost) {
  if (pickupHintEl === undefined) pickupHintEl = findEl<HTMLElement>('#pickup-hint');
  const hint = pickupHintEl;
  if (!hint) return;
  const nearest = host.active && host.player ? nearestInteractable(host) : null;
  setHidden(hint, !nearest);
  if (!nearest) return;
  if (nearest.kind === 'chest') hint.textContent = 'E · OPEN CHEST';
  else
    hint.textContent = `E · PICK UP ${nearest.pickup.kind === 'ammo' ? 'TACTICAL AMMO' : 'SHIELD POTION'}`;
}
