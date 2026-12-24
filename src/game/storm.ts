import { stormDamageAt, stormRadiusAt } from './stormRules';
import type { Actor, EventCallback } from './types';
import type { IslandWorld } from './world';

export interface StormHost {
  elapsed: number;
  stormRadius: number;
  nextStorm: number;
  stormDamageTimer: number;
  health: number;
  shield: number;
  actors: Actor[];
  player: Actor | null;
  onlineMode: boolean;
  island: IslandWorld | null;
  onEvent: EventCallback;
  syncHUD(): void;
  finish(won: boolean): void;
}

/** Metres beyond the storm wall; negative while still inside the eye. */
export function stormDepth(position: { x: number; z: number }, radius: number) {
  return Math.hypot(position.x, position.z) - radius;
}

/** Bots answer to the same storm as the player, so one that gets caught outside is lost too. */
function damageBots(host: StormHost, dt: number) {
  for (const bot of host.actors) {
    if (!bot.bot || !bot.alive) continue;
    const depth = stormDepth(bot.root.position, host.stormRadius);
    bot.stormTime = depth > 0 ? (bot.stormTime ?? 0) + dt : 0;
    if (bot.stormTime < 1) continue;
    bot.stormTime = 0;
    bot.health -= stormDamageAt(depth);
    if (bot.health > 0) continue;
    bot.alive = false;
    bot.root.visible = false;
    host.onEvent('elim', `${bot.name} WAS LOST TO THE STORM`);
    host.syncHUD();
    if (!host.actors.some((a) => a.bot && a.alive)) host.finish(true);
  }
}

export function updateStorm(host: StormHost, dt: number) {
  host.stormRadius = stormRadiusAt(host.elapsed);
  host.island?.storm.setRadius(host.stormRadius);
  if (host.elapsed >= host.nextStorm) {
    host.nextStorm += 48;
    host.onEvent('storm', 'STORM EYE SHRINKING');
  }
  // Online the server owns health, using the same rules.
  if (host.onlineMode || !host.player) return;
  damageBots(host, dt);
  const depth = stormDepth(host.player.root.position, host.stormRadius);
  if (depth <= 0) {
    host.stormDamageTimer = 0;
    return;
  }
  host.stormDamageTimer += dt;
  if (host.stormDamageTimer < 1) return;
  host.stormDamageTimer = 0;
  const damage = stormDamageAt(depth);
  const absorbed = Math.min(host.shield, damage);
  host.shield -= absorbed;
  host.health = Math.max(0, host.health - (damage - absorbed));
  if (host.health <= 0) host.finish(false);
  host.syncHUD();
}
