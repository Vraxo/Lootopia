'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { app, BrowserWindow, shell } = require('electron');

// Enable full GPU headroom & modern WebGL2/WebGPU features for Windows desktop builds.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-webgl');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-unsafe-webgpu');
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('use-angle', 'd3d11');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.map': 'application/json',
};

/**
 * Serves the built `dist/` bundle over loopback HTTP (never `file://`) so ES modules,
 * Rapier WASM, `fetch('./assets/...')`, and glTF/Meshopt/KTX2 loaders work identically to prod.
 */
function startDistServer(distDir) {
  return new Promise((resolve, reject) => {
    const root = path.resolve(distDir);
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let reqPath = decodeURIComponent(reqUrl.pathname);
        if (reqPath === '/') reqPath = '/index.html';
        const candidate = path.normalize(path.join(root, reqPath));
        const inRoot = candidate.startsWith(root + path.sep) || candidate === root;
        const filePath =
          inRoot && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
            ? candidate
            : path.join(root, 'index.html');

        if (!fs.existsSync(filePath)) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('dist/index.html not found. Run npm run build first.');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'content-type': MIME_TYPES[ext] || 'application/octet-stream',
          'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(String(err));
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind local dist server.'));
        return;
      }
      resolve({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

let mainWindow = null;
let localServer = null;

async function createWindow() {
  const devUrl = process.env.LOOTOPIA_DEV_URL;
  let targetUrl = devUrl;
  if (!targetUrl) {
    const distDir = path.join(__dirname, '..', 'dist');
    const started = await startDistServer(distDir);
    localServer = started.server;
    targetUrl = started.url;
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 960,
    minHeight: 540,
    title: 'Lootopia',
    backgroundColor: '#0a0f22',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow pointer lock and fullscreen inside the game viewport.
  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = permission === 'pointerLock' || permission === 'fullscreen';
    callback(allowed);
  });

  // Open external links in the user's default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Toggle borderless fullscreen with F11.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11' && mainWindow) {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(targetUrl);
}

app
  .whenReady()
  .then(createWindow)
  .catch((err) => {
    console.error('[Lootopia Electron] Startup failed:', err);
    app.quit();
  });

app.on('window-all-closed', () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
});
