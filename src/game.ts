import * as THREE from 'three';
import { audio } from './audio';
import { CharacterFactory } from './game/characters';
import { IslandWorld } from './game/world';
import { PhysicsWorld, type Collider } from './game/physics';
import { buildLobbyStage } from './game/lobby-stage';
import { clamp, smoothDampAngle, wrapAngle } from './game/math';
import type { Actor, GameConfig, NetworkPeer, Pickup } from './game/types';
export type { GameConfig, NetworkPeer, Playlist } from './game/types';

const distance = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

export class IslandGame {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 500);
  readonly renderer: THREE.WebGLRenderer;
  private readonly clock = new THREE.Clock();
  private readonly characters: CharacterFactory;
  private readonly actors: Actor[] = [];
  private readonly colliders: Collider[] = [];
  private physics: PhysicsWorld | null = null;
  private readonly pickups: Pickup[] = [];
  private readonly keys = new Set<string>();
  private readonly aim = new THREE.Vector3(0, 0, 1);
  private readonly cameraLookTarget = new THREE.Vector3();
  private cameraInitialized = false;
  private player: Actor | null = null;
  private active = false;
  private lobby = true;
  private disposed = false;
  private fireHeld = false;
  private yaw = 0;
  private cameraPitch = 0.18;
  private lookSensitivity = 0.0028;
  private readonly cameraDistance = 3.4;
  private aiming = false;
  emoteWheelOpen = false;
  onEmoteWheelMove: ((dx: number, dy: number) => void) | null = null;
  private crouched = false;
  /** Ctrl toggles crouch on/off per press (effective crouch also includes sliding). */
  private crouchToggled = false;
  private slideTime = 0;
  private slideX = 0;
  private slideZ = 0;
  /** Smooth-damp state for body facing (velocity continuity). */
  private yawVelocity = 0;
  private stationTurnActive = false;
  /** Smoothed horizontal velocity (m/s) for acceleration/deceleration. */
  private moveVelocityX = 0;
  private moveVelocityZ = 0;
  private paused = false;
  private elapsed = 0;
  private nextStorm = 65;
  private stormRadius = 56;
  private stormDamageTimer = 0;
  private island: IslandWorld | null = null;
  private lobbyStage: THREE.Group | null = null;
  private mapOpen = false;
  private lastShot = 0;
  private ammo = 30;
  private reserve = 90;
  private shotgunAmmo = 8;
  private shotgunReserve = 24;
  private potions = 1;
  private weapon = 0;
  private elims = 0;
  private lastNetwork = 0;
  private peerActors = new Map<string, Actor>();
  private onHUD: (value: {
    health: number;
    shield: number;
    ammo: number;
    reserve: number;
    weapon: number;
    remaining: number;
    elims: number;
    time: number;
    storm: number;
  }) => void = () => {};
  private onEvent: (kind: 'hit' | 'elim' | 'damage' | 'reload' | 'storm', message: string) => void =
    () => {};
  private onFinish: (won: boolean) => void = () => {};
  private networkSend: ((message: Record<string, unknown>) => void) | null = null;
  private shield = 50;
  private health = 100;
  private matchMode = 'SOLO · ZERO BUILD';
  private onlineMode = false;
  private networkId = 'local';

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
    this.renderer.toneMapping = THREE.NeutralToneMapping; // preserves saturation (ACES washes colors out)
    this.renderer.toneMappingExposure = 1.1;
    this.island = new IslandWorld(this.scene, this.colliders, this.pickups);
    this.island.buildIsland();
    this.physics = PhysicsWorld.create(this.colliders);
    this.island.group.visible = false;
    this.lobbyStage = buildLobbyStage();
    this.scene.add(this.lobbyStage);
    this.scene.background = new THREE.Color(0x0a0f22);
    this.scene.fog = new THREE.FogExp2(0x0a0f22, 0.028);
    const lobbyHero = this.characters.createActor('RANGER', false, false);
    lobbyHero.id = 'lobby';
    lobbyHero.isLobbyHero = true;
    lobbyHero.root.position.set(0, 0.2, -0.3);
    lobbyHero.root.rotation.y = Math.PI; // face the lobby camera, on the center pad
    this.actors.push(lobbyHero);
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 1.9, -4.6);
    this.camera.lookAt(0, 1.15, 0);
    this.characters.loadHero(this.actors, (message) => this.onEvent('damage', message));
    this.bindEvents();
    addEventListener('resize', this.onResize);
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
    this.lookSensitivity = clamp(value, 0.5, 2) * 0.0028;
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
    const c = Math.cos(pitch),
      dir = new THREE.Vector3(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c);
    const peer = this.peerActors.get(id);
    const muzzlePos = new THREE.Vector3();
    if (peer && this.characters.getMuzzleWorld(peer, muzzlePos)) {
      this.characters.kickWeapon(peer);
      this.makeMuzzle(muzzlePos, dir, true, false, 0.35);
    } else {
      this.makeMuzzle(
        new THREE.Vector3(x + dir.x * 0.7, 1.3 + dir.y * 0.7, z + dir.z * 0.7),
        dir,
        true,
        false,
        0.35,
      );
    }
  }
  applyRemoteDamage(damage: number, health: number, shield: number, eliminated: boolean) {
    this.health = health;
    this.shield = shield;
    if (eliminated) this.finish(false);
    this.onEvent('damage', `HIT BY A PLAYER · ${damage}`);
    this.syncHUD();
  }
  setRemotePeers(peers: NetworkPeer[]) {
    const found = new Set<string>();
    for (const peer of peers) {
      if (this.player?.id === peer.id) continue;
      found.add(peer.id);
      let actor = this.peerActors.get(peer.id);
      if (!actor) {
        actor = this.characters.createActor(peer.name, false, true);
        actor.id = peer.id;
        this.peerActors.set(peer.id, actor);
        this.actors.push(actor);
      }
      actor.targetX = peer.x;
      actor.targetZ = peer.z;
      actor.targetYaw = peer.face ?? peer.yaw;
      actor.health = peer.health;
      actor.alive = peer.alive;
      actor.root.visible = peer.alive;
      actor.crouched = peer.crouched ?? false;
      actor.moveSector = peer.dir ?? 0;
      actor.sliding = peer.sliding ?? false;
      actor.aiming = peer.aiming ?? false;
      actor.airborne = peer.airborne ?? false;
      actor.netSpeed = peer.speed ?? null;
      if (peer.speed !== undefined) actor.moveSpeed = peer.speed;
      if (peer.weapon !== undefined) this.characters.setWeaponVisual(actor, peer.weapon);
      actor.aimWorldYaw = peer.yaw;
      actor.aimPitch = peer.pitch ?? 0;
      actor.firing = peer.aiming ?? false;
    }
    for (const [id, actor] of this.peerActors) {
      if (!found.has(id)) {
        actor.root.visible = false;
        actor.alive = false;
      }
    }
  }
  start(config: GameConfig) {
    this.pickups.forEach((p) => {
      p.available = true;
      p.mesh.visible = true;
    });
    if (this.lobbyStage) this.lobbyStage.visible = false;
    if (this.island) this.island.group.visible = true;
    this.scene.background = new THREE.Color(0x9fd4ef);
    this.scene.fog = new THREE.FogExp2(0xaadcf2, 0.0038);
    this.lobby = false;
    this.active = true;
    this.onlineMode = config.online;
    this.elapsed = 0;
    this.crouchToggled = false;
    this.crouched = false;
    this.slideTime = 0;
    this.moveVelocityX = 0;
    this.moveVelocityZ = 0;
    this.nextStorm = 65;
    this.stormRadius = 56;
    this.stormDamageTimer = 0;
    this.setMapOpen(false);
    this.health = 100;
    this.shield = 50;
    this.ammo = 30;
    this.reserve = 90;
    this.shotgunAmmo = 8;
    this.shotgunReserve = 24;
    this.potions = 1;
    this.elims = 0;
    this.weapon = 0;
    this.actors.forEach((actor) => this.removeActor(actor));
    this.actors.length = 0;
    this.peerActors.clear();
    this.player = this.characters.createActor('RANGER', false, false);
    this.player.id = this.networkId;
    this.player.health = 100;
    this.player.alive = true;
    this.player.root.position.set(0, 0, 0);
    this.yaw = 0;
    this.cameraPitch = -0.08;
    this.paused = false;
    this.player.root.rotation.y = this.yaw; // UAL model faces +Z: no PI offset
    this.yawVelocity = 0;
    this.stationTurnActive = false;
    this.actors.push(this.player);
    const count = config.online
      ? 0
      : config.playlist === 'solo'
        ? 10
        : config.playlist === 'duos'
          ? 12
          : 15;
    for (let i = 0; i < count; i++) {
      const bot = this.characters.createActor(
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
      if (distance(bot.root.position, this.player.root.position) < 17) bot.root.position.x += 20;
      this.actors.push(bot);
    }
    this.matchMode = `${config.playlist.toUpperCase()} · ZERO BUILD`;
    this.selectWeapon(0);
    this.scene.fog = new THREE.FogExp2(0xaadcf2, 0.0038);
    this.updateFollowCamera(1);
    this.syncHUD();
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
    removeEventListener('resize', this.onResize);
    this.renderer.dispose();
  }
  private removeActor(actor: Actor) {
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
    this.pickups.forEach((p) => {
      p.available = true;
      p.mesh.visible = true;
    });
    this.actors.forEach((actor) => this.removeActor(actor));
    this.actors.length = 0;
    this.peerActors.clear();
    this.player = null;
    this.lobby = true;
    this.paused = false;
    this.setMapOpen(false);
    this.onlineMode = false;
    this.elapsed = 0;
    this.crouchToggled = false;
    this.crouched = false;
    this.slideTime = 0;
    this.moveVelocityX = 0;
    this.moveVelocityZ = 0;
    this.yawVelocity = 0;
    this.stationTurnActive = false;
    this.health = 100;
    this.shield = 50;
    this.scene.background = new THREE.Color(0x0a0f22);
    this.scene.fog = new THREE.FogExp2(0x0a0f22, 0.028);
    if (this.lobbyStage) this.lobbyStage.visible = true;
    if (this.island) this.island.group.visible = false;
    const hero = this.characters.createActor('RANGER', false, false);
    hero.id = 'lobby';
    hero.isLobbyHero = true;
    hero.root.position.set(0, 0.2, -0.3);
    hero.root.rotation.y = Math.PI;
    this.actors.push(hero);
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 1.9, -4.6);
    this.camera.lookAt(0, 1.15, 0);
    const ring = this.scene.getObjectByName('stormRing') as THREE.Mesh | null;
    if (ring) {
      (ring.geometry as THREE.TorusGeometry).dispose();
      ring.geometry = new THREE.TorusGeometry(58, 0.22, 8, 160);
    }
  }
  private bindEvents() {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
    addEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  private onKeyDown = (e: KeyboardEvent) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code))
      e.preventDefault();
    if (this.paused) return;
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyR' && this.active) this.reload();
    if (e.code === 'Digit1') this.selectWeapon(0);
    if (e.code === 'Digit2') this.selectWeapon(1);
    if (e.code === 'Digit3') this.selectWeapon(2);
    if (e.code === 'Space' && this.active && this.player && this.player.grounded) {
      this.player.velY = 8.8;
      this.player.grounded = false;
    }
    if (e.code === 'KeyE' && this.active) this.collectPickup();
    if (e.code === 'KeyM' && this.active) this.setMapOpen(!this.mapOpen);
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
      const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      if (
        sprinting &&
        this.active &&
        this.player &&
        this.slideTime <= 0 &&
        this.player.grounded
      ) {
        const forwardX = Math.sin(this.yaw),
          forwardZ = Math.cos(this.yaw);
        this.slideX = forwardX;
        this.slideZ = forwardZ;
        this.slideTime = 0.72;
        audio.playSlide();
      } else if (this.active) {
        // Pressing Ctrl toggles crouch; it does not need to be held.
        this.crouchToggled = !this.crouchToggled;
      }
    }
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement === this.renderer.domElement && this.active) {
      if (this.emoteWheelOpen) {
        this.onEmoteWheelMove?.(e.movementX, e.movementY);
        return;
      }
      // Mouse movement describes camera motion, opposite the direction the world moves.
      const sensitivity = this.lookSensitivity * (this.aiming ? 0.62 : 1);
      this.yaw -= e.movementX * sensitivity;
      this.yaw = THREE.MathUtils.euclideanModulo(this.yaw + Math.PI, Math.PI * 2) - Math.PI;
      this.cameraPitch = clamp(this.cameraPitch - e.movementY * sensitivity, -0.55, 0.55);
    }
  };
  private onMouseDown = (e: MouseEvent) => {
    if (!this.active || this.paused || this.emoteWheelOpen) return;
    if (e.button === 0) {
      this.fireHeld = true;
      if (document.pointerLockElement !== this.renderer.domElement)
        this.renderer.domElement.requestPointerLock?.();
      this.shoot();
    }
    if (e.button === 2) {
      if (this.weapon === 2) this.usePotion();
      else this.aiming = true;
    }
  };
  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.fireHeld = false;
    if (e.button === 2) this.aiming = false;
  };
  private onResize = () => {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
  };
  private selectWeapon(slot: number) {
    this.weapon = slot;
    if (this.player) this.characters.setWeaponVisual(this.player, slot);
    document
      .querySelectorAll('.weapon-slot')
      .forEach((el, i) => el.classList.toggle('active', i === slot));
    const ammo = document.getElementById('ammo-count'),
      reserve = document.getElementById('reserve-count');
    if (ammo)
      ammo.textContent = String(
        slot === 0 ? this.ammo : slot === 1 ? this.shotgunAmmo : this.potions,
      );
    if (reserve)
      reserve.textContent =
        slot === 0 ? String(this.reserve) : slot === 1 ? String(this.shotgunReserve) : '—';
    // Fortnite-style selected-item readout + per-slot counts. Every
    // ammo/potion mutation funnels back through selectWeapon(), so
    // refreshing the counts here keeps the whole hotbar in sync.
    const names = ['STRIKER AR', 'TACTICAL', 'SHIELD POTION'];
    const readoutName = document.getElementById('readout-name');
    if (readoutName) readoutName.textContent = names[slot] ?? '';
    document
      .getElementById('hotbar-readout')
      ?.classList.toggle('no-reserve', slot === 2);
    const counts = [this.ammo, this.shotgunAmmo, this.potions];
    document.querySelectorAll<HTMLElement>('[data-count-for]').forEach((el) => {
      const i = Number(el.dataset.countFor);
      if (counts[i] !== undefined) el.textContent = String(counts[i]);
    });
  }
  private reload() {
    if (this.weapon === 0 && this.ammo < 30 && this.reserve > 0) {
      const amount = Math.min(30 - this.ammo, this.reserve);
      this.ammo += amount;
      this.reserve -= amount;
    } else if (this.weapon === 1 && this.shotgunAmmo < 8 && this.shotgunReserve > 0) {
      const amount = Math.min(8 - this.shotgunAmmo, this.shotgunReserve);
      this.shotgunAmmo += amount;
      this.shotgunReserve -= amount;
    } else return;
    if (this.player) this.characters.dipWeapon(this.player);
    this.onEvent('reload', 'RELOADED');
    this.selectWeapon(this.weapon);
  }
  private shoot() {
    if (!this.active || !this.player || this.weapon === 2) return;
    const now = performance.now();
    if (now - this.lastShot < (this.weapon === 0 ? 140 : 650)) return;
    this.lastShot = now;
    if (this.weapon === 0) {
      if (this.ammo <= 0) {
        this.onEvent('reload', 'OUT OF AMMO · PRESS R');
        return;
      }
      this.ammo--;
    } else {
      if (this.shotgunAmmo <= 0) {
        this.onEvent('reload', 'OUT OF AMMO · PRESS R');
        return;
      }
      this.shotgunAmmo--;
    }
    this.selectWeapon(this.weapon);
    const origin = this.player.root.position,
      eye = new THREE.Vector3(origin.x, origin.y + 1.08, origin.z),
      viewDirection = this.camera.getWorldDirection(new THREE.Vector3()),
      sightPoint = this.camera.position.clone().addScaledVector(viewDirection, 120);
    this.aim.copy(sightPoint.sub(eye).normalize());
    const shotYaw = Math.atan2(this.aim.x, this.aim.z),
      shotPitch = Math.asin(clamp(this.aim.y, -1, 1)),
      maxRange = this.weapon === 0 ? 67 : 27;
    let target: Actor | null = null;
    let best = maxRange;
    for (const actor of this.actors) {
      if (!actor.alive || actor === this.player || actor.remote) continue;
      const toTarget = new THREE.Vector3(
          actor.root.position.x,
          actor.root.position.y + 1.02,
          actor.root.position.z,
        ).sub(eye),
        along = toTarget.dot(this.aim);
      if (along < 1 || along > maxRange) continue;
      const perpendicular = toTarget.addScaledVector(this.aim, -along).length();
      const hitRadius = this.aiming
        ? this.weapon === 0
          ? 1.05
          : 2.1
        : this.weapon === 0
          ? 1.4
          : 2.5;
      if (perpendicular < hitRadius && along < best) {
        best = along;
        target = actor;
      }
    }
    // Cover blocks shots: world geometry hit before the candidate
    // actor turns the shot into an impact on the obstacle.
    let wallDist: number | null = null;
    if (target) {
      wallDist = this.physics!.raycast(eye, this.aim, best);
      if (wallDist !== null) target = null;
    }
    const muzzlePos = new THREE.Vector3();
    const flashPos = this.characters.getMuzzleWorld(this.player, muzzlePos)
      ? muzzlePos
      : new THREE.Vector3(
          origin.x + this.aim.x * 1.2,
          origin.y + 1.25 + this.aim.y * 1.2,
          origin.z + this.aim.z * 1.2,
        );
    this.characters.kickWeapon(this.player);
    const beamLen = target
      ? Math.min(best, 12)
      : wallDist !== null
        ? Math.min(Math.max(wallDist - 0.4, 1.5), 12)
        : 12;
    this.makeMuzzle(flashPos, this.aim, true, this.weapon === 1, 1, beamLen);
    if (target) {
      audio.play('impact', 0.42);
      const damage = this.weapon === 0 ? 26 : 70;
      target.health -= damage;
      this.onEvent('hit', '');
      if (target.health <= 0) {
        target.alive = false;
        target.root.visible = false;
        this.elims++;
        this.onEvent('elim', `${target.name} ELIMINATED`);
        this.updateElimUI();
        if (this.actors.filter((a) => a.bot && a.alive).length === 0 && !this.networkSend)
          this.finish(true);
      }
    }
    this.networkSend?.({ type: 'shoot', yaw: shotYaw, pitch: shotPitch, weapon: this.weapon });
    this.syncHUD();
  }
  private makeMuzzle(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    audible = true,
    shotgun = false,
    volume = 1,
    length = 12,
  ) {
    if (audible) audio.playGunshot(shotgun, volume);
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffeab0 }),
    );
    flash.position.copy(pos);
    this.scene.add(flash);
    setTimeout(() => {
      this.scene.remove(flash);
      flash.geometry.dispose();
      (flash.material as THREE.Material).dispose();
    }, 70);
    const end = pos.clone().addScaledVector(dir, length);
    const geom = new THREE.BufferGeometry().setFromPoints([pos, end]);
    const beam = new THREE.Line(
      geom,
      new THREE.LineBasicMaterial({ color: 0xffd868, transparent: true, opacity: 0.5 }),
    );
    this.scene.add(beam);
    setTimeout(() => {
      this.scene.remove(beam);
      geom.dispose();
      (beam.material as THREE.Material).dispose();
    }, 70);
  }
  private usePotion() {
    if (this.weapon !== 2) return;
    if (this.potions <= 0) {
      this.onEvent('damage', 'NO SHIELD POTIONS LEFT');
      return;
    }
    if (this.shield >= 100) {
      this.onEvent('damage', 'SHIELD IS FULL');
      return;
    }
    this.shield = Math.min(100, this.shield + 50);
    this.potions--;
    this.onEvent('reload', 'SHIELD +50');
    this.selectWeapon(0);
    this.syncHUD();
  }
  private collectPickup() {
    if (!this.player) return;
    const p = this.player.root.position;
    let chosen: Pickup | null = null,
      best = 3.1;
    for (const pickup of this.pickups) {
      if (!pickup.available) continue;
      const d = distance(p, pickup.mesh.position);
      if (d < best) {
        best = d;
        chosen = pickup;
      }
    }
    if (!chosen) return;
    if (chosen.kind === 'ammo') {
      if (this.shotgunReserve >= 48) {
        this.onEvent('damage', 'SHOTGUN AMMO IS FULL');
        return;
      }
      this.shotgunReserve = Math.min(48, this.shotgunReserve + 12);
      this.onEvent('reload', 'TACTICAL AMMO +12');
    } else {
      if (this.potions >= 2) {
        this.onEvent('damage', 'SHIELD POUCH IS FULL');
        return;
      }
      this.potions++;
      this.onEvent('reload', 'SHIELD POTION +1');
    }
    chosen.available = false;
    chosen.mesh.visible = false;
    this.selectWeapon(this.weapon);
    this.syncHUD();
  }
  private updatePickupPrompt() {
    const hint = document.getElementById('pickup-hint');
    if (!hint) return;
    let nearest: Pickup | null = null,
      range = 3.1;
    if (this.active && this.player) {
      for (const pickup of this.pickups) {
        if (!pickup.available) continue;
        const d = distance(this.player.root.position, pickup.mesh.position);
        if (d < range) {
          range = d;
          nearest = pickup;
        }
      }
    }
    hint.classList.toggle('hidden', !nearest);
    if (nearest)
      hint.textContent = `E · PICK UP ${nearest.kind === 'ammo' ? 'TACTICAL AMMO' : 'SHIELD POTION'}`;
  }
  private movePlayer(dt: number) {
    if (!this.player) return;
    const p = this.player.root.position;
    let x = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0),
      z = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const sliding = this.slideTime > 0;
    // Effective crouch: the Ctrl toggle, plus the crouch forced by sliding
    // (which releases back to the toggle state when the slide ends).
    const crouched = this.crouchToggled || sliding;
    // Movement tiers: sprint (fastest) > jog (normal move) > ADS-walk —
    // aiming slows you to a walk. ADS takes priority over sprint:
    // pressing ADS while sprinting stops the sprint and drops to the
    // ADS-walk tier. Sliding still cancels ADS.
    const sprinting = shiftHeld && (x !== 0 || z !== 0) && !crouched && !this.aiming;
    if (sliding) this.aiming = false;
    const speed = sliding ? 14.5 : crouched ? 3.8 : sprinting ? 12.5 : this.aiming ? 4.2 : 8.0;
    this.crouched = crouched;
    this.player.sprinting = sprinting;
    this.player.crouched = crouched;
    this.player.sliding = sliding;
    this.player.aiming = this.aiming;
    if (x !== 0 || z !== 0 || sliding || this.aiming || this.fireHeld || !this.player.grounded) {
      if (this.player.emoting) {
        this.player.emoting = false;
        this.player.emoteTimer = 0;
        audio.stopDanceEmote();
      }
    }
    if (this.slideTime > 0) this.slideTime = Math.max(0, this.slideTime - dt);
    let moveDirX = 0,
      moveDirZ = 0;
    if (x || z || sliding) {
      const len = Math.hypot(x, z) || 1;
      x /= len;
      z /= len;
      const forwardX = Math.sin(this.yaw),
        forwardZ = Math.cos(this.yaw),
        // True screen-right in this convention (forward is +Z at yaw 0,
        // so screen-right is -X there): D strafes right, A strafes left.
        rightX = -Math.cos(this.yaw),
        rightZ = Math.sin(this.yaw);
      moveDirX = sliding ? this.slideX : rightX * x + forwardX * z;
      moveDirZ = sliding ? this.slideZ : rightZ * x + forwardZ * z;
    }
    // Accelerate and decelerate toward the desired velocity instead of
    // snapping to it. Reversing strafe (A -> D) therefore bleeds off
    // leftward speed, crosses through zero, and builds rightward speed
    // rather than lurching sideways at full pace. The gait cadence
    // follows the actual smoothed speed below.
    const desiredVelX = moveDirX * speed,
      desiredVelZ = moveDirZ * speed;
    const accelBlend = 1 - Math.exp(-(sliding ? 14 : 9) * dt);
    this.moveVelocityX += (desiredVelX - this.moveVelocityX) * accelBlend;
    this.moveVelocityZ += (desiredVelZ - this.moveVelocityZ) * accelBlend;
    if (
      !x &&
      !z &&
      !sliding &&
      Math.hypot(this.moveVelocityX, this.moveVelocityZ) < 0.35
    ) {
      this.moveVelocityX = 0;
      this.moveVelocityZ = 0;
    }
    // Capsule physics: substepped integration with wall sliding,
    // step-up/ground support, gravity, and the island radius bound.
    // The gait below follows the ACTUAL velocity achieved, so
    // pushing into a wall no longer plays a walk cycle in place.
    const res = this.physics!.moveBody(
      p,
      this.player,
      { x: this.moveVelocityX, z: this.moveVelocityZ },
      dt,
      { height: sliding ? 1.05 : crouched ? 1.3 : 1.8, worldRadius: 78 },
    );
    this.moveVelocityX = res.velX;
    this.moveVelocityZ = res.velZ;
    const actualSpeed = Math.hypot(res.actualVelX, res.actualVelZ);
    this.player.moveSpeed = actualSpeed;
    this.player.walk = actualSpeed > 0.35;
    this.player.airborne = !this.player.grounded;
    if (actualSpeed > 0.35) {
      // Directional-walk sector relative to the camera facing (0 =
      // forward, clockwise in 45 deg steps), from the smoothed
      // velocity so it tracks the body smoothly through reversals.
      const fwdX = Math.sin(this.yaw),
        fwdZ = Math.cos(this.yaw),
        rgtX = -Math.cos(this.yaw),
        rgtZ = Math.sin(this.yaw);
      const rel = Math.atan2(
        res.actualVelX * rgtX + res.actualVelZ * rgtZ,
        res.actualVelX * fwdX + res.actualVelZ * fwdZ,
      );
      this.player.moveSector = ((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8;
    }

    // The gun tracks the exact crosshair direction (camera yaw/pitch)
    // whenever aiming or firing; the character's aim layer accommodates.
    this.player.aimWorldYaw = this.yaw;
    this.player.aimPitch = this.cameraPitch;
    this.player.firing = this.fireHeld && this.weapon !== 2;
    // Face the aim direction while aiming, the slide direction while
    // sliding, and the camera direction while moving in any direction
    // (forward, strafe, and backward all translate without turning
    // the body; backward movement simply moonwalks with the normal
    // gait). Standing still, the body turns with the mouse once the
    // camera orbits past a small threshold from the body's facing
    // (Fortnite-style), so the camera never ends up looking at the
    // character's front.
    const MOUSE_TURN_THRESHOLD = 0.6; // rad (~34 deg) of camera-vs-body deviation
    let targetRotation: number | null = null;
    let smoothTime = 0.1;
    let turnInPlace = false;
    if (this.aiming || this.fireHeld) {
      targetRotation = this.yaw;
      smoothTime = 0.055;
      this.stationTurnActive = false;
    } else if (sliding) {
      targetRotation = Math.atan2(this.slideX, this.slideZ);
      smoothTime = 0.08;
      this.stationTurnActive = false;
    } else if (this.player.walk) {
      // S does not turn the body at all: it keeps facing the camera
      // direction and moonwalks backward. With no input held we are
      // only decelerating, so keep the current facing.
      smoothTime = 0.13;
      this.stationTurnActive = false;
      if (x !== 0 || z !== 0) targetRotation = this.yaw;
    } else {
      const deviation = wrapAngle(this.yaw - this.player.root.rotation.y);
      // Hysteresis: enter the turn past the threshold, leave only
      // once settled near the camera facing, so the shuffle-step
      // does not toggle on/off mid-turn while the mouse keeps moving.
      if (!this.stationTurnActive && Math.abs(deviation) > MOUSE_TURN_THRESHOLD)
        this.stationTurnActive = true;
      else if (this.stationTurnActive && Math.abs(deviation) < 0.08)
        this.stationTurnActive = false;
      if (this.stationTurnActive) {
        targetRotation = this.yaw;
        smoothTime = 0.16;
        turnInPlace = true; // shuffle-step in place while turning
      }
    }
    this.player.turnInPlace = turnInPlace;
    // Critically-damped yaw follow (velocity continuity, no overshoot)
    // instead of exponential chasing, whose surge-and-creep reads as
    // jitter. With no target, damp toward the current facing so any
    // residual turn velocity decays cleanly to a stop.
    const currentYaw = this.player.root.rotation.y;
    const smoothed = smoothDampAngle(
      currentYaw,
      targetRotation ?? currentYaw,
      this.yawVelocity,
      smoothTime,
      dt,
    );
    this.player.root.rotation.y = smoothed.angle;
    this.yawVelocity = smoothed.velocity;
  }
  /** Capsule-vs-capsule separation for locally simulated actors. */
  private separateActors() {
    const locals = this.actors.filter((a) => a.alive && !a.remote && !a.isLobbyHero);
    for (let i = 0; i < locals.length; i++)
      for (let j = i + 1; j < locals.length; j++) {
        const pa = locals[i].root.position,
          pb = locals[j].root.position;
        if (Math.abs(pa.y - pb.y) > 1.4) continue;
        let dx = pb.x - pa.x,
          dz = pb.z - pa.z;
        let d = Math.hypot(dx, dz);
        const minD = 0.84;
        if (d >= minD) continue;
        if (d < 1e-6) {
          dx = 1;
          dz = 0;
          d = 1;
        }
        const push = ((minD - d) / 2) * (dx / d),
          pushZ = ((minD - d) / 2) * (dz / d);
        pa.x -= push;
        pa.z -= pushZ;
        pb.x += push;
        pb.z += pushZ;
      }
  }
  private updateBots(dt: number) {
    if (!this.player) return;
    for (const bot of this.actors) {
      if (!bot.bot || !bot.alive) continue;
      bot.cooldown -= dt;
      const p = bot.root.position,
        pp = this.player.root.position,
        d = distance(p, pp);
      bot.aiming = d < 31;
      bot.firing = bot.aiming;
      if (bot.aiming) {
        bot.aimWorldYaw = Math.atan2(pp.x - p.x, pp.z - p.z);
        bot.aimPitch = clamp(Math.atan2(pp.y + 1.02 - (p.y + 1.3), d), -0.5, 0.5);
      }
      // Bots run through the same capsule physics as the player:
      // they collide with trees/buildings, step onto POI platforms,
      // and slide around corners instead of ghosting through.
      let desiredX = 0,
        desiredZ = 0;
      if (d < 43 && d > 7) {
        const dx = (pp.x - p.x) / d,
          dz = (pp.z - p.z) / d;
        const strafe = Math.sin(this.elapsed * 1.4 + bot.id.charCodeAt(0)) * 0.4;
        desiredX = (-dx * 0.76 + Math.cos(Math.atan2(dz, dx)) * strafe) * 3.1;
        desiredZ = (-dz * 0.76 + Math.sin(Math.atan2(dz, dx)) * strafe) * 3.1;
        bot.root.rotation.y = Math.atan2(dx, dz);
      }
      const wantSpeed = Math.hypot(desiredX, desiredZ);
      if (wantSpeed > 1 && (bot.stuckTime ?? 0) > 0.6) {
        // Pushing against an obstacle without progress: sidestep
        // around it for a moment instead of grinding forever.
        bot.stuckTime = 0;
        const side = bot.id.charCodeAt(0) % 2 === 0 ? 1 : -1;
        const a = side * 2.1,
          cos = Math.cos(a),
          sin = Math.sin(a);
        const rx = desiredX * cos - desiredZ * sin;
        desiredZ = desiredX * sin + desiredZ * cos;
        desiredX = rx;
      }
      const res = this.physics!.moveBody(p, bot, { x: desiredX, z: desiredZ }, dt, {
        height: 1.8,
        worldRadius: 78,
      });
      const botSpeed = Math.hypot(res.actualVelX, res.actualVelZ);
      bot.walk = botSpeed > 0.35;
      bot.moveSpeed = botSpeed;
      bot.airborne = !bot.grounded;
      if (wantSpeed > 1 && botSpeed < 0.4) bot.stuckTime = (bot.stuckTime ?? 0) + dt;
      else bot.stuckTime = 0;
      if (d < 31 && bot.cooldown <= 0) {
        bot.cooldown = 1.4 + Math.random() * 1.9;
        // Cover blocks bot fire exactly like it blocks movement.
        const eye = new THREE.Vector3(p.x, p.y + 1.3, p.z);
        const toPlayer = new THREE.Vector3(pp.x, pp.y + 1.02, pp.z).sub(eye);
        const dist3d = toPlayer.length();
        const wallDist = this.physics!.raycast(eye, toPlayer.normalize(), dist3d);
        const accuracy = clamp((32 - d) / 36, 0.12, 0.56);
        if (wallDist === null && Math.random() < accuracy) {
          const damage = 8 + Math.floor(Math.random() * 8);
          if (this.shield > 0) {
            const absorbed = Math.min(this.shield, damage);
            this.shield -= absorbed;
            this.health -= damage - absorbed;
          } else this.health -= damage;
          this.onEvent('damage', 'UNDER FIRE');
          if (this.health <= 0) {
            this.health = 0;
            this.finish(false);
            return;
          }
          this.syncHUD();
        }
      }
    }
  }
  private updateStorm(dt: number) {
    this.stormRadius = Math.max(12, 56 - Math.max(0, this.elapsed - 65) * 0.18);
    const ring = this.scene.getObjectByName('stormRing') as THREE.Mesh | null;
    if (
      ring &&
      Math.abs((ring.geometry as THREE.TorusGeometry).parameters.radius - this.stormRadius) > 0.45
    ) {
      (ring.geometry as THREE.TorusGeometry).dispose();
      ring.geometry = new THREE.TorusGeometry(this.stormRadius, 0.22, 8, 160);
    }
    if (this.elapsed >= this.nextStorm) {
      this.nextStorm += 48;
      this.onEvent('storm', 'STORM EYE SHRINKING');
    }
    if (
      this.player &&
      !this.onlineMode &&
      Math.hypot(this.player.root.position.x, this.player.root.position.z) > this.stormRadius
    ) {
      this.stormDamageTimer += dt;
      if (this.stormDamageTimer >= 1) {
        this.stormDamageTimer = 0;
        const damage = Math.min(5, this.health);
        if (this.shield > 0) {
          const absorbed = Math.min(this.shield, damage);
          this.shield -= absorbed;
          this.health -= damage - absorbed;
        } else this.health -= damage;
        if (this.health <= 0) this.finish(false);
        this.syncHUD();
      }
    } else this.stormDamageTimer = 0;
  }
  private syncHUD() {
    this.onHUD({
      health: this.health,
      shield: this.shield,
      ammo: this.weapon === 0 ? this.ammo : this.weapon === 1 ? this.shotgunAmmo : this.potions,
      reserve: this.weapon === 0 ? this.reserve : this.weapon === 1 ? this.shotgunReserve : 0,
      weapon: this.weapon,
      remaining:
        this.actors.filter((a) => a.bot && a.alive).length +
        [...this.peerActors.values()].filter((a) => a.alive).length +
        1,
      elims: this.elims,
      time: this.elapsed,
      storm: this.nextStorm - this.elapsed,
    });
  }
  private updateElimUI() {
    const el = document.getElementById('elim-count');
    if (el) el.textContent = String(this.elims);
  }
  private finish(won: boolean) {
    if (!this.active) return;
    this.active = false;
    this.fireHeld = false;
    document.exitPointerLock?.();
    this.onFinish(won);
  }
  private setMapOpen(open: boolean) {
    this.mapOpen = open;
    document.getElementById('world-map')?.classList.toggle('hidden', !open);
    if (open) this.drawMap();
  }

  /** Fullscreen island map (M): drawn from live player/storm state. */
  private drawMap() {
    const canvas = document.getElementById('map-canvas') as HTMLCanvasElement | null;
    if (!canvas || !this.player) return;
    const c = canvas.getContext('2d');
    if (!c) return;
    const S = canvas.width;
    const center = S / 2;
    const scale = (S * 0.46) / 88; // world metres -> px (88m island radius)
    const X = (wx: number) => center + wx * scale;
    const Y = (wz: number) => center + wz * scale;
    // Ocean
    const ocean = c.createRadialGradient(center, center, S * 0.1, center, center, S * 0.75);
    ocean.addColorStop(0, '#4d9bd8');
    ocean.addColorStop(1, '#2b6cb0');
    c.fillStyle = ocean;
    c.fillRect(0, 0, S, S);
    // Island landmass
    const land = c.createRadialGradient(center, center, 10, center, center, 88 * scale);
    land.addColorStop(0, '#79b34e');
    land.addColorStop(0.75, '#63a244');
    land.addColorStop(1, '#578c3d');
    c.fillStyle = land;
    c.beginPath();
    c.arc(center, center, 86 * scale, 0, Math.PI * 2);
    c.fill();
    // Terrain patches (deterministic pseudo-random blobs)
    const patchCols = [
      'rgba(116,188,78,0.55)',
      'rgba(78,156,63,0.5)',
      'rgba(168,194,86,0.5)',
      'rgba(202,166,107,0.45)',
    ];
    for (let i = 0; i < 46; i++) {
      const ha = Math.sin(i * 127.1) * 43758.5453;
      const fr = ha - Math.floor(ha);
      const hb = Math.sin(i * 311.7) * 12543.123;
      const fb = hb - Math.floor(hb);
      const ang = fr * Math.PI * 2;
      const rad = Math.sqrt(fb) * 74;
      c.fillStyle = patchCols[i % 4];
      c.beginPath();
      c.arc(center + Math.cos(ang) * rad * scale, center + Math.sin(ang) * rad * scale, (3 + fr * 8) * scale, 0, Math.PI * 2);
      c.fill();
    }
    // Snowy region (Frosty Peaks)
    c.fillStyle = '#eef6fc';
    c.beginPath();
    c.arc(X(36), Y(-32), 16 * scale, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.beginPath();
    c.arc(X(36), Y(-32), 10 * scale, 0, Math.PI * 2);
    c.fill();
    // Rocky perimeter
    c.fillStyle = '#937f68';
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      c.beginPath();
      c.arc(center + Math.cos(a) * 85 * scale, center + Math.sin(a) * 85 * scale, 2.4, 0, Math.PI * 2);
      c.fill();
    }
    // Grid (20m)
    c.strokeStyle = 'rgba(255,255,255,0.14)';
    c.lineWidth = 1;
    for (let g = -80; g <= 80; g += 20) {
      c.beginPath();
      c.moveTo(X(g), 0);
      c.lineTo(X(g), S);
      c.stroke();
      c.beginPath();
      c.moveTo(0, Y(g));
      c.lineTo(S, Y(g));
      c.stroke();
    }
    // Storm: shaded outside the eye, white ring at the eye edge
    const eyeR = this.stormRadius * scale;
    c.fillStyle = 'rgba(70,90,190,0.28)';
    c.beginPath();
    c.rect(0, 0, S, S);
    c.arc(center, center, eyeR, 0, Math.PI * 2);
    c.fill('evenodd');
    c.strokeStyle = '#dfe9ff';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(center, center, eyeR, 0, Math.PI * 2);
    c.stroke();
    // POI labels
    const pois: Array<[number, number, string]> = [
      [-31, -19, 'THE WILDS'],
      [31, 20, 'OLD FORT'],
      [4, -39, 'PINEWATCH'],
      [-34, 34, 'SUNSET CAMP'],
      [36, -32, 'FROSTY PEAKS'],
    ];
    c.font = `700 ${Math.round(S * 0.021)}px Inter, sans-serif`;
    c.textAlign = 'center';
    for (const [px, pz, label] of pois) {
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(X(px), Y(pz), 4, 0, Math.PI * 2);
      c.fill();
      c.shadowColor = 'rgba(0,0,0,0.55)';
      c.shadowBlur = 4;
      c.fillText(label, X(px), Y(pz) - 10);
      c.shadowBlur = 0;
    }
    // Player arrow (canvas rotate is clockwise-positive; facing dir is
    // (sin yaw, cos yaw) in world xz -> canvas (x, z=y)).
    const p = this.player.root.position;
    c.save();
    c.translate(X(p.x), Y(p.z));
    c.rotate(Math.PI - this.yaw);
    c.fillStyle = '#ffffff';
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(9, 10);
    c.lineTo(0, 5);
    c.lineTo(-9, 10);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
    // North marker + legend
    c.fillStyle = '#ffffff';
    c.font = `800 ${Math.round(S * 0.026)}px Inter, sans-serif`;
    c.textAlign = 'right';
    c.fillText('N', S - 26, 44);
    c.beginPath();
    c.moveTo(S - 20, 54);
    c.lineTo(S - 27, 70);
    c.lineTo(S - 13, 70);
    c.closePath();
    c.fill();
    c.textAlign = 'left';
    c.font = `600 ${Math.round(S * 0.02)}px Inter, sans-serif`;
    c.fillText(`STORM EYE · ${Math.round(this.stormRadius)}M`, 22, S - 20);
  }

  private updateFollowCamera(dt: number) {
    if (!this.player) return;
    const position = this.player.root.position;
    const direction = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.cameraPitch),
      Math.sin(this.cameraPitch),
      Math.cos(this.yaw) * Math.cos(this.cameraPitch),
    );
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const targetFov = this.aiming ? 48 : 64;
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-12 * dt));
    this.camera.updateProjectionMatrix();
    const focus = new THREE.Vector3(
      position.x,
      position.y + (this.crouched ? 1.12 : 1.52),
      position.z,
    );
    const cameraDistance = this.aiming ? 2.3 : this.cameraDistance;
    // Negative: the camera sits over the player's right shoulder so the
    // character renders to the LEFT of the crosshair. (`right` above is
    // screen-left in this yaw convention — forward is +Z at yaw 0.)
    const shoulder = this.aiming ? -0.95 : -0.8;
    const cameraPosition = focus
      .clone()
      .addScaledVector(direction, -cameraDistance)
      .addScaledVector(right, shoulder);
    const lookTarget = focus.clone().addScaledVector(direction, 12);
    // Aim slightly above the player so they sit lower in the frame
    // (close over-shoulder framing), and keep the camera off the ground.
    lookTarget.y += this.aiming ? 0.1 : 0.3;
    cameraPosition.y = Math.max(cameraPosition.y, position.y + 0.4);
    if (!this.cameraInitialized) {
      this.camera.position.copy(cameraPosition);
      this.cameraLookTarget.copy(lookTarget);
      this.cameraInitialized = true;
    } else {
      const follow = 1 - Math.exp(-16 * dt);
      this.camera.position.lerp(cameraPosition, follow);
      this.cameraLookTarget.lerp(lookTarget, follow);
    }
    this.camera.lookAt(this.cameraLookTarget);
  }
  private animate = () => {
    if (this.disposed) return;
    requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.pickups.forEach((pickup) => {
      if (pickup.available) {
        pickup.mesh.position.y = 1 + Math.sin((this.elapsed + pickup.phase) * 2.2) * 0.12;
        pickup.mesh.rotation.y += dt * 0.7;
      }
    });
    this.island?.update(dt, this.elapsed);
    if (this.mapOpen) this.drawMap();
    this.updatePickupPrompt();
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
      this.movePlayer(dt);
      this.updateBots(dt);
      this.separateActors();
      this.updateStorm(dt);
      if (this.fireHeld) this.shoot();
      this.actors.forEach((a) => {
        if (!a.remote) this.characters.tickActor(a, dt);
      });
      this.peerActors.forEach((a) => {
        const blend = 1 - Math.exp(-11 * dt),
          dx = a.targetX - a.root.position.x,
          dz = a.targetZ - a.root.position.z;
        a.root.position.x += dx * blend;
        a.root.position.z += dz * blend;
        const inferredSpeed = dt > 0 ? (Math.hypot(dx, dz) * blend) / dt : 0;
        a.moveSpeed = a.netSpeed ?? inferredSpeed;
        a.walk = a.netSpeed !== null ? a.netSpeed > 0.3 : Math.hypot(dx, dz) > 0.12;
        a.sprinting = a.moveSpeed > 7.8 && !a.crouched;
        const smoothed = smoothDampAngle(
          a.root.rotation.y,
          a.targetYaw,
          a.yawVelocity ?? 0,
          0.12,
          dt,
        );
        a.root.rotation.y = smoothed.angle;
        a.yawVelocity = smoothed.velocity;
        this.characters.tickActor(a, dt);
      });
      if (this.player) {
        const p = this.player.root.position;
        this.updateFollowCamera(dt);
        if (performance.now() - this.lastNetwork > 90) {
          this.lastNetwork = performance.now();
          this.networkSend?.({
            type: 'state',
            x: p.x,
            z: p.z,
            yaw: this.yaw,
            pitch: this.cameraPitch,
            face:
              THREE.MathUtils.euclideanModulo(this.player.root.rotation.y + Math.PI, Math.PI * 2) -
              Math.PI,
            speed: this.player.moveSpeed,
            crouched: this.player.crouched,
            dir: this.player.moveSector,
            sliding: this.player.sliding,
            aiming: this.player.aiming,
            airborne: this.player.airborne,
            weapon: this.weapon,
            health: this.health,
            alive: true,
          });
        }
        if (Math.floor(this.elapsed * 2) !== Math.floor((this.elapsed - dt) * 2)) this.syncHUD();
      }
    }
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh && o.userData.billboard)
        o.quaternion.copy(this.camera.quaternion);
    });
    this.renderer.render(this.scene, this.camera);
  };
}
