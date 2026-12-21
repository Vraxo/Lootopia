import * as THREE from 'three';
import type { Actor } from './types';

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
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rotX;
  mesh.castShadow = true;
  gun.add(mesh);
  return mesh;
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
    new THREE.MeshStandardMaterial({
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
    new THREE.MeshStandardMaterial({
      color: 0x1b9be0,
      emissive: 0x2ea9ff,
      emissiveIntensity: 0.5,
      roughness: 0.3,
    }),
  );
  bottle.add(liquid);
  const cork = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.075, 0.09, 16),
    new THREE.MeshStandardMaterial({ color: 0xa9743f, roughness: 0.9 }),
  );
  cork.position.y = 0.69;
  bottle.add(cork);
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.188, 0.016, 8, 32),
    new THREE.MeshStandardMaterial({ color: 0xd4fc58, metalness: 0.4, roughness: 0.35 }),
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.18;
  bottle.add(band);
  const bubbleMat = new THREE.MeshStandardMaterial({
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
  const metal = new THREE.MeshStandardMaterial({
    color: 0x2c3637,
    metalness: 0.62,
    roughness: 0.38,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141a1a, roughness: 0.72 });
  const accent = new THREE.MeshStandardMaterial({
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
  const metal = new THREE.MeshStandardMaterial({
    color: 0x333d3e,
    metalness: 0.6,
    roughness: 0.4,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x171d1d, roughness: 0.72 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.8 });
  const accent = new THREE.MeshStandardMaterial({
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
