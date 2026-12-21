// Match configuration and the wire format for remote player state.
export type Playlist = 'solo' | 'duos' | 'squads';

export interface GameConfig {
  playlist: Playlist;
  online: boolean;
}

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
