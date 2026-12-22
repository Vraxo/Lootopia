import * as THREE from 'three';
import { updateFollowCamera } from './cameraRig';
import type { CharacterFactory } from './characters';
import { distance } from './math';
import type { PhysicsWorld } from './physics';
import type { Actor, GameConfig, Pickup } from './types';
import type { IslandWorld } from './world';
import { terrainHeightAt } from './world/terrainHeight';

export interface MatchFlowHost {
  actors: Actor[];
  peerActors: Map<string, Actor>;
  pickups: Pickup[];
  player: Actor | null;
  active: boolean;
  lobby: boolean;
  paused: boolean;
  yaw: number;
  cameraPitch: number;
  aiming: boolean;
  cameraDistance: number;
  cameraLookTarget: THREE.Vector3;
  cameraInitialized: boolean;
  yawVelocity: number;
  stationTurnActive: boolean;
  moveVelocityX: number;
  moveVelocityZ: number;
  slideTime: number;
  slideX: number;
  slideZ: number;
  crouchToggled: boolean;
  crouched: boolean;
  fireHeld: boolean;
  health: number;
  shield: number;
  ammo: number;
  reserve: number;
  shotgunAmmo: number;
  shotgunReserve: number;
  potions: number;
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

export function startMatch(host: MatchFlowHost, config: GameConfig) {
  host.pickups.forEach((p) => {
    p.available = true;
    p.mesh.visible = true;
  });
  if (host.lobbyStage) host.lobbyStage.visible = false;
  if (host.island) host.island.group.visible = true;
  host.scene.background = new THREE.Color(0x9fd4ef);
  host.scene.fog = new THREE.FogExp2(0xaadcf2, 0.0038);
  host.lobby = false;
  host.active = true;
  host.onlineMode = config.online;
  host.elapsed = 0;
  host.crouchToggled = false;
  host.crouched = false;
  host.slideTime = 0;
  host.moveVelocityX = 0;
  host.moveVelocityZ = 0;
  host.nextStorm = 65;
  host.stormRadius = 56;
  host.stormDamageTimer = 0;
  host.setMapOpen(false);
  host.health = 100;
  host.shield = 50;
  host.ammo = 30;
  host.reserve = 90;
  host.shotgunAmmo = 8;
  host.shotgunReserve = 24;
  host.potions = 1;
  host.elims = 0;
  host.weapon = 0;
  host.actors.forEach((actor) => host.removeActor(actor));
  host.actors.length = 0;
  host.peerActors.clear();
  host.player = host.characters.createActor('RANGER', false, false);
  host.player.id = host.networkId;
  host.player.health = 100;
  host.player.alive = true;
  host.player.root.position.set(0, 0, 0);
  host.yaw = 0;
  host.cameraPitch = -0.08;
  host.paused = false;
  host.player.root.rotation.y = host.yaw; // UAL model faces +Z: no PI offset
  host.yawVelocity = 0;
  host.stationTurnActive = false;
  host.actors.push(host.player);
  const count = config.online
    ? 0
    : config.playlist === 'solo'
      ? 10
      : config.playlist === 'duos'
        ? 12
        : 15;
  for (let i = 0; i < count; i++) {
    const bot = host.characters.createActor(
      [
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
      ][i],
      true,
      false,
    );
    bot.root.position.set((Math.random() - 0.5) * 76, 0, (Math.random() - 0.5) * 76);
    if (distance(bot.root.position, host.player.root.position) < 17) bot.root.position.x += 20;
    bot.root.position.y = terrainHeightAt(bot.root.position.x, bot.root.position.z);
    host.actors.push(bot);
  }
  host.matchMode = `${config.playlist.toUpperCase()} · ZERO BUILD`;
  host.selectWeapon(0);
  host.scene.fog = new THREE.FogExp2(0xaadcf2, 0.0038);
  updateFollowCamera(host, 1);
  host.syncHUD();
}

export function showLobby(host: MatchFlowHost) {
  host.pickups.forEach((p) => {
    p.available = true;
    p.mesh.visible = true;
  });
  host.actors.forEach((actor) => host.removeActor(actor));
  host.actors.length = 0;
  host.peerActors.clear();
  host.player = null;
  host.lobby = true;
  host.paused = false;
  host.setMapOpen(false);
  host.onlineMode = false;
  host.elapsed = 0;
  host.crouchToggled = false;
  host.crouched = false;
  host.slideTime = 0;
  host.moveVelocityX = 0;
  host.moveVelocityZ = 0;
  host.yawVelocity = 0;
  host.stationTurnActive = false;
  host.health = 100;
  host.shield = 50;
  host.scene.background = new THREE.Color(0x0a0f22);
  host.scene.fog = new THREE.FogExp2(0x0a0f22, 0.028);
  if (host.lobbyStage) host.lobbyStage.visible = true;
  if (host.island) host.island.group.visible = false;
  const hero = host.characters.createActor('RANGER', false, false);
  hero.id = 'lobby';
  hero.isLobbyHero = true;
  hero.root.position.set(0, 0.2, -0.3);
  hero.root.rotation.y = Math.PI;
  host.actors.push(hero);
  host.camera.fov = 54;
  host.camera.updateProjectionMatrix();
  host.camera.position.set(0, 1.9, -4.6);
  host.camera.lookAt(0, 1.15, 0);
  const ring = host.scene.getObjectByName('stormRing') as THREE.Mesh | null;
  if (ring) {
    (ring.geometry as THREE.TorusGeometry).dispose();
    ring.geometry = new THREE.TorusGeometry(58, 0.22, 8, 160);
  }
}
