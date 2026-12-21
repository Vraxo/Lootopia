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

export type CharacterClipName =
  'Idle' | 'Walk' | 'Run' | 'Sprint' | 'CrouchIdle' | 'CrouchWalk' | 'Slide' | 'Jump' | 'Fall' | 'IdleUnarmed' | 'Dance' | 'WalkLeft' | 'WalkRight' | 'WalkBack' | 'WalkBackLeft' | 'WalkBackRight' | 'WalkFwdLeft' | 'WalkFwdRight';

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
  /** Lobby presentation hero: unarmed idle, no weapons, no aim layer. */
  isLobbyHero?: boolean;
  cooldown: number;
  walk: boolean;
  sprinting: boolean;
  crouched: boolean;
  sliding: boolean;
  aiming: boolean;
  /** Movement direction sector relative to facing (0 fwd, clockwise in 45 deg steps). */
  moveSector: number;
  /** Angular velocity state for smooth-damped facing (remote actors). */
  yawVelocity?: number;
  /** Standing still while the body turns to follow the camera (shuffle-step). */
  turnInPlace?: boolean;
  emoting?: boolean;
  /** Seconds until the current emote ends (track-length based). */
  emoteTimer?: number;
  moveSpeed: number;
  name: string;
  color: string;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  actions: Partial<Record<CharacterClipName, THREE.AnimationAction>>;
  activeClip: CharacterClipName | null;
  activeAction: THREE.AnimationAction | null;
  airborne: boolean;
  airTime: number;
  /** Sender-reported speed for remote actors (null => infer from movement). */
  netSpeed: number | null;
  weaponSlot: number;
  rifle: THREE.Group | null;
  shotgun: THREE.Group | null;
  muzzleRifle: THREE.Object3D | null;
  muzzleShotgun: THREE.Object3D | null;
  weaponKick: number;
  reloadTimer: number;
  footstepTimer: number;
  visual: THREE.Object3D | null;
  socket: THREE.Object3D | null;
  aimBones: Record<string, THREE.Object3D>;
  /** Desired gun direction (shoot() convention: dir from yaw/pitch). */
  aimWorldYaw: number;
  aimPitch: number;
  /** 0 = weapon-ready pose, 1 = gun exactly on the aim direction. */
  aimAmount: number;
  firing: boolean;
  /** 0 = weapon held ready, 1 = sprinting hands-free (weapon holstered). */
  carryAmount: number;
  /** Low-passed spine/arm orientations / hip height used for steady ADS. */
  steadySpine1: THREE.Quaternion | null;
  steadySpine2: THREE.Quaternion | null;
  steadyRightArm: THREE.Quaternion | null;
  steadyRightForeArm: THREE.Quaternion | null;
  steadyRightHand: THREE.Quaternion | null;
  steadyHipsY: number | null;
  /** Seconds after a clip switch during which steady refs track tightly. */
  steadySettle?: number;
  /** Vertical velocity (m/s) for the physics character controller. */
  velY: number;
  /** Whether the capsule is resting on a support surface. */
  grounded: boolean;
  /** Bot unstick timer: seconds spent trying (and failing) to move. */
  stuckTime?: number;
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
