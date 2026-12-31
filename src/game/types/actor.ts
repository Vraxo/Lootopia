import type * as THREE from 'three';

// Actor model, clip names, and ground pickups.
export type CharacterClipName =
  | 'Idle'
  | 'Walk'
  | 'Run'
  | 'Sprint'
  | 'CrouchIdle'
  | 'CrouchWalk'
  | 'Slide'
  | 'Jump'
  | 'Fall'
  | 'IdleUnarmed'
  | 'Dance'
  | 'WalkLeft'
  | 'WalkRight'
  | 'WalkBack'
  | 'WalkBackLeft'
  | 'WalkBackRight'
  | 'WalkFwdLeft'
  | 'WalkFwdRight';

/** Starting vitality: every combatant spawns at full health/shield. */
export const START_HEALTH = 100;
export const START_SHIELD = 50;

export interface Pickup {
  mesh: THREE.Group;
  kind: 'ammo' | 'shield';
  available: boolean;
  phase: number;
  /** Spawned by an opened chest; removed (not revived) when the match resets. */
  transient?: boolean;
}

/** An item in flight from an opened chest, landing at `to`. */
export interface ChestLaunch {
  pickup: Pickup;
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Seconds after the chest starts opening before this item leaves the chest. */
  delay: number;
}

export interface LootChest {
  x: number;
  z: number;
  root: THREE.Group;
  lid: THREE.Group;
  glow: THREE.Object3D;
  /** Group the chest and its spawned loot live in. */
  parent: THREE.Group;
  pickups: Pickup[];
  state: 'closed' | 'opening' | 'opened';
  elapsed: number;
  launches: ChestLaunch[];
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
  targetY: number;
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
  /** Slide-kick knockback still to be carried out (m/s, ground plane). */
  knockX?: number;
  knockZ?: number;
  /** Slide clip phase: intro drop, held low pose, or the rise-out after the slide ends. */
  slidePhase?: 'intro' | 'hold' | 'exit' | 'done' | null;
  /** Seconds spent in the current slide phase. */
  slideClock?: number;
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
  /** Seconds a bot has spent beyond the storm wall since its last storm damage. */
  stormTime?: number;
}
