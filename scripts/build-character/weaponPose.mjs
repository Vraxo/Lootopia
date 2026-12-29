import * as THREE from 'three';
import { arcQuat, axisAngle, DEG } from './skeleton.mjs';

// ---------------------------------------------------------------------------
// Weapon-hold pose: hands placed on a rifle grip / forend line
// ---------------------------------------------------------------------------
export const HOLD = {
  pocketRight: 0.15,
  pocketUp: 0.0,
  pocketBack: 0.03,
  gunYawDeg: 8, // barrel angled slightly across the body (support-arm reach)
  gunDownDeg: 4,
  gripDist: 0.3,
  gripDrop: 0.07,
  foreDist: 0.21,
  foreDrop: 0.05,
  clavicleLeft: 22,
  clavicleRight: -7,
};

export function gunLine(rig, chestPos) {
  const pocket = chestPos
    .clone()
    .addScaledVector(rig.RIGHT, HOLD.pocketRight)
    .addScaledVector(rig.UP, HOLD.pocketUp)
    .addScaledVector(rig.FWD, -HOLD.pocketBack);
  let dir = rig.FWD.clone()
    .multiplyScalar(Math.cos(HOLD.gunYawDeg * DEG))
    .addScaledVector(rig.RIGHT, -Math.sin(HOLD.gunYawDeg * DEG))
    .normalize();
  dir.addScaledVector(rig.UP, -Math.tan(HOLD.gunDownDeg * DEG)).normalize();
  const grip = pocket
    .clone()
    .addScaledVector(dir, HOLD.gripDist)
    .addScaledVector(rig.UP, -HOLD.gripDrop);
  const fore = grip
    .clone()
    .addScaledVector(dir, HOLD.foreDist)
    .addScaledVector(rig.UP, -HOLD.foreDrop);
  return { pocket, dir, grip, fore };
}

const FINGER_CURL = { Index: 24, Middle: 26, Ring: 28, Pinky: 30, Thumb: 16 };
// Curl direction signs per hand, measured once in the posed grip (first
// poseWeaponArms call) so fingertips rotate toward the weapon grip.
const curlSign = {};
const thumbSign = {};
export function measureCurlSigns(rig) {
  rig.computeFK();
  const { grip, fore } = REF_HOLD ? gunTargetsNow(rig) : { grip: null, fore: null };
  for (const side of ['Left', 'Right']) {
    const goal = side === 'Right' ? grip : fore;
    const spread = rig
      .wp(rig.B(side + 'HandIndex1'))
      .clone()
      .sub(rig.wp(rig.B(side + 'HandPinky1')))
      .normalize();
    const pick = (tipName, joint) => {
      const tip = rig.wp(rig.B(side + tipName)).clone();
      const dir = tip
        .clone()
        .sub(rig.wp(rig.B(side + joint)))
        .normalize();
      const vel = new THREE.Vector3().crossVectors(spread, dir);
      return vel.dot(goal.clone().sub(tip).normalize()) >= 0 ? 1 : -1;
    };
    curlSign[side] = pick('HandMiddle3', 'Hand');
    thumbSign[side] = pick('HandThumb3', 'Hand');
  }
}
export function gunTargetsNow(rig) {
  const chest = rig.wp(rig.B('Spine2')).clone();
  const frameQuat = stabilizedFrameQuat(rig, rig.worldQuat[rig.B('Spine2')].clone(), {});
  return {
    grip: chest.clone().add(REF_HOLD.gripLocal.clone().applyQuaternion(frameQuat)),
    fore: chest.clone().add(REF_HOLD.foreLocal.clone().applyQuaternion(frameQuat)),
  };
}

export function poseFingers(rig, side, handDelta, gripPoint) {
  const spreadRef = spreadRefs[side];
  const axis = spreadRef.clone().applyQuaternion(handDelta).normalize();
  const sign = curlSign[side];
  const chains = ['Index', 'Middle', 'Ring', 'Pinky'];
  for (const finger of chains) {
    for (let s = 1; s <= 3; s++) {
      const idx = rig.B(`${side}Hand${finger}${s}`);
      if (idx === undefined) continue;
      rig.applyWorldDelta(idx, axisAngle(axis, sign * FINGER_CURL[finger] * DEG));
    }
    const tipIdx = rig.B(`${side}Hand${finger}4`);
    if (tipIdx !== undefined)
      rig.applyWorldDelta(tipIdx, axisAngle(axis, sign * FINGER_CURL[finger] * 0.5 * DEG));
  }
  for (let s = 1; s <= 3; s++) {
    const idx = rig.B(`${side}HandThumb${s}`);
    if (idx === undefined) continue;
    rig.applyWorldDelta(idx, axisAngle(axis, (thumbSign[side] ?? sign) * FINGER_CURL.Thumb * DEG));
  }
}

// Spread direction per hand measured in the pre-IK reference pose each frame.
const spreadRefs = {};
export function measureSpread(rig, side) {
  rig.computeFK();
  spreadRefs[side] = rig
    .wp(rig.B(side + 'HandIndex1'))
    .clone()
    .sub(rig.wp(rig.B(side + 'HandPinky1')))
    .normalize();
}

// Reference hold measured in chest-local space. Shoulders and targets are
// both rigid in the chest frame, so arm reach stays constant in every clip
// regardless of torso twist/pitch in the source gait.
let REF_HOLD = null;
export function measureRefHold(rig) {
  rig.locals = rig.sampleSourceLocals('Idle_Loop', 0.35);
  rig.applySpinePose({ leanDeg: 17, absoluteYawDeg: -18, headLeanDeg: -11, headYawDeg: 10 });
  rig.applyClavicles({ leftDeg: HOLD.clavicleLeft, rightDeg: HOLD.clavicleRight });
  rig.computeFK();
  const chestPos = rig.wp(rig.B('Spine2')).clone();
  const chestQuat = rig.worldQuat[rig.B('Spine2')].clone();
  const { grip, fore, dir } = gunLine(rig, chestPos);
  const inv = chestQuat.clone().invert();
  const deviation = rig.chestYawDeviation();
  REF_HOLD = {
    gripLocal: grip.clone().sub(chestPos).applyQuaternion(inv),
    foreLocal: fore.clone().sub(chestPos).applyQuaternion(inv),
    dirLocal: dir.clone().applyQuaternion(inv),
    // Chest orientation with its yaw deviation removed (character-facing).
    anchorQuat: axisAngle(rig.UP, -deviation * DEG).multiply(chestQuat),
  };
}
// The gun frame follows chest yaw (weapon sways with the torso) but only
// partially follows chest pitch/roll, like a shooter stabilizing the muzzle.
export function stabilizedFrameQuat(rig, chestQuat, { pitch = 0.35, yaw = 0.85, roll = 0.4 } = {}) {
  const rel = REF_HOLD.anchorQuat.clone().invert().multiply(chestQuat);
  const e = new THREE.Euler().setFromQuaternion(rel, 'YXZ');
  const scaled = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(e.x * pitch, e.y * yaw, e.z * roll, 'YXZ'),
  );
  return REF_HOLD.anchorQuat.clone().multiply(scaled);
}

export function poseWeaponArms(rig, stab = {}) {
  rig.computeFK();
  const chest = rig.wp(rig.B('Spine2')).clone();
  const chestQuat = rig.worldQuat[rig.B('Spine2')].clone();
  const frameQuat = stabilizedFrameQuat(rig, chestQuat, stab);
  const grip = chest.clone().add(REF_HOLD.gripLocal.clone().applyQuaternion(frameQuat));
  const fore = chest.clone().add(REF_HOLD.foreLocal.clone().applyQuaternion(frameQuat));
  const dir = REF_HOLD.dirLocal.clone().applyQuaternion(frameQuat).normalize();
  measureSpread(rig, 'Left');
  measureSpread(rig, 'Right');
  const handWorldBefore = {
    left: rig.worldQuat[rig.B('LeftHand')].clone(),
    right: rig.worldQuat[rig.B('RightHand')].clone(),
  };
  const foreDirBefore = {
    left: rig
      .wp(rig.B('LeftHand'))
      .clone()
      .sub(rig.wp(rig.B('LeftForeArm')))
      .normalize(),
    right: rig
      .wp(rig.B('RightHand'))
      .clone()
      .sub(rig.wp(rig.B('RightForeArm')))
      .normalize(),
  };
  const metrics = {};
  const rightPole = rig.FWD.clone()
    .multiplyScalar(-0.55)
    .addScaledVector(rig.UP, -0.85)
    .addScaledVector(rig.RIGHT, 0.25);
  const leftPole = rig.FWD.clone()
    .multiplyScalar(-0.25)
    .addScaledVector(rig.UP, -0.9)
    .addScaledVector(rig.RIGHT, -0.3);
  metrics.rightArm = rig.solveIK(
    rig.B('RightArm'),
    rig.B('RightForeArm'),
    rig.B('RightHand'),
    grip,
    rightPole,
  );
  metrics.leftArm = rig.solveIK(
    rig.B('LeftArm'),
    rig.B('LeftForeArm'),
    rig.B('LeftHand'),
    fore,
    leftPole,
  );
  // Hands follow the forearm rotation so grip orientation stays natural.
  for (const side of ['Left', 'Right']) {
    const key = side.toLowerCase();
    const foreDirAfter = rig
      .wp(rig.B(side + 'Hand'))
      .clone()
      .sub(rig.wp(rig.B(side + 'ForeArm')))
      .normalize();
    const desired = arcQuat(foreDirBefore[key], foreDirAfter).multiply(handWorldBefore[key]);
    rig.setWorldQuat(rig.B(side + 'Hand'), desired);
  }
  rig.computeFK();
  // Wrist pitch: aim the finger line at the weapon (down-forward over the
  // pistol grip for the right hand, up-forward under the handguard for the
  // left) so the curl wraps the grip instead of pointing along the forearm.
  for (const side of ['Right', 'Left']) {
    rig.computeFK();
    const fingerDir = rig
      .wp(rig.B(side + 'HandMiddle1'))
      .clone()
      .sub(rig.wp(rig.B(side + 'Hand')))
      .normalize();
    const desired =
      side === 'Right'
        ? dir
            .clone()
            .multiplyScalar(Math.cos(50 * DEG))
            .addScaledVector(rig.UP, -Math.sin(50 * DEG))
        : dir
            .clone()
            .multiplyScalar(Math.cos(45 * DEG))
            .addScaledVector(rig.UP, Math.sin(45 * DEG));
    desired.normalize();
    // Pitch about the axis perpendicular to both directions, clamped so the
    // wrist bend stays anatomical.
    const axis = new THREE.Vector3().crossVectors(fingerDir, desired);
    if (axis.lengthSq() < 1e-6) continue;
    axis.normalize();
    const angle = THREE.MathUtils.clamp(
      Math.acos(THREE.MathUtils.clamp(fingerDir.dot(desired), -1, 1)),
      0,
      0.55,
    );
    rig.applyWorldDelta(rig.B(side + 'Hand'), axisAngle(axis, angle));
  }
  rig.computeFK();
  const handDelta = {
    Left: rig.worldQuat[rig.B('LeftHand')].clone().multiply(handWorldBefore.left.clone().invert()),
    Right: rig.worldQuat[rig.B('RightHand')]
      .clone()
      .multiply(handWorldBefore.right.clone().invert()),
  };
  if (curlSign.Right === undefined) measureCurlSigns(rig);
  poseFingers(rig, 'Right', handDelta.Right, grip);
  poseFingers(rig, 'Left', handDelta.Left, fore);
  rig.computeFK();
  const foreDirR = rig
    .wp(rig.B('RightHand'))
    .clone()
    .sub(rig.wp(rig.B('RightForeArm')))
    .normalize();
  const gunOrigin = rig
    .wp(rig.B('RightHand'))
    .clone()
    .addScaledVector(foreDirR, 0.055)
    .addScaledVector(rig.UP, -0.01);
  metrics.gun = {
    grip,
    fore,
    dir,
    gunOrigin,
    wristR: rig.wp(rig.B('RightHand')).clone(),
    wristL: rig.wp(rig.B('LeftHand')).clone(),
  };
  return metrics;
}

// ---------------------------------------------------------------------------
