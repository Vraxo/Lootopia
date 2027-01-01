import { placeNameAt } from './minimap';
import { stormDepth } from './storm';
import type { Actor, HudCallback } from './types';
import { ammoOf, reserveOf, type AmmoState } from './weaponAmmo';

/**
 * HUD state sync: pushes the player's health/ammo/storm snapshot to the HUD
 * callback, updates the elimination counter element, and finishes the match
 * (exit pointer lock + finish callback). IslandGame keeps one-line facade
 * methods delegating here.
 */
export interface HudSyncHost extends AmmoState {
  player: Actor | null;
  actors: Actor[];
  peerActors: ReadonlyMap<string, Actor>;
  health: number;
  shield: number;
  weapon: number;
  elims: number;
  elapsed: number;
  nextStorm: number;
  stormRadius: number;
  active: boolean;
  fireHeld: boolean;
  onHUD: HudCallback;
  onFinish: (won: boolean) => void;
}

export function syncHUD(host: HudSyncHost) {
  const at = host.player?.root.position ?? { x: 0, z: 0 };
  host.onHUD({
    health: host.health,
    shield: host.shield,
    ammo: ammoOf(host, host.weapon),
    reserve: reserveOf(host, host.weapon),
    weapon: host.weapon,
    remaining:
      host.actors.filter((a) => a.bot && a.alive).length +
      [...host.peerActors.values()].filter((a) => a.alive).length +
      1,
    elims: host.elims,
    time: host.elapsed,
    storm: host.nextStorm - host.elapsed,
    stormRadius: host.stormRadius,
    stormDepth: stormDepth(at, host.stormRadius),
    place: placeNameAt(at.x, at.z, host.stormRadius),
  });
}
export function updateElimUI(host: HudSyncHost) {
  const el = document.getElementById('elim-count');
  if (el) el.textContent = String(host.elims);
}
export function finishMatch(host: HudSyncHost, won: boolean) {
  if (!host.active) return;
  host.active = false;
  host.fireHeld = false;
  document.exitPointerLock?.();
  host.onFinish(won);
}
