const TIPS = [
  'Press Shift to sprint, and Ctrl while sprinting to slide down hills.',
  'Press M anytime to open the island map and track the storm circle.',
  'Right-click aims down sights with rifles and shotguns, or drinks shields.',
  'Press E near glowing pickups to collect weapons and shield potions.',
  'Press F11 in the desktop app to toggle borderless fullscreen.',
];

let fadeTimer: number | undefined;
let tipIndex = 0;

function getEl<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

/** Yields one animation frame so the browser paints progress updates between heavy steps. */
export function yieldToUI(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      window.setTimeout(resolve, 0);
    });
  });
}

export function showLoadingScreen(modeLabel: string, status = 'Preparing the island…') {
  const screen = getEl<HTMLElement>('#loading-screen');
  if (!screen) return;
  window.clearTimeout(fadeTimer);
  screen.classList.remove('hidden', 'is-fading');
  const badge = getEl<HTMLElement>('#loading-mode-badge');
  if (badge) badge.textContent = modeLabel;
  const tip = getEl<HTMLElement>('#loading-tip');
  if (tip) {
    tip.textContent = `TIP · ${TIPS[tipIndex % TIPS.length]}`;
    tipIndex++;
  }
  setLoadingProgress(0, status);
}

export function setLoadingProgress(percent: number, status?: string) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const fill = getEl<HTMLElement>('#loading-bar-fill');
  if (fill) fill.style.width = `${clamped}%`;
  const pct = getEl<HTMLElement>('#loading-percent');
  if (pct) pct.textContent = `${clamped}%`;
  if (status) {
    const label = getEl<HTMLElement>('#loading-status');
    if (label) label.textContent = status;
  }
}

export function hideLoadingScreen(immediate = false) {
  const screen = getEl<HTMLElement>('#loading-screen');
  if (!screen) return;
  window.clearTimeout(fadeTimer);
  if (immediate) {
    screen.classList.add('hidden');
    screen.classList.remove('is-fading');
    return;
  }
  screen.classList.add('is-fading');
  fadeTimer = window.setTimeout(() => {
    screen.classList.add('hidden');
    screen.classList.remove('is-fading');
  }, 300);
}
