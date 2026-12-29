import * as THREE from 'three';
import type { Actor } from './types';
import { SEA_LEVEL, terrainHeightAt } from './world/terrainHeight';
import { expDamp, smoothDampVec3 } from './math';

export interface CameraHost {
  camera: THREE.PerspectiveCamera;
  player: Actor | null;
  yaw: number;
  cameraPitch: number;
  aiming: boolean;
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

  const cameraDistance = host.aiming ? 2.35 : host.cameraDistance;
  // Negative: the camera sits over the player's right shoulder so the
  // character renders to the LEFT of the crosshair. (`right` above is
  // screen-left in this yaw convention — forward is +Z at yaw 0.)
  const shoulder = host.aiming ? -0.9 : -0.78;
  const cameraPosition = host.cameraLookTarget
    .clone()
    .addScaledVector(direction, -cameraDistance)
    .addScaledVector(right, shoulder);
  const lookTarget = host.cameraLookTarget.clone().addScaledVector(direction, 20);
  lookTarget.y += host.aiming ? 0.08 : 0.22;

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
