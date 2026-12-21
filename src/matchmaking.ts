const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const matchmakingPanel = $<HTMLElement>('#matchmaking-panel');
const matchmakingStatus = $<HTMLElement>('#matchmaking-status');
const matchmakingElapsed = $<HTMLElement>('#matchmaking-elapsed');
let matchmakingTimer: number | undefined;
let matchmakingStartedAt = 0;
let matchmakingCancelled = false;
export function showMatchmaking(status: string) {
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
export function hideMatchmaking() {
  matchmakingPanel.classList.add('hidden');
  window.clearInterval(matchmakingTimer);
  matchmakingTimer = undefined;
}
export function initMatchmaking(onCancel: () => void) {
  $<HTMLButtonElement>('#matchmaking-cancel').addEventListener('click', () => {
    matchmakingCancelled = true;
    onCancel();
  });
}

export function isMatchmakingCancelled() {
  return matchmakingCancelled;
}

export function setMatchmakingCancelled(value: boolean) {
  matchmakingCancelled = value;
}
