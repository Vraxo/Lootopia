import * as THREE from 'three';
import type { Actor } from './types';
import { SEA_LEVEL, terrainHeightAt } from './world/terrainHeight';
import { smoothDampVec3 } from './math';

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
  const direction = new THREE.Vector3(
    Math.sin(host.yaw) * Math.cos(host.cameraPitch),
    Math.sin(host.cameraPitch),
    Math.cos(host.yaw) * Math.cos(host.cameraPitch),
  );
  const right = new THREE.Vector3(Math.cos(host.yaw), 0, -Math.sin(host.yaw));
  const targetFov = host.aiming ? 48 : 64;
  host.camera.fov += (targetFov - host.camera.fov) * (1 - Math.exp(-12 * dt));
  host.camera.updateProjectionMatrix();
  const focus = new THREE.Vector3(
    position.x,
    position.y + (host.crouched ? 1.12 : 1.52),
    position.z,
  );
  const cameraDistance = host.aiming ? 2.3 : host.cameraDistance;
  // Negative: the camera sits over the player's right shoulder so the
  // character renders to the LEFT of the crosshair. (`right` above is
  // screen-left in this yaw convention — forward is +Z at yaw 0.)
  const shoulder = host.aiming ? -0.95 : -0.8;
  const cameraPosition = focus
    .clone()
    .addScaledVector(direction, -cameraDistance)
    .addScaledVector(right, shoulder);
  const lookTarget = focus.clone().addScaledVector(direction, 12);
  // Aim slightly above the player so they sit lower in the frame
  // (close over-shoulder framing), and keep the camera off the ground.
  lookTarget.y += host.aiming ? 0.1 : 0.3;
  cameraPosition.y = Math.max(
    cameraPosition.y,
    position.y + 0.4,
    terrainHeightAt(cameraPosition.x, cameraPosition.z) + 0.3,
    SEA_LEVEL + 0.35,
  );
  if (!host.cameraInitialized) {
    host.camera.position.copy(cameraPosition);
    host.cameraLookTarget.copy(lookTarget);
    host.cameraPosVel.x = 0;
    host.cameraPosVel.y = 0;
    host.cameraPosVel.z = 0;
    host.cameraLookVel.x = 0;
    host.cameraLookVel.y = 0;
    host.cameraLookVel.z = 0;
    host.cameraInitialized = true;
  } else {
    // Critically-damped (velocity-continuous) follow instead of an exponential
    // lerp. Exponential chasing approaches the target faster when it is far
    // and slower when it is near, so a fast mouse flick makes the camera
    // surge to catch up and then creep to settle — a heavy, disorienting
    // motion. SmoothDamp keeps a steady approach speed and never overshoots,
    // so the camera glides to its place without the surge-and-creep.
    const follow = smoothDampVec3(host.camera.position, cameraPosition, host.cameraPosVel, 0.1, dt);
    host.camera.position.set(follow.value.x, follow.value.y, follow.value.z);
    host.cameraPosVel.x = follow.velocity.x;
    host.cameraPosVel.y = follow.velocity.y;
    host.cameraPosVel.z = follow.velocity.z;
    const look = smoothDampVec3(host.cameraLookTarget, lookTarget, host.cameraLookVel, 0.1, dt);
    host.cameraLookTarget.set(look.value.x, look.value.y, look.value.z);
    host.cameraLookVel.x = look.velocity.x;
    host.cameraLookVel.y = look.velocity.y;
    host.cameraLookVel.z = look.velocity.z;
  }
  host.camera.lookAt(host.cameraLookTarget);
}
