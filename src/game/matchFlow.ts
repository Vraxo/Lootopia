import * as THREE from 'three';
import { updateFollowCamera } from './cameraRig';
import type { CharacterFactory } from './characters';
import { yieldToUI } from './loadingScreen';
import { distance } from './math';
import type { PhysicsWorld } from './physics';
import { STORM_HOLD, stormRadiusAt } from './stormRules';
import {
  START_HEALTH,
  START_SHIELD,
  type Actor,
  type GameConfig,
  type LootChest,
  type Pickup,
} from './types';
import { resetChests } from './chests';
import { resetAmmo, type AmmoState } from './weaponAmmo';
import type { IslandWorld } from './world';
import { HAZE_COLOR, HAZE_DENSITY, ISLAND_ENV_INTENSITY } from './world/sky';
import { terrainHeightAt } from './world/terrainHeight';

export type MatchLoadProgress = (percent: number, status: string) => void;

const BOT_NAMES = [
  'MOSS',
  'NOVA',
  'DRIFT',
  'EMBER',
  'KODA',
  'LUNA',
  'ONYX',
  'SAGE',
  'VEX',
  'FINN',
  'RUNE',
  'ECHO',
  'ASH',
  'JUNO',
  'KITE',
];

export interface MatchFlowHost extends AmmoState {
  actors: Actor[];
  peerActors: Map<string, Actor>;
  pickups: Pickup[];
  chests: LootChest[];
  player: Actor | null;
  active: boolean;
  lobby: boolean;
  paused: boolean;
  yaw: number;
  cameraPitch: number;
  aiming: boolean;
  aimHeld: boolean;
  adsAmount: number;
  reloadRemaining: number;
  cameraDistance: number;
  cameraLookTarget: THREE.Vector3;
  cameraInitialized: boolean;
  cameraBoomScale: number;
  cameraPosVel: { x: number; y: number; z: number };
  cameraLookVel: { x: number; y: number; z: number };
  yawVelocity: number;
  stationTurnActive: boolean;
  moveVelocityX: number;
  moveVelocityZ: number;
  slideActive: boolean;
  slideTime: number;
  slideX: number;
  slideZ: number;
  crouchHeldTime: number;
  crouchToggled: boolean;
  crouched: boolean;
  fireHeld: boolean;
  health: number;
  shield: number;
  elims: number;
  weapon: number;
  elapsed: number;
  nextStorm: number;
  stormRadius: number;
  stormDamageTimer: number;
  matchMode: string;
  onlineMode: boolean;
  networkId: string;
  island: IslandWorld | null;
  lobbyStage: THREE.Group | null;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  characters: CharacterFactory;
  physics: PhysicsWorld | null;
  syncHUD(): void;
  selectWeapon(slot: number): void;
  setMapOpen(open: boolean): void;
  removeActor(actor: Actor): void;
}

function getBotCount(config: GameConfig): number {
  return config.online ? 0 : config.playlist === 'solo' ? 10 : config.playlist === 'duos' ? 12 : 15;
}

/** Clear every actor/peer and make all pickups available again (match end + lobby). */
function clearActors(
  host: Pick<MatchFlowHost, 'actors' | 'peerActors' | 'pickups' | 'chests' | 'removeActor'>,
) {
  for (let i = host.pickups.length - 1; i >= 0; i--) {
    const p = host.pickups[i];
    if (p.transient) {
      p.mesh.removeFromParent();
      host.pickups.splice(i, 1);
      continue;
    }
    p.available = true;
    p.mesh.visible = true;
  }
  resetChests(host.chests);
  host.actors.forEach((actor) => host.removeActor(actor));
  host.actors.length = 0;
  host.peerActors.clear();
}

/** Zero the transient movement/turning state shared by match reset and lobby return. */
function resetMovementState(
  host: Pick<
    MatchFlowHost,
    | 'crouchToggled'
    | 'crouched'
    | 'slideActive'
    | 'slideTime'
    | 'crouchHeldTime'
    | 'moveVelocityX'
    | 'moveVelocityZ'
    | 'yawVelocity'
    | 'stationTurnActive'
  >,
) {
  host.crouchToggled = false;
  host.crouched = false;
  host.slideActive = false;
  host.slideTime = 0;
  host.crouchHeldTime = -1;
  host.moveVelocityX = 0;
  host.moveVelocityZ = 0;
  host.yawVelocity = 0;
  host.stationTurnActive = false;
}

/** The unarmed lobby hero on the center pad, facing the lobby camera. */
export function spawnLobbyHero(host: Pick<MatchFlowHost, 'actors' | 'characters'>) {
  const hero = host.characters.createActor('RANGER', false, false);
  hero.id = 'lobby';
  hero.isLobbyHero = true;
  hero.root.position.set(0, 0.2, -0.3);
  hero.root.rotation.y = Math.PI;
  host.actors.push(hero);
  return hero;
}

function resetMatchState(host: MatchFlowHost, config: GameConfig) {
  clearActors(host);
  host.onlineMode = config.online;
  host.elapsed = 0;
  resetMovementState(host);
  host.nextStorm = STORM_HOLD;
  host.stormRadius = stormRadiusAt(0);
  host.island?.storm.setRadius(host.stormRadius);
  host.stormDamageTimer = 0;
  host.setMapOpen(false);
  host.health = START_HEALTH;
  host.shield = START_SHIELD;
  resetAmmo(host);
  host.aimHeld = false;
  host.adsAmount = 0;
  host.reloadRemaining = 0;
  host.elims = 0;
  host.weapon = 0;
  host.matchMode = `${config.playlist.toUpperCase()} · ZERO BUILD`;
}

function spawnPlayer(host: MatchFlowHost) {
  host.player = host.characters.createActor('RANGER', false, false);
  host.player.id = host.networkId;
  host.player.health = START_HEALTH;
  host.player.alive = true;
  host.player.root.position.set(0, 0, 0);
  host.yaw = 0;
  host.cameraPitch = 0.06;
  host.paused = false;
  host.player.root.rotation.y = host.yaw; // UAL model faces +Z: no PI offset
  host.yawVelocity = 0;
  host.stationTurnActive = false;
  // Snap the camera on the first follow frame: a fresh match should not
  // smooth-damp from the lobby position (a large first dt would leave the
  // damp nearly frozen). Reset the velocity state with it.
  host.cameraInitialized = false;
  host.cameraPosVel.x = host.cameraPosVel.y = host.cameraPosVel.z = 0;
  host.cameraLookVel.x = host.cameraLookVel.y = host.cameraLookVel.z = 0;
  host.actors.push(host.player);
}

function spawnBot(host: MatchFlowHost, index: number) {
  const bot = host.characters.createActor(BOT_NAMES[index], true, false);
  bot.root.position.set((Math.random() - 0.5) * 76, 0, (Math.random() - 0.5) * 76);
  if (host.player && distance(bot.root.position, host.player.root.position) < 17) {
    bot.root.position.x += 20;
  }
  bot.root.position.y = terrainHeightAt(bot.root.position.x, bot.root.position.z);
  host.actors.push(bot);
}

function revealIslandScene(host: MatchFlowHost) {
  if (host.lobbyStage) host.lobbyStage.visible = false;
  if (host.island) host.island.group.visible = true;
  host.scene.background = new THREE.Color(HAZE_COLOR);
  host.scene.fog = new THREE.FogExp2(HAZE_COLOR, HAZE_DENSITY);
  host.scene.environmentIntensity = ISLAND_ENV_INTENSITY;
}

export function startMatch(host: MatchFlowHost, config: GameConfig) {
  revealIslandScene(host);
  resetMatchState(host, config);
  host.lobby = false;
  host.active = true;
  spawnPlayer(host);
  const count = getBotCount(config);
  for (let i = 0; i < count; i++) spawnBot(host, i);
  host.selectWeapon(0);
  updateFollowCamera(host, 1);
  host.syncHUD();
}

/**
 * Cooperative async match startup that yields between heavy phases (bot spawning,
 * shader compilation, and first-frame post-processing warmup) so the loading screen
 * progress bar animates smoothly without freezing the main thread.
 */
export async function startMatchAsync(
  host: MatchFlowHost,
  config: GameConfig,
  onProgress: MatchLoadProgress,
  warmUpGpu: () => Promise<void>,
) {
  onProgress(8, 'Resetting island & loot…');
  await yieldToUI();
  resetMatchState(host, config);
  host.lobby = false;
  host.active = false;

  onProgress(20, 'Revealing island terrain…');
  await yieldToUI();
  revealIslandScene(host);

  onProgress(32, 'Spawning your Ranger…');
  await yieldToUI();
  spawnPlayer(host);
  host.selectWeapon(0);
  updateFollowCamera(host, 1);

  const count = getBotCount(config);
  for (let i = 0; i < count; i++) {
    spawnBot(host, i);
    // Yield every 2 bots so the progress bar glides smoothly without overhead.
    if (i % 2 === 1 || i === count - 1) {
      const pct = 36 + Math.round(((i + 1) / Math.max(1, count)) * 30);
      onProgress(pct, `Deploying opponents (${i + 1}/${count})…`);
      await yieldToUI();
    }
  }
  if (count === 0) {
    onProgress(66, 'Syncing live match roster…');
    await yieldToUI();
  }

  onProgress(76, 'Compiling shaders & shadows…');
  await yieldToUI();
  await warmUpGpu();

  onProgress(94, 'Finalizing HUD…');
  host.syncHUD();
  await yieldToUI();

  onProgress(100, 'Ready to drop!');
  host.active = true;
}

export function showLobby(host: MatchFlowHost) {
  clearActors(host);
  host.player = null;
  host.lobby = true;
  host.paused = false;
  host.setMapOpen(false);
  host.onlineMode = false;
  host.elapsed = 0;
  resetMovementState(host);
  host.health = START_HEALTH;
  host.shield = START_SHIELD;
  host.scene.background = new THREE.Color(0x0a0f22);
  host.scene.fog = new THREE.FogExp2(0x0a0f22, 0.028);
  if (host.lobbyStage) host.lobbyStage.visible = true;
  if (host.island) host.island.group.visible = false;
  spawnLobbyHero(host);
  host.camera.fov = 54;
  host.camera.updateProjectionMatrix();
  host.camera.position.set(0, 1.9, -4.6);
  host.camera.lookAt(0, 1.15, 0);
}
