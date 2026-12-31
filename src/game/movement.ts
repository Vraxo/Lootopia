import { audio } from '../audio';
import { clamp, smoothDampAngle, wrapAngle } from './math';
import type { PhysicsWorld } from './physics';
import type { Actor } from './types';
import { SEA_LEVEL, WADE_DEPTH, terrainHeightAt } from './world/terrainHeight';
import { SLIDE, slideEntryVelocity, stepSlide } from './slide';

export interface MovementHost {
  player: Actor | null;
  aimHeld: boolean;
  reloadRemaining: number;
  keys: Set<string>;
  yaw: number;
  cameraPitch: number;
  aiming: boolean;
  fireHeld: boolean;
  weapon: number;
  crouchToggled: boolean;
  crouched: boolean;
  /** A slide is in progress (see slide.ts). */
  slideActive: boolean;
  /** Seconds since the current slide started. */
  slideTime: number;
  /** Current slide course (unit vector), used for facing. */
  slideX: number;
  slideZ: number;
  /** Seconds Ctrl has been held since the press that may start a slide; -1 when idle. */
  crouchHeldTime: number;
  moveVelocityX: number;
  moveVelocityZ: number;
  yawVelocity: number;
  stationTurnActive: boolean;
  physics: PhysicsWorld | null;
}

export function movePlayer(host: MovementHost, dt: number) {
  if (!host.player) return;
  const p = host.player.root.position;
  let x = (host.keys.has('KeyD') ? 1 : 0) - (host.keys.has('KeyA') ? 1 : 0),
    z = (host.keys.has('KeyW') ? 1 : 0) - (host.keys.has('KeyS') ? 1 : 0);
  const shiftHeld = host.keys.has('ShiftLeft') || host.keys.has('ShiftRight');
  updateSlideTrigger(host, dt, shiftHeld && (x !== 0 || z !== 0));
  const sliding = host.slideActive;
  // Effective crouch: the Ctrl toggle, plus the crouch forced by sliding
  // (which releases back to the toggle state when the slide ends).
  const crouched = host.crouchToggled || sliding;
  // Movement tiers: sprint (fastest) > jog (normal move) > ADS-walk —
  // aiming slows you to a walk. ADS takes priority over sprint:
  // pressing ADS while sprinting stops the sprint and drops to the
  // ADS-walk tier. Sliding still cancels ADS.
  // ADS needs a firearm, a grounded player and no reload in progress; holding the button
  // resumes it on landing.
  host.aiming =
    host.aimHeld && host.weapon < 2 && host.reloadRemaining <= 0 && host.player.grounded;
  const sprinting = shiftHeld && (x !== 0 || z !== 0) && !crouched && !host.aiming;
  if (sliding) host.aiming = false;
  // Water drags once it is over the knees.
  const wading = 1 - 0.55 * clamp((SEA_LEVEL - 0.35 - p.y) / (WADE_DEPTH - 0.35), 0, 1);
  // Directional speed modifiers matching Fortnite's fort_locomotion_component:
  // forward = 1.0x, strafe = 0.88x, backward = 0.78x.
  const dirScale = sliding ? 1 : z < 0 ? 0.78 : z === 0 && x !== 0 ? 0.88 : 1;
  // Fortnite speed tiers (m/s): run 5.5, sprint 7.4, crouch 3.0, ADS 3.2.
  // A slide has no tier: it carries its momentum (see slide.ts).
  const baseSpeed = crouched ? 3.0 : sprinting ? 7.4 : host.aiming ? 3.2 : 5.5;
  const speed = baseSpeed * dirScale * wading;
  host.crouched = crouched;
  host.player.sprinting = sprinting;
  host.player.crouched = crouched;
  host.player.sliding = sliding;
  host.player.aiming = host.aiming;
  if (x !== 0 || z !== 0 || sliding || host.aiming || host.fireHeld || !host.player.grounded) {
    if (host.player.emoting) {
      host.player.emoting = false;
      host.player.emoteTimer = 0;
      audio.stopDanceEmote();
    }
  }
  let moveDirX = 0,
    moveDirZ = 0;
  if (x || z) {
    const len = Math.hypot(x, z) || 1;
    x /= len;
    z /= len;
    const forwardX = Math.sin(host.yaw),
      forwardZ = Math.cos(host.yaw),
      // True screen-right in this convention (forward is +Z at yaw 0,
      // so screen-right is -X there): D strafes right, A strafes left.
      rightX = -Math.cos(host.yaw),
      rightZ = Math.sin(host.yaw);
    moveDirX = rightX * x + forwardX * z;
    moveDirZ = rightZ * x + forwardZ * z;
  }
  // Unreal Engine CharacterMovementComponent-style integrator:
  // MaxAcceleration = 2048 cm/s^2 (20.48 m/s^2)
  // GroundFriction  = 8.0 (1/s)
  // BrakingDecel    = 2000 cm/s^2 (20.0 m/s^2)
  // BrakingFrictionFactor = 2.0
  if (sliding) {
    // Slides carry their momentum and follow the terrain instead of the
    // walk/run acceleration; the input only steers the course a little.
    const steer = x || z ? { x: moveDirX, z: moveDirZ } : null;
    const slide = stepSlide(
      { vx: host.moveVelocityX, vz: host.moveVelocityZ, time: host.slideTime },
      steer,
      slopeAt(p.x, p.z),
      dt,
    );
    host.moveVelocityX = slide.vx;
    host.moveVelocityZ = slide.vz;
    host.slideTime = slide.time;
    if (slide.ended || !host.player.grounded) {
      endSlide(host);
    } else {
      const len = Math.hypot(slide.vx, slide.vz) || 1;
      host.slideX = slide.vx / len;
      host.slideZ = slide.vz / len;
    }
  } else if (x || z) {
    const MAX_ACCEL = sprinting ? 28.0 : 20.48;
    const GROUND_FRICTION = 8.0;
    let vx = host.moveVelocityX;
    let vz = host.moveVelocityZ;
    const curSpeed = Math.hypot(vx, vz);
    // Redirect existing velocity toward the new input direction via ground friction.
    if (curSpeed > 0.001) {
      const frictionBlend = Math.min(1, GROUND_FRICTION * dt);
      vx += (moveDirX * curSpeed - vx) * frictionBlend;
      vz += (moveDirZ * curSpeed - vz) * frictionBlend;
    }
    // Accelerate along input direction, clamped to target speed.
    vx += moveDirX * MAX_ACCEL * dt;
    vz += moveDirZ * MAX_ACCEL * dt;
    const newSpeed = Math.hypot(vx, vz);
    if (newSpeed > speed) {
      const scale = speed / newSpeed;
      vx *= scale;
      vz *= scale;
    }
    host.moveVelocityX = vx;
    host.moveVelocityZ = vz;
  } else {
    const GROUND_FRICTION = 8.0;
    const BRAKING_FRICTION_FACTOR = 2.0;
    const BRAKING_DECEL = 20.0;
    const vx = host.moveVelocityX;
    const vz = host.moveVelocityZ;
    const curSpeed = Math.hypot(vx, vz);
    if (curSpeed < 0.05) {
      host.moveVelocityX = 0;
      host.moveVelocityZ = 0;
    } else {
      const drag = (GROUND_FRICTION * BRAKING_FRICTION_FACTOR * curSpeed + BRAKING_DECEL) * dt;
      const nextSpeed = Math.max(0, curSpeed - drag);
      const scale = nextSpeed / curSpeed;
      host.moveVelocityX = vx * scale;
      host.moveVelocityZ = vz * scale;
    }
  }
  // Capsule physics: substepped integration with wall sliding,
  // step-up/ground support and gravity. The island has no edge to
  // bump into: the storm is what keeps players in.
  // The gait below follows the ACTUAL velocity achieved, so
  // pushing into a wall no longer plays a walk cycle in place.
  const res = host.physics!.moveBody(
    p,
    host.player,
    { x: host.moveVelocityX, z: host.moveVelocityZ },
    dt,
    { height: sliding ? 1.05 : crouched ? 1.3 : 1.8 },
  );
  host.moveVelocityX = res.velX;
  host.moveVelocityZ = res.velZ;
  const actualSpeed = Math.hypot(res.actualVelX, res.actualVelZ);
  host.player.moveSpeed = actualSpeed;
  host.player.walk = actualSpeed > 0.35;
  host.player.airborne = !host.player.grounded;
  if (actualSpeed > 0.35) {
    // Directional-walk sector relative to the camera facing (0 =
    // forward, clockwise in 45 deg steps), from the smoothed
    // velocity so it tracks the body smoothly through reversals.
    const fwdX = Math.sin(host.yaw),
      fwdZ = Math.cos(host.yaw),
      rgtX = -Math.cos(host.yaw),
      rgtZ = Math.sin(host.yaw);
    const rel = Math.atan2(
      res.actualVelX * rgtX + res.actualVelZ * rgtZ,
      res.actualVelX * fwdX + res.actualVelZ * fwdZ,
    );
    host.player.moveSector = ((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8;
  }

  // The gun tracks the exact crosshair direction (camera yaw/pitch)
  // whenever aiming or firing; the character's aim layer accommodates.
  host.player.aimWorldYaw = host.yaw;
  host.player.aimPitch = host.cameraPitch;
  host.player.firing = host.fireHeld && host.weapon !== 2;
  // Face the aim direction while aiming, the slide direction while
  // sliding, and the camera direction while moving in any direction
  // (forward, strafe, and backward all translate without turning
  // the body; backward movement simply moonwalks with the normal
  // gait). Standing still, the body turns with the mouse once the
  // camera orbits past a small threshold from the body's facing
  // (Fortnite-style), so the camera never ends up looking at the
  // character's front.
  const MOUSE_TURN_THRESHOLD = 0.6; // rad (~34 deg) of camera-vs-body deviation
  let targetRotation: number | null = null;
  let smoothTime = 0.1;
  let turnInPlace = false;
  if (host.aiming || host.fireHeld) {
    targetRotation = host.yaw;
    smoothTime = 0.055;
    host.stationTurnActive = false;
  } else if (sliding) {
    targetRotation = Math.atan2(host.slideX, host.slideZ);
    smoothTime = 0.08;
    host.stationTurnActive = false;
  } else if (host.player.walk) {
    // S does not turn the body at all: it keeps facing the camera
    // direction and moonwalks backward. With no input held we are
    // only decelerating, so keep the current facing.
    smoothTime = 0.13;
    host.stationTurnActive = false;
    if (x !== 0 || z !== 0) targetRotation = host.yaw;
  } else {
    const deviation = wrapAngle(host.yaw - host.player.root.rotation.y);
    // Hysteresis: enter the turn past the threshold, leave only
    // once settled near the camera facing, so the shuffle-step
    // does not toggle on/off mid-turn while the mouse keeps moving.
    if (!host.stationTurnActive && Math.abs(deviation) > MOUSE_TURN_THRESHOLD)
      host.stationTurnActive = true;
    else if (host.stationTurnActive && Math.abs(deviation) < 0.08) host.stationTurnActive = false;
    if (host.stationTurnActive) {
      targetRotation = host.yaw;
      smoothTime = 0.16;
      turnInPlace = true; // shuffle-step in place while turning
    }
  }
  host.player.turnInPlace = turnInPlace;
  // Critically-damped yaw follow (velocity continuity, no overshoot)
  // instead of exponential chasing, whose surge-and-creep reads as
  // jitter. With no target, damp toward the current facing so any
  // residual turn velocity decays cleanly to a stop.
  const currentYaw = host.player.root.rotation.y;
  const smoothed = smoothDampAngle(
    currentYaw,
    targetRotation ?? currentYaw,
    host.yawVelocity,
    smoothTime,
    dt,
  );
  host.player.root.rotation.y = smoothed.angle;
  host.yawVelocity = smoothed.velocity;
}

/** Terrain gradient (rise over run) at a point, by central differences. */
function slopeAt(x: number, z: number): { x: number; z: number } {
  const e = 0.5;
  return {
    x: (terrainHeightAt(x + e, z) - terrainHeightAt(x - e, z)) / (2 * e),
    z: (terrainHeightAt(x, z + e) - terrainHeightAt(x, z - e)) / (2 * e),
  };
}

/**
 * Hold-to-slide trigger. Ctrl pressed while sprinting on the ground starts a
 * slide once it has been held for `SLIDE.holdTime`. A release before that is a
 * plain crouch toggle (handled by the key-up in game.ts), and so is a hold that
 * cannot start a slide.
 */
function updateSlideTrigger(host: MovementHost, dt: number, sprintingInput: boolean) {
  if (host.crouchHeldTime < 0 || !host.player) return;
  host.crouchHeldTime += dt;
  if (host.crouchHeldTime < SLIDE.holdTime) return;
  host.crouchHeldTime = -1;
  const speed = Math.hypot(host.moveVelocityX, host.moveVelocityZ);
  const eligible =
    host.player.grounded && !host.aiming && sprintingInput && speed >= SLIDE.minEntrySpeed;
  if (eligible) {
    startSlide(host);
  } else {
    host.crouchToggled = !host.crouchToggled;
  }
}

function startSlide(host: MovementHost) {
  const entry = slideEntryVelocity(host.moveVelocityX, host.moveVelocityZ);
  host.moveVelocityX = entry.x;
  host.moveVelocityZ = entry.z;
  const speed = Math.hypot(entry.x, entry.z) || 1;
  host.slideX = entry.x / speed;
  host.slideZ = entry.z / speed;
  host.slideTime = 0;
  host.slideActive = true;
  host.aiming = false;
  audio.playSlide();
}

/** Stop sliding. The player stands, or stays crouched if the Ctrl toggle is on. */
export function endSlide(host: Pick<MovementHost, 'slideActive' | 'slideTime' | 'player'>) {
  host.slideActive = false;
  host.slideTime = 0;
  if (host.player) host.player.sliding = false;
}
