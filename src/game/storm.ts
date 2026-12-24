import * as THREE from 'three';
import type { Actor } from './types';
import { createStormRingGeometry } from './world/backdrop';

export interface StormHost {
  elapsed: number;
  stormRadius: number;
  nextStorm: number;
  stormDamageTimer: number;
  health: number;
  shield: number;
  player: Actor | null;
  onlineMode: boolean;
  scene: THREE.Scene;
  onEvent: (kind: 'hit' | 'elim' | 'damage' | 'reload' | 'storm', message: string) => void;
  syncHUD(): void;
  finish(won: boolean): void;
}

export function updateStorm(host: StormHost, dt: number) {
  host.stormRadius = Math.max(12, 56 - Math.max(0, host.elapsed - 65) * 0.18);
  const ring = host.scene.getObjectByName('stormRing') as THREE.Mesh | null;
  if (ring && Math.abs((ring.userData.radius ?? 58) - host.stormRadius) > 0.45) {
    ring.geometry.dispose();
    ring.geometry = createStormRingGeometry(host.stormRadius);
    ring.userData.radius = host.stormRadius;
  }
  if (host.elapsed >= host.nextStorm) {
    host.nextStorm += 48;
    host.onEvent('storm', 'STORM EYE SHRINKING');
  }
  if (
    host.player &&
    !host.onlineMode &&
    Math.hypot(host.player.root.position.x, host.player.root.position.z) > host.stormRadius
  ) {
    host.stormDamageTimer += dt;
    if (host.stormDamageTimer >= 1) {
      host.stormDamageTimer = 0;
      const damage = Math.min(5, host.health);
      if (host.shield > 0) {
        const absorbed = Math.min(host.shield, damage);
        host.shield -= absorbed;
        host.health -= damage - absorbed;
      } else host.health -= damage;
      if (host.health <= 0) host.finish(false);
      host.syncHUD();
    }
  } else host.stormDamageTimer = 0;
}
