import type { Collider } from '../engine/world/collider';
import { walkHeightAt } from './world/terrainHeight';

/**
 * Analytic collider queries: span/support/ejection/ceiling tests computed
 * directly from the game's collider descriptions and the terrain height
 * field. This is the fallback grounding used before (or without) the Rapier
 * world; PhysicsWorld owns the Rapier side and delegates here. The collider
 * list is shared by reference, so enabled-flag toggles made by PhysicsWorld
 * are visible to both sides immediately.
 */
export class AnalyticColliders {
  constructor(private readonly colliders: Collider[]) {}

  /** Bottom and top of a collider on the vertical line through (x, z), or null off its side. */
  private spanAt(c: Collider, x: number, z: number): readonly [number, number] | null {
    const dx = x - c.x,
      dz = z - c.z;
    if (c.kind === 'box') {
      // World → box-local for a Y rotation by c.yaw (the same convention
      // the Rapier colliders are built with, three.js style).
      const cos = Math.cos(c.yaw),
        sin = Math.sin(c.yaw);
      const lx = cos * dx - sin * dz,
        lz = sin * dx + cos * dz;
      return Math.abs(lx) <= c.halfX && Math.abs(lz) <= c.halfZ ? [c.minY, c.maxY] : null;
    }
    if (dx * dx + dz * dz > c.r * c.r) return null;
    if (c.kind === 'cylinder') return [c.minY, c.maxY];
    // Clip the line against every face of the hull.
    let low = c.minY,
      high = c.maxY;
    for (let i = 0; i < c.planes.length; i += 4) {
      const ny = c.planes[i + 1];
      const side = c.planes[i] * dx + c.planes[i + 2] * dz + c.planes[i + 3];
      if (ny > 1e-6) high = Math.min(high, -side / ny);
      else if (ny < -1e-6) low = Math.max(low, -side / ny);
      else if (side > 0) return null;
      if (low > high) return null;
    }
    return [low, high];
  }

  /**
   * Analytic equivalent of the groundHeightAt raycast, used before
   * (or without) the Rapier world: highest collider top or terrain
   * height at (x, z) that is not above maxTop.
   */
  analyticSupport(x: number, z: number, maxTop: number): number {
    const terrain = walkHeightAt(x, z);
    let best = terrain <= maxTop ? terrain : -Infinity;
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (c.maxY <= best || c.minY > maxTop) continue;
      const top = this.spanAt(c, x, z)?.[1] ?? -Infinity;
      if (top > best && top <= maxTop) best = top;
    }
    return best === -Infinity ? terrain : best;
  }

  /**
   * Top of the highest collider containing the point (x, y, z), or
   * the terrain surface when the point is below it.
   * Used to eject capsules whose support cast starts inside
   * geometry. Null when nothing contains the point.
   */
  ejectHeight(x: number, z: number, y: number): number | null {
    const terrain = walkHeightAt(x, z);
    let top: number | null = y < terrain ? terrain : null;
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (y < c.minY || y > c.maxY) continue;
      const span = this.spanAt(c, x, z);
      if (span && y >= span[0] && y <= span[1] && (top === null || span[1] > top)) top = span[1];
    }
    return top;
  }

  /** True when the point (x, y, z) is below the terrain or inside a collider. */
  pointInAnySolid(x: number, y: number, z: number): boolean {
    return y < walkHeightAt(x, z) || this.pointInCollider(x, y, z);
  }

  pointInCollider(x: number, y: number, z: number): boolean {
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (y < c.minY || y > c.maxY) continue;
      const span = this.spanAt(c, x, z);
      if (span && y >= span[0] && y <= span[1]) return true;
    }
    return false;
  }

  /** Analytic equivalent of castUp for the no-Rapier fallback. */
  analyticCeiling(x: number, z: number, fromY: number, maxDist: number): number | null {
    let room: number | null = null;
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (c.maxY < fromY || c.minY > fromY + maxDist) continue;
      const span = this.spanAt(c, x, z);
      if (!span) continue;
      const gap = span[0] - fromY;
      if (gap >= 0 && gap <= maxDist && (room === null || gap < room)) room = gap;
    }
    return room;
  }
}
