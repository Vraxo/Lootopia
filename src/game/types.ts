import type * as THREE from 'three';

export type Playlist = 'solo' | 'duos' | 'squads';

export interface GameConfig {
  playlist: Playlist;
  online: boolean;
}

export interface NetworkPeer {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  health: number;
  alive: boolean;
}

export interface Pickup {
  mesh: THREE.Group;
  kind: 'ammo' | 'shield';
  available: boolean;
  phase: number;
}

export interface Actor {
  id: string;
  root: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  health: number;
  maxHealth: number;
  alive: boolean;
  bot: boolean;
  remote: boolean;
  cooldown: number;
  walk: boolean;
  sprinting: boolean;
  crouched: boolean;
  sliding: boolean;
  aiming: boolean;
  moveSpeed: number;
  name: string;
  color: string;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  idleAction: THREE.AnimationAction | null;
  walkAction: THREE.AnimationAction | null;
  runAction: THREE.AnimationAction | null;
  activeAction: THREE.AnimationAction | null;
  hand: THREE.Object3D | null;
  gun: THREE.Group | null;
  footstepTimer: number;
}

export interface HudState {
  health: number;
  shield: number;
  ammo: number;
  reserve: number;
  weapon: number;
  remaining: number;
  elims: number;
  time: number;
  storm: number;
}

export type GameEventKind = 'hit' | 'elim' | 'damage' | 'reload' | 'storm';
export type HudCallback = (state: HudState) => void;
export type EventCallback = (kind: GameEventKind, message: string) => void;
export type FinishCallback = (won: boolean) => void;
