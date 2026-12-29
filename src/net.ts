import type { IslandGame, Playlist } from './game';
import type { NetworkPeer } from './game/types';

/** Mutable multiplayer connection state, owned by main.ts. */
export interface NetState {
  socket: WebSocket | null;
  socketReady: boolean;
  networkSelfId: string;
}

export interface NetDeps {
  game: IslandGame;
  serverInput: HTMLInputElement;
  showToast: (text: string, error?: boolean) => void;
  /** True while a match is running over this connection. */
  inLiveMatch: () => boolean;
}

export function sendNetMessage(state: NetState, message: Record<string, unknown>) {
  if (state.socket && state.socket.readyState === WebSocket.OPEN)
    state.socket.send(JSON.stringify(message));
}

export function connectOnline(
  deps: NetDeps,
  state: NetState,
  config: { playlist: Playlist; build: boolean },
): Promise<void> {
  const game = deps.game;
  return new Promise((resolve, reject) => {
    const raw = deps.serverInput.value.trim();
    if (!raw) {
      reject(
        new Error(
          'Add a WebSocket game server address first. GitHub Pages hosts the game files, not live multiplayer.',
        ),
      );
      return;
    }
    let url = raw;
    try {
      const parsed = new URL(raw);
      if (!['ws:', 'wss:'].includes(parsed.protocol)) throw new Error();
      url = parsed.toString();
    } catch {
      reject(new Error('That game server address does not look like a valid ws:// or wss:// URL.'));
      return;
    }
    const ws = new WebSocket(url);
    state.socket = ws;
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.close();
        reject(new Error('Could not reach the game server. Check the address and try again.'));
      }
    }, 7000);
    ws.addEventListener(
      'open',
      () =>
        ws.send(
          JSON.stringify({
            type: 'join',
            name: 'RANGER',
            playlist: config.playlist,
            build: config.build,
          }),
        ),
      { once: true },
    );
    ws.addEventListener('message', (event) => {
      let data: any;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data.type === 'welcome') {
        state.socketReady = true;
        state.networkSelfId = String(data.id);
        game.setNetworkSelfId(state.networkSelfId);
        game.setRemotePeers((data.peers ?? []) as NetworkPeer[]);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      } else if (data.type === 'players') {
        game.setRemotePeers((data.peers ?? []) as NetworkPeer[]);
      } else if (data.type === 'player-shot') {
        game.playRemoteShot(
          Number(data.x),
          Number(data.z),
          Number(data.yaw),
          Number(data.pitch ?? 0),
          String(data.id ?? ''),
        );
      } else if (data.type === 'damage' && data.target === data.self) {
        game.applyRemoteDamage(
          data.amount,
          data.health,
          data.shield,
          data.eliminated,
          data.source === 'storm',
        );
        if (data.eliminated) deps.showToast('YOU WERE ELIMINATED');
      } else if (data.type === 'knock' && data.target === data.self) {
        game.applyRemoteKnockback(Number(data.dx), Number(data.dz));
      } else if (data.type === 'elimination' && data.killer === data.self) {
        game.recordNetworkElimination();
        deps.showToast(`${data.name} ELIMINATED`);
      } else if (data.type === 'victory' && data.self === state.networkSelfId) {
        game.endOnlineMatch(true);
      } else if (data.type === 'notice') deps.showToast(String(data.message));
    });
    ws.addEventListener(
      'error',
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('The game server did not accept the connection.'));
        }
      },
      { once: true },
    );
    ws.addEventListener('close', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('Matchmaking cancelled'));
      }
      state.socketReady = false;
      if (deps.inLiveMatch()) {
        deps.showToast('Connection lost · this match is now offline', true);
        game.setNetworkSender(null);
      }
    });
  });
}
