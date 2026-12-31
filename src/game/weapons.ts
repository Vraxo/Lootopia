import * as THREE from 'three';
import { addMesh, standardMaterial } from '../engine/render/mesh';
import type { Actor } from './types';

/**
 * Data-driven weapon definitions: one table owns names, magazine/reserve
 * sizes, fire interval, damage and hit ranges for every hotbar slot.
 * Combat (`combat.ts`), HUD sync and match reset all read this table
 * instead of open-coding `slot === 0 ? … : slot === 1 ? …` chains — adding
 * a weapon is now adding a row (plus its model builder below).
 */
export interface WeaponDef {
  slot: number;
  name: string;
  kind: 'firearm' | 'consumable' | 'empty';
  /** Magazine capacity for firearms; carrying capacity for consumables. */
  capacity: number;
  startAmmo: number;
  startReserve: number;
  /** Reserve cap enforced by ammo pickups (firearms). */
  reserveCapacity: number;
  fireIntervalMs: number;
  damage: number;
  range: number;
  hitRadius: number;
  hitRadiusAiming: number;
  /** Hip-fire spread cone half-angle (radians), before stance and motion. */
  spread: number;
  /** Spread multiplier at full ADS (1 = ADS does not tighten this weapon). */
  adsSpreadScale: number;
  /** Seconds to raise the weapon to full ADS. */
  adsTime: number;
  /** Seconds a reload takes; firing and ADS are blocked meanwhile. */
  reloadTime: number;
}

const EMPTY_WEAPON: WeaponDef = {
  slot: -1,
  name: '',
  kind: 'empty',
  capacity: 0,
  startAmmo: 0,
  startReserve: 0,
  reserveCapacity: 0,
  fireIntervalMs: 0,
  damage: 0,
  range: 0,
  hitRadius: 0,
  hitRadiusAiming: 0,
  spread: 0,
  adsSpreadScale: 1,
  adsTime: 0,
  reloadTime: 0,
};

export const WEAPON_DEFS: ReadonlyArray<WeaponDef> = [
  {
    slot: 0,
    name: 'STRIKER AR',
    kind: 'firearm',
    capacity: 30,
    startAmmo: 30,
    startReserve: 90,
    reserveCapacity: Number.POSITIVE_INFINITY,
    fireIntervalMs: 140,
    damage: 26,
    range: 67,
    hitRadius: 1.4,
    hitRadiusAiming: 1.05,
    spread: 0.03,
    adsSpreadScale: 0.35,
    adsTime: 0.22,
    reloadTime: 2.6,
  },
  {
    slot: 1,
    name: 'TACTICAL',
    kind: 'firearm',
    capacity: 8,
    startAmmo: 8,
    startReserve: 24,
    reserveCapacity: 48,
    fireIntervalMs: 650,
    damage: 70,
    range: 27,
    hitRadius: 2.5,
    hitRadiusAiming: 2.1,
    spread: 0.06,
    adsSpreadScale: 0.5,
    adsTime: 0.3,
    reloadTime: 2.0,
  },
  {
    slot: 2,
    name: 'SHIELD POTION',
    kind: 'consumable',
    capacity: 2,
    startAmmo: 1,
    startReserve: 0,
    reserveCapacity: 0,
    fireIntervalMs: 0,
    damage: 0,
    range: 0,
    hitRadius: 0,
    hitRadiusAiming: 0,
    spread: 0,
    adsSpreadScale: 1,
    adsTime: 0,
    reloadTime: 0,
  },
  { ...EMPTY_WEAPON, slot: 3, name: 'EMPTY SLOT' },
  { ...EMPTY_WEAPON, slot: 4, name: 'EMPTY SLOT' },
];

/** Definition for a hotbar slot; out-of-range slots are empty. */
export function weaponDef(slot: number): WeaponDef {
  return WEAPON_DEFS[slot] ?? EMPTY_WEAPON;
}

/**
 * The flat ammo fields every host (game, combat, match flow) carries.
 * Slot→field mapping lives here exactly once.
 */
export interface AmmoState {
  ammo: number;
  reserve: number;
  shotgunAmmo: number;
  shotgunReserve: number;
  potions: number;
}

export function ammoOf(state: AmmoState, slot: number): number {
  switch (slot) {
    case 0:
      return state.ammo;
    case 1:
      return state.shotgunAmmo;
    case 2:
      return state.potions;
    default:
      return 0;
  }
}

export function reserveOf(state: AmmoState, slot: number): number {
  switch (slot) {
    case 0:
      return state.reserve;
    case 1:
      return state.shotgunReserve;
    default:
      return 0;
  }
}

export function setAmmo(state: AmmoState, slot: number, value: number) {
  switch (slot) {
    case 0:
      state.ammo = value;
      break;
    case 1:
      state.shotgunAmmo = value;
      break;
    case 2:
      state.potions = value;
      break;
  }
}

export function setReserve(state: AmmoState, slot: number, value: number) {
  switch (slot) {
    case 0:
      state.reserve = value;
      break;
    case 1:
      state.shotgunReserve = value;
      break;
  }
}

/** Reset every pool to its definition's starting amounts. */
export function resetAmmo(state: AmmoState) {
  for (const def of WEAPON_DEFS) {
    if (def.kind === 'empty') continue;
    setAmmo(state, def.slot, def.startAmmo);
    setReserve(state, def.slot, def.startReserve);
  }
}

/** Seconds a reload dip plays after dipWeapon(). */
export const RELOAD_DURATION = 0.45;

/** Recoil kick and reload dip, applied in the weapon socket's local space. */
export function updateWeaponMotion(actor: Actor, dt: number) {
  actor.weaponKick *= Math.exp(-10 * dt);
  if (actor.reloadTimer > 0) actor.reloadTimer = Math.max(0, actor.reloadTimer - dt);
  const dip =
    actor.reloadTimer > 0 ? Math.sin(Math.PI * (1 - actor.reloadTimer / RELOAD_DURATION)) : 0;
  for (const weapon of [actor.rifle, actor.shotgun]) {
    if (!weapon) continue;
    weapon.position.z = -0.045 * actor.weaponKick;
    weapon.rotation.x = 0.06 * actor.weaponKick + 0.55 * dip;
  }
}

export function weaponPart(
  gun: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotX = 0,
) {
  return addMesh(gun, geometry, material, {
    position: [x, y, z],
    rotation: [rotX, 0, 0],
    castShadow: true,
  });
}

/** Carbine built around the pistol grip (the socket origin): +Z is the barrel. */

/** Shield potion bottle used for the hotbar portrait. */
export function buildShieldPotion() {
  const bottle = new THREE.Group();
  bottle.name = 'shield-potion';
  const glassPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.15, 0.0),
    new THREE.Vector2(0.185, 0.05),
    new THREE.Vector2(0.185, 0.32),
    new THREE.Vector2(0.13, 0.43),
    new THREE.Vector2(0.075, 0.5),
    new THREE.Vector2(0.075, 0.6),
    new THREE.Vector2(0.095, 0.62),
    new THREE.Vector2(0.095, 0.66),
  ];
  const glass = new THREE.Mesh(
    new THREE.LatheGeometry(glassPts, 24),
    standardMaterial({
      color: 0xcfeaff,
      transparent: true,
      opacity: 0.32,
      roughness: 0.12,
      metalness: 0.05,
    }),
  );
  bottle.add(glass);
  const liquidPts = [
    new THREE.Vector2(0.0, 0.015),
    new THREE.Vector2(0.135, 0.015),
    new THREE.Vector2(0.165, 0.06),
    new THREE.Vector2(0.165, 0.3),
    new THREE.Vector2(0.12, 0.38),
    new THREE.Vector2(0.0, 0.39),
  ];
  const liquid = new THREE.Mesh(
    new THREE.LatheGeometry(liquidPts, 24),
    standardMaterial({
      color: 0x1b9be0,
      emissive: 0x2ea9ff,
      emissiveIntensity: 0.5,
      roughness: 0.3,
    }),
  );
  bottle.add(liquid);
  const cork = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.075, 0.09, 16),
    standardMaterial({ color: 0xa9743f, roughness: 0.9 }),
  );
  cork.position.y = 0.69;
  bottle.add(cork);
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.188, 0.016, 8, 32),
    standardMaterial({ color: 0xd4fc58, metalness: 0.4, roughness: 0.35 }),
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.18;
  bottle.add(band);
  const bubbleMat = standardMaterial({
    color: 0xeaf7ff,
    emissive: 0xbfe6ff,
    emissiveIntensity: 0.7,
    roughness: 0.2,
  });
  for (const [bx, by, bz, br] of [
    [0.07, 0.12, 0.05, 0.028],
    [-0.06, 0.22, 0.08, 0.02],
    [0.02, 0.3, -0.08, 0.016],
  ] as const) {
    const bubble = new THREE.Mesh(new THREE.SphereGeometry(br, 10, 8), bubbleMat);
    bubble.position.set(bx, by, bz);
    bottle.add(bubble);
  }
  return bottle;
}

export function buildRifle(accentColor: number) {
  const gun = new THREE.Group();
  gun.name = 'rifle';
  const metal = standardMaterial({
    color: 0x2c3637,
    metalness: 0.62,
    roughness: 0.38,
  });
  const dark = standardMaterial({ color: 0x141a1a, roughness: 0.72 });
  const accent = standardMaterial({
    color: accentColor,
    metalness: 0.25,
    roughness: 0.45,
  });
  const box = THREE.BoxGeometry;
  weaponPart(gun, new box(0.055, 0.09, 0.34), metal, 0, 0.055, 0.1);
  weaponPart(
    gun,
    new THREE.CylinderGeometry(0.016, 0.016, 0.34, 10),
    metal,
    0,
    0.075,
    0.42,
    Math.PI / 2,
  );
  weaponPart(gun, new box(0.05, 0.062, 0.24), dark, 0, 0.07, 0.3);
  weaponPart(gun, new box(0.056, 0.018, 0.16), accent, 0, 0.055, 0.3);
  weaponPart(gun, new box(0.045, 0.11, 0.3), dark, 0, 0.025, -0.21, -0.05);
  weaponPart(gun, new box(0.05, 0.13, 0.03), dark, 0, 0.02, -0.37);
  weaponPart(gun, new box(0.04, 0.13, 0.065), dark, 0, -0.05, -0.01, 0.3);
  weaponPart(gun, new box(0.036, 0.17, 0.075), metal, 0, -0.085, 0.11, -0.12);
  weaponPart(gun, new box(0.025, 0.045, 0.06), metal, 0, 0.12, -0.03);
  weaponPart(gun, new box(0.015, 0.05, 0.02), metal, 0, 0.125, 0.44);
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  muzzle.position.set(0, 0.075, 0.6);
  gun.add(muzzle);
  return gun;
}

/** Pump shotgun with the same grip origin as the rifle. */
export function buildShotgun(accentColor: number) {
  const gun = new THREE.Group();
  gun.name = 'shotgun';
  const metal = standardMaterial({
    color: 0x333d3e,
    metalness: 0.6,
    roughness: 0.4,
  });
  const dark = standardMaterial({ color: 0x171d1d, roughness: 0.72 });
  const wood = standardMaterial({ color: 0x6b4a2f, roughness: 0.8 });
  const accent = standardMaterial({
    color: accentColor,
    metalness: 0.25,
    roughness: 0.45,
  });
  const box = THREE.BoxGeometry;
  weaponPart(gun, new box(0.06, 0.1, 0.3), metal, 0, 0.05, 0.08);
  weaponPart(
    gun,
    new THREE.CylinderGeometry(0.021, 0.021, 0.3, 10),
    metal,
    0,
    0.075,
    0.36,
    Math.PI / 2,
  );
  weaponPart(
    gun,
    new THREE.CylinderGeometry(0.016, 0.016, 0.26, 10),
    dark,
    0,
    0.03,
    0.34,
    Math.PI / 2,
  );
  weaponPart(gun, new box(0.055, 0.05, 0.16), wood, 0, 0.035, 0.3);
  weaponPart(gun, new box(0.064, 0.018, 0.1), accent, 0, 0.05, 0.2);
  weaponPart(gun, new box(0.05, 0.12, 0.28), dark, 0, 0.02, -0.2, -0.05);
  weaponPart(gun, new box(0.05, 0.13, 0.03), dark, 0, 0.015, -0.35);
  weaponPart(gun, new box(0.04, 0.13, 0.065), dark, 0, -0.05, -0.01, 0.3);
  weaponPart(gun, new THREE.SphereGeometry(0.014, 8, 8), metal, 0, 0.105, 0.49);
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  muzzle.position.set(0, 0.075, 0.52);
  gun.add(muzzle);
  return gun;
}
