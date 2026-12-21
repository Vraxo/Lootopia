import * as THREE from 'three';
import type { Actor } from './types';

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
export function applyAim(actor: Actor, dt: number) {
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
      solveArmIK(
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

export function undoAim(actor: Actor) {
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
export function solveArmIK(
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
