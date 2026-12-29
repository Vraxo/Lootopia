import type { Actor, CharacterClipName } from './types';

/**
 * Slide clip timing, in seconds into the composed Slide clip (see
 * scripts/build-character/clips.mjs): the start drop runs to SLIDE_INTRO_END, the
 * held low pose swings around the loop segment while sliding, and the rise-out
 * starts at SLIDE_EXIT_AT and runs to the end of the clip.
 */
export const SLIDE_INTRO_END = 0.72;
export const SLIDE_EXIT_AT = 1.18;
const SLIDE_HOLD_CENTER = 0.91;
const SLIDE_HOLD_SWING = 0.19;
const SLIDE_HOLD_RATE = 2.1;

/** Clip time of the held low pose at `clock` seconds into the hold (starts where the drop ends). */
export function slideHoldTime(clock: number): number {
  return (
    SLIDE_HOLD_CENTER - SLIDE_HOLD_SWING * Math.cos(SLIDE_HOLD_RATE * (clock - SLIDE_INTRO_END))
  );
}

/** Restart the slide clip at the drop (`intro`) or at the rise-out (`exit`). */
export function startSlidePhase(actor: Actor, phase: 'intro' | 'exit') {
  actor.slidePhase = phase;
  actor.slideClock = 0;
  if (actor.activeAction) {
    actor.activeAction.timeScale = 1;
    actor.activeAction.time = phase === 'intro' ? 0 : SLIDE_EXIT_AT;
  }
}

/** Ground speed (m/s) each locomotion cycle was authored for. */
// Cadence references matched to Fortnite speed tiers (ADS 3.2, run 5.5, sprint 7.4, crouch 3.0)
// so timeScale = moveSpeed / REF_SPEED stays snappy (~1.0-1.15) instead of slow-motion.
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
  Walk: 3.2,
  Run: 5.5,
  Sprint: 6.8,
  CrouchWalk: 2.5,
  WalkLeft: 3.2,
  WalkRight: 3.2,
  WalkBack: 3.2,
  WalkBackLeft: 3.2,
  WalkBackRight: 3.2,
  WalkFwdLeft: 3.2,
  WalkFwdRight: 3.2,
};

export function selectClip(actor: Actor): CharacterClipName {
  if (actor.emoting) return 'Dance';
  if (actor.isLobbyHero) return 'IdleUnarmed'; // lobby presentation: empty hands
  if (actor.airborne) return actor.airTime > 0.3 ? 'Fall' : 'Jump';
  // A slide keeps its clip through the rise-out after it ends.
  if (actor.sliding || actor.slidePhase === 'exit') return 'Slide';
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
  if (actor.moveSpeed < 4.0 || (sector >= 2 && sector <= 6))
    return DIRECTIONAL_WALK[sector] ?? 'Walk';
  return 'Run';
}

export function fadeDuration(from: CharacterClipName | null, to: CharacterClipName): number {
  if (to === 'Slide') return 0.07;
  if (from === 'CrouchIdle' || from === 'CrouchWalk' || to === 'CrouchIdle' || to === 'CrouchWalk')
    return 0.17;
  return 0.14;
}
