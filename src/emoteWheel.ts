import type { IslandGame } from './game';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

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

function openEmoteWheel(game: IslandGame) {
  emoteOpen = true;
  game.emoteWheelOpen = true;
  emoteVec = { x: 0, y: -1 };
  emoteWheel.classList.remove('hidden');
  setEmoteSelection(0);
}

function closeEmoteWheel(game: IslandGame, confirm: boolean) {
  if (confirm && emoteSelected === 0) game.setEmoting(true);
  emoteOpen = false;
  game.emoteWheelOpen = false;
  emoteWheel.classList.add('hidden');
}

/** Close the wheel without confirming (used when a match starts). */
export function closeEmoteWheelIfOpen(game: IslandGame) {
  if (emoteOpen) closeEmoteWheel(game, false);
}

export function initEmoteWheel(game: IslandGame) {
  // Hold B to open the wheel, steer while held, release B to emote.
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.target instanceof HTMLInputElement) return;
    if (e.code === 'KeyB') {
      if (!emoteOpen) openEmoteWheel(game);
    } else if (e.key === 'Escape' && emoteOpen) closeEmoteWheel(game, false);
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyB' && emoteOpen) closeEmoteWheel(game, true);
  });
  window.addEventListener('blur', () => {
    if (emoteOpen) closeEmoteWheel(game, false);
  });
  emoteSegs.forEach((seg, i) =>
    seg.addEventListener('click', () => {
      setEmoteSelection(i);
      closeEmoteWheel(game, true);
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
    if (emoteOpen && document.pointerLockElement && e.button === 0) closeEmoteWheel(game, true);
  });
}
