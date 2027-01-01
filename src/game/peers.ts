import * as THREE from 'three';
import type { CharacterFactory } from './characters';
import { makeMuzzle } from './muzzleFx';
import { expDamp, euclideanModulo, smoothDampAngle } from './math';
import type { PlayerStateMessage } from '../shared/wire';
import type { Actor, NetworkPeer } from './types';

export interface PeersHost {
  peerActors: Map<string, Actor>;
  actors: Actor[];
  characters: CharacterFactory;
  player: Actor | null;
  yaw: number;
  cameraPitch: number;
  weapon: number;
  health: number;
  shield: number;
  scene: THREE.Scene;
  onEvent: (kind: 'hit' | 'elim' | 'damage' | 'reload' | 'storm', message: string) => void;
  lastNetwork: number;
  networkSend: ((message: Record<string, unknown>) => void) | null;
  syncHUD(): void;
  finish(won: boolean): void;
}

// Scratch vectors (makeMuzzle copies what it is handed, and this is never
// re-entered mid-call), so remote shots allocate nothing.
const _shotDir = new THREE.Vector3();
const _shotMuzzle = new THREE.Vector3();
const _shotFallback = new THREE.Vector3();

export function playRemoteShot(
  host: PeersHost,
  x: number,
  z: number,
  yaw: number,
  pitch = 0,
  id = '',
) {
  const c = Math.cos(pitch),
    dir = _shotDir.set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c);
  const peer = host.peerActors.get(id);
  if (peer && host.characters.getMuzzleWorld(peer, _shotMuzzle)) {
    host.characters.kickWeapon(peer);
    makeMuzzle(host, _shotMuzzle, dir, true, false, 0.35);
  } else {
    makeMuzzle(
      host,
      _shotFallback.set(x + dir.x * 0.7, 1.3 + dir.y * 0.7, z + dir.z * 0.7),
      dir,
      true,
      false,
      0.35,
    );
  }
}
export function applyRemoteDamage(
  host: PeersHost,
  damage: number,
  health: number,
  shield: number,
  eliminated: boolean,
  storm = false,
) {
  host.health = health;
  host.shield = shield;
  if (eliminated) host.finish(false);
  if (!storm) host.onEvent('damage', `HIT BY A PLAYER · ${damage}`);
  host.syncHUD();
}
export function setRemotePeers(host: PeersHost, peers: NetworkPeer[]) {
  const found = new Set<string>();
  for (const peer of peers) {
    if (host.player?.id === peer.id) continue;
    found.add(peer.id);
    let actor = host.peerActors.get(peer.id);
    if (!actor) {
      actor = host.characters.createActor(peer.name, false, true);
      actor.id = peer.id;
      host.peerActors.set(peer.id, actor);
      host.actors.push(actor);
    }
    actor.targetX = peer.x;
    actor.targetZ = peer.z;
    actor.targetY = peer.y ?? actor.targetY;
    actor.targetYaw = peer.face ?? peer.yaw;
    actor.health = peer.health;
    actor.alive = peer.alive;
    actor.root.visible = peer.alive;
    actor.crouched = peer.crouched ?? false;
    actor.moveSector = peer.dir ?? 0;
    actor.sliding = peer.sliding ?? false;
    actor.aiming = peer.aiming ?? false;
    actor.airborne = peer.airborne ?? false;
    actor.netSpeed = peer.speed ?? null;
    if (peer.speed !== undefined) actor.moveSpeed = peer.speed;
    if (peer.weapon !== undefined) host.characters.setWeaponVisual(actor, peer.weapon);
    actor.aimWorldYaw = peer.yaw;
    actor.aimPitch = peer.pitch ?? 0;
    actor.firing = peer.aiming ?? false;
  }
  for (const [id, actor] of host.peerActors) {
    if (!found.has(id)) {
      actor.root.visible = false;
      actor.alive = false;
    }
  }
}

export function tickPeers(host: PeersHost, dt: number) {
  host.peerActors.forEach((a) => {
    const blend = expDamp(11, dt),
      dx = a.targetX - a.root.position.x,
      dz = a.targetZ - a.root.position.z;
    a.root.position.x += dx * blend;
    a.root.position.z += dz * blend;
    // Remote Y is networked too (platforms/roofs): without it peers
    // render at y=0, sunk inside whatever they're standing on.
    a.root.position.y += (a.targetY - a.root.position.y) * blend;
    const inferredSpeed = dt > 0 ? (Math.hypot(dx, dz) * blend) / dt : 0;
    a.moveSpeed = a.netSpeed ?? inferredSpeed;
    a.walk = a.netSpeed !== null ? a.netSpeed > 0.3 : Math.hypot(dx, dz) > 0.12;
    a.sprinting = a.moveSpeed > 7.8 && !a.crouched;
    const smoothed = smoothDampAngle(a.root.rotation.y, a.targetYaw, a.yawVelocity ?? 0, 0.12, dt);
    a.root.rotation.y = smoothed.angle;
    a.yawVelocity = smoothed.velocity;
    host.characters.tickActor(a, dt);
  });
}

export function sendPlayerState(host: PeersHost) {
  if (!host.player) return;
  const p = host.player.root.position;
  if (performance.now() - host.lastNetwork > 90) {
    host.lastNetwork = performance.now();
    const message: PlayerStateMessage = {
      type: 'state',
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: host.yaw,
      pitch: host.cameraPitch,
      face: euclideanModulo(host.player.root.rotation.y + Math.PI, Math.PI * 2) - Math.PI,
      speed: host.player.moveSpeed,
      crouched: host.player.crouched,
      dir: host.player.moveSector,
      sliding: host.player.sliding,
      aiming: host.player.aiming,
      airborne: host.player.airborne,
      weapon: host.weapon,
      health: host.health,
      alive: true,
    };
    host.networkSend?.(message);
  }
}
