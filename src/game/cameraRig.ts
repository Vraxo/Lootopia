import * as THREE from 'three';
import type { PhysicsWorld } from './physics';
import type { Actor } from './types';
import { SEA_LEVEL, terrainHeightAt } from './world/terrainHeight';
import { expDamp, smoothDampVec3 } from './math';

/** The part of the physics world the camera needs to test its boom against walls. */
export type BoomRaycaster = Pick<PhysicsWorld, 'raycast'>;

/** Closest the boom may get to the pivot when a wall blocks it (metres). */
const MIN_BOOM = 0.6;
/** Gap kept between the camera and the surface that blocks it (metres). */
const BOOM_MARGIN = 0.2;
/** Pull-in rate: the boom snaps in quickly so the camera never sits past a wall. */
const PULL_IN_RATE = 30;
/** Recovery rate: the boom returns slowly, so doorways don't make the camera bounce. */
const PULL_OUT_RATE = 3;

export interface CameraHost {
  camera: THREE.PerspectiveCamera;
  physics: BoomRaycaster | null;
  /** Fraction of the full boom currently extended (1 = unobstructed). */
  cameraBoomScale: number;
  player: Actor | null;
  yaw: number;
  cameraPitch: number;
  aiming: boolean;
  /** 0 = hip, 1 = fully aimed; eases the boom and shoulder between the two framings. */
  adsAmount: number;
  crouched: boolean;
  cameraDistance: number;
  cameraLookTarget: THREE.Vector3;
  cameraInitialized: boolean;
  /** Velocity state for the critically-damped camera follow (per axis). */
  cameraPosVel: { x: number; y: number; z: number };
  cameraLookVel: { x: number; y: number; z: number };
}

export function updateFollowCamera(host: CameraHost, dt: number) {
  if (!host.player) return;
  const position = host.player.root.position;
  // Build camera basis directly from raw mouse-driven yaw/cameraPitch.
  const direction = new THREE.Vector3(
    Math.sin(host.yaw) * Math.cos(host.cameraPitch),
    Math.sin(host.cameraPitch),
    Math.cos(host.yaw) * Math.cos(host.cameraPitch),
  );
  const right = new THREE.Vector3(Math.cos(host.yaw), 0, -Math.sin(host.yaw));
  // Fortnite-exact FOV model: the base view is FIXED at 80° horizontal at
  // 16:9 ≈ 50.6° vertical. ADS does NOT zoom the FOV — Fortnite only pulls
  // the boom arm closer over the shoulder; the only widening is the sprint
  // kick (62° v ≈ 94° h, inside Fortnite's 80–120° sprint band). Look
  // sensitivity auto-scales with the FOV ratio in game.ts
  // (sens × fov / 50.6), matching Fortnite's FOV-proportional scaling.
  const BASE_FOV = 50.6;
  // Sliding widens the view a little, as Fortnite's slide does; sprint widens it more.
  const targetFov = host.player.sliding
    ? 56
    : host.player.sprinting && !host.aiming
      ? 62
      : BASE_FOV;
  host.camera.fov += (targetFov - host.camera.fov) * expDamp(10, dt);
  host.camera.updateProjectionMatrix();

  const rawFocus = new THREE.Vector3(
    position.x,
    position.y + (host.crouched ? 1.12 : 1.52),
    position.z,
  );
  // Smooth only the pivot height slightly (crouch/step transitions) — NEVER the
  // yaw/pitch boom arm. Smoothing cameraPosition after applying the orbit offset
  // made mouse flicks lag the camera position behind lookAt, causing motion sickness.
  if (!host.cameraInitialized) {
    host.cameraLookTarget.copy(rawFocus);
    host.cameraPosVel.x = 0;
    host.cameraPosVel.y = 0;
    host.cameraPosVel.z = 0;
    host.cameraLookVel.x = 0;
    host.cameraLookVel.y = 0;
    host.cameraLookVel.z = 0;
    host.cameraBoomScale = 1;
    host.cameraInitialized = true;
  } else {
    const smoothFocus = smoothDampVec3(
      host.cameraLookTarget,
      rawFocus,
      host.cameraPosVel,
      0.03,
      dt,
    );
    host.cameraLookTarget.set(rawFocus.x, smoothFocus.value.y, rawFocus.z);
    host.cameraPosVel.x = 0;
    host.cameraPosVel.y = smoothFocus.velocity.y;
    host.cameraPosVel.z = 0;
  }

  const ads = host.adsAmount;
  const cameraDistance = THREE.MathUtils.lerp(host.cameraDistance, 2.35, ads);
  // Negative: the camera sits over the player's right shoulder so the
  // character renders to the LEFT of the crosshair. (`right` above is
  // screen-left in this yaw convention — forward is +Z at yaw 0.)
  const shoulder = THREE.MathUtils.lerp(-0.78, -0.9, ads);
  // The boom is tested against the world (walls, doors, roofs, terrain) from the
  // pivot outwards and pulled in short of the first hit, like Fortnite's boom arm.
  const boom = new THREE.Vector3()
    .addScaledVector(direction, -cameraDistance)
    .addScaledVector(right, shoulder);
  const boomLength = boom.length();
  let wantScale = 1;
  if (host.physics) {
    const hit = host.physics.raycast(
      host.cameraLookTarget,
      boom.clone().divideScalar(boomLength),
      boomLength,
    );
    if (hit !== null) wantScale = Math.min(1, Math.max(MIN_BOOM, hit - BOOM_MARGIN) / boomLength);
  }
  if (wantScale < host.cameraBoomScale) {
    host.cameraBoomScale += (wantScale - host.cameraBoomScale) * expDamp(PULL_IN_RATE, dt);
    host.cameraBoomScale = Math.min(host.cameraBoomScale, wantScale);
  } else {
    host.cameraBoomScale += (wantScale - host.cameraBoomScale) * expDamp(PULL_OUT_RATE, dt);
  }
  const cameraPosition = host.cameraLookTarget.clone().addScaledVector(boom, host.cameraBoomScale);
  const lookTarget = host.cameraLookTarget.clone().addScaledVector(direction, 20);
  lookTarget.y += THREE.MathUtils.lerp(0.22, 0.08, ads);

  cameraPosition.y = Math.max(
    cameraPosition.y,
    position.y + 0.35,
    terrainHeightAt(cameraPosition.x, cameraPosition.z) + 0.3,
    SEA_LEVEL + 0.35,
  );
  host.camera.position.copy(cameraPosition);
  host.camera.lookAt(lookTarget);
  // Sliding rattles the camera: a small, fast, two-frequency jitter.
  if (host.player.sliding) {
    const t = performance.now() / 1000;
    host.camera.position.x += Math.sin(t * 41) * 0.018;
    host.camera.position.y += Math.sin(t * 29 + 1.3) * 0.022;
  }
}
