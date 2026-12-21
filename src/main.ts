import './style.css';
import { IslandGame, type Playlist, type NetworkPeer } from './game';
import { audio } from './audio';

// Boot flag read by the inline self-heal watchdog in index.html.
(window as unknown as { __lootopiaBooted?: boolean }).__lootopiaBooted = true;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const world = $<HTMLCanvasElement>('#world');
const game = new IslandGame(world);
let playlist: Playlist = 'solo';
let online = false;
let running = false;
let socket: WebSocket | null = null;
let socketReady = false;
let networkSelfId = '';
let toastTimer = 0;

const lobby = $<HTMLElement>('#lobby');
const hud = $<HTMLElement>('#game-hud');
const result = $<HTMLElement>('#result-screen');
const modal = $<HTMLElement>('#mode-modal');
const pauseMenu = $<HTMLElement>('#pause-menu');
const toast = $<HTMLElement>('#toast');
const showToast = (text: string, error = false) => {
  toast.textContent = text;
  toast.classList.toggle('error', error);
  toast.classList.remove('hidden');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.add('hidden'), 3100);
};
// The bottom status bar was removed; connection state surfaces via toasts only.
const setOnlineStatus = (_label: string, _ready: boolean) => {};
const onlineLabel = (count: number) =>
  count <= 1 ? 'ONLINE · WAITING FOR PLAYERS' : `ONLINE · ${count} PLAYERS`;
const serverInput = $<HTMLInputElement>('#server-url');
if (!location.hostname.includes('github.io'))
  serverInput.value = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/play`;

function connectOnline(config: { playlist: Playlist; build: boolean }): Promise<void> {
  return new Promise((resolve, reject) => {
    const raw = serverInput.value.trim();
    if (!raw) {
      reject(
        new Error(
          'Add a WebSocket game server address first. GitHub Pages hosts the game files, not live multiplayer.',
        ),
      );
      return;
    }
    let url = raw;
    try {
      const parsed = new URL(raw);
      if (!['ws:', 'wss:'].includes(parsed.protocol)) throw new Error();
      url = parsed.toString();
    } catch {
      reject(new Error('That game server address does not look like a valid ws:// or wss:// URL.'));
      return;
    }
    setOnlineStatus('CONNECTING…', false);
    const ws = new WebSocket(url);
    socket = ws;
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.close();
        reject(new Error('Could not reach the game server. Check the address and try again.'));
      }
    }, 7000);
    ws.addEventListener(
      'open',
      () =>
        ws.send(
          JSON.stringify({
            type: 'join',
            name: 'RANGER',
            playlist: config.playlist,
            build: config.build,
          }),
        ),
      { once: true },
    );
    ws.addEventListener('message', (event) => {
      let data: any;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data.type === 'welcome') {
        socketReady = true;
        networkSelfId = String(data.id);
        game.setNetworkSelfId(networkSelfId);
        game.setRemotePeers((data.peers ?? []) as NetworkPeer[]);
        setOnlineStatus(onlineLabel((data.peers?.length ?? 0) + 1), true);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      } else if (data.type === 'players') {
        game.setRemotePeers((data.peers ?? []) as NetworkPeer[]);
        setOnlineStatus(onlineLabel(data.peers?.length ?? 0), true);
      } else if (data.type === 'player-shot') {
        game.playRemoteShot(
          Number(data.x),
          Number(data.z),
          Number(data.yaw),
          Number(data.pitch ?? 0),
          String(data.id ?? ''),
        );
      } else if (data.type === 'damage' && data.target === data.self) {
        game.applyRemoteDamage(data.amount, data.health, data.shield, data.eliminated);
        if (data.eliminated) showToast('YOU WERE ELIMINATED');
      } else if (data.type === 'elimination' && data.killer === data.self) {
        game.recordNetworkElimination();
        showToast(`${data.name} ELIMINATED`);
      } else if (data.type === 'victory' && data.self === networkSelfId) {
        game.endOnlineMatch(true);
      } else if (data.type === 'notice') showToast(String(data.message));
    });
    ws.addEventListener(
      'error',
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('The game server did not accept the connection.'));
        }
      },
      { once: true },
    );
    ws.addEventListener('close', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('Matchmaking cancelled'));
      }
      socketReady = false;
      setOnlineStatus('OFFLINE READY', false);
      if (running && online) {
        showToast('Connection lost · this match is now offline', true);
        game.setNetworkSender(null);
      }
    });
  });
}

game.setCallbacks(
  (value) => {
    const health = $<HTMLElement>('#health-fill'),
      shield = $<HTMLElement>('#shield-fill');
    health.style.width = `${Math.max(0, value.health)}%`;
    shield.style.width = `${Math.max(0, value.shield)}%`;
    $<HTMLElement>('#health-value').textContent = String(Math.ceil(value.health));
    $<HTMLElement>('#shield-value').textContent = String(Math.ceil(value.shield));
    $<HTMLElement>('#ammo-count').textContent = String(value.ammo);
    $<HTMLElement>('#reserve-count').textContent = value.weapon === 2 ? '—' : String(value.reserve);
    $<HTMLElement>('#remaining-count').textContent = String(value.remaining);
    $<HTMLElement>('#elim-count').textContent = String(value.elims);
    $<HTMLElement>('#match-timer').textContent =
      `${String(Math.floor(value.time / 60)).padStart(2, '0')}:${String(Math.floor(value.time % 60)).padStart(2, '0')}`;
    $<HTMLElement>('#storm-clock').textContent =
      `${String(Math.floor(Math.max(0, value.storm) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, value.storm) % 60)).padStart(2, '0')}`;
    $<HTMLElement>('#storm-warning').classList.toggle('hidden', value.time < 65);
  },
  (kind, message) => {
    const feed = $<HTMLElement>('#feed');
    if (message) {
      feed.innerHTML = `<span>${kind === 'elim' ? 'ELIMINATION' : 'ISLAND STATUS'}</span><b>${message}</b>`;
    }
    if (kind === 'hit') {
      $<HTMLElement>('#hit-marker').classList.remove('hidden');
      window.setTimeout(() => $('#hit-marker').classList.add('hidden'), 120);
    }
    if (kind === 'reload') {
      audio.play('confirm', 0.55);
      showToast(message);
    }
    if (kind === 'storm') {
      audio.play('back', 0.55);
      showToast(message);
    }
    if (kind === 'damage' && message) {
      audio.play('impact', 0.38);
      showToast(message, true);
    }
  },
  (won) => {
    running = false;
    game.setPaused(false);
    pauseMenu.classList.add('hidden');
    hud.classList.add('hidden');
    result.classList.remove('hidden');
    $<HTMLElement>('#result-kicker').textContent = won ? 'VICTORY ROYALE' : 'MATCH COMPLETE';
    $<HTMLElement>('#result-title').innerHTML = won
      ? 'VICTORY<br /><em>ROYALE.</em>'
      : 'BACK TO<br /><em>LOBBY.</em>';
    $<HTMLElement>('#result-copy').textContent = won
      ? 'The island belongs to you. Queue up and do it again.'
      : 'Every drop is a fresh start. Ready for another?';
    $<HTMLElement>('#result-elims').textContent = $<HTMLElement>('#elim-count').textContent;
    $<HTMLElement>('#result-time').textContent = $<HTMLElement>('#match-timer').textContent;
    $<HTMLElement>('#result-xp').textContent =
      `+${450 + Number($<HTMLElement>('#elim-count').textContent) * 125}`;
  },
);

game.setNetworkSender((message) => {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
});

function updateModeCard() {
  const labels: Record<Playlist, string> = { solo: 'SOLO', duos: 'DUOS', squads: 'SQUADS' };
  $<HTMLElement>('#mode-name').textContent = 'BATTLE ROYALE';
  $<HTMLElement>('#mode-detail').innerHTML = `${labels[playlist]} <i>·</i> ZERO BUILD`;
}
function openModes() {
  modal.classList.remove('hidden');
}
function closeModes() {
  modal.classList.add('hidden');
  updateModeCard();
}
$('#mode-card').addEventListener('click', openModes);
$('.close-modal').addEventListener('click', closeModes);
$('.modal-backdrop').addEventListener('click', closeModes);
document.querySelectorAll<HTMLButtonElement>('.mode-option').forEach((button) =>
  button.addEventListener('click', () => {
    playlist = button.dataset.mode as Playlist;
    document
      .querySelectorAll('.mode-option')
      .forEach((option) => option.classList.toggle('selected', option === button));
  }),
);
const onlineToggle = $<HTMLButtonElement>('#online-toggle');
onlineToggle.addEventListener('click', () => {
  online = !online;
  onlineToggle.setAttribute('aria-pressed', String(online));
  $('#server-row').classList.toggle('hidden', !online);
  $('#online-description').textContent = online
    ? 'Join a live room with other real players'
    : 'Find real players when a game server is configured';
});
$('#confirm-mode').addEventListener('click', () => {
  closeModes();
  updateModeCard();
  showToast('Match settings saved');
});
$('#invite-button').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    showToast('LOOTOPIA LINK COPIED · SEND IT TO YOUR SQUAD');
  } catch {
    showToast('ONLINE PLAY IS OPT-IN · SHARE THE GAME LINK WITH YOUR SQUAD');
  }
});
$<HTMLButtonElement>('.party-plus-alt').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    showToast('LOOTOPIA LINK COPIED · SEND IT TO YOUR SQUAD');
  } catch {
    showToast('ONLINE PLAY IS OPT-IN · SHARE THE GAME LINK WITH YOUR SQUAD');
  }
});
document.querySelectorAll<HTMLButtonElement>('.nav-item').forEach((button) =>
  button.addEventListener('click', () => {
    document
      .querySelectorAll('.nav-item')
      .forEach((item) => item.classList.toggle('active', item === button));
    const tab = button.dataset.tab;
    if (tab === 'quests') showToast('DAILY QUEST · LAND AT THE WILDS · +500 XP');
    else if (tab === 'locker') showToast('LOCKER · YOUR RANGER LOADOUT IS READY');
    else if (tab === 'shop') showToast('SHOP · COSMETICS COMING SOON');
  }),
);
$('.currency').addEventListener('click', () => showToast('LOOTOPIA TOKENS · EARN XP BY PLAYING'));
$('.profile').addEventListener('click', () => showToast('RANGER · LEVEL 12 · ISLAND EXPLORER'));

const emoteWheel = $<HTMLElement>('#emote-wheel');
const emoteLabel = $<HTMLElement>('#emote-wheel-label');
const emoteSegs = [...document.querySelectorAll<HTMLButtonElement>('.emote-seg')];
const EMOTE_NAMES = ['DEFAULT DANCE', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED'];
let emoteOpen = false;
let emoteSelected = 0;
let emoteVec = { x: 0, y: -1 };
function paintEmoteSelection() {
  emoteSegs.forEach((seg, i) => seg.classList.toggle('selected', i === emoteSelected));
  emoteLabel.textContent = EMOTE_NAMES[emoteSelected];
}
function setEmoteSelection(i: number) {
  emoteSelected = ((i % 8) + 8) % 8;
  paintEmoteSelection();
}
function steerEmoteSelection(dx: number, dy: number) {
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  setEmoteSelection(Math.round((((ang + 90) % 360) + 360) % 360 / 45));
}
function openEmoteWheel() {
  emoteOpen = true;
  game.emoteWheelOpen = true;
  emoteVec = { x: 0, y: -1 };
  emoteWheel.classList.remove('hidden');
  setEmoteSelection(0);
}
function closeEmoteWheel(confirm: boolean) {
  if (confirm && emoteSelected === 0) game.setEmoting(true);
  emoteOpen = false;
  game.emoteWheelOpen = false;
  emoteWheel.classList.add('hidden');
}
// Hold B to open the wheel, steer while held, release B to emote.
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement) return;
  if (e.code === 'KeyB') {
    if (!emoteOpen) openEmoteWheel();
  } else if (e.key === 'Escape' && emoteOpen) closeEmoteWheel(false);
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyB' && emoteOpen) closeEmoteWheel(true);
});
window.addEventListener('blur', () => {
  if (emoteOpen) closeEmoteWheel(false);
});
emoteSegs.forEach((seg, i) =>
  seg.addEventListener('click', () => {
    setEmoteSelection(i);
    closeEmoteWheel(true);
  }),
);
game.onEmoteWheelMove = (dx, dy) => {
  emoteVec = { x: emoteVec.x + dx, y: emoteVec.y + dy };
  if (Math.hypot(emoteVec.x, emoteVec.y) > 14) steerEmoteSelection(emoteVec.x, emoteVec.y);
};
window.addEventListener('mousemove', (e) => {
  if (!emoteOpen || document.pointerLockElement) return;
  const r = emoteWheel.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width / 2);
  const dy = e.clientY - (r.top + r.height / 2);
  if (Math.hypot(dx, dy) > 24) steerEmoteSelection(dx, dy);
});
window.addEventListener('mousedown', (e) => {
  if (emoteOpen && document.pointerLockElement && e.button === 0) closeEmoteWheel(true);
});

const matchmakingPanel = $<HTMLElement>('#matchmaking-panel');
const matchmakingStatus = $<HTMLElement>('#matchmaking-status');
const matchmakingElapsed = $<HTMLElement>('#matchmaking-elapsed');
let matchmakingTimer: number | undefined;
let matchmakingStartedAt = 0;
let matchmakingCancelled = false;
function showMatchmaking(status: string) {
  matchmakingStatus.textContent = status;
  matchmakingPanel.classList.remove('hidden');
  matchmakingStartedAt = performance.now();
  const tick = () => {
    const secs = Math.floor((performance.now() - matchmakingStartedAt) / 1000);
    matchmakingElapsed.textContent = `Elapsed: ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  };
  tick();
  window.clearInterval(matchmakingTimer);
  matchmakingTimer = window.setInterval(tick, 250);
}
function hideMatchmaking() {
  matchmakingPanel.classList.add('hidden');
  window.clearInterval(matchmakingTimer);
  matchmakingTimer = undefined;
}
$<HTMLButtonElement>('#matchmaking-cancel').addEventListener('click', () => {
  matchmakingCancelled = true;
  socket?.close();
});

async function startMatch() {
  if (running) return;
  void audio.unlock();
  audio.play('confirm', 0.8);
  const play = $<HTMLButtonElement>('#play-button');
  play.disabled = true;
  play.querySelector('span')!.textContent = online ? 'CONNECTING…' : 'DROP IN';
  matchmakingCancelled = false;
  showMatchmaking(online ? 'Finding match...' : 'Dropping in...');
  try {
    if (online) {
      await connectOnline({ playlist, build: false });
    }
    const config = { playlist, online, serverUrl: serverInput.value };
    game.start(config);
    running = true;
    lobby.classList.add('hidden');
    audio.stopLobbyMusic();
    result.classList.add('hidden');
    hud.classList.remove('hidden');
    $('#match-mode').textContent = game.getMode();
    $('#storm-warning').classList.add('hidden');
    if (online && socketReady) {
      game.setNetworkSender((message) => {
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
      });
      socket?.send(JSON.stringify({ type: 'ready' }));
      showToast('LIVE MATCH · PLAYERS WILL DROP IN AS THEY JOIN');
    } else {
      game.setNetworkSender(null);
      setOnlineStatus('OFFLINE READY', false);
    }
    if (!online) showToast('DROP IN · LOOT UP · BE THE LAST ONE STANDING');
  } catch (error) {
    online = false;
    onlineToggle.setAttribute('aria-pressed', 'false');
    $('#server-row').classList.add('hidden');
    socket?.close();
    socket = null;
    if (!matchmakingCancelled)
      showToast(error instanceof Error ? error.message : 'Could not connect to online play', true);
    setOnlineStatus('OFFLINE READY', false);
  } finally {
    hideMatchmaking();
    if (emoteOpen) closeEmoteWheel(false);
    play.disabled = false;
    play.querySelector('span')!.textContent = 'PLAY';
  }
}
$('#play-button').addEventListener('click', () => void startMatch());
function leaveMatch() {
  game.stop();
  socket?.close();
  socket = null;
  socketReady = false;
  game.setNetworkSender(null);
  hud.classList.add('hidden');
  pauseMenu.classList.add('hidden');
  result.classList.add('hidden');
  lobby.classList.remove('hidden');
  audio.startLobbyMusic();
  setOnlineStatus('OFFLINE READY', false);
  running = false;
  audio.play('back', 0.75);
}
$('#return-lobby').addEventListener('click', leaveMatch);
$('#leave-game').addEventListener('click', leaveMatch);

$('#server-url').addEventListener('change', () =>
  localStorage.setItem('lootopia-server', serverInput.value),
);
const savedServer = localStorage.getItem('lootopia-server');
if (savedServer) serverInput.value = savedServer;

document.querySelectorAll<HTMLButtonElement>('.weapon-slot').forEach((btn) =>
  btn.addEventListener('click', () => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: `Digit${Number(btn.dataset.slot) + 1}`, bubbles: true }),
    );
  }),
);
const pauseHome = $<HTMLElement>('#pause-home'),
  pauseSettings = $<HTMLElement>('#pause-settings');
function resumeMatch() {
  pauseMenu.classList.add('hidden');
  pauseSettings.classList.add('hidden');
  pauseHome.classList.remove('hidden');
  game.setPaused(false);
  game.captureMouse();
  audio.play('back', 0.6);
}
function openPauseMenu() {
  if (!running) return;
  pauseMenu.classList.remove('hidden');
  pauseSettings.classList.add('hidden');
  pauseHome.classList.remove('hidden');
  game.setPaused(true);
  if (document.pointerLockElement) document.exitPointerLock();
  audio.play('click', 0.7);
}
$('#resume-game').addEventListener('click', resumeMatch);
$('#open-settings').addEventListener('click', () => {
  pauseHome.classList.add('hidden');
  pauseSettings.classList.remove('hidden');
  audio.play('click', 0.6);
});
$('#settings-back').addEventListener('click', () => {
  pauseSettings.classList.add('hidden');
  pauseHome.classList.remove('hidden');
  audio.play('back', 0.6);
});
$('#pause-leave').addEventListener('click', leaveMatch);
$<HTMLButtonElement>('[data-pause-report]').addEventListener('click', () =>
  showToast('REPORTS ARE NOT CONNECTED IN THIS BUILD'),
);
$('.pause-shade').addEventListener('click', resumeMatch);
const sensitivityInput = $<HTMLInputElement>('#look-sensitivity'),
  volumeInput = $<HTMLInputElement>('#sound-volume');
const savedSensitivity = Number(localStorage.getItem('lootopia-sensitivity') ?? 1),
  savedVolume = Number(localStorage.getItem('lootopia-volume') ?? 0.7);
sensitivityInput.value = String(savedSensitivity);
volumeInput.value = String(savedVolume);
game.setLookSensitivity(savedSensitivity);
audio.setVolume(savedVolume);
audio.startLobbyMusic();
$('#sensitivity-value').textContent = `${savedSensitivity.toFixed(1)}×`;
$('#volume-value').textContent = `${Math.round(savedVolume * 100)}%`;
sensitivityInput.addEventListener('input', () => {
  const value = Number(sensitivityInput.value);
  game.setLookSensitivity(value);
  $('#sensitivity-value').textContent = `${value.toFixed(1)}×`;
  localStorage.setItem('lootopia-sensitivity', String(value));
});
volumeInput.addEventListener('input', () => {
  const value = Number(volumeInput.value);
  audio.setVolume(value);
  $('#volume-value').textContent = `${Math.round(value * 100)}%`;
  localStorage.setItem('lootopia-volume', String(value));
});
window.addEventListener('pointerdown', () => void audio.unlock(), { passive: true });
document.querySelectorAll<HTMLButtonElement>('button').forEach((button) =>
  button.addEventListener('click', () => {
    void audio.unlock();
    audio.play('click', 0.35);
  }),
);
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!modal.classList.contains('hidden')) {
    closeModes();
    return;
  }
  if (running) {
    event.preventDefault();
    if (pauseMenu.classList.contains('hidden')) openPauseMenu();
    else resumeMatch();
  }
});

// No service worker in local dev: it would cache unhashed dev modules
// and fight Vite's HMR. Production (and any non-localhost host) gets
// the offline worker.
const isLocalDev = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  if (isLocalDev) {
    // Remove any worker an earlier dev run installed (one shipped a
    // buggy stale-while-revalidate branch that rejects fetches with
    // "network is not a function"). Unregistering alone does not free
    // the current tab -- it stays controlled until reload -- so clear
    // caches and reload once if this tab is controlled right now.
    void (async () => {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        if (!registrations.length) return;
        await Promise.all(registrations.map((r) => r.unregister()));
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
        if (navigator.serviceWorker.controller) {
          try {
            if (sessionStorage.getItem('lootopia-dev-sw-cleaned')) return;
            sessionStorage.setItem('lootopia-dev-sw-cleaned', '1');
          } catch {
            // Storage unavailable: fall through and reload anyway.
          }
          location.reload();
        }
      } catch {
        // Cleanup is best-effort; dev continues without a worker.
      }
    })();
  } else {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // An updated worker took control mid-session (e.g. v10 replacing
      // a buggy v9): reload once so this tab runs under the new worker
      // instead of limping on the old one's broken fetch handling.
      if (!hadController) return;
      try {
        if (sessionStorage.getItem('lootopia-sw-update-reload')) return;
        sessionStorage.setItem('lootopia-sw-update-reload', '1');
      } catch {
        // Storage unavailable: fall through and reload anyway.
      }
      location.reload();
    });
    window.addEventListener('load', () =>
      navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}sw.js?v=10`)
        .then((registration) => registration.update())
        .catch((error) =>
          console.info('Offline cache is unavailable in this browser session.', error),
        ),
    );
  }
}
