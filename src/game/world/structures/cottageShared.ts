import * as THREE from 'three';

/**
 * Cottage specification and shared dimensions: every part builder (shell,
 * openings, porch, interior) reads the same spec and the same dimensions, so
 * they live here rather than in any one builder.
 */

export type WallStyle = 'clapboard' | 'board' | 'stone' | 'log';

export interface CottageSpec {
  x: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  d: number;
  style: WallStyle;
  wall: THREE.Color;
  trim: THREE.Color;
  door: THREE.Color;
  roof: THREE.Color;
  seed: number;
  /** Snow blanket on the roof, sills and porch. */
  snow?: boolean;
}

export const BASE = 0.36;
export const ROOF_RISE = 1.72;
export const EAVE = 0.52;
export const VERGE = 0.46;
export const PLANK = new THREE.Color(0.86, 0.78, 0.68);
export const DARK_TIMBER = new THREE.Color(0.52, 0.43, 0.34);

// Door geometry (shared by the static frame and the rotating leaf).
export const DOOR_W = 0.98;
export const DOOR_H = 2.02;
export const DOOR_OUT = 0.03; // door face offset from the wall surface
// Wall thickness for interior surfaces and door-gapped colliders.
export const WALL_T = 0.12;
