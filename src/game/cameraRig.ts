import * as THREE from 'three';
import type { Actor } from './types';
import { SEA_LEVEL, terrainHeightAt } from './world/terrainHeight';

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
    host.cameraInitialized = true;
  } else {
    const follow = 1 - Math.exp(-16 * dt);
    host.camera.position.lerp(cameraPosition, follow);
    host.cameraLookTarget.lerp(lookTarget, follow);
  }
  host.camera.lookAt(host.cameraLookTarget);
}
