// One-command dev launch: multiplayer server (WebSocket, port 4173)
// plus the Vite dev server (which proxies /play to it). Usage:
//
//   npm run launch
//
// Ctrl+C stops both processes.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const node = process.execPath;
const tsxCli = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const viteCli = join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  // Give children a moment to exit before forcing it.
  setTimeout(() => process.exit(code), 300).unref();
  process.exitCode = code;
}

function run(name, color, args) {
  const child = spawn(node, args, {
    cwd: root,
    env: process.env,
    stdio: ['inherit', 'pipe', 'pipe'],
  });
  const prefix = `\u001b[${color}m[${name}]\u001b[0m `;
  const forward = (stream) => (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      if (line.length) stream.write(prefix + line + '\n');
    }
  };
  child.stdout.on('data', forward(process.stdout));
  child.stderr.on('data', forward(process.stderr));
  child.on('error', (error) => {
    console.error(`${prefix}failed to start: ${error.message}`);
    shutdown(1);
  });
  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    if (signal) shutdown(0);
    else if (code !== 0) {
      console.error(`${prefix}exited with code ${code}; shutting down.`);
      shutdown(code ?? 1);
    } else shutdown(0);
  });
  children.push(child);
  return child;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('Launching Lootopia (dev): game server + Vite dev server...');
run('server', 36, [tsxCli, 'server/index.ts']);
run('vite', 35, [viteCli, '--host', '0.0.0.0', '--port', '5173', '--strictPort']);
console.log(
  'Open the Vite URL above (usually http://localhost:5173) — online play is proxied to the local server.',
);
