// One-command Windows/desktop launcher:
//   1. Ensures dependencies in node_modules match package.json / package-lock.json
//      (and repairs the Electron runtime binary if missing).
//   2. Starts the local multiplayer WebSocket server (port 4173) and Vite dev server
//      (port 5173, proxying /play to 4173; passes --force after dependency installs).
//   3. Waits until Vite responds, then launches the Electron desktop window.
//   4. Shuts down all child processes when the Electron window closes or Ctrl+C is pressed.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const stampFile = join(root, 'node_modules', '.lootopia-deps-stamp');

const REQUIRED_PACKAGES = [
  'three',
  'postprocessing',
  'n8ao',
  'meshoptimizer',
  'ws',
  '@dimforge/rapier3d-compat',
  'vite',
  'tsx',
  'electron',
];

function computeLockStamp() {
  const hash = createHash('sha256');
  for (const name of ['package.json', 'package-lock.json']) {
    const file = join(root, name);
    if (existsSync(file)) hash.update(readFileSync(file));
  }
  return hash.digest('hex');
}

function hasMissingPackage() {
  for (const pkg of REQUIRED_PACKAGES) {
    if (!existsSync(join(root, 'node_modules', pkg, 'package.json'))) return pkg;
  }
  return null;
}

function resolveElectronBinary() {
  try {
    const electronPkgDir = join(root, 'node_modules', 'electron');
    const pathTxt = join(electronPkgDir, 'path.txt');
    if (!existsSync(pathTxt)) return null;
    const rel = readFileSync(pathTxt, 'utf8').trim();
    const bin = join(electronPkgDir, 'dist', rel);
    return existsSync(bin) ? bin : null;
  } catch {
    return null;
  }
}

function runSyncOrExit(cmd, args, env = process.env) {
  const res = spawnSync(cmd, args, {
    cwd: root,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
  });
  if (res.error) {
    console.error(`[launch] Failed to run ${cmd}: ${res.error.message}`);
    process.exit(1);
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function ensureDependencies() {
  const stamp = computeLockStamp();
  const prevStamp = existsSync(stampFile) ? readFileSync(stampFile, 'utf8').trim() : '';
  const missing = hasMissingPackage();
  const hasModules = existsSync(join(root, 'node_modules'));
  let reinstalled = false;

  if (!hasModules || missing || prevStamp !== stamp) {
    if (!hasModules) {
      console.log('[launch] First run: installing dependencies...');
    } else if (missing) {
      console.log(
        `[launch] Missing dependency "${missing}" — syncing packages with npm install...`,
      );
    } else {
      console.log('[launch] package.json / package-lock.json changed — syncing packages...');
    }
    const cleanEnv = { ...process.env };
    delete cleanEnv.ELECTRON_SKIP_BINARY_DOWNLOAD;
    runSyncOrExit(npmCmd, ['install'], cleanEnv);
    reinstalled = true;
  }

  // Repair Electron binary if a previous install skipped downloading it.
  if (!resolveElectronBinary()) {
    const installScript = join(root, 'node_modules', 'electron', 'install.js');
    if (existsSync(installScript)) {
      console.log('[launch] Electron runtime binary missing — downloading...');
      const cleanEnv = { ...process.env };
      delete cleanEnv.ELECTRON_SKIP_BINARY_DOWNLOAD;
      runSyncOrExit(process.execPath, [installScript], cleanEnv);
    }
  }

  const electronBin = resolveElectronBinary();
  if (!electronBin) {
    console.error('[launch] Electron executable could not be found after install.');
    process.exit(1);
  }

  if (reinstalled) {
    rmSync(join(root, 'node_modules', '.vite'), { recursive: true, force: true });
    writeFileSync(stampFile, stamp, 'utf8');
  } else if (!existsSync(stampFile)) {
    writeFileSync(stampFile, stamp, 'utf8');
  }

  return { electronBin, reinstalled };
}

async function waitForUrl(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return true;
    } catch {
      // Server not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

const { electronBin, reinstalled } = ensureDependencies();

const node = process.execPath;
const tsxCli = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const viteCli = join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Already exited.
      }
    }
  }
  setTimeout(() => process.exit(code), 300).unref();
  process.exitCode = code;
}

function spawnTagged(name, color, cmd, args, env = process.env, exitOnClose = false) {
  const child = spawn(cmd, args, {
    cwd: root,
    env,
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
    if (exitOnClose) {
      shutdown(code ?? 0);
      return;
    }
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

const devUrl = 'http://127.0.0.1:5173';
console.log('[launch] Starting Lootopia multiplayer server and Vite dev server...');
spawnTagged('server', 36, node, [tsxCli, 'server/index.ts']);

const viteArgs = [viteCli, '--host', '127.0.0.1', '--port', '5173', '--strictPort'];
if (reinstalled) viteArgs.push('--force');
spawnTagged('vite', 35, node, viteArgs);

const ready = await waitForUrl(devUrl);
if (!ready) {
  console.error(`[launch] Timed out waiting for ${devUrl}`);
  shutdown(1);
} else {
  console.log('[launch] Opening Lootopia Desktop (Electron)... Press F11 for fullscreen.');
  const electronEnv = { ...process.env, LOOTOPIA_DEV_URL: devUrl };
  // Ensure VS Code terminals do not force Electron into plain Node mode.
  delete electronEnv.ELECTRON_RUN_AS_NODE;

  spawnTagged('electron', 32, electronBin, [root], electronEnv, true);
}
