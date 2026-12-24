import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';
import { stormDamageAt, stormRadiusAt } from '../src/game/stormRules';
import { finite, rosterView, send, type Player } from './protocol';

/** Rejects nonsense coordinates only; the storm, not a position limit, bounds the island. */
const COORDINATE_LIMIT = 1000;

/** Rooms, rosters, authoritative state/shooting rules, storm damage. */
export class GameServer {
  private readonly players = new Map<WebSocket, Player>();
  private readonly rooms = new Map<string, Set<Player>>();

  constructor(http: Server) {
    const wss = new WebSocketServer({ server: http, path: '/play', maxPayload: 16_384 });
    wss.on('connection', (socket) => this.handleConnection(socket));
  }

  roomCount() {
    return this.rooms.size;
  }

  private broadcast(room: string, data: unknown, except?: WebSocket) {
    for (const p of this.rooms.get(room) ?? []) if (p.socket !== except) send(p.socket, data);
  }

  private updateRoster(room: string) {
    const peers = rosterView(this.rooms.get(room) ?? []);
    this.broadcast(room, { type: 'players', peers });
  }

  private handleConnection(socket: WebSocket) {
    socket.on('message', (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      let player = this.players.get(socket);
      if (msg.type === 'join' && !player) {
        const playlist = ['solo', 'duos', 'squads'].includes(msg.playlist) ? msg.playlist : 'solo';
        const build = !!msg.build;
        const room = `${playlist}:${build ? 'build' : 'zero'}`;
        player = {
          id: randomUUID(),
          name: String(msg.name ?? 'PLAYER').slice(0, 16),
          socket,
          playlist,
          build,
          room,
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          pitch: 0,
          face: 0,
          speed: 0,
          crouched: false,
          dir: 0,
          sliding: false,
          aiming: false,
          airborne: false,
          weapon: 0,
          health: 100,
          shield: 50,
          alive: true,
          stormStart: Date.now(),
          ready: false,
          lastStateAt: Date.now(),
          lastShotAt: 0,
          lastStormDamageAt: 0,
        };
        this.players.set(socket, player);
        if (!this.rooms.has(room)) this.rooms.set(room, new Set());
        const group = this.rooms.get(room)!;
        const peers = [...group].map((p) => ({
          id: p.id,
          name: p.name,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          health: p.health,
          alive: p.alive,
        }));
        group.add(player);
        send(socket, { type: 'welcome', id: player.id, peers, room, playerCount: group.size });
        this.broadcast(room, { type: 'notice', message: `${player.name} DROPPED IN` }, socket);
        this.updateRoster(room);
        return;
      }
      if (!player) return;
      if (msg.type === 'state') {
        const now = Date.now(),
          targetX = finite(msg.x, player.x, -COORDINATE_LIMIT, COORDINATE_LIMIT),
          targetZ = finite(msg.z, player.z, -COORDINATE_LIMIT, COORDINATE_LIMIT);
        const dx = targetX - player.x,
          dz = targetZ - player.z,
          step = Math.hypot(dx, dz),
          maxStep = Math.max(2, ((now - player.lastStateAt) / 1000) * 14 + 0.7);
        if (step > maxStep) {
          player.x += (dx / step) * maxStep;
          player.z += (dz / step) * maxStep;
        } else {
          player.x = targetX;
          player.z = targetZ;
        }
        player.lastStateAt = now;
        player.y = finite(msg.y, player.y, -10, 120);
        player.yaw = finite(msg.yaw, player.yaw, -Math.PI, Math.PI);
        player.pitch = finite(msg.pitch, player.pitch, -0.85, 0.85);
        player.face = finite(msg.face, player.face, -Math.PI, Math.PI);
        player.speed = finite(msg.speed, player.speed, 0, 16);
        player.crouched = msg.crouched === true;
        player.dir = Math.round(finite(msg.dir, player.dir, 0, 7));
        player.sliding = msg.sliding === true;
        player.aiming = msg.aiming === true;
        player.airborne = msg.airborne === true;
        player.weapon = Math.round(finite(msg.weapon, player.weapon, 0, 2));
        player.alive = msg.alive !== false && player.health > 0;
        const stormDepth =
          Math.hypot(player.x, player.z) - stormRadiusAt((now - player.stormStart) / 1000);
        if (player.alive && stormDepth > 0 && now - player.lastStormDamageAt >= 1000) {
          player.lastStormDamageAt = now;
          const amount = stormDamageAt(stormDepth),
            shieldDamage = Math.min(player.shield, amount);
          player.shield -= shieldDamage;
          player.health = Math.max(0, player.health - (amount - shieldDamage));
          player.alive = player.health > 0;
          send(socket, {
            type: 'damage',
            self: player.id,
            target: player.id,
            amount,
            health: player.health,
            shield: player.shield,
            eliminated: !player.alive,
            source: 'storm',
          });
          if (!player.alive) {
            const survivors = [...(this.rooms.get(player.room) ?? [])].filter(
              (candidate) => candidate.alive,
            );
            if (survivors.length === 1 && (this.rooms.get(player.room)?.size ?? 0) > 1)
              send(survivors[0].socket, { type: 'victory', self: survivors[0].id });
          }
        }
        this.updateRoster(player.room);
      } else if (msg.type === 'shoot') {
        if (!player.alive) return;
        const weapon = msg.weapon === 1 ? 1 : 0,
          now = Date.now(),
          cooldown = weapon === 1 ? 520 : 115;
        if (now - player.lastShotAt < cooldown) return;
        player.lastShotAt = now;
        const yaw = finite(msg.yaw, player.yaw, -Math.PI, Math.PI),
          pitch = finite(msg.pitch, player.pitch, -0.85, 0.85),
          cosPitch = Math.cos(pitch),
          dirX = Math.sin(yaw) * cosPitch,
          dirZ = Math.cos(yaw) * cosPitch;
        this.broadcast(
          player.room,
          { type: 'player-shot', id: player.id, x: player.x, z: player.z, yaw, pitch, weapon },
          socket,
        );
        let target: Player | undefined;
        let nearest = weapon === 1 ? 27 : 67;
        for (const candidate of this.rooms.get(player.room) ?? []) {
          if (candidate === player || !candidate.alive) continue;
          const dx = candidate.x - player.x,
            dz = candidate.z - player.z,
            along = dx * dirX + dz * dirZ,
            side = Math.sqrt(Math.max(0, dx * dx + dz * dz - along * along));
          if (along > 1 && along < nearest && side < (weapon === 1 ? 2.5 : 1.4)) {
            nearest = along;
            target = candidate;
          }
        }
        if (target) {
          const amount = weapon === 1 ? 70 : 26,
            shieldDamage = Math.min(target.shield, amount);
          target.shield -= shieldDamage;
          target.health = Math.max(0, target.health - (amount - shieldDamage));
          target.alive = target.health > 0;
          send(target.socket, {
            type: 'damage',
            self: target.id,
            target: target.id,
            amount,
            health: target.health,
            shield: target.shield,
            eliminated: !target.alive,
            attacker: player.id,
          });
          if (!target.alive) {
            send(player.socket, {
              type: 'elimination',
              self: player.id,
              killer: player.id,
              name: target.name,
            });
            this.broadcast(
              player.room,
              { type: 'notice', message: `${player.name} ELIMINATED ${target.name}` },
              socket,
            );
            const survivors = [...(this.rooms.get(player.room) ?? [])].filter(
              (candidate) => candidate.alive,
            );
            if (survivors.length === 1 && (this.rooms.get(player.room)?.size ?? 0) > 1)
              send(survivors[0].socket, { type: 'victory', self: survivors[0].id });
          }
          this.updateRoster(player.room);
        }
      } else if (msg.type === 'ready') {
        // Loading takes a while: restart the storm clock at the drop so the wall the player
        // sees and the one that hurts are the same. Only once, or the storm could be held off.
        if (!player.ready) player.stormStart = Date.now();
        player.ready = true;
        this.broadcast(player.room, { type: 'notice', message: `${player.name} IS READY` }, socket);
      }
    });
    socket.on('close', () => {
      const player = this.players.get(socket);
      if (!player) return;
      this.players.delete(socket);
      this.rooms.get(player.room)?.delete(player);
      if (this.rooms.get(player.room)?.size === 0) this.rooms.delete(player.room);
      else {
        this.broadcast(player.room, { type: 'notice', message: `${player.name} LEFT THE ISLAND` });
        this.updateRoster(player.room);
      }
    });
  }
}
