import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { WebSocket, WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';

const port = Number(process.env.PORT ?? 4173);
const root = join(process.cwd(), 'dist');
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};
const http = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  let path = decodeURIComponent(url.pathname);
  if (path === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'lootopia-game', rooms: rooms.size }));
    return;
  }
  if (path === '/') path = '/index.html';
  const safe = normalize(join(root, path));
  if (!safe.startsWith(root + sep) || !existsSync(safe) || statSync(safe).isDirectory()) {
    const index = join(root, 'index.html');
    if (existsSync(index)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(readFileSync(index));
      return;
    }
    res.writeHead(503, { 'content-type': 'text/plain' });
    res.end('Run npm run build before starting the standalone game server.');
    return;
  }
  res.writeHead(200, {
    'content-type': mime[extname(safe)] ?? 'application/octet-stream',
    'cache-control': extname(safe) === '.html' ? 'no-cache' : 'public, max-age=86400',
  });
  res.end(readFileSync(safe));
});
type Player = {
  id: string;
  name: string;
  socket: WebSocket;
  playlist: string;
  build: boolean;
  room: string;
  x: number;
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
  joined: number;
  lastStateAt: number;
  lastShotAt: number;
  lastStormDamageAt: number;
};
const players = new Map<WebSocket, Player>();
const rooms = new Map<string, Set<Player>>();
const wss = new WebSocketServer({ server: http, path: '/play', maxPayload: 16_384 });
function send(socket: WebSocket, data: unknown) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
}
function roster(room: string) {
  return [...(rooms.get(room) ?? [])].map((p) => ({
    id: p.id,
    name: p.name,
    x: p.x,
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
function broadcast(room: string, data: unknown, except?: WebSocket) {
  for (const p of rooms.get(room) ?? []) if (p.socket !== except) send(p.socket, data);
}
function updateRoster(room: string) {
  const peers = roster(room);
  broadcast(room, { type: 'players', peers });
}
wss.on('connection', (socket) => {
  socket.on('message', (raw) => {
    let msg: any;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;
    let player = players.get(socket);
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
        joined: Date.now(),
        lastStateAt: Date.now(),
        lastShotAt: 0,
        lastStormDamageAt: 0,
      };
      players.set(socket, player);
      if (!rooms.has(room)) rooms.set(room, new Set());
      const group = rooms.get(room)!;
      const peers = [...group].map((p) => ({
        id: p.id,
        name: p.name,
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        health: p.health,
        alive: p.alive,
      }));
      group.add(player);
      send(socket, { type: 'welcome', id: player.id, peers, room, playerCount: group.size });
      broadcast(room, { type: 'notice', message: `${player.name} DROPPED IN` }, socket);
      updateRoster(room);
      return;
    }
    if (!player) return;
    if (msg.type === 'state') {
      const now = Date.now(),
        targetX = finite(msg.x, player.x, -75, 75),
        targetZ = finite(msg.z, player.z, -75, 75);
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
      const stormElapsed = (now - player.joined) / 1000,
        stormRadius = Math.max(12, 56 - Math.max(0, stormElapsed - 65) * 0.18);
      if (
        player.alive &&
        Math.hypot(player.x, player.z) > stormRadius &&
        now - player.lastStormDamageAt >= 1000
      ) {
        player.lastStormDamageAt = now;
        const amount = 5,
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
          const survivors = [...(rooms.get(player.room) ?? [])].filter(
            (candidate) => candidate.alive,
          );
          if (survivors.length === 1 && (rooms.get(player.room)?.size ?? 0) > 1)
            send(survivors[0].socket, { type: 'victory', self: survivors[0].id });
        }
      }
      updateRoster(player.room);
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
      broadcast(
        player.room,
        { type: 'player-shot', id: player.id, x: player.x, z: player.z, yaw, pitch, weapon },
        socket,
      );
      let target: Player | undefined;
      let nearest = weapon === 1 ? 27 : 67;
      for (const candidate of rooms.get(player.room) ?? []) {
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
          broadcast(
            player.room,
            { type: 'notice', message: `${player.name} ELIMINATED ${target.name}` },
            socket,
          );
          const survivors = [...(rooms.get(player.room) ?? [])].filter(
            (candidate) => candidate.alive,
          );
          if (survivors.length === 1 && (rooms.get(player.room)?.size ?? 0) > 1)
            send(survivors[0].socket, { type: 'victory', self: survivors[0].id });
        }
        updateRoster(player.room);
      }
    } else if (msg.type === 'ready') {
      broadcast(player.room, { type: 'notice', message: `${player.name} IS READY` }, socket);
    }
  });
  socket.on('close', () => {
    const player = players.get(socket);
    if (!player) return;
    players.delete(socket);
    rooms.get(player.room)?.delete(player);
    if (rooms.get(player.room)?.size === 0) rooms.delete(player.room);
    else {
      broadcast(player.room, { type: 'notice', message: `${player.name} LEFT THE ISLAND` });
      updateRoster(player.room);
    }
  });
});
function finite(value: unknown, fallback: number, min: number, max: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
http.listen(port, '0.0.0.0', () =>
  console.log(`Lootopia server ready on http://0.0.0.0:${port} (WebSocket /play)`),
);
