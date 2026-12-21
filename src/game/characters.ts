import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { audio } from '../audio';
import type { Actor, CharacterClipName } from './types';

/**
 * The character model (public/assets/soldier-armed.glb, built by
 * scripts/build-character.mjs) ships a full weapon-ready animation set —
 * Idle, Walk, Run, CrouchIdle, CrouchWalk, Slide, Jump, Fall — plus a
 * `weapon_socket` bone under the right hand. This factory only crossfades
 * those baked clips in the mixer and parents each weapon to the socket
 * once; there is no per-frame bone posing or weapon attachment code.
 */
const CLIP_NAMES: CharacterClipName[] = [
  'Idle',
  'Walk',
  'Run',
  'CrouchIdle',
  'CrouchWalk',
  'Slide',
  'Jump',
  'Fall',
];
/** Ground speed (m/s) each locomotion cycle was authored for. */
const REF_SPEED: Partial<Record<CharacterClipName, number>> = {
  Walk: 6.8,
  Run: 9.2,
  CrouchWalk: 2.46,
};
const RELOAD_DURATION = 0.45;

export class CharacterFactory {
  private readonly loader = new GLTFLoader();
  private model: THREE.Group | null = null;
  private clips = new Map<string, THREE.AnimationClip>();

  constructor(private readonly scene: THREE.Scene) {}

  async loadHero(actors: Actor[], onError: (message: string) => void) {
    try {
      const gltf = await this.loader.loadAsync(
        `${import.meta.env.BASE_URL}assets/soldier-armed.glb`,
      );
      this.model = gltf.scene;
      this.clips = new Map(gltf.animations.map((clip) => [clip.name, clip]));
      this.model.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material instanceof THREE.MeshStandardMaterial) {
            o.material.roughness = 0.78;
          }
        }
      });
      const bounds = new THREE.Box3().setFromObject(this.model);
      const size = bounds.getSize(new THREE.Vector3());
      const s = 1.88 / Math.max(size.y, 0.01);
      this.model.scale.setScalar(s);
      const scaled = new THREE.Box3().setFromObject(this.model);
      this.model.position.y = -scaled.min.y;
      actors.forEach((actor) => this.attachModel(actor));
    } catch (error) {
      console.error('Unable to load bundled animated character', error);
      onError('Character asset could not load. Refresh after checking the downloaded game files.');
    }
  }

  createActor(name: string, bot: boolean, remote: boolean): Actor {
    const group = new THREE.Group();
    group.position.y = 0;
    this.scene.add(group);
    const actor: Actor = {
      id: crypto.randomUUID(),
      root: group,
      mixer: null,
      health: 100,
      maxHealth: 100,
      alive: true,
      bot,
      remote,
      cooldown: 0.6 + Math.random(),
      walk: false,
      sprinting: false,
      crouched: false,
      sliding: false,
      aiming: false,
      airborne: false,
      airTime: 0,
      moveSpeed: 0,
      name,
      color: bot ? '#e4bf55' : '#d4fc58',
      targetX: 0,
      targetZ: 0,
      targetYaw: 0,
      actions: {},
      activeClip: null,
      activeAction: null,
      netSpeed: null,
      weaponSlot: 0,
      rifle: null,
      shotgun: null,
      muzzleRifle: null,
      muzzleShotgun: null,
      weaponKick: 0,
      reloadTimer: 0,
      footstepTimer: 0,
    };
    this.attachModel(actor);
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 18),
      new THREE.MeshBasicMaterial({
        color: 0x10160f,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    group.add(shadow);
    if (bot) {
      const marker = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.42, 5),
        new THREE.MeshBasicMaterial({ color: 0xffd467 }),
      );
      marker.position.y = 2.45;
      marker.rotation.x = Math.PI;
      marker.name = 'enemy-marker';
      group.add(marker);
    }
    return actor;
  }

  /** Show the weapon for a slot (0 rifle, 1 shotgun, 2 none/potion). */
  setWeaponVisual(actor: Actor, slot: number) {
    actor.weaponSlot = slot;
    if (actor.rifle) actor.rifle.visible = slot === 0;
    if (actor.shotgun) actor.shotgun.visible = slot === 1;
  }

  kickWeapon(actor: Actor) {
    actor.weaponKick = 1;
  }

  dipWeapon(actor: Actor) {
    actor.reloadTimer = RELOAD_DURATION;
  }

  /** World position of the active weapon's muzzle, or null if no weapon. */
  getMuzzleWorld(actor: Actor, out: THREE.Vector3): boolean {
    const muzzle =
      actor.weaponSlot === 0
        ? actor.muzzleRifle
        : actor.weaponSlot === 1
          ? actor.muzzleShotgun
          : null;
    if (!muzzle) return false;
    muzzle.getWorldPosition(out);
    return true;
  }

  private attachModel(actor: Actor) {
    if (!this.model || actor.root.children.some((c) => c.userData.heroModel)) return;
    const visual = clone(this.model);
    visual.userData.heroModel = true;
    // Keep the template's ground lift (clone copies it); the generator
    // grounds every clip's soles at y=0, so no offset is needed here.
    visual.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.userData.sharedAsset = true;
      }
    });
    actor.root.add(visual);
    actor.mixer = new THREE.AnimationMixer(visual);
    for (const name of CLIP_NAMES) {
      const clip = this.clips.get(name);
      if (!clip) continue;
      const action = actor.mixer.clipAction(clip);
      if (name === 'Slide' || name === 'Jump') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      actor.actions[name] = action;
    }
    const idle = actor.actions.Idle ?? Object.values(actor.actions)[0];
    if (idle) {
      idle.play();
      actor.activeAction = idle;
      actor.activeClip =
        (Object.keys(actor.actions) as CharacterClipName[]).find(
          (name) => actor.actions[name] === idle,
        ) ?? null;
    }
    // Parent weapons to the rig's weapon socket once. The socket's local
    // transform is baked into the model, so the gun follows the animated
    // right hand with no per-frame code.
    const socket = visual.getObjectByName('weapon_socket');
    if (socket) {
      const accent = actor.bot ? 0xd1a844 : 0xd4fc58;
      actor.rifle = this.buildRifle(accent);
      actor.shotgun = this.buildShotgun(accent);
      socket.add(actor.rifle, actor.shotgun);
      actor.muzzleRifle = actor.rifle.getObjectByName('muzzle') ?? null;
      actor.muzzleShotgun = actor.shotgun.getObjectByName('muzzle') ?? null;
      this.setWeaponVisual(actor, actor.weaponSlot);
    }
  }

  tickActor(actor: Actor, dt: number) {
    if (!actor.mixer) return;
    actor.airTime = actor.airborne ? actor.airTime + dt : 0;
    const desired = this.selectClip(actor);
    if (desired !== actor.activeClip) {
      const next = actor.actions[desired];
      if (next) {
        const fade = this.fadeDuration(actor.activeClip, desired);
        actor.activeAction?.fadeOut(fade);
        next.reset().fadeIn(fade).play();
        actor.activeAction = next;
        actor.activeClip = desired;
      } else {
        actor.activeClip = desired;
      }
    }
    if (actor.activeAction && actor.activeClip) {
      const refSpeed = REF_SPEED[actor.activeClip];
      actor.activeAction.timeScale = refSpeed
        ? THREE.MathUtils.clamp(actor.moveSpeed / refSpeed, 0.6, 1.7)
        : 1;
    }
    actor.mixer.update(dt);
    this.updateWeaponMotion(actor, dt);
    if (!actor.bot && !actor.remote && actor.walk && !actor.sliding) {
      actor.footstepTimer -= dt;
      if (actor.footstepTimer <= 0) {
        audio.playStep(actor.crouched ? 'crouch' : actor.sprinting ? 'sprint' : 'walk');
        actor.footstepTimer = actor.crouched ? 0.64 : actor.sprinting ? 0.34 : 0.46;
      }
    } else if (!actor.walk) actor.footstepTimer = 0.16;
  }

  private selectClip(actor: Actor): CharacterClipName {
    if (actor.airborne) return actor.airTime > 0.3 ? 'Fall' : 'Jump';
    if (actor.sliding) return 'Slide';
    if (actor.crouched) return actor.walk ? 'CrouchWalk' : 'CrouchIdle';
    if (!actor.walk) return 'Idle';
    return actor.sprinting ? 'Run' : 'Walk';
  }

  private fadeDuration(from: CharacterClipName | null, to: CharacterClipName): number {
    if (to === 'Slide') return 0.07;
    if (
      from === 'CrouchIdle' ||
      from === 'CrouchWalk' ||
      to === 'CrouchIdle' ||
      to === 'CrouchWalk'
    )
      return 0.17;
    return 0.14;
  }

  /** Recoil kick and reload dip, applied in the weapon socket's local space. */
  private updateWeaponMotion(actor: Actor, dt: number) {
    actor.weaponKick *= Math.exp(-10 * dt);
    if (actor.reloadTimer > 0) actor.reloadTimer = Math.max(0, actor.reloadTimer - dt);
    const dip =
      actor.reloadTimer > 0 ? Math.sin(Math.PI * (1 - actor.reloadTimer / RELOAD_DURATION)) : 0;
    for (const weapon of [actor.rifle, actor.shotgun]) {
      if (!weapon) continue;
      weapon.position.z = -0.045 * actor.weaponKick;
      weapon.rotation.x = 0.06 * actor.weaponKick + 0.55 * dip;
    }
  }

  private weaponPart(
    gun: THREE.Group,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    rotX = 0,
  ) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rotX;
    mesh.castShadow = true;
    gun.add(mesh);
    return mesh;
  }

  /** Carbine built around the pistol grip (the socket origin): +Z is the barrel. */
  private buildRifle(accentColor: number) {
    const gun = new THREE.Group();
    gun.name = 'rifle';
    const metal = new THREE.MeshStandardMaterial({
      color: 0x2c3637,
      metalness: 0.62,
      roughness: 0.38,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x141a1a, roughness: 0.72 });
    const accent = new THREE.MeshStandardMaterial({
      color: accentColor,
      metalness: 0.25,
      roughness: 0.45,
    });
    const box = THREE.BoxGeometry;
    this.weaponPart(gun, new box(0.055, 0.09, 0.34), metal, 0, 0.055, 0.1);
    this.weaponPart(
      gun,
      new THREE.CylinderGeometry(0.016, 0.016, 0.34, 10),
      metal,
      0,
      0.075,
      0.42,
      Math.PI / 2,
    );
    this.weaponPart(gun, new box(0.05, 0.062, 0.24), dark, 0, 0.07, 0.3);
    this.weaponPart(gun, new box(0.056, 0.018, 0.16), accent, 0, 0.055, 0.3);
    this.weaponPart(gun, new box(0.045, 0.11, 0.3), dark, 0, 0.025, -0.21, -0.05);
    this.weaponPart(gun, new box(0.05, 0.13, 0.03), dark, 0, 0.02, -0.37);
    this.weaponPart(gun, new box(0.04, 0.13, 0.065), dark, 0, -0.05, -0.01, 0.3);
    this.weaponPart(gun, new box(0.036, 0.17, 0.075), metal, 0, -0.085, 0.11, -0.12);
    this.weaponPart(gun, new box(0.025, 0.045, 0.06), metal, 0, 0.12, -0.03);
    this.weaponPart(gun, new box(0.015, 0.05, 0.02), metal, 0, 0.125, 0.44);
    const muzzle = new THREE.Object3D();
    muzzle.name = 'muzzle';
    muzzle.position.set(0, 0.075, 0.6);
    gun.add(muzzle);
    return gun;
  }

  /** Pump shotgun with the same grip origin as the rifle. */
  private buildShotgun(accentColor: number) {
    const gun = new THREE.Group();
    gun.name = 'shotgun';
    const metal = new THREE.MeshStandardMaterial({
      color: 0x333d3e,
      metalness: 0.6,
      roughness: 0.4,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x171d1d, roughness: 0.72 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.8 });
    const accent = new THREE.MeshStandardMaterial({
      color: accentColor,
      metalness: 0.25,
      roughness: 0.45,
    });
    const box = THREE.BoxGeometry;
    this.weaponPart(gun, new box(0.06, 0.1, 0.3), metal, 0, 0.05, 0.08);
    this.weaponPart(
      gun,
      new THREE.CylinderGeometry(0.021, 0.021, 0.3, 10),
      metal,
      0,
      0.075,
      0.36,
      Math.PI / 2,
    );
    this.weaponPart(
      gun,
      new THREE.CylinderGeometry(0.016, 0.016, 0.26, 10),
      dark,
      0,
      0.03,
      0.34,
      Math.PI / 2,
    );
    this.weaponPart(gun, new box(0.055, 0.05, 0.16), wood, 0, 0.035, 0.3);
    this.weaponPart(gun, new box(0.064, 0.018, 0.1), accent, 0, 0.05, 0.2);
    this.weaponPart(gun, new box(0.05, 0.12, 0.28), dark, 0, 0.02, -0.2, -0.05);
    this.weaponPart(gun, new box(0.05, 0.13, 0.03), dark, 0, 0.015, -0.35);
    this.weaponPart(gun, new box(0.04, 0.13, 0.065), dark, 0, -0.05, -0.01, 0.3);
    this.weaponPart(gun, new THREE.SphereGeometry(0.014, 8, 8), metal, 0, 0.105, 0.49);
    const muzzle = new THREE.Object3D();
    muzzle.name = 'muzzle';
    muzzle.position.set(0, 0.075, 0.52);
    gun.add(muzzle);
    return gun;
  }
}
