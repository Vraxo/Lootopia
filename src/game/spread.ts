// Shot spread: a random cone around the aim direction, tightened by aiming down
// sights and crouching, widened by moving and jumping (Fortnite's weapon spread).
import * as THREE from 'three';

/** Spread multipliers for the player's stance and motion. */
export const SPREAD_CROUCH = 0.7;
export const SPREAD_MOVING = 1.6;
export const SPREAD_AIRBORNE = 2.4;

export interface SpreadState {
  /** 0 = hip fire, 1 = fully aimed down sights. */
  adsAmount: number;
  crouched: boolean;
  moving: boolean;
  airborne: boolean;
}

/** Cone half-angle (radians) for a shot from `base` spread in the given state. */
export function spreadRadius(base: number, adsScale: number, s: SpreadState): number {
  const ads = THREE.MathUtils.lerp(1, adsScale, s.adsAmount);
  return (
    base *
    ads *
    (s.crouched ? SPREAD_CROUCH : 1) *
    (s.moving ? SPREAD_MOVING : 1) *
    (s.airborne ? SPREAD_AIRBORNE : 1)
  );
}

const UP = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/**
 * Tilt `dir` to a random point in a disc of `radius` radians around it, uniform over the
 * disc so pellets do not bunch at the centre. Mutates and returns `dir`.
 */
export function applySpread(dir: THREE.Vector3, radius: number, random = Math.random) {
  if (radius <= 0) return dir;
  _right.crossVectors(UP, dir);
  if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0);
  else _right.normalize();
  _up.crossVectors(dir, _right).normalize();
  const r = radius * Math.sqrt(random());
  const a = random() * Math.PI * 2;
  dir
    .addScaledVector(_right, Math.cos(a) * r)
    .addScaledVector(_up, Math.sin(a) * r)
    .normalize();
  return dir;
}
