/**
 * Slide-kick and slide-accuracy rules, shared by the browser client and the game
 * server so both enforce the same reach. Dependency-free (no three.js, no DOM).
 */

export const KICK = {
  /** Horizontal reach from the slider to the target (m). */
  range: 1.25,
  /** Largest height difference that still counts as a body contact (m). */
  maxHeightGap: 1.4,
  /** Slide speed needed for a slide to kick (m/s). */
  minSpeed: 5.0,
  /** Health removed by one kick, before shield. */
  damage: 20,
  /** Speed given to the kicked player, which decays quickly (m/s). */
  knockSpeed: 7.5,
  /** Extra reach the server allows for network latency (m). */
  serverSlack: 0.6,
  /** Minimum time between kicks by one player, enforced by the server (ms). */
  cooldownMs: 350,
  /** Cosine of the widest angle off the slide course a kick can land in (60°). */
  facingCos: 0.5,
} as const;

/** Maximum aim jitter while sliding and firing (radians): a slide is an inaccurate shot. */
export const SLIDE_SPREAD = 0.07;

export interface KickCandidate {
  id: string;
  x: number;
  y: number;
  z: number;
}

/**
 * The closest candidate a slide can kick from `from` along `course` (a unit vector on
 * the ground plane), or null. Candidates must be ahead of the slider, within reach and
 * roughly at the same height.
 */
export function pickKickTarget(
  from: { x: number; y: number; z: number },
  course: { x: number; z: number },
  candidates: ReadonlyArray<KickCandidate>,
  range: number = KICK.range,
): KickCandidate | null {
  let best: KickCandidate | null = null;
  let bestDistance = range;
  for (const candidate of candidates) {
    if (Math.abs(candidate.y - from.y) > KICK.maxHeightGap) continue;
    const dx = candidate.x - from.x;
    const dz = candidate.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-4 || distance > bestDistance) continue;
    const ahead = (dx * course.x + dz * course.z) / distance;
    if (ahead < KICK.facingCos) continue;
    best = candidate;
    bestDistance = distance;
  }
  return best;
}

/**
 * Horizontal unit vector from `from` to `to`, used as the knockback direction.
 * Returns null when the two points coincide.
 */
export function knockDirection(
  from: { x: number; z: number },
  to: { x: number; z: number },
): { x: number; z: number } | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-4) return null;
  return { x: dx / length, z: dz / length };
}

/**
 * Jitter an aim direction in place by up to SLIDE_SPREAD in yaw and pitch, then
 * renormalise. `random` returns values in [0, 1) and can be replaced in tests.
 */
export function applySlideSpread(
  aim: { x: number; y: number; z: number },
  random: () => number = Math.random,
): void {
  const yaw = (random() * 2 - 1) * SLIDE_SPREAD;
  const pitch = (random() * 2 - 1) * SLIDE_SPREAD * 0.6;
  // Rotate about the vertical axis, then tilt toward the horizon.
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x = aim.x * cosY + aim.z * sinY;
  const z = -aim.x * sinY + aim.z * cosY;
  const y = aim.y + pitch;
  const length = Math.hypot(x, y, z) || 1;
  aim.x = x / length;
  aim.y = y / length;
  aim.z = z / length;
}
