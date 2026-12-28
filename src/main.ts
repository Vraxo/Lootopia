import './style.css';
import { closeEmoteWheelIfOpen, initEmoteWheel } from './emoteWheel';
import { hideLoadingScreen, setLoadingProgress, showLoadingScreen } from './game/loadingScreen';
import { applyGameEvent, applyHudState } from './hud';
import {
  hideMatchmaking,
  initMatchmaking,
  isMatchmakingCancelled,
  setMatchmakingCancelled,
  showMatchmaking,
} from './matchmaking';
import { connectOnline, sendNetMessage, type NetDeps, type NetState } from './net';
import { registerServiceWorkers } from './swRegistration';
import { IslandGame, type Playlist } from './game';
import { audio } from './audio';

// Boot flag read by the inline self-heal watchdog in index.html.
(window as unknown as { __lootopiaBooted?: boolean }).__lootopiaBooted = true;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const world = $<HTMLCanvasElement>('#world');
const game = new IslandGame(world);
const urlParams = new URLSearchParams(location.search);
if (urlParams.has('benchmark')) {
  void import('./game/benchmark').then((m) => m.runBenchmark(game, urlParams));
}
let playlist: Playlist = 'solo';
let online = false;
let running = false;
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
const serverInput = $<HTMLInputElement>('#server-url');
const netState: NetState = { socket: null, socketReady: false, networkSelfId: '' };
const netDeps: NetDeps = {
  game,
  serverInput,
  showToast,
  inLiveMatch: () => running && online,
};
if (!location.hostname.includes('github.io'))
  serverInput.value = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/play`;

game.setCallbacks(
  applyHudState,
  (kind, message) => applyGameEvent(kind, message, showToast),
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

game.setNetworkSender((message) => sendNetMessage(netState, message));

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

initEmoteWheel(game);

initMatchmaking(() => netState.socket?.close());

async function startMatch() {
  if (running) return;
  void audio.unlock();
  audio.play('confirm', 0.8);
  const play = $<HTMLButtonElement>('#play-button');
  play.disabled = true;
  play.querySelector('span')!.textContent = online ? 'CONNECTING…' : 'LOADING…';
  setMatchmakingCancelled(false);
  let loadedOk = false;
  let loadingStarted = false;
  try {
    if (online) {
      showMatchmaking('Finding match...');
      await connectOnline(netDeps, netState, { playlist, build: false });
      hideMatchmaking();
    }
    const modeLabel = `${playlist.toUpperCase()} · ZERO BUILD`;
    loadingStarted = true;
    showLoadingScreen(modeLabel, 'Preparing the island…');
    lobby.classList.add('hidden');
    result.classList.add('hidden');
    audio.stopLobbyMusic();
    const config = { playlist, online, serverUrl: serverInput.value };
    await game.startAsync(config, (percent, status) => setLoadingProgress(percent, status));
    running = true;
    loadedOk = true;
    hud.classList.remove('hidden');
    $('#match-mode').textContent = game.getMode();
    $('#storm-warning').classList.add('hidden');
    if (online && netState.socketReady) {
      game.setNetworkSender((message) => sendNetMessage(netState, message));
      netState.socket?.send(JSON.stringify({ type: 'ready' }));
      showToast('LIVE MATCH · PLAYERS WILL DROP IN AS THEY JOIN');
    } else {
      game.setNetworkSender(null);
    }
    if (!online) showToast('DROP IN · LOOT UP · BE THE LAST ONE STANDING');
  } catch (error) {
    online = false;
    onlineToggle.setAttribute('aria-pressed', 'false');
    $('#server-row').classList.add('hidden');
    netState.socket?.close();
    netState.socket = null;
    if (loadingStarted) {
      game.stop();
      lobby.classList.remove('hidden');
      audio.startLobbyMusic();
    }
    if (!isMatchmakingCancelled())
      showToast(error instanceof Error ? error.message : 'Could not connect to online play', true);
  } finally {
    hideMatchmaking();
    hideLoadingScreen(!loadedOk);
    closeEmoteWheelIfOpen(game);
    play.disabled = false;
    play.querySelector('span')!.textContent = 'PLAY';
  }
}
$('#play-button').addEventListener('click', () => void startMatch());
function leaveMatch() {
  game.stop();
  netState.socket?.close();
  netState.socket = null;
  netState.socketReady = false;
  game.setNetworkSender(null);
  hud.classList.add('hidden');
  pauseMenu.classList.add('hidden');
  result.classList.add('hidden');
  lobby.classList.remove('hidden');
  audio.startLobbyMusic();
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
// Fortnite FOV Minimum / Maximum (horizontal degrees). Saved values are
// re-clamped by setFovRange so a stale or hand-edited key cannot break the camera.
const fovMinInput = $<HTMLInputElement>('#fov-min'),
  fovMaxInput = $<HTMLInputElement>('#fov-max');
const savedFovMin = Number(localStorage.getItem('lootopia-fov-min') ?? 80),
  savedFovMax = Number(localStorage.getItem('lootopia-fov-max') ?? 80);
fovMinInput.value = String(savedFovMin);
fovMaxInput.value = String(savedFovMax);
game.setFovRange(savedFovMin, savedFovMax);
$('#fov-min-value').textContent = `${savedFovMin}°`;
$('#fov-max-value').textContent = `${savedFovMax}°`;
const applyFovRange = (source: 'min' | 'max') => {
  // Keep Max ≥ Min by moving the other slider when the user crosses them.
  let lo = Number(fovMinInput.value),
    hi = Number(fovMaxInput.value);
  if (source === 'min' && lo > hi) {
    hi = lo;
    fovMaxInput.value = String(hi);
  }
  if (source === 'max' && hi < lo) {
    lo = hi;
    fovMinInput.value = String(lo);
  }
  game.setFovRange(lo, hi);
  $('#fov-min-value').textContent = `${lo}°`;
  $('#fov-max-value').textContent = `${hi}°`;
  localStorage.setItem('lootopia-fov-min', String(lo));
  localStorage.setItem('lootopia-fov-max', String(hi));
};
fovMinInput.addEventListener('input', () => applyFovRange('min'));
fovMaxInput.addEventListener('input', () => applyFovRange('max'));
volumeInput.addEventListener('input', () => {
  const value = Number(volumeInput.value);
  audio.setVolume(value);
  $('#volume-value').textContent = `${Math.round(value * 100)}%`;
  localStorage.setItem('lootopia-volume', String(value));
});
window.addEventListener('pointerdown', () => void audio.unlock(), { passive: true });
// Debug handle so the ambient field, audio bus and game can be driven from the console.
Object.assign(window, { __lootopiaAudio: audio, __lootopiaGame: game });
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

registerServiceWorkers();

const bootScreen = document.querySelector<HTMLElement>('#boot-screen');
if (bootScreen) {
  requestAnimationFrame(() => {
    bootScreen.classList.add('is-fading');
    window.setTimeout(() => bootScreen.remove(), 320);
  });
}
