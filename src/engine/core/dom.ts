/**
 * Engine DOM helpers: the one `$`/`$$` pair every UI module used to redefine
 * locally, plus the small class/text toggles that were open-coded dozens of
 * times. Prefer these over hand-rolled `document.getElementById` /
 * `querySelector` scattered through gameplay code; for per-frame prompts,
 * cache the resolved element (see combat/minimap) instead of querying.
 */

/** First match for `selector`, or a loud failure — UI wiring must not silently no-op. */
export function $<T extends HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Lootopia UI: missing element ${selector}`);
  return el;
}

/** All matches for `selector` as a plain array. */
export function $$<T extends HTMLElement>(selector: string, root: ParentNode = document): T[] {
  return [...root.querySelectorAll<T>(selector)];
}

/** Like `$`, but returns null when absent (optional HUD chrome). */
export function findEl<T extends HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T | null {
  return root.querySelector<T>(selector);
}

export function setHidden(el: HTMLElement | null | undefined, hidden: boolean) {
  el?.classList.toggle('hidden', hidden);
}

export function setText(el: HTMLElement | null | undefined, text: string) {
  if (el) el.textContent = text;
}

/** Add an event listener and return its unsubscribe function. */
export function on(
  target: EventTarget,
  type: string,
  handler: EventListener,
  options?: AddEventListenerOptions,
): () => void {
  target.addEventListener(type, handler, options);
  return () => target.removeEventListener(type, handler, options);
}
