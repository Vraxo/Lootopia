import { WebSocket } from 'ws';
import type { NetworkPeer } from '../src/shared/wire';

export type Player = {
  id: string;
  name: string;
  socket: WebSocket;
  playlist: string;
  build: boolean;
  room: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  face: number;
  speed: number;
  crouched: boolean;
  dir: number;
  sliding: boolean;
  aiming: boolean;
  airborne: boolean;
  weapon: number;
  health: number;
  shield: number;
  alive: boolean;
  /** When this player's storm clock started: the drop, or joining until the client is ready. */
  stormStart: number;
  ready: boolean;
  lastStateAt: number;
  lastShotAt: number;
  lastKickAt: number;
  lastStormDamageAt: number;
};

export function send(socket: WebSocket, data: unknown) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
}

export function rosterView(players: Iterable<Player>): NetworkPeer[] {
  return [...players].map((p) => ({
    id: p.id,
    name: p.name,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
    pitch: p.pitch,
    face: p.face,
    speed: p.speed,
    crouched: p.crouched,
    dir: p.dir,
    sliding: p.sliding,
    aiming: p.aiming,
    airborne: p.airborne,
    weapon: p.weapon,
    health: p.health,
    alive: p.alive,
  }));
}

export function finite(value: unknown, fallback: number, min: number, max: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
