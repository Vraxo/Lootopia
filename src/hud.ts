import { audio } from './audio';
import { STORM_HOLD } from './game/stormRules';
import type { GameEventKind, HudState } from './game/types';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

export function applyHudState(value: HudState) {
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
  const caught = value.stormDepth > 0;
  const warning = $<HTMLElement>('#storm-warning');
  warning.classList.toggle('hidden', !caught && value.time < STORM_HOLD);
  warning.classList.toggle('caught', caught);
  $<HTMLElement>('#storm-text').textContent = caught ? 'IN THE STORM · EYE' : 'STORM EYE SHRINKING';
  if (caught) $<HTMLElement>('#storm-clock').textContent = `${Math.ceil(value.stormDepth)}M`;
  $<HTMLElement>('#map-place').textContent = value.place;
  $<HTMLElement>('#map-storm').textContent = `STORM EYE · ${Math.round(value.stormRadius)}M`;
}

export function applyGameEvent(
  kind: GameEventKind,
  message: string,
  showToast: (text: string, error?: boolean) => void,
) {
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
}
