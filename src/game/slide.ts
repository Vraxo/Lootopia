/**
 * Slide dynamics, modelled on Fortnite's documented slide behaviour:
 *
 * - Starts from a sprint (no standing slides) and keeps the pre-slide momentum.
 * - Flat ground slowly bleeds speed; downhill adds speed (steeper = faster and
 *   longer); uphill bleeds it quickly, so the slide ends on an incline.
 * - The player can nudge the course but cannot turn around.
 * - It ends when speed runs out, on a timeout, or when the player cancels it.
 *
 * Fortnite's internal numbers are not published. The values below are tuned to the
 * documented feel (roughly sprint speed in, crouch speed out, a few seconds on
 * flat ground) and are the single place to adjust the feel.
 *
 * This module is pure: it has no THREE or world dependencies, so it can be tested
 * headless (see scripts/slide-smoke-test.mts).
 */

export const SLIDE = {
  /** Ctrl must stay held this long, while sprinting, to start a slide (s). A shorter press just crouches. */
  holdTime: 0.2,
  /** Minimum ground speed to enter a slide (m/s): sprint-level, so slides never start from standing. */
  minEntrySpeed: 4.0,
  /** Entry speed is capped here so a fall or boost cannot launch an absurd slide (m/s). */
  maxEntrySpeed: 10.0,
  /** Deceleration on flat ground (m/s^2). */
  flatFriction: 2.2,
  /** Gravity used for the downhill component (m/s^2). */
  gravity: 9.81,
  /** Slope gradients (rise over run) are clamped to this, so cliffs cannot launch the player. */
  maxGrade: 0.9,
  /** Hard speed ceiling while sliding (m/s). */
  maxSpeed: 14.0,
  /** Below this speed the slide ends and the player drops to crouch (m/s). */
  endSpeed: 3.0,
  /** Hard time limit for one slide (s); a long downhill still ends eventually. */
  maxTime: 8.0,
  /** Steering limit: how fast the course can turn toward the input (rad/s). */
  steerRate: 1.1,
} as const;

export interface SlideMotion {
  /** Horizontal velocity (m/s). */
  vx: number;
  vz: number;
  /** Seconds since the slide started. */
  time: number;
}

export interface SlideStep extends SlideMotion {
  /** True when this step ends the slide. */
  ended: boolean;
}

/**
 * Advance a slide by `dt`.
 * @param steer desired world-space direction from the movement keys, or null for none.
 * @param grade terrain gradient (d height / dx, d height / dz) at the player.
 */
export function stepSlide(
  motion: SlideMotion,
  steer: { x: number; z: number } | null,
  grade: { x: number; z: number },
  dt: number,
): SlideStep {
  let speed = Math.hypot(motion.vx, motion.vz);
  if (speed < 1e-4) {
    return { vx: 0, vz: 0, time: motion.time, ended: true };
  }
  let dx = motion.vx / speed;
  let dz = motion.vz / speed;

  // Limited steering: rotate the course toward the input, never past a fixed turn rate,
  // so the slide can be bent but not reversed.
  if (steer) {
    const sLen = Math.hypot(steer.x, steer.z);
    if (sLen > 1e-4) {
      const sx = steer.x / sLen;
      const sz = steer.z / sLen;
      const cross = dx * sz - dz * sx;
      const dot = dx * sx + dz * sz;
      const maxTurn = SLIDE.steerRate * dt;
      const turn = Math.max(-maxTurn, Math.min(maxTurn, Math.atan2(cross, dot)));
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      [dx, dz] = [dx * cos - dz * sin, dx * sin + dz * cos];
    }
  }

  // Slope along the course: positive when climbing, negative when descending.
  const gradX = clampMagnitude(grade.x, SLIDE.maxGrade);
  const gradZ = clampMagnitude(grade.z, SLIDE.maxGrade);
  const along = gradX * dx + gradZ * dz;
  const accel = -SLIDE.gravity * along - SLIDE.flatFriction;

  speed = Math.min(SLIDE.maxSpeed, Math.max(0, speed + accel * dt));
  const time = motion.time + dt;
  const ended = speed < SLIDE.endSpeed || time >= SLIDE.maxTime;
  return { vx: dx * speed, vz: dz * speed, time, ended };
}

/** Start speed for a slide: the pre-slide momentum, capped. */
export function slideEntryVelocity(vx: number, vz: number): { x: number; z: number } {
  const speed = Math.hypot(vx, vz);
  if (speed < 1e-4) return { x: 0, z: 0 };
  const scale = Math.min(1, SLIDE.maxEntrySpeed / speed);
  return { x: vx * scale, z: vz * scale };
}

function clampMagnitude(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}
