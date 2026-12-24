import * as THREE from 'three';
import { clamp, distance } from './math';
import type { PhysicsWorld } from './physics';
import type { Actor } from './types';

/** Bots start turning back this far inside the wall. */
const STORM_MARGIN = 5;

export interface BotsHost {
  actors: Actor[];
  player: Actor | null;
  elapsed: number;
  health: number;
  shield: number;
  stormRadius: number;
  physics: PhysicsWorld | null;
  onEvent: (kind: 'hit' | 'elim' | 'damage' | 'reload' | 'storm', message: string) => void;
  syncHUD(): void;
  finish(won: boolean): void;
}

export function separateActors(host: BotsHost) {
  const locals = host.actors.filter((a) => a.alive && !a.remote && !a.isLobbyHero);
  for (let i = 0; i < locals.length; i++)
    for (let j = i + 1; j < locals.length; j++) {
      const pa = locals[i].root.position,
        pb = locals[j].root.position;
      if (Math.abs(pa.y - pb.y) > 1.4) continue;
      let dx = pb.x - pa.x,
        dz = pb.z - pa.z;
      let d = Math.hypot(dx, dz);
      const minD = 0.84;
      if (d >= minD) continue;
      if (d < 1e-6) {
        dx = 1;
        dz = 0;
        d = 1;
      }
      const push = ((minD - d) / 2) * (dx / d),
        pushZ = ((minD - d) / 2) * (dz / d);
      pa.x -= push;
      pa.z -= pushZ;
      pb.x += push;
      pb.z += pushZ;
    }
}
export function updateBots(host: BotsHost, dt: number) {
  if (!host.player) return;
  for (const bot of host.actors) {
    if (!bot.bot || !bot.alive) continue;
    bot.cooldown -= dt;
    const p = bot.root.position,
      pp = host.player.root.position,
      d = distance(p, pp);
    bot.aiming = d < 31;
    bot.firing = bot.aiming;
    if (bot.aiming) {
      bot.aimWorldYaw = Math.atan2(pp.x - p.x, pp.z - p.z);
      bot.aimPitch = clamp(Math.atan2(pp.y + 1.02 - (p.y + 1.3), d), -0.5, 0.5);
    }
    // Bots run through the same capsule physics as the player:
    // they collide with trees/buildings, step onto POI platforms,
    // and slide around corners instead of ghosting through.
    let desiredX = 0,
      desiredZ = 0;
    if (d < 43 && d > 7) {
      const dx = (pp.x - p.x) / d,
        dz = (pp.z - p.z) / d;
      const strafe = Math.sin(host.elapsed * 1.4 + bot.id.charCodeAt(0)) * 0.4;
      desiredX = (-dx * 0.76 + Math.cos(Math.atan2(dz, dx)) * strafe) * 3.1;
      desiredZ = (-dz * 0.76 + Math.sin(Math.atan2(dz, dx)) * strafe) * 3.1;
      bot.root.rotation.y = Math.atan2(dx, dz);
    }
    // The storm wall is the bots' only boundary too: they give ground near it and run
    // for the eye once it has passed them.
    const fromCenter = Math.hypot(p.x, p.z);
    const pull = clamp((fromCenter - host.stormRadius + STORM_MARGIN) / STORM_MARGIN, 0, 1);
    if (pull > 0 && fromCenter > 1) {
      const pace = fromCenter > host.stormRadius ? 6 : 3.1;
      desiredX += ((-p.x / fromCenter) * pace - desiredX) * pull;
      desiredZ += ((-p.z / fromCenter) * pace - desiredZ) * pull;
      if (!bot.aiming) bot.root.rotation.y = Math.atan2(-p.x, -p.z);
    }
    const wantSpeed = Math.hypot(desiredX, desiredZ);
    if (wantSpeed > 1 && (bot.stuckTime ?? 0) > 0.6) {
      // Pushing against an obstacle without progress: sidestep
      // around it for a moment instead of grinding forever.
      bot.stuckTime = 0;
      const side = bot.id.charCodeAt(0) % 2 === 0 ? 1 : -1;
      const a = side * 2.1,
        cos = Math.cos(a),
        sin = Math.sin(a);
      const rx = desiredX * cos - desiredZ * sin;
      desiredZ = desiredX * sin + desiredZ * cos;
      desiredX = rx;
    }
    const res = host.physics!.moveBody(p, bot, { x: desiredX, z: desiredZ }, dt, {
      height: 1.8,
    });
    const botSpeed = Math.hypot(res.actualVelX, res.actualVelZ);
    bot.walk = botSpeed > 0.35;
    bot.moveSpeed = botSpeed;
    bot.airborne = !bot.grounded;
    if (wantSpeed > 1 && botSpeed < 0.4) bot.stuckTime = (bot.stuckTime ?? 0) + dt;
    else bot.stuckTime = 0;
    if (d < 31 && bot.cooldown <= 0) {
      bot.cooldown = 1.4 + Math.random() * 1.9;
      // Cover blocks bot fire exactly like it blocks movement.
      const eye = new THREE.Vector3(p.x, p.y + 1.3, p.z);
      const toPlayer = new THREE.Vector3(pp.x, pp.y + 1.02, pp.z).sub(eye);
      const dist3d = toPlayer.length();
      const wallDist = host.physics!.raycast(eye, toPlayer.normalize(), dist3d);
      const accuracy = clamp((32 - d) / 36, 0.12, 0.56);
      if (wallDist === null && Math.random() < accuracy) {
        const damage = 8 + Math.floor(Math.random() * 8);
        if (host.shield > 0) {
          const absorbed = Math.min(host.shield, damage);
          host.shield -= absorbed;
          host.health -= damage - absorbed;
        } else host.health -= damage;
        host.onEvent('damage', 'UNDER FIRE');
        if (host.health <= 0) {
          host.health = 0;
          host.finish(false);
          return;
        }
        host.syncHUD();
      }
    }
  }
}
