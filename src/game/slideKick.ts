import { audio } from '../audio';
import { KICK, knockDirection, pickKickTarget, type KickCandidate } from '../shared/slideKick';
import type { Actor } from './types';

/** How fast a bot's knockback dies away (1/s). */
export const BOT_KNOCK_RATE = 6;

export interface SlideKickHost {
  player: Actor | null;
  actors: Actor[];
  slideActive: boolean;
  slideX: number;
  slideZ: number;
  moveVelocityX: number;
  moveVelocityZ: number;
  /** Targets already kicked during the current slide, so one slide kicks each body once. */
  kickedThisSlide: Set<string>;
  networkSend: ((message: Record<string, unknown>) => void) | null;
  elims: number;
  onEvent(kind: 'hit' | 'elim', message: string): void;
  updateElimUI(): void;
  finish(won: boolean): void;
  syncHUD(): void;
}

/**
 * Slide kick: a sliding player that runs into a body knocks it back and hurts it.
 * Bots are resolved here. Remote players are authoritative on the server, so a
 * kick on them is sent as a request and the server validates it.
 */
export function updateSlideKick(host: SlideKickHost) {
  const player = host.player;
  if (!player) return;
  if (!host.slideActive) {
    host.kickedThisSlide.clear();
    return;
  }
  const speed = Math.hypot(host.moveVelocityX, host.moveVelocityZ);
  if (speed < KICK.minSpeed) return;

  const candidates: KickCandidate[] = [];
  for (const actor of host.actors) {
    if (!actor.alive || actor === player || actor.isLobbyHero) continue;
    if (!actor.remote && !actor.bot) continue;
    if (host.kickedThisSlide.has(actor.id)) continue;
    const p = actor.root.position;
    candidates.push({ id: actor.id, x: p.x, y: p.y, z: p.z });
  }
  const course = { x: host.slideX, z: host.slideZ };
  const hit = pickKickTarget(player.root.position, course, candidates);
  if (!hit) return;
  host.kickedThisSlide.add(hit.id);
  const actor = host.actors.find((a) => a.id === hit.id);
  if (!actor) return;

  if (actor.remote) {
    host.networkSend?.({ type: 'slide-kick', target: actor.id });
    return;
  }

  // Bot: the kick hurts it and knocks it along the line from the slider.
  const dir = knockDirection(player.root.position, actor.root.position) ?? course;
  actor.knockX = dir.x * KICK.knockSpeed;
  actor.knockZ = dir.z * KICK.knockSpeed;
  actor.health -= KICK.damage;
  audio.play('impact', 0.42);
  host.onEvent('hit', '');
  if (actor.health <= 0) {
    actor.alive = false;
    actor.root.visible = false;
    host.elims++;
    host.onEvent('elim', `${actor.name} ELIMINATED`);
    host.updateElimUI();
    if (host.actors.filter((a) => a.bot && a.alive).length === 0 && !host.networkSend)
      host.finish(true);
  }
  host.syncHUD();
}

/** Carry a bot's kick knockback and let it decay. Call once per frame for each actor. */
export function tickKnockback(actor: Actor, dt: number) {
  if (!actor.knockX && !actor.knockZ) return;
  const p = actor.root.position;
  p.x += (actor.knockX ?? 0) * dt;
  p.z += (actor.knockZ ?? 0) * dt;
  const decay = 1 - Math.exp(-BOT_KNOCK_RATE * dt);
  actor.knockX = (actor.knockX ?? 0) * (1 - decay);
  actor.knockZ = (actor.knockZ ?? 0) * (1 - decay);
  if (Math.hypot(actor.knockX, actor.knockZ) < 0.05) {
    actor.knockX = 0;
    actor.knockZ = 0;
  }
}
