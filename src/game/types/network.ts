// Match configuration and the wire format for remote player state.
export type Playlist = 'solo' | 'duos' | 'squads';

export interface GameConfig {
  playlist: Playlist;
  online: boolean;
}

/** Replicated peer state lives with the wire protocol (shared with the server). */
export type { NetworkPeer, PlayerStateMessage } from '../../shared/wire';
