/**
 * Ordered per-frame system scheduler: the tiny loop every composite system
 * in Lootopia ends up hand-writing (island subsystems, actor ticks, …).
 * Systems run in registration order — that order *is* the frame order, so
 * register deliberately — and may opt out per frame with `enabled`.
 * Zero allocation per run beyond the context object the caller already owns.
 */
export interface System<Ctx> {
  /** Stable name for debugging / future profiling; not required. */
  readonly name?: string;
  /** Return false to skip this frame (state predicates belong here, not in update). */
  enabled?(ctx: Ctx): boolean;
  update(ctx: Ctx): void;
}

export class Scheduler<Ctx> {
  private readonly systems: Array<System<Ctx>> = [];

  constructor(systems: Iterable<System<Ctx>> = []) {
    for (const system of systems) this.add(system);
  }

  add(system: System<Ctx>): this {
    this.systems.push(system);
    return this;
  }

  get size(): number {
    return this.systems.length;
  }

  clear() {
    this.systems.length = 0;
  }

  run(ctx: Ctx) {
    for (const system of this.systems) {
      if (system.enabled && !system.enabled(ctx)) continue;
      system.update(ctx);
    }
  }
}
