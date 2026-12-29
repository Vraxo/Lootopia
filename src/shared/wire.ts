/**
 * Wire protocol types shared verbatim by the browser client and the Node
 * game server. This module must stay dependency-free (no three.js, no DOM,
 * no `ws`) so both sides can import it; `server/protocol.ts` re-checks the
 * roster mapping against `NetworkPeer` so the two sides cannot drift.
 */

/** One remote player's replicated state, as sent in roster updates. */
export interface NetworkPeer {
  id: string;
  name: string;
  x: number;
  /** Feet height (root y). Missing from older clients → render at 0. */
  y?: number;
  z: number;
  /** Camera/aim yaw. */
  yaw: number;
  pitch?: number;
  health: number;
  alive: boolean;
  /** Character facing (root rotation.y), stance and speed for animation. */
  face?: number;
  speed?: number;
  crouched?: boolean;
  /** Movement direction sector relative to facing (0 fwd, clockwise). */
  dir?: number;
  sliding?: boolean;
  aiming?: boolean;
  airborne?: boolean;
  weapon?: number;
}

/** The client's periodic `state` heartbeat to the server. */
export type PlayerStateMessage = {
  type: 'state';
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  face: number;
  speed: number;
  crouched: boolean;
  dir: number;
  sliding: boolean;
  aiming: boolean;
  airborne: boolean;
  weapon: number;
  health: number;
  alive: boolean;
};
