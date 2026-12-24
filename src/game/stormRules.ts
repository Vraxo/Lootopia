/**
 * Storm timing and damage, shared by the client, the bots and the game server so the wall on
 * screen is always the line that hurts. The storm is the island's only boundary: nothing blocks
 * movement, but damage climbs with distance, so running outwards is always fatal in the end.
 */
export const STORM_START_RADIUS = 56;
export const STORM_MIN_RADIUS = 12;
/** Seconds before the eye starts to close. */
export const STORM_HOLD = 65;
/** Metres per second. */
const STORM_CLOSE_SPEED = 0.18;
/** Damage per second just past the wall, and how it grows further out. */
const STORM_DAMAGE = 5;
const STORM_DAMAGE_GROWTH = 0.5;
const STORM_SHALLOW = 10;

/** Radius of the safe eye `elapsed` seconds into a match, centred on the island. */
export function stormRadiusAt(elapsed: number) {
  const closing = Math.max(0, elapsed - STORM_HOLD) * STORM_CLOSE_SPEED;
  return Math.max(STORM_MIN_RADIUS, STORM_START_RADIUS - closing);
}

/** Whole damage points for one second spent `depth` metres beyond the wall. */
export function stormDamageAt(depth: number) {
  if (depth <= 0) return 0;
  return Math.round(STORM_DAMAGE + Math.max(0, depth - STORM_SHALLOW) * STORM_DAMAGE_GROWTH);
}
