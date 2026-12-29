import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { audio } from '../audio';
import { surfaceAt } from '../audio/surface';
import { applyAim, undoAim } from './aim';
import {
  REF_SPEED,
  SLIDE_EXIT_AT,
  SLIDE_INTRO_END,
  fadeDuration,
  selectClip,
  slideHoldTime,
  startSlidePhase,
} from './clips';
import { installItemPortraits as installPortraits } from './portraits';
import { RELOAD_DURATION, buildRifle, buildShotgun, updateWeaponMotion } from './weapons';
import { START_HEALTH, type Actor, type CharacterClipName } from './types';

/**
 * The character model (public/assets/ual-armed.glb, built by
 * scripts/build-character.mjs from the Quaternius UAL mannequin) ships a
 * full weapon-ready animation set —
 * Idle, Walk, Run, Sprint, CrouchIdle, CrouchWalk, Slide, Jump, Fall — plus a
 * `weapon_socket` bone under the right hand. This factory only crossfades
 * those baked clips in the mixer and parents each weapon to the socket
 * once; there is no per-frame bone posing or weapon attachment code.
 */
const CLIP_NAMES: CharacterClipName[] = [
  'Idle',
  'IdleUnarmed',
  'Walk',
  'Run',
  'Sprint',
  'CrouchIdle',
  'CrouchWalk',
  'Slide',
  'Jump',
  'Fall',
  'Dance',
  'WalkLeft',
  'WalkRight',
  'WalkBack',
  'WalkBackLeft',
  'WalkBackRight',
  'WalkFwdLeft',
  'WalkFwdRight',
];

export class CharacterFactory {
  private readonly loader = new GLTFLoader();
  private model: THREE.Group | null = null;
  private clips = new Map<string, THREE.AnimationClip>();

  constructor(private readonly scene: THREE.Scene) {}

  async loadHero(actors: Actor[], onError: (message: string) => void) {
    try {
      const gltf = await this.loader.loadAsync(`${import.meta.env.BASE_URL}assets/ual-armed.glb`);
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
      health: START_HEALTH,
      maxHealth: START_HEALTH,
      alive: true,
      bot,
      remote,
      cooldown: 0.6 + Math.random(),
      walk: false,
      sprinting: false,
      moveSector: 0,
      crouched: false,
      sliding: false,
      aiming: false,
      airborne: false,
      airTime: 0,
      velY: 0,
      grounded: false,
      stuckTime: 0,
      moveSpeed: 0,
      name,
      color: bot ? '#e4bf55' : '#d4fc58',
      targetX: 0,
      targetZ: 0,
      targetY: 0,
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
      visual: null,
      socket: null,
      aimBones: {},
      aimWorldYaw: 0,
      aimPitch: 0,
      aimAmount: 0,
      firing: false,
      carryAmount: 0,
      steadySpine1: null,
      steadySpine2: null,
      steadyRightArm: null,
      steadyRightForeArm: null,
      steadyRightHand: null,
      steadyHipsY: null,
    };
    this.attachModel(actor);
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

  installItemPortraits() {
    installPortraits();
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
    actor.visual = visual;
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
    const idle =
      (actor.isLobbyHero ? actor.actions.IdleUnarmed : actor.actions.Idle) ??
      actor.actions.Idle ??
      Object.values(actor.actions)[0];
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
    actor.socket = actor.isLobbyHero ? null : (socket ?? null);
    // Bones the aim layer rotates. Keys stay canonical (used throughout
    // applyAim); values are the UAL rig names for the same bones.
    const AIM_BONES: Array<[string, string]> = [
      ['Spine1', 'spine_02'],
      ['Spine2', 'spine_03'],
      ['Neck', 'neck_01'],
      ['Head', 'Head'],
      ['RightArm', 'upperarm_r'],
      ['RightForeArm', 'lowerarm_r'],
      ['RightHand', 'hand_r'],
      ['LeftArm', 'upperarm_l'],
      ['LeftForeArm', 'lowerarm_l'],
      ['LeftHand', 'hand_l'],
    ];
    for (const [boneName, ualName] of AIM_BONES) {
      const bone = visual.getObjectByName(ualName);
      if (bone) actor.aimBones[boneName] = bone;
    }
    if (socket && !actor.isLobbyHero) {
      const accent = actor.bot ? 0xd1a844 : 0xd4fc58;
      actor.rifle = buildRifle(accent);
      actor.shotgun = buildShotgun(accent);
      socket.add(actor.rifle, actor.shotgun);
      actor.muzzleRifle = actor.rifle.getObjectByName('muzzle') ?? null;
      actor.muzzleShotgun = actor.shotgun.getObjectByName('muzzle') ?? null;
      this.setWeaponVisual(actor, actor.weaponSlot);
    }
  }

  tickActor(actor: Actor, dt: number) {
    if (!actor.mixer) return;
    // Emotes run for the length of their track, then stop on their own.
    if (actor.emoting) {
      actor.emoteTimer = (actor.emoteTimer ?? 0) - dt;
      if (actor.emoteTimer <= 0 || (!actor.remote && !actor.bot && audio.isDanceEmoteEnded())) {
        actor.emoting = false;
        actor.emoteTimer = 0;
        if (!actor.remote && !actor.bot) audio.stopDanceEmote();
      }
    }
    undoAim(actor);
    if (actor.steadySettle) actor.steadySettle = Math.max(0, actor.steadySettle - dt);
    actor.airTime = actor.airborne ? actor.airTime + dt : 0;
    // Slide phases: a new slide restarts the drop (even mid rise-out), and a slide
    // that ends on the ground plays the rise-out instead of snapping upright.
    if (actor.activeClip === 'Slide' && actor.activeAction) {
      if (actor.sliding) {
        if (actor.slidePhase === 'exit' || actor.slidePhase === 'done')
          startSlidePhase(actor, 'intro');
      } else if (!actor.airborne && actor.slidePhase !== 'exit' && actor.slidePhase !== 'done') {
        startSlidePhase(actor, 'exit');
      }
    }
    const desired = selectClip(actor);
    if (desired !== actor.activeClip) {
      // Steady-ADS references are slow pose averages of the current
      // clip. Carrying them across a stance/clip change (crouch ->
      // stand, walk -> sprint, ...) drags the torso toward the old
      // pose for seconds — visible morphing. Recapture them fresh
      // from the new clip instead.
      actor.steadySpine1 = null;
      actor.steadySpine2 = null;
      actor.steadyRightArm = null;
      actor.steadyRightForeArm = null;
      actor.steadyRightHand = null;
      actor.steadyHipsY = null;
      actor.steadySettle = 0.35;
      actor.slidePhase = desired === 'Slide' ? 'intro' : null;
      actor.slideClock = 0;
      const next = actor.actions[desired];
      if (next) {
        const fade = fadeDuration(actor.activeClip, desired);
        actor.activeAction?.fadeOut(fade);
        next.reset().fadeIn(fade).play();
        actor.activeAction = next;
        actor.activeClip = desired;
      } else {
        actor.activeClip = desired;
      }
    }
    if (actor.activeAction && actor.activeClip === 'Slide') {
      // Drop at natural speed, hold the low pose while sliding, then rise out.
      const action = actor.activeAction;
      const exitLength = action.getClip().duration - SLIDE_EXIT_AT;
      const clock = (actor.slideClock ?? 0) + dt;
      actor.slideClock = clock;
      if (actor.slidePhase === 'intro') {
        if (clock >= SLIDE_INTRO_END) {
          actor.slidePhase = 'hold';
          action.timeScale = 0;
          action.time = slideHoldTime(clock);
        } else action.timeScale = 1;
      } else if (actor.slidePhase === 'hold') {
        action.timeScale = 0;
        action.time = slideHoldTime(clock);
      } else if (actor.slidePhase === 'exit') {
        action.timeScale = 1;
        if (clock >= exitLength) actor.slidePhase = 'done';
      }
    } else if (actor.activeAction && actor.activeClip) {
      const refSpeed = REF_SPEED[actor.activeClip];
      actor.activeAction.timeScale = refSpeed
        ? THREE.MathUtils.clamp(actor.moveSpeed / refSpeed, 0.5, 2.2)
        : 1;
    }
    actor.mixer.update(dt);
    // Full tracking while ADS or firing; in normal hip play the joints
    // still accommodate the crosshair to a partial extent (floor of 0.5).
    // While sprinting the aim layer releases entirely: the baked Sprint
    // clip (free arm swing) plays and the weapon is holstered.
    const aimTarget = actor.aiming || actor.firing ? 1 : actor.sprinting || actor.emoting ? 0 : 0.5;
    const aimRate = aimTarget > actor.aimAmount ? 14 : 8;
    actor.aimAmount += (aimTarget - actor.aimAmount) * (1 - Math.exp(-aimRate * dt));
    const carryTarget = (actor.sprinting || actor.emoting) && !actor.firing ? 1 : 0;
    const carryRate = carryTarget > actor.carryAmount ? 12 : 10;
    actor.carryAmount += (carryTarget - actor.carryAmount) * (1 - Math.exp(-carryRate * dt));
    // Holster timing follows carryAmount: hidden while hands-free.
    const weaponVisible = actor.carryAmount < 0.4;
    if (actor.rifle) actor.rifle.visible = weaponVisible;
    if (actor.shotgun) actor.shotgun.visible = weaponVisible;
    if (
      actor.aimAmount > 0.001 &&
      actor.socket &&
      (!(actor.sprinting || actor.emoting) || actor.firing)
    )
      applyAim(actor, dt);
    if (actor.rifle) updateWeaponMotion(actor, dt);
    if (!actor.bot && !actor.remote && actor.walk && !actor.sliding && !actor.airborne) {
      actor.footstepTimer -= dt;
      if (actor.footstepTimer <= 0) {
        const fx = actor.root.position.x;
        const fz = actor.root.position.z;
        audio.playStep(
          actor.crouched ? 'crouch' : actor.sprinting ? 'sprint' : 'walk',
          surfaceAt(fx, fz),
        );
        actor.footstepTimer = actor.crouched
          ? 0.64
          : actor.sprinting
            ? 0.3
            : actor.aiming
              ? 0.52
              : 0.38;
      }
    } else if (!actor.walk || actor.airborne) actor.footstepTimer = 0.16;
  }
}
