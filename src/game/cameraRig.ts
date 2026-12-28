import * as THREE from 'three';
import type { Actor } from './types';
import type { PhysicsWorld } from './physics';
import { SEA_LEVEL, terrainHeightAt } from './world/terrainHeight';
import { clamp, horizontalToVerticalFov, smoothDampScalar, smoothDampVec3 } from './math';

export interface CameraHost {
  camera: THREE.PerspectiveCamera;
  player: Actor | null;
  physics: PhysicsWorld | null;
  yaw: number;
  cameraPitch: number;
  aiming: boolean;
  crouched: boolean;
  /** Base (hip-fire) boom arm length in metres. Fortnite's third-person spring-arm sits ≈3.4 m back. */
  cameraDistance: number;
  /** ADS boom arm length. Fortnite does NOT zoom the FOV on aim — it pulls the boom forward
   *  in space over the shoulder, keeping the same FOV. (Scoped weapons are a separate
   *  first-person case this Zero-Build slice does not use.) */
  aimArmLength: number;
  /** Lateral over-the-shoulder offset (m). Negative shifts the boom right so the character
   *  renders to the LEFT of the crosshair, exactly like Fortnite. */
  idleShoulder: number;
  aimShoulder: number;
  /** Hardest the boom can retract (m) before we accept clipping / fade the character. */
  minArmLength: number;
  /** Collision probe radius (m) — Fortnite's spring-arm sphere is ~12 cm. */
  cameraProbeRadius: number;
  cameraLookTarget: THREE.Vector3;
  cameraInitialized: boolean;
  /** Velocity state for the critically-damped pivot follow (per axis). */
  cameraPosVel: { x: number; y: number; z: number };
  cameraLookVel: { x: number; y: number; z: number };
  /** Live, smoothed boom-arm length (damped independently of yaw/pitch rotation). */
  cameraArm: number;
  cameraArmVel: number;
  /** FOV Minimum / FOV Maximum in HORIZONTAL degrees — Fortnite's settings units.
   *  The camera interpolates between them by movement speed: Minimum at rest/ADS,
   *  Maximum while sprinting/sliding. Both default to 80 (Fortnite launch default). */
  fovMinimumH: number;
  fovMaximumH: number;
  fovVel: number;
}

// --- Fortnite-tuned camera constants -----------------------------------------
// FOV eases between Min and Max (Fortnite added the Min/Max sliders in v28.10
// and the camera smoothly widens as you speed up, narrows as you slow or aim).
const FOV_SMOOTH_TIME = 0.09;
// Sprint reference speed (m/s); moveFactor = clamp(speed / this, 0, 1).
const SPRINT_REF_SPEED = 7.4;
// Pivot (look-at point) follow: keep X/Z snappy so the character stays framed
// horizontally, smooth only the height for step-ups and crouch.
const PIVOT_SMOOTH_TIME = 0.045;
// Boom occlusion spring: pull in FAST so the view never clips through a wall,
// ease back out SLOW so the camera does not buzz in and out past thin geometry.
const PULL_IN_TIME = 0.05;
const RECOVER_TIME = 0.22;
// Pivot height above the feet: standing head/upper-chest, crouch lower.
const PIVOT_STAND = 1.52;
const PIVOT_CROUCH = 1.12;

const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _perp = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _desiredCam = new THREE.Vector3();
const _cameraPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _rawFocus = new THREE.Vector3();

export function updateFollowCamera(host: CameraHost, dt: number) {
  if (!host.player) return;
  const position = host.player.root.position;
  const aspect = host.camera.aspect > 0 ? host.camera.aspect : 16 / 9;

  // Boom basis straight from the raw mouse-driven yaw/cameraPitch (rotation is
  // instant — the mouse owns the orbit; only position/length are damped).
  _dir.set(
    Math.sin(host.yaw) * Math.cos(host.cameraPitch),
    Math.sin(host.cameraPitch),
    Math.cos(host.yaw) * Math.cos(host.cameraPitch),
  );
  _right.set(Math.cos(host.yaw), 0, -Math.sin(host.yaw));

  const fullArm = host.aiming ? host.aimArmLength : host.cameraDistance;
  const shoulder = host.aiming ? host.aimShoulder : host.idleShoulder;

  // ---- Pivot (look-at point) ------------------------------------------------
  // Smooth only the height slightly (crouch/step transitions) — NEVER the
  // yaw/pitch boom arm. Smoothing rotation after the orbit offset made mouse
  // flicks lag the camera position behind lookAt, which causes motion sickness.
  _rawFocus.set(position.x, position.y + (host.crouched ? PIVOT_CROUCH : PIVOT_STAND), position.z);
  if (!host.cameraInitialized) {
    host.cameraLookTarget.copy(_rawFocus);
    host.cameraPosVel.x = 0;
    host.cameraPosVel.y = 0;
    host.cameraPosVel.z = 0;
    host.cameraArm = fullArm;
    host.cameraArmVel = 0;
    host.fovVel = 0;
    host.cameraInitialized = true;
  } else {
    // Only height is damped; X/Z track the player exactly.
    const smoothFocus = smoothDampVec3(
      host.cameraLookTarget,
      _rawFocus,
      host.cameraPosVel,
      PIVOT_SMOOTH_TIME,
      dt,
    );
    host.cameraLookTarget.set(_rawFocus.x, smoothFocus.value.y, _rawFocus.z);
    host.cameraPosVel.x = 0;
    host.cameraPosVel.y = smoothFocus.velocity.y;
    host.cameraPosVel.z = 0;
  }
  const pivot = host.cameraLookTarget;

  // ---- Field of view: Fortnite Min/Max interpolation ------------------------
  // v28.10+ camera: FOV Minimum at rest/ADS (precision), FOV Maximum while
  // moving fast (awareness). The value is HORIZONTAL; convert to the vertical
  // FOV Three.js actually renders. ADS holds Minimum — aim never zooms.
  const speed = host.player.moveSpeed;
  const moveFactor = clamp(speed / SPRINT_REF_SPEED, 0, 1);
  const targetHFov = host.aiming
    ? host.fovMinimumH
    : host.fovMinimumH + (host.fovMaximumH - host.fovMinimumH) * moveFactor;
  const targetVFov = horizontalToVerticalFov(targetHFov, aspect);
  const fovDamped = smoothDampScalar(host.camera.fov, targetVFov, host.fovVel, FOV_SMOOTH_TIME, dt);
  host.camera.fov = fovDamped.value;
  host.fovVel = fovDamped.velocity;
  host.camera.updateProjectionMatrix();

  // ---- Boom arm length with geometric occlusion ----------------------------
  // Fortnite's spring arm does a sphere trace from the pivot toward the desired
  // camera spot and retracts the arm when world geometry gets in the way — the
  // camera sits in front of the wall, never clipping through it. Foliage, poles
  // and other camera-ignored props are excluded by the physics raycast channel.
  _desiredCam.copy(pivot).addScaledVector(_dir, -fullArm).addScaledVector(_right, shoulder);
  _toCam.copy(_desiredCam).sub(pivot);
  const desiredLen = _toCam.length();
  _toCam.divideScalar(desiredLen || 1);
  let armLen = fullArm;
  if (host.physics) {
    const probe = host.cameraProbeRadius;
    // Build a horizontal-ish perpendicular for the sphere probe offsets.
    _perp.crossVectors(_toCam, _up);
    if (_perp.lengthSq() < 1e-6) _perp.set(1, 0, 0);
    _perp.normalize();
    let best = fullArm + probe;
    for (const side of [0, 1, -1]) {
      const ox = pivot.x + _perp.x * side * probe;
      const oy = pivot.y + _perp.y * side * probe;
      const oz = pivot.z + _perp.z * side * probe;
      const hit = host.physics.raycast({ x: ox, y: oy, z: oz }, _toCam, desiredLen + probe);
      if (hit !== null) best = Math.min(best, hit);
    }
    if (best < fullArm + probe) armLen = clamp(best - probe, host.minArmLength, fullArm);
  }
  // Asymmetric spring: snap in fast, recover slow.
  const armSmoothTime = armLen < host.cameraArm ? PULL_IN_TIME : RECOVER_TIME;
  const armDamped = smoothDampScalar(host.cameraArm, armLen, host.cameraArmVel, armSmoothTime, dt);
  host.cameraArm = armDamped.value;
  host.cameraArmVel = armDamped.velocity;

  _cameraPos.copy(pivot).addScaledVector(_dir, -host.cameraArm).addScaledVector(_right, shoulder);
  // Hard floor: never dip under the player, the terrain behind, or the sea.
  _cameraPos.y = Math.max(
    _cameraPos.y,
    position.y + 0.35,
    terrainHeightAt(_cameraPos.x, _cameraPos.z) + 0.3,
    SEA_LEVEL + 0.35,
  );
  host.camera.position.copy(_cameraPos);

  // Look slightly past the pivot along the boom direction; ADS drops the aim
  // point a touch for the tighter over-the-shoulder framing.
  _lookTarget.copy(pivot).addScaledVector(_dir, 20);
  _lookTarget.y += host.aiming ? 0.08 : 0.22;
  host.camera.lookAt(_lookTarget);
}
