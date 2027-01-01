import * as THREE from 'three';
import type { EffectComposer } from 'postprocessing';
import type { N8AOPostPass } from 'n8ao';
import { audio } from './audio';
import { CharacterFactory } from './game/characters';
import { createPostPipeline } from './game/post';
import { QualityGovernor } from './game/quality';
import { IslandWorld } from './game/world';
import { updateLootChests } from './game/chests';
import { createWorldAssetLoader, type WorldAssetLoader } from './game/world/assetLoader';
import { createIslandCsm, type IslandCsmController } from './game/world/csm';
import { buildSkyEnvironment, ISLAND_ENV_INTENSITY } from './game/world/sky';
import { loadWorldTextures } from './game/world/surface/worldTextures';
import { PhysicsWorld, type Collider } from './game/physics';
import { buildLobbyStage } from './game/lobby-stage';
import { separateActors, updateBots } from './game/bots';
import { updateFollowCamera } from './game/cameraRig';
import { tickKnockback, updateSlideKick } from './game/slideKick';
import { KICK } from './shared/slideKick';
import {
  showLobby as showLobbyImpl,
  spawnLobbyHero,
  startMatch,
  startMatchAsync,
  type MatchLoadProgress,
} from './game/matchFlow';
import { weaponDef } from './game/weapons';
import { yieldToUI } from './game/loadingScreen';
import {
  enterBenchmark as enterBenchmarkImpl,
  faceBillboards as faceBillboardsImpl,
  renderBenchmarkFrame as renderBenchmarkFrameImpl,
  sweepViews as sweepViewsImpl,
  syncBenchmarkView as syncBenchmarkViewImpl,
} from './game/benchmarkMode';
import { endSlide, movePlayer } from './game/movement';
import { clamp } from './game/math';
import { drawMap, drawMinimap, setMapOpen as setMapOpenImpl } from './game/minimap';
import {
  collectPickup as collectPickupImpl,
  reload as reloadImpl,
  selectWeapon as selectWeaponImpl,
  shoot as shootImpl,
  updatePickupPrompt,
  usePotion as usePotionImpl,
  updateAimTimers,
} from './game/combat';
import {
  applyRemoteDamage as applyRemoteDamageImpl,
  playRemoteShot as playRemoteShotImpl,
  sendPlayerState,
  setRemotePeers as setRemotePeersImpl,
  tickPeers,
} from './game/peers';
import { stormDepth, updateStorm } from './game/storm';
import {
  finishMatch,
  syncHUD as syncHUDImpl,
  updateElimUI as updateElimUIImpl,
} from './game/hudSync';
import {
  toggleNearestDoor as toggleNearestDoorImpl,
  updateDoorPrompt as updateDoorPromptImpl,
  updateShoulderBash as updateShoulderBashImpl,
} from './game/doors';
import { GameInput } from './game/input';
import { STORM_HOLD, STORM_START_RADIUS } from './game/stormRules';
import {
  START_HEALTH,
  START_SHIELD,
  type Actor,
  type GameConfig,
  type HudCallback,
  type NetworkPeer,
  type LootChest,
  type Pickup,
} from './game/types';
export type { GameConfig, NetworkPeer, Playlist } from './game/types';

// Fortnite-exact mouse look constants (reverse-engineered):
// - Yaw: 0.5555° of camera rotation per mouse count at a 100% slider
//   (0.005555°/count per 1% — Fortnite's config stores ¼ of the slider
//   against a 2.222° base; the result is identical).
// - Targeting Sensitivity (ADS): a multiplier on base look speed — Fortnite
//   ADS never changes FOV, it only pulls the camera in (multiplier 0.55 ≈
//   the 45–60% band pros run; Fortnite's own default is 50%).
// - Sensitivity auto-scales with the FOV ratio (sens × currentFov / baseFov):
//   Fortnite scales aim speed by raw FOV ratio whenever the FOV changes,
//   e.g. the sprint FOV widen (NOT focal-length/tan scaling).
const FORTNITE_YAW_DEG_PER_COUNT = 0.5555;
// Slider 1.0 ≡ Fortnite 28.9% — the value that preserves the legacy
// 0.0028 rad/count feel exactly (0.289 × 0.5555° ≈ 0.1605°/count).
const FORTNITE_BASE_SENS = 0.289;

export class IslandGame {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1000);
  readonly renderer: THREE.WebGLRenderer;
  composer: EffectComposer | null = null;
  aoPass: N8AOPostPass | null = null;
  quality: QualityGovernor | null = null;
  benchmarkView: string | null = null;
  readonly billboards: THREE.Object3D[] = [];
  private skyEnv: THREE.Texture | null = null;
  csm: IslandCsmController | null = null;
  private worldAssets: WorldAssetLoader | null = null;
  /** Resolves once textures and image-based lighting are in place. */
  worldReady: Promise<void> = Promise.resolve();
  private readonly clock = new THREE.Clock();
  private readonly input = new GameInput(this);
  readonly characters: CharacterFactory;
  readonly actors: Actor[] = [];
  private readonly colliders: Collider[] = [];
  physics: PhysicsWorld | null = null;
  readonly pickups: Pickup[] = [];
  readonly chests: LootChest[] = [];
  readonly keys = new Set<string>();
  readonly aim = new THREE.Vector3(0, 0, 1);
  readonly cameraLookTarget = new THREE.Vector3();
  /** Velocity state for the critically-damped camera position follow. */
  readonly cameraPosVel = { x: 0, y: 0, z: 0 };
  /** Velocity state for the critically-damped camera look-target follow. */
  readonly cameraLookVel = { x: 0, y: 0, z: 0 };
  cameraInitialized = false;
  /** Fraction of the camera boom currently extended (see cameraRig). */
  cameraBoomScale = 1;
  player: Actor | null = null;
  active = false;
  lobby = true;
  private disposed = false;
  fireHeld = false;
  yaw = 0;
  cameraPitch = 0.18;
  /** Fortnite look sensitivity in degrees per mouse count (yaw 0.5555°/count × slider). */
  lookSensitivity = FORTNITE_BASE_SENS * FORTNITE_YAW_DEG_PER_COUNT;
  readonly cameraDistance = 3.4;
  aiming = false;
  /** Right mouse button held: ADS engages whenever the state allows it (see movement). */
  aimHeld = false;
  /** 0 = hip, 1 = fully aimed; eases over the weapon's ADS time. */
  adsAmount = 0;
  /** Seconds left on the current reload, 0 when not reloading. */
  reloadRemaining = 0;
  emoteWheelOpen = false;
  onEmoteWheelMove: ((dx: number, dy: number) => void) | null = null;
  crouched = false;
  /** Ctrl toggles crouch on/off per press (effective crouch also includes sliding). */
  crouchToggled = false;
  slideActive = false;
  slideTime = 0;
  slideX = 0;
  slideZ = 0;
  crouchHeldTime = -1;
  /** Bodies kicked during the current slide (one kick per body per slide). */
  readonly kickedThisSlide = new Set<string>();
  /** Shoulder bash: one door per sprint, re-armed once the sprint or slide stops. */
  doorBashArmed = true;
  /** Smooth-damp state for body facing (velocity continuity). */
  yawVelocity = 0;
  stationTurnActive = false;
  /** Smoothed horizontal velocity (m/s) for acceleration/deceleration. */
  moveVelocityX = 0;
  moveVelocityZ = 0;
  paused = false;
  loading = false;
  elapsed = 0;
  nextStorm = STORM_HOLD;
  stormRadius = STORM_START_RADIUS;
  stormDamageTimer = 0;
  island: IslandWorld | null = null;
  lobbyStage: THREE.Group | null = null;
  mapOpen = false;
  lastShot = 0;
  ammo = weaponDef(0).startAmmo;
  reserve = weaponDef(0).startReserve;
  shotgunAmmo = weaponDef(1).startAmmo;
  shotgunReserve = weaponDef(1).startReserve;
  potions = weaponDef(2).startAmmo;
  weapon = 0;
  elims = 0;
  lastNetwork = 0;
  peerActors = new Map<string, Actor>();
  onHUD: HudCallback = () => {};
  onEvent: (kind: 'hit' | 'elim' | 'damage' | 'reload' | 'storm', message: string) => void =
    () => {};
  onFinish: (won: boolean) => void = () => {};
  networkSend: ((message: Record<string, unknown>) => void) | null = null;
  shield = START_SHIELD;
  health = START_HEALTH;
  matchMode = 'SOLO · ZERO BUILD';
  onlineMode = false;
  networkId = 'local';

  constructor(canvas: HTMLCanvasElement) {
    this.characters = new CharacterFactory(this.scene);
    this.characters.installItemPortraits();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene.environmentIntensity = 0.0;

    try {
      const post = createPostPipeline(this.renderer, this.scene, this.camera);
      this.composer = post.composer;
      this.aoPass = post.ao;
    } catch (err) {
      console.warn('[Lootopia] Post-processing unavailable, falling back to direct render.', err);
      this.renderer.toneMapping = THREE.AgXToneMapping;
    }
    this.island = new IslandWorld(this.scene, this.colliders, this.pickups, this.chests);
    this.island.buildIsland();
    this.quality = new QualityGovernor(
      this.renderer,
      this.composer,
      this.island.vegetation,
      this.input.onResize,
    );
    try {
      this.csm = createIslandCsm(this.camera, this.island.group);
    } catch (err) {
      console.warn('[Lootopia] CSM unavailable, keeping standard shadow map.', err);
      this.csm = null;
    }
    // Surfaces stream in behind the lobby; the first match start waits for them.
    this.worldReady = loadWorldTextures(this.renderer)
      .catch((err) => console.error('[Lootopia] World textures failed to load.', err))
      .then(() => {
        if (this.disposed) return;
        // Image-based light captured from the real sky (clouds included)
        this.skyEnv = buildSkyEnvironment(this.renderer);
        this.scene.environment = this.skyEnv;
      });
    this.worldAssets = createWorldAssetLoader(this.renderer);
    void this.worldAssets.loadManifestIfPresent(
      './assets/world/manifest.json',
      this.island.group,
      (obj) => this.csm?.setupSubtree(obj),
    );
    this.physics = PhysicsWorld.create(this.colliders);
    this.island.setPhysics(this.physics);
    this.island.group.visible = false;
    this.lobbyStage = buildLobbyStage();
    this.scene.add(this.lobbyStage);
    this.scene.background = new THREE.Color(0x0a0f22);
    this.scene.fog = new THREE.FogExp2(0x0a0f22, 0.028);
    spawnLobbyHero(this);
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 1.9, -4.6);
    this.camera.lookAt(0, 1.15, 0);
    this.characters.loadHero(this.actors, (message) => this.onEvent('damage', message));
    this.input.bind();
    addEventListener('resize', this.input.onResize);
    this.animate();
  }
  setCallbacks(
    onHUD: typeof this.onHUD,
    onEvent: typeof this.onEvent,
    onFinish: typeof this.onFinish,
  ) {
    this.onHUD = onHUD;
    this.onEvent = onEvent;
    this.onFinish = onFinish;
  }
  setNetworkSender(send: ((message: Record<string, unknown>) => void) | null) {
    this.networkSend = send;
  }
  setPaused(value: boolean) {
    this.paused = value;
  }
  setLookSensitivity(value: number) {
    this.lookSensitivity = clamp(value, 0.5, 2) * FORTNITE_BASE_SENS * FORTNITE_YAW_DEG_PER_COUNT;
  }
  setEmoting(on: boolean) {
    const actor = this.lobby ? this.actors.find((a) => a.id === 'lobby') : this.player;
    if (!actor) return;
    actor.emoting = on;
    if (on) {
      actor.actions.Dance?.reset();
      actor.emoteTimer = audio.getDanceDuration();
      audio.playDanceEmote();
    } else {
      actor.emoteTimer = 0;
      audio.stopDanceEmote();
    }
  }
  captureMouse() {
    if (this.active) this.renderer.domElement.requestPointerLock?.();
  }
  setNetworkSelfId(id: string) {
    this.networkId = id;
    if (this.player) this.player.id = id;
  }
  recordNetworkElimination() {
    this.elims++;
    this.updateElimUI();
    this.syncHUD();
  }
  endOnlineMatch(won: boolean) {
    this.finish(won);
  }
  playRemoteShot(x: number, z: number, yaw: number, pitch = 0, id = '') {
    playRemoteShotImpl(this, x, z, yaw, pitch, id);
  }

  applyRemoteDamage(
    damage: number,
    health: number,
    shield: number,
    eliminated: boolean,
    storm = false,
  ) {
    applyRemoteDamageImpl(this, damage, health, shield, eliminated, storm);
  }

  setRemotePeers(peers: NetworkPeer[]) {
    setRemotePeersImpl(this, peers);
  }

  start(config: GameConfig) {
    startMatch(this, config);
  }

  /**
   * Starts a match cooperatively across multiple frames, compiling shaders and rendering
   * a warmup frame before revealing the island so the UI never freezes.
   */
  async startAsync(config: GameConfig, onProgress: MatchLoadProgress) {
    if (this.loading) return;
    this.loading = true;
    try {
      await startMatchAsync(this, config, onProgress, async () => {
        await this.worldReady;
        this.actors.forEach((a) => this.csm?.setupSubtree(a.root));
        this.csm?.onResize();
        this.csm?.update();
        this.scene.environmentIntensity = ISLAND_ENV_INTENSITY;
        this.island?.update(0, 0, this.player ? this.player.root.position : null, this.camera);
        faceBillboardsImpl(this);
        drawMinimap(this); // surveys the island on first use, so do it before the drop
        try {
          if (typeof this.renderer.compileAsync === 'function') {
            await this.renderer.compileAsync(this.scene, this.camera);
          } else {
            this.renderer.compile(this.scene, this.camera);
          }
        } catch {
          this.renderer.compile(this.scene, this.camera);
        }
        await sweepViewsImpl(this, onProgress);
        onProgress(86, 'Warming up lighting & shadows…');
        await yieldToUI();
        if (this.composer) {
          this.composer.render(0);
        } else {
          this.renderer.render(this.scene, this.camera);
        }
      });
    } finally {
      this.loading = false;
      this.quality?.reset();
    }
  }

  enterBenchmark(time: number, view: string | null = null) {
    enterBenchmarkImpl(this, time, view);
  }
  syncBenchmarkView() {
    syncBenchmarkViewImpl(this);
  }
  renderBenchmarkFrame(time: number) {
    renderBenchmarkFrameImpl(this, time);
  }

  getMode() {
    return this.matchMode;
  }
  stop() {
    this.active = false;
    this.fireHeld = false;
    document.exitPointerLock?.();
    this.showLobby();
  }
  dispose() {
    this.disposed = true;
    removeEventListener('resize', this.input.onResize);
    removeEventListener('wheel', this.input.onWheel);
    this.csm?.dispose();
    this.csm = null;
    this.worldAssets?.dispose();
    this.worldAssets = null;
    this.composer?.dispose();
    this.composer = null;
    this.skyEnv?.dispose();
    this.skyEnv = null;
    this.renderer.dispose();
  }
  removeActor(actor: Actor) {
    this.physics?.removeBody(actor);
    this.scene.remove(actor.root);
    actor.mixer?.stopAllAction();
    actor.root.traverse((child) => {
      if (child instanceof THREE.Mesh && !child.userData.sharedAsset) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((material) => material.dispose());
        else child.material.dispose();
      }
    });
  }
  private showLobby() {
    showLobbyImpl(this);
  }

  /** F3 debug readout of the quality governor; null while hidden. */
  qualityReadout: HTMLElement | null = null;
  qualityReadoutClock = 0;
  private updateQualityReadout(dt: number) {
    if (!this.qualityReadout) return;
    this.qualityReadoutClock += dt;
    if (this.qualityReadoutClock < 0.5) return;
    this.qualityReadoutClock = 0;
    const q = this.quality?.info;
    if (!q) return;
    this.qualityReadout.textContent =
      `quality step ${q.step}/${q.of}\n` +
      `pixel ratio ${q.pixelRatio.toFixed(2)} (device ${devicePixelRatio})\n` +
      `msaa ${q.msaa}x  lod ${q.lod}\n` +
      `median frame ${q.medianMs.toFixed(1)} ms`;
  }
  selectWeapon(slot: number) {
    selectWeaponImpl(this, slot);
  }

  reload() {
    reloadImpl(this);
  }

  shoot() {
    shootImpl(this);
  }

  usePotion() {
    usePotionImpl(this);
  }

  collectPickup() {
    collectPickupImpl(this);
  }

  /** Remote knockback: the server says a slide kick hit this player. */
  applyRemoteKnockback(dx: number, dz: number) {
    if (!this.player) return;
    endSlide(this);
    this.moveVelocityX = dx * KICK.knockSpeed;
    this.moveVelocityZ = dz * KICK.knockSpeed;
  }

  toggleNearestDoor(): boolean {
    return toggleNearestDoorImpl(this);
  }

  updateDoorPrompt() {
    updateDoorPromptImpl(this);
  }

  syncHUD() {
    syncHUDImpl(this);
  }
  updateElimUI() {
    updateElimUIImpl(this);
  }
  finish(won: boolean) {
    finishMatch(this, won);
  }
  setMapOpen(open: boolean) {
    setMapOpenImpl(this, open);
  }

  private animate = () => {
    if (this.disposed) return;
    requestAnimationFrame(this.animate);
    if (this.loading) {
      this.clock.getDelta();
      return;
    }
    const delta = this.clock.getDelta();
    const dt = Math.min(delta, 0.05);
    if (this.active && !document.hidden) this.quality?.sample(delta * 1000);
    this.updateQualityReadout(delta);
    this.pickups.forEach((pickup) => {
      if (pickup.available) {
        pickup.mesh.position.y =
          (pickup.mesh.userData.baseY ?? 1) + Math.sin((this.elapsed + pickup.phase) * 2.2) * 0.12;
        pickup.mesh.rotation.y += dt * 0.7;
      }
    });
    updateLootChests(this.chests, dt);
    if (this.mapOpen) drawMap(this);
    if (this.active) drawMinimap(this);
    updatePickupPrompt(this);
    this.updateDoorPrompt();
    if (this.lobby) {
      this.elapsed += dt;
      const hero = this.actors.find((a) => !a.bot);
      if (hero) {
        hero.root.rotation.y = Math.PI + Math.sin(this.elapsed * 0.3) * 0.18;
        this.characters.tickActor(hero, dt);
      }
    }
    if (this.active && !this.paused) {
      this.elapsed += dt;
      movePlayer(this, dt);
      updateSlideKick(this);
      updateShoulderBashImpl(this);
      updateBots(this, dt);
      this.actors.forEach((a) => {
        if (!a.remote) tickKnockback(a, dt);
      });
      separateActors(this);
      updateStorm(this, dt);
      updateAimTimers(this, dt);
      if (this.fireHeld) this.shoot();
      this.actors.forEach((a) => {
        if (!a.remote) this.characters.tickActor(a, dt);
        this.csm?.setupSubtree(a.root);
      });
      tickPeers(this, dt);
      if (this.player) {
        updateFollowCamera(this, dt);
        this.csm?.update();
        sendPlayerState(this);
        if (Math.floor(this.elapsed * 2) !== Math.floor((this.elapsed - dt) * 2)) this.syncHUD();
      }
    }
    this.island?.update(
      dt,
      this.elapsed,
      this.player ? this.player.root.position : null,
      this.camera,
    );
    // Drive the procedural ambient field from the live world state.
    const at = this.player ? this.player.root.position : null;
    const depth = at ? stormDepth(at, this.stormRadius) : 1e9;
    audio.updateAmbient(at, depth, dt, this.elapsed, this.active && !this.lobby);
    this.scene.environmentIntensity = this.lobby ? 0.0 : ISLAND_ENV_INTENSITY;
    faceBillboardsImpl(this);
    if (this.composer) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  };
}
