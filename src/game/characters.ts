import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { audio } from '../audio';
import type { Actor, CharacterClipName } from './types';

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
/** Ground speed (m/s) each locomotion cycle was authored for. */
// The UAL clips are realistic-speed mocap, so these values are cadence
// references: timeScale = moveSpeed / REF_SPEED lands near 1.0-1.35 at
// each tier's game speed (ADS-walk 4.2, jog 8.0, sprint 12.5, crouch 3.8).
/** Directional walk clips by sector (0 = forward, clockwise in 45 deg steps). */
const DIRECTIONAL_WALK: CharacterClipName[] = [
  'Walk',
  'WalkFwdRight',
  'WalkRight',
  'WalkBackRight',
  'WalkBack',
  'WalkBackLeft',
  'WalkLeft',
  'WalkFwdLeft',
];
const REF_SPEED: Partial<Record<CharacterClipName, number>> = {
  Walk: 4.0,
  Run: 7.3,
  Sprint: 9.3,
  CrouchWalk: 2.7,
  WalkLeft: 4.0,
  WalkRight: 4.0,
  WalkBack: 4.0,
  WalkBackLeft: 4.0,
  WalkBackRight: 4.0,
  WalkFwdLeft: 4.0,
  WalkFwdRight: 4.0,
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
        `${import.meta.env.BASE_URL}assets/ual-armed.glb`,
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
    // Emotes run for the length of their track, then stop on their own.
    if (actor.emoting) {
      actor.emoteTimer = (actor.emoteTimer ?? 0) - dt;
      if (actor.emoteTimer <= 0) {
        actor.emoting = false;
        actor.emoteTimer = 0;
        if (!actor.remote && !actor.bot) audio.stopDanceEmote();
      }
    }
    this.undoAim(actor);
    if (actor.steadySettle) actor.steadySettle = Math.max(0, actor.steadySettle - dt);
    actor.airTime = actor.airborne ? actor.airTime + dt : 0;
    const desired = this.selectClip(actor);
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
      if (actor.activeClip === 'Slide') {
        // The composed mocap slide (1.63 s) is time-scaled into the
        // 0.72 s slide timer in game.ts.
        actor.activeAction.timeScale = actor.activeAction.getClip().duration / 0.72;
      } else {
        const refSpeed = REF_SPEED[actor.activeClip];
        actor.activeAction.timeScale = refSpeed
          ? THREE.MathUtils.clamp(actor.moveSpeed / refSpeed, 0.5, 2.2)
          : 1;
      }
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
    if (actor.aimAmount > 0.001 && actor.socket && (!(actor.sprinting || actor.emoting) || actor.firing))
      this.applyAim(actor, dt);
    if (actor.rifle) this.updateWeaponMotion(actor, dt);
    if (!actor.bot && !actor.remote && actor.walk && !actor.sliding && !actor.airborne) {
      actor.footstepTimer -= dt;
      if (actor.footstepTimer <= 0) {
        audio.playStep(actor.crouched ? 'crouch' : actor.sprinting ? 'sprint' : 'walk');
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

  /**
   * Aim layer: rotates spine/neck and re-poses both arms (two-bone IK for
   * the support arm) so the socketed weapon points along the aim
   * direction — the crosshair: exactly while ADS or firing, and to a
   * partial extent (aimAmount floored at 0.5, yaw deviation clamped) in
   * normal hip play. While sprinting this layer is off and the baked
   * Sprint clip (free arm swing, weapon holstered) plays; near full aim, spine
   * sway and hip bob are damped for a steady ADS. Corrections are
   * applied after the mixer poses the baked clips and undone before the
   * next mixer update, so locomotion clips stay untouched underneath.
   * Convergence runs three passes, bringing the barrel to ~0.1° of target.
   */
  private applyAim(actor: Actor, dt: number) {
    const bones = actor.aimBones;
    const socket = actor.socket;
    if (!socket || !bones.Spine1 || !bones.Spine2 || !bones.LeftArm) return;
    const gunDirStart = socket.getWorldDirection(new THREE.Vector3());
    let aimYaw = actor.aimWorldYaw;
    if (!actor.aiming && !actor.firing) {
      // Hip play: accommodate the crosshair only partly. Clamping the yaw
      // deviation from the ready gun direction (e.g. while backpedalling,
      // where the crosshair is behind the body facing) keeps the torso
      // from twisting against the movement direction.
      const startYaw = Math.atan2(gunDirStart.x, gunDirStart.z);
      let dy = aimYaw - startYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      aimYaw = startYaw + THREE.MathUtils.clamp(dy, -1.15, 1.15);
    }
    const cosP = Math.cos(actor.aimPitch);
    const desired = new THREE.Vector3(
      Math.sin(aimYaw) * cosP,
      Math.sin(actor.aimPitch),
      Math.cos(aimYaw) * cosP,
    );
    const effDir = gunDirStart.lerp(desired, actor.aimAmount).normalize();
    const touched = new Map<THREE.Object3D, THREE.Quaternion>();
    const touchedPos = new Map<THREE.Object3D, THREE.Vector3>();
    const track = (bone: THREE.Object3D) => {
      if (!touched.has(bone)) touched.set(bone, bone.quaternion.clone());
    };
    const applyDelta = (bone: THREE.Object3D, deltaWorld: THREE.Quaternion) => {
      track(bone);
      const parentWorld = bone.parent?.getWorldQuaternion(new THREE.Quaternion());
      const world = bone.getWorldQuaternion(new THREE.Quaternion());
      const newWorld = deltaWorld.clone().multiply(world);
      bone.quaternion
        .copy(parentWorld ? parentWorld.invert().multiply(newWorld) : newWorld)
        .normalize();
    };
    const fracDelta = (corr: THREE.Quaternion, f: number) => new THREE.Quaternion().slerp(corr, f);
    const corrNow = () =>
      new THREE.Quaternion().setFromUnitVectors(
        socket.getWorldDirection(new THREE.Vector3()).normalize(),
        effDir,
      );
    const arc = (a: THREE.Vector3, b: THREE.Vector3) =>
      new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
    // Steady ADS: blend spine orientation and torso height toward
    // low-passed references so gait sway/bob mostly disappears from the
    // upper body (hips and legs keep clip motion, so feet stay grounded).
    // References are stored in body-local space (relative to the root),
    // so when the root yaws with the mouse the steadied torso rides the
    // turn naturally instead of fighting it toward a stale world pose.
    // References always track the clip pose; the blend fades in only near
    // full aim. Runs before the correction passes, which then fix the gun
    // direction on the steadied torso.
    const rootInv = actor.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const steadyNorm = THREE.MathUtils.clamp((actor.aimAmount - 0.55) / 0.45, 0, 1);
    const steady = steadyNorm * 0.9;
    // Right after a clip switch the pose is moving fast (crossfade):
    // track references tightly so the steady blend is a no-op during
    // the transition instead of lagging behind it (morphing).
    const refK = 1 - Math.exp(-((actor.steadySettle ?? 0) > 0 ? 30 : 1.2) * dt);
    const dampBone = (
      bone: THREE.Object3D | undefined,
      key:
        | 'steadySpine1'
        | 'steadySpine2'
        | 'steadyRightArm'
        | 'steadyRightForeArm'
        | 'steadyRightHand',
    ) => {
      if (!bone) return;
      const worldQ = bone.getWorldQuaternion(new THREE.Quaternion());
      const localQ = rootInv.clone().multiply(worldQ);
      let ref = actor[key];
      if (!ref) {
        ref = localQ.clone();
        actor[key] = ref;
      } else {
        ref.slerp(localQ, refK); // slow normally: gait sway averages out to the mean pose
      }
      if (steady > 0.001) {
        const blendedLocal = localQ.clone().slerp(ref, steady);
        const targetWorld = rootInv.clone().invert().multiply(blendedLocal);
        applyDelta(bone, targetWorld.multiply(worldQ.clone().invert()));
      }
    };
    dampBone(bones.Spine1, 'steadySpine1');
    dampBone(bones.Spine2, 'steadySpine2');
    // The weapon arm's baked pose also oscillates with the gait; steady
    // it too so the gun (hand position) stays put, not just its direction.
    dampBone(bones.RightArm, 'steadyRightArm');
    dampBone(bones.RightForeArm, 'steadyRightForeArm');
    dampBone(bones.RightHand, 'steadyRightHand');
    const hipsBone = bones.Spine1.parent;
    if (hipsBone) {
      const hipsY = hipsBone.getWorldPosition(new THREE.Vector3()).y;
      if (actor.steadyHipsY === null) actor.steadyHipsY = hipsY;
      else actor.steadyHipsY += (hipsY - actor.steadyHipsY) * refK;
      if (steady > 0.001) {
        // Counter the hip bob vertically for the upper body only. Spine1's
        // position is not a clip track, so the mixer won't reset it: the
        // original is backed up and restored by undoAim like rotations.
        const dy = (actor.steadyHipsY - hipsY) * steadyNorm;
        if (Math.abs(dy) > 0.0001) {
          if (!touchedPos.has(bones.Spine1))
            touchedPos.set(bones.Spine1, bones.Spine1.position.clone());
          // Convert the world-space shift into parent-local units (the
          // model's bone positions are in unscaled centimetres).
          const parentQ = hipsBone.getWorldQuaternion(new THREE.Quaternion());
          const parentScale = hipsBone.getWorldScale(new THREE.Vector3()).x || 1;
          bones.Spine1.position.add(
            new THREE.Vector3(0, dy, 0).applyQuaternion(parentQ.invert()).divideScalar(parentScale),
          );
        }
      }
    }
    // Most of the correction goes through the spine: it moves both
    // shoulders and the grip rigidly together, so the support arm's reach
    // to the forend stays constant at any aim pitch. The right arm and
    // hand contribute the remainder.
    for (let pass = 0; pass < 3; pass++) {
      if (bones.Spine1) applyDelta(bones.Spine1, fracDelta(corrNow(), 0.5));
      if (bones.Spine2) applyDelta(bones.Spine2, fracDelta(corrNow(), 0.5));
      if (bones.Neck) applyDelta(bones.Neck, fracDelta(corrNow(), 0.04));
      if (bones.Head) applyDelta(bones.Head, fracDelta(corrNow(), 0.05));
      if (bones.RightArm) applyDelta(bones.RightArm, fracDelta(corrNow(), 0.18));
      if (bones.RightForeArm) applyDelta(bones.RightForeArm, fracDelta(corrNow(), 0.1));
      if (bones.RightHand) applyDelta(bones.RightHand, fracDelta(corrNow(), 0.15));
      if (bones.LeftArm && bones.LeftForeArm && bones.LeftHand) {
        const origin = socket.getWorldPosition(new THREE.Vector3());
        const gunUp = new THREE.Vector3(0, 1, 0)
          .addScaledVector(effDir, -effDir.y)
          .normalize();
        const foreTarget = origin
          .clone()
          .addScaledVector(effDir, 0.2)
          .addScaledVector(gunUp, -0.045);
        const pole = new THREE.Vector3(0, -1, 0).addScaledVector(effDir, -0.35);
        this.solveArmIK(
          bones.LeftArm,
          bones.LeftForeArm,
          bones.LeftHand,
          foreTarget,
          pole,
          applyDelta,
          arc,
        );
      }
    }
    for (const [bone, oldLocal] of touched) {
      bone.userData.aimUndo = bone.quaternion.clone().invert().multiply(oldLocal);
    }
    for (const [bone, oldPos] of touchedPos) {
      bone.userData.aimUndoPos = oldPos;
    }
  }

  private undoAim(actor: Actor) {
    for (const bone of Object.values(actor.aimBones)) {
      const undo = bone.userData.aimUndo as THREE.Quaternion | undefined;
      if (undo) {
        bone.quaternion.multiply(undo).normalize();
        delete bone.userData.aimUndo;
      }
      const undoPos = bone.userData.aimUndoPos as THREE.Vector3 | undefined;
      if (undoPos) {
        bone.position.copy(undoPos);
        delete bone.userData.aimUndoPos;
      }
    }
  }

  /** Two-bone IK: rotates arm bones (tracked for undo) to put the hand on target. */
  private solveArmIK(
    arm: THREE.Object3D,
    fore: THREE.Object3D,
    hand: THREE.Object3D,
    target: THREE.Vector3,
    poleDir: THREE.Vector3,
    applyDelta: (bone: THREE.Object3D, delta: THREE.Quaternion) => void,
    arc: (a: THREE.Vector3, b: THREE.Vector3) => THREE.Quaternion,
  ) {
    const shoulder = arm.getWorldPosition(new THREE.Vector3());
    const elbow0 = fore.getWorldPosition(new THREE.Vector3());
    const wrist0 = hand.getWorldPosition(new THREE.Vector3());
    const l1 = shoulder.distanceTo(elbow0);
    const l2 = elbow0.distanceTo(wrist0);
    if (l1 < 1e-5 || l2 < 1e-5) return;
    const toTarget = target.clone().sub(shoulder);
    const dist = Math.min(toTarget.length(), l1 + l2 - 0.002);
    if (dist < 1e-5) return;
    const dir = toTarget.normalize();
    const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    let pole = poleDir.clone().addScaledVector(dir, -poleDir.clone().dot(dir));
    if (pole.lengthSq() < 1e-6) pole = new THREE.Vector3(0, 1, 0).cross(dir);
    pole.normalize();
    const mid = shoulder
      .clone()
      .addScaledVector(dir, l1 * cosA)
      .addScaledVector(pole, l1 * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
    const seg1 = mid.clone().sub(shoulder).normalize();
    const seg2 = shoulder.clone().addScaledVector(dir, dist).sub(mid).normalize();
    const foreDirBefore = wrist0.clone().sub(elbow0).normalize();
    applyDelta(arm, arc(elbow0.clone().sub(shoulder), seg1));
    const elbow1 = fore.getWorldPosition(new THREE.Vector3());
    const wrist1 = hand.getWorldPosition(new THREE.Vector3());
    applyDelta(fore, arc(wrist1.clone().sub(elbow1), seg2));
    const elbow2 = fore.getWorldPosition(new THREE.Vector3());
    const wrist2 = hand.getWorldPosition(new THREE.Vector3());
    const foreDirAfter = wrist2.clone().sub(elbow2).normalize();
    applyDelta(hand, arc(foreDirBefore, foreDirAfter));
  }

  private selectClip(actor: Actor): CharacterClipName {
    if (actor.emoting) return 'Dance';
    if (actor.isLobbyHero) return 'IdleUnarmed'; // lobby presentation: empty hands
    if (actor.airborne) return actor.airTime > 0.3 ? 'Fall' : 'Jump';
    if (actor.sliding) return 'Slide';
    if (actor.crouched) return actor.walk ? 'CrouchWalk' : 'CrouchIdle';
    // Turning in place to follow the camera: shuffle-step instead of
    // sliding the planted feet around.
    if (!actor.walk) return actor.turnInPlace ? 'Walk' : 'Idle';
    if (actor.sprinting && !actor.firing) return 'Sprint'; // hands-free sprint cycle
    // Directional walk set (8-way sector relative to facing) for
    // walk speeds and for sideways/backward sectors at jog speed, so
    // strafing and backpedaling step properly instead of moonwalking
    // with the forward cycle. Forward/diagonal-forward jog uses Run.
    const sector = actor.moveSector & 7;
    if (actor.moveSpeed < 6.5 || (sector >= 2 && sector <= 6))
      return DIRECTIONAL_WALK[sector] ?? 'Walk';
    return 'Run';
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
  /**
   * Render portraits of the actual item models (rifle, shotgun, shield
   * potion) once with a throwaway offscreen renderer and drop the PNGs
   * into the hotbar slots, replacing the old SVG/glyph icons.
   */
  installItemPortraits() {
    try {
      const urls = this.renderItemPortraits();
      for (const [item, url] of Object.entries(urls)) {
        const img = document.querySelector<HTMLImageElement>(
          `img[data-item-portrait="${item}"]`,
        );
        if (img) img.src = url;
      }
    } catch (err) {
      // No WebGL available: slots simply keep empty art areas.
      console.warn('item portraits unavailable', err);
    }
  }

  private renderItemPortraits(): Record<string, string> {
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.15;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const camera = new THREE.PerspectiveCamera(32, 1.6, 0.05, 30);
    const shoot = (
      model: THREE.Object3D,
      rotY: number,
      rotX: number,
      w: number,
      h: number,
    ): string => {
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const scene = new THREE.Scene();
      scene.environment = envTex;
      scene.environmentIntensity = 0.85;
      const key = new THREE.DirectionalLight(0xffffff, 2.2);
      key.position.set(1.2, 1.6, 1.4);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xbfd9ff, 1.1);
      rim.position.set(-1.4, 0.5, -1.2);
      scene.add(rim);
      const holder = new THREE.Group();
      holder.rotation.order = 'YXZ';
      holder.rotation.y = rotY;
      holder.rotation.x = rotX;
      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      model.position.sub(center);
      holder.add(model);
      scene.add(holder);
      // Frame the rotated bounds with a small margin.
      const rotBox = box
        .clone()
        .translate(center.clone().negate())
        .applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(holder.rotation));
      const size = rotBox.getSize(new THREE.Vector3());
      const fovY = THREE.MathUtils.degToRad(camera.fov);
      const fovX = 2 * Math.atan(Math.tan(fovY / 2) * camera.aspect);
      const dist =
        Math.max(size.y / 2 / Math.tan(fovY / 2), size.x / 2 / Math.tan(fovX / 2)) * 1.18;
      camera.position.set(0, dist * 0.16, dist);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    };
    const out: Record<string, string> = {};
    // Guns tilt muzzle-up diagonally (rotX pitches the barrel up after
    // the yaw), like the angled item renders in the Fortnite hotbar.
    out.rifle = shoot(this.buildRifle(0xd4fc58), 1.17, -0.34, 400, 250);
    out.shotgun = shoot(this.buildShotgun(0xd4fc58), 1.17, -0.34, 400, 250);
    out.potion = shoot(this.buildShieldPotion(), 0.55, 0.04, 216, 288);
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    return out;
  }

  /** Shield potion bottle used for the hotbar portrait. */
  private buildShieldPotion() {
    const bottle = new THREE.Group();
    bottle.name = 'shield-potion';
    const glassPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.15, 0.0),
      new THREE.Vector2(0.185, 0.05),
      new THREE.Vector2(0.185, 0.32),
      new THREE.Vector2(0.13, 0.43),
      new THREE.Vector2(0.075, 0.5),
      new THREE.Vector2(0.075, 0.6),
      new THREE.Vector2(0.095, 0.62),
      new THREE.Vector2(0.095, 0.66),
    ];
    const glass = new THREE.Mesh(
      new THREE.LatheGeometry(glassPts, 24),
      new THREE.MeshStandardMaterial({
        color: 0xcfeaff,
        transparent: true,
        opacity: 0.32,
        roughness: 0.12,
        metalness: 0.05,
      }),
    );
    bottle.add(glass);
    const liquidPts = [
      new THREE.Vector2(0.0, 0.015),
      new THREE.Vector2(0.135, 0.015),
      new THREE.Vector2(0.165, 0.06),
      new THREE.Vector2(0.165, 0.3),
      new THREE.Vector2(0.12, 0.38),
      new THREE.Vector2(0.0, 0.39),
    ];
    const liquid = new THREE.Mesh(
      new THREE.LatheGeometry(liquidPts, 24),
      new THREE.MeshStandardMaterial({
        color: 0x1b9be0,
        emissive: 0x2ea9ff,
        emissiveIntensity: 0.5,
        roughness: 0.3,
      }),
    );
    bottle.add(liquid);
    const cork = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.075, 0.09, 16),
      new THREE.MeshStandardMaterial({ color: 0xa9743f, roughness: 0.9 }),
    );
    cork.position.y = 0.69;
    bottle.add(cork);
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.188, 0.016, 8, 32),
      new THREE.MeshStandardMaterial({ color: 0xd4fc58, metalness: 0.4, roughness: 0.35 }),
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.18;
    bottle.add(band);
    const bubbleMat = new THREE.MeshStandardMaterial({
      color: 0xeaf7ff,
      emissive: 0xbfe6ff,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    });
    for (const [bx, by, bz, br] of [
      [0.07, 0.12, 0.05, 0.028],
      [-0.06, 0.22, 0.08, 0.02],
      [0.02, 0.3, -0.08, 0.016],
    ] as const) {
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(br, 10, 8), bubbleMat);
      bubble.position.set(bx, by, bz);
      bottle.add(bubble);
    }
    return bottle;
  }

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
