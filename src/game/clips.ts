import type { Actor, CharacterClipName } from './types';

/** Ground speed (m/s) each locomotion cycle was authored for. */
// The UAL clips are realistic-speed mocap, so these values are cadence
// references: timeScale = moveSpeed / REF_SPEED lands near 1.0-1.35 at
// each tier's game speed (ADS-walk 4.2, jog 8.0, sprint 12.5, crouch 3.8).
/** Directional walk clips by sector (0 = forward, clockwise in 45 deg steps). */
export const DIRECTIONAL_WALK: CharacterClipName[] = [
  'Walk',
  'WalkFwdRight',
  'WalkRight',
  'WalkBackRight',
  'WalkBack',
  'WalkBackLeft',
  'WalkLeft',
  'WalkFwdLeft',
];
export const REF_SPEED: Partial<Record<CharacterClipName, number>> = {
  Walk: 4.0,
  Run: 7.3,
  Sprint: 9.3,
  CrouchWalk: 2.7,
  WalkLeft: 4.0,
  WalkRight: 4.0,
  WalkBack: 4.0,
  WalkBackLeft: 4.0,
  WalkBackRight: 4.0,
  WalkFwdLeft: 4.0,
  WalkFwdRight: 4.0,
};

export function selectClip(actor: Actor): CharacterClipName {
  if (actor.emoting) return 'Dance';
  if (actor.isLobbyHero) return 'IdleUnarmed'; // lobby presentation: empty hands
  if (actor.airborne) return actor.airTime > 0.3 ? 'Fall' : 'Jump';
  if (actor.sliding) return 'Slide';
  if (actor.crouched) return actor.walk ? 'CrouchWalk' : 'CrouchIdle';
  // Turning in place to follow the camera: shuffle-step instead of
  // sliding the planted feet around.
  if (!actor.walk) return actor.turnInPlace ? 'Walk' : 'Idle';
  if (actor.sprinting && !actor.firing) return 'Sprint'; // hands-free sprint cycle
  // Directional walk set (8-way sector relative to facing) for
  // walk speeds and for sideways/backward sectors at jog speed, so
  // strafing and backpedaling step properly instead of moonwalking
  // with the forward cycle. Forward/diagonal-forward jog uses Run.
  const sector = actor.moveSector & 7;
  if (actor.moveSpeed < 6.5 || (sector >= 2 && sector <= 6))
    return DIRECTIONAL_WALK[sector] ?? 'Walk';
  return 'Run';
}

export function fadeDuration(from: CharacterClipName | null, to: CharacterClipName): number {
  if (to === 'Slide') return 0.07;
  if (
    from === 'CrouchIdle' ||
    from === 'CrouchWalk' ||
    to === 'CrouchIdle' ||
    to === 'CrouchWalk'
  )
    return 0.17;
  return 0.14;
}
