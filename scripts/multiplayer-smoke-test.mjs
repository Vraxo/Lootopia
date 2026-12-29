import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';

const port = 44000 + Math.floor(Math.random() * 1000);
const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
child.stdout.on('data', (chunk) => (output += chunk));
child.stderr.on('data', (chunk) => (output += chunk));
const fail = (message) => {
  throw new Error(`${message}\n${output}`);
};
async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  fail('Server did not start');
}
function connect(name) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/play`);
    const messages = [];
    const timer = setTimeout(() => reject(new Error(`Timed out joining as ${name}`)), 5000);
    socket.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      messages.push(msg);
      if (msg.type === 'welcome') {
        clearTimeout(timer);
        resolve({ socket, messages, id: msg.id });
      }
    });
    socket.on('error', reject);
    socket.once('open', () =>
      socket.send(JSON.stringify({ type: 'join', name, playlist: 'solo', build: false })),
    );
  });
}
function waitMessage(client, type, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const match = client.messages.find((m) => m.type === type && predicate(m));
    if (match) return resolve(match);
    const timer = setTimeout(() => {
      client.socket.off('message', listener);
      reject(new Error(`Timed out waiting for ${type}`));
    }, 4000);
    const listener = (raw) => {
      const msg = JSON.parse(raw.toString());
      client.messages.push(msg);
      if (msg.type === type && predicate(msg)) {
        clearTimeout(timer);
        client.socket.off('message', listener);
        resolve(msg);
      }
    };
    client.socket.on('message', listener);
  });
}
try {
  await waitForServer();
  const alpha = await connect('ALPHA');
  const beta = await connect('BETA');
  if (alpha.messages[0].peers.length !== 0) fail('First player should enter an empty room');
  if (beta.messages[0].peers.length !== 1 || beta.messages[0].peers[0].id !== alpha.id)
    fail('Second player should be matched with first');
  alpha.socket.send(
    JSON.stringify({ type: 'state', x: 0, z: 0, yaw: 0, health: 100, alive: true }),
  );
  beta.socket.send(
    JSON.stringify({
      type: 'state',
      x: 0,
      z: 2,
      yaw: Math.PI,
      face: 1.25,
      speed: 11.5,
      crouched: true,
      sliding: true,
      aiming: true,
      airborne: false,
      weapon: 1,
      health: 100,
      alive: true,
    }),
  );
  const roster = await waitMessage(
    alpha,
    'players',
    (m) => m.peers.length === 2 && m.peers.find((p) => p.id === beta.id)?.sliding === true,
  );
  const betaPeer = roster.peers.find((p) => p.id === beta.id);
  if (
    betaPeer.face !== 1.25 ||
    betaPeer.speed !== 11.5 ||
    betaPeer.crouched !== true ||
    betaPeer.aiming !== true ||
    betaPeer.weapon !== 1
  )
    fail(`Expected stance fields in roster, got ${JSON.stringify(betaPeer)}`);
  beta.socket.send(JSON.stringify({ type: 'shoot', yaw: Math.PI, weapon: 0 }));
  const damage = await waitMessage(alpha, 'damage', (m) => m.target === alpha.id);
  if (damage.health !== 100 || damage.shield !== 24)
    fail(
      `Expected server-side shield damage to leave 100 health / 24 shield, got ${damage.health} / ${damage.shield}`,
    );
  // Slide kick: a sliding player in reach hurts the body in front of them (shield first,
  // so a full 50-point shield takes the 20-point kick down to 30)
  // and sends it a knockback. The server, not the client, decides the hit.
  beta.socket.send(JSON.stringify({ type: 'state', x: 0, z: 1, yaw: Math.PI, alive: true }));
  await delay(100);
  alpha.socket.send(
    JSON.stringify({ type: 'state', x: 0, z: 0, yaw: 0, alive: true, sliding: true }),
  );
  alpha.socket.send(JSON.stringify({ type: 'slide-kick', target: beta.id }));
  const kickDamage = await waitMessage(beta, 'damage', (m) => m.attacker === alpha.id);
  if (kickDamage.amount !== 20 || kickDamage.health !== 100 || kickDamage.shield !== 30)
    fail(`Expected a 20-point kick to take the shield first, got ${JSON.stringify(kickDamage)}`);
  const knock = await waitMessage(beta, 'knock');
  if (Math.abs(knock.dx) > 1e-6 || Math.abs(knock.dz - 1) > 1e-6)
    fail(`Expected knockback away from the slider (+z), got ${JSON.stringify(knock)}`);
  // Nothing but the storm holds a player on the island: positions past the old 75 m limit
  // are accepted, and being out there costs health.
  for (let x = 2; x <= 100; x += 2)
    beta.socket.send(JSON.stringify({ type: 'state', x, z: 2, yaw: 0, alive: true }));
  await waitMessage(
    alpha,
    'players',
    (m) => (m.peers.find((p) => p.id === beta.id)?.x ?? 0) >= 99.9,
  );
  const storm = await waitMessage(beta, 'damage', (m) => m.source === 'storm');
  if (storm.target !== beta.id || !(storm.amount > 0) || storm.shield >= 50)
    fail(`Expected storm damage outside the eye, got ${JSON.stringify(storm)}`);
  alpha.socket.close();
  beta.socket.close();
  console.log(
    'Multiplayer smoke test passed: playlist matchmaking, peer roster, authoritative player damage, and the storm as the only world limit.',
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  await delay(100);
}
