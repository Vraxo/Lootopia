/**
 * Builds public/assets/ual-armed.glb from the bundled Quaternius UAL
 * mannequin (assets/ual-mannequin.glb, CC0 - see assets/UAL-NOTICE.md).
 *
 * The UAL source ships mocap locomotion (idle/walk/jog/sprint, crouch,
 * slide, jump) with relaxed empty hands and no weapon work. This script
 * bakes the game's weapon-ready clip set into a new GLB so the game can
 * simply crossfade real clips in an AnimationMixer:
 *
 *   Idle, Walk, Run        Idle_Loop / Walk_Loop / Jog_Fwd_Loop, arms re-posed holding a rifle
 *   Sprint                 Sprint_Loop verbatim (natural free-arm swing)
 *   IdleUnarmed            Idle_Loop verbatim (relaxed arms, lobby hero)
 *   WalkLeft/Right, WalkBack(+L/R), WalkFwdLeft/Right
 *                          UAL2 directional walk set (CC0, grafted into the
 *                          source asset), arms re-posed; used at walk speed
 *   Dance                  Dance_Loop verbatim (emote wheel)
 *   CrouchIdle, CrouchWalk Crouch_Idle_Loop / Crouch_Fwd_Loop, arms re-posed
 *   Slide                  Slide_Start+Loop+Exit composed (runtime time-scales it to the slide timer)
 *   Jump, Fall             BK_Jump takeoff + Jump_Loop air pose, arms re-posed
 *
 * Authoring is done with two-bone IK in world space: hands are placed on a
 * rifle grip/forend line and the resulting bone orientations are baked as
 * ordinary glTF rotation tracks. A `weapon_socket` bone is added under the
 * right hand (`hand_r`) with its local transform pre-tuned from the hold
 * pose, so a weapon can be parented to the skeleton once (no per-frame
 * attachment code).
 *
 * Pose code below uses canonical mixamo-style bone names; B() maps them
 * to the UAL rig names (pelvis, spine_01..., upperarm_l...). The UAL rig
 * has the same topology: pelvis + 3 spine bones, clavicles, full finger
 * chains, ball toes.
 *
 * Usage:
 *   node scripts/build-character.mjs            rebuild ual-armed.glb
 *   node scripts/build-character.mjs --check    rebuild in memory, compare
 *   node scripts/build-character.mjs --dump poses.json
 *                                               also dump world-space joint
 *                                               positions per frame (for
 *                                               pose inspection renders)
 */
import * as THREE from 'three';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const inputPath = opt('--in') ?? join(repoRoot, 'assets/ual-mannequin.glb');
const outputPath = opt('--out') ?? join(repoRoot, 'public/assets/ual-armed.glb');
const dumpPath = opt('--dump');
const checkOnly = args.includes('--check');

// ---------------------------------------------------------------------------
// GLB parsing
// ---------------------------------------------------------------------------
const file = readFileSync(inputPath);
const jsonLen = file.readUInt32LE(12);
const json = JSON.parse(file.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen;
const binLen = file.readUInt32LE(binStart);
const bin = file.subarray(binStart + 8, binStart + 8 + binLen);
const binView = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);

const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function readAccessor(idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const size = COMP_SIZE[acc.componentType];
  const n = TYPE_COUNT[acc.type];
  const stride = bv.byteStride ?? n * size;
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Float32Array(acc.count * n);
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < n; c++) {
      const o = base + i * stride + c * size;
      out[i * n + c] =
        acc.componentType === 5126
          ? binView.getFloat32(o, true)
          : acc.componentType === 5123
            ? binView.getUint16(o, true)
            : acc.componentType === 5125
              ? binView.getUint32(o, true)
              : acc.componentType === 5121
                ? binView.getUint8(o)
                : binView.getInt16(o, true);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Skeleton hierarchy + FK
// ---------------------------------------------------------------------------
const nodeCount = json.nodes.length;
const parent = new Array(nodeCount).fill(-1);
const children = json.nodes.map((n) => n.children ?? []);
children.forEach((kids, i) => kids.forEach((k) => (parent[k] = i)));
const topo = [];
(function walk(i) {
  topo.push(i);
  children[i].forEach(walk);
})(json.scenes[0].nodes[0]);
const restPos = json.nodes.map((n) => new THREE.Vector3().fromArray(n.translation ?? [0, 0, 0]));
const restQuat = json.nodes.map((n) =>
  n.rotation ? new THREE.Quaternion().fromArray(n.rotation) : new THREE.Quaternion(),
);
const restScale = json.nodes.map((n) => new THREE.Vector3().fromArray(n.scale ?? [1, 1, 1]));
const byName = new Map(json.nodes.map((n, i) => [n.name, i]));
// Canonical-name -> UAL rig-name map (same skeleton topology).
const BONE_MAP = {
  Hips: 'pelvis',
  Spine: 'spine_01',
  Spine1: 'spine_02',
  Spine2: 'spine_03',
  Neck: 'neck_01',
  Head: 'Head',
  LeftShoulder: 'clavicle_l',
  RightShoulder: 'clavicle_r',
  LeftArm: 'upperarm_l',
  LeftForeArm: 'lowerarm_l',
  LeftHand: 'hand_l',
  RightArm: 'upperarm_r',
  RightForeArm: 'lowerarm_r',
  RightHand: 'hand_r',
  LeftUpLeg: 'thigh_l',
  LeftLeg: 'calf_l',
  LeftFoot: 'foot_l',
  LeftToeBase: 'ball_l',
  RightUpLeg: 'thigh_r',
  RightLeg: 'calf_r',
  RightFoot: 'foot_r',
  RightToeBase: 'ball_r',
};
for (const [side, suf] of [['Left', 'l'], ['Right', 'r']]) {
  for (const [finger, ual] of [['Index', 'index'], ['Middle', 'middle'], ['Ring', 'ring'], ['Pinky', 'pinky']]) {
    for (let s = 1; s <= 4; s++)
      BONE_MAP[`${side}Hand${finger}${s}`] = s <= 3 ? `${ual}_0${s}_${suf}` : `${ual}_04_leaf_${suf}`;
  }
  for (let s = 1; s <= 3; s++) BONE_MAP[`${side}HandThumb${s}`] = `thumb_0${s}_${suf}`;
}
const B = (name) => byName.get(BONE_MAP[name] ?? name);
const JOINTS = json.skins[0].joints;
const HIPS = B('Hips');

let locals; // {quat: Quaternion[], pos: Vector3[]}
const worldPos = Array.from({ length: nodeCount }, () => new THREE.Vector3());
const worldQuat = Array.from({ length: nodeCount }, () => new THREE.Quaternion());
const cumScale = new Float32Array(nodeCount).fill(1);

function computeFK() {
  for (const i of topo) {
    const p = parent[i];
    if (p < 0) {
      cumScale[i] = restScale[i].x;
      worldQuat[i].copy(locals.quat[i]);
      worldPos[i].copy(locals.pos[i]);
    } else {
      cumScale[i] = cumScale[p] * restScale[i].x;
      worldQuat[i].copy(worldQuat[p]).multiply(locals.quat[i]);
      worldPos[i]
        .copy(locals.pos[i])
        .multiplyScalar(cumScale[p])
        .applyQuaternion(worldQuat[p])
        .add(worldPos[p]);
    }
  }
}
function setWorldQuat(idx, qWorld) {
  const p = parent[idx];
  locals.quat[idx].copy(worldQuat[p]).invert().multiply(qWorld).normalize();
  computeFK();
}
function worldToLocalPos(idx, world) {
  const p = parent[idx];
  return world
    .clone()
    .sub(worldPos[p])
    .divideScalar(cumScale[p])
    .applyQuaternion(worldQuat[p].clone().invert());
}
const wp = (idx) => worldPos[idx];
const arcQuat = (fromDir, toDir) =>
  new THREE.Quaternion().setFromUnitVectors(fromDir.clone().normalize(), toDir.clone().normalize());
const axisAngle = (axis, rad) =>
  new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), rad);
const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// Source clip sampling
// ---------------------------------------------------------------------------
const sourceClips = new Map();
for (const anim of json.animations) {
  const chans = new Map();
  for (const ch of anim.channels) {
    const s = anim.samplers[ch.sampler];
    chans.set(ch.target.node + ':' + ch.target.path, {
      times: readAccessor(s.input),
      values: readAccessor(s.output),
    });
  }
  let dur = 0;
  for (const c of chans.values()) dur = Math.max(dur, c.times[c.times.length - 1]);
  sourceClips.set(anim.name, { chans, dur });
}
function sampleSourceLocals(clipName, t) {
  const { chans, dur } = sourceClips.get(clipName);
  const tt = dur > 0 ? ((t % dur) + dur) % dur : 0;
  const quats = restQuat.map((q) => q.clone());
  const poss = restPos.map((p) => p.clone());
  for (const [key, ch] of chans) {
    const [idxStr, path] = key.split(':');
    const idx = +idxStr;
    const times = ch.times;
    let i = 0;
    while (i < times.length - 2 && times[i + 1] < tt) i++;
    const t0 = times[i];
    const t1 = times[i + 1] ?? t0;
    const f = t1 > t0 ? THREE.MathUtils.clamp((tt - t0) / (t1 - t0), 0, 1) : 0;
    if (path === 'rotation') {
      const q0 = new THREE.Quaternion().fromArray(ch.values, i * 4);
      const q1 = new THREE.Quaternion().fromArray(ch.values, (i + 1) * 4);
      if (q0.dot(q1) < 0) q1.set(-q1.x, -q1.y, -q1.z, -q1.w);
      quats[idx].copy(q0.slerp(q1, f));
    } else if (path === 'translation') {
      poss[idx]
        .fromArray(ch.values, i * 3)
        .lerp(new THREE.Vector3().fromArray(ch.values, (i + 1) * 3), f);
    }
  }
  return { quat: quats, pos: poss };
}

// ---------------------------------------------------------------------------
function restLocals() {
  return { quat: restQuat.map((q) => q.clone()), pos: restPos.map((p) => p.clone()) };
}

// Reference frame measurements (character basis, segment lengths)
// ---------------------------------------------------------------------------
locals = restLocals();
computeFK();
const toeL = wp(B('LeftToeBase')).clone();
const toeR = wp(B('RightToeBase')).clone();
const footL0 = wp(B('LeftFoot')).clone();
const footR0 = wp(B('RightFoot')).clone();
const FWD = toeL.clone().sub(footL0).add(toeR.clone().sub(footR0));
FWD.y = 0;
FWD.normalize(); // character forward (faces -Z in GLB space)
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3().crossVectors(FWD, UP).normalize(); // character right
const ANKLE_H = (footL0.y + footR0.y) / 2;
const segLen = (a, b) => wp(B(a)).distanceTo(wp(B(b)));
const UPPER_ARM = segLen('LeftArm', 'LeftForeArm');
const FORE_ARM = segLen('LeftForeArm', 'LeftHand');
const THIGH = segLen('LeftUpLeg', 'LeftLeg');
const SHIN = segLen('LeftLeg', 'LeftFoot');

locals = sampleSourceLocals('Idle_Loop', 0);
computeFK();
const ORIGIN = new THREE.Vector3(wp(HIPS).x, 0, wp(HIPS).z);
const HIPS_STAND_Y = wp(HIPS).y;

// Character-space coordinates: x = right, y = up (height), s = forward.
const toWorld = (x, y, s) =>
  ORIGIN.clone().addScaledVector(RIGHT, x).addScaledVector(UP, y).addScaledVector(FWD, s);
const fromWorld = (v) => {
  const d = v.clone().sub(ORIGIN);
  return { x: d.dot(RIGHT), y: d.dot(UP), s: d.dot(FWD) };
};

// ---------------------------------------------------------------------------
// Two-bone IK
// ---------------------------------------------------------------------------
function solveIK(rootIdx, midIdx, endIdx, target, poleDir) {
  computeFK();
  const a = wp(rootIdx).clone();
  const l1 = a.distanceTo(wp(midIdx));
  const l2 = wp(midIdx).distanceTo(wp(endIdx));
  const toTarget = target.clone().sub(a);
  let dist = toTarget.length();
  const maxDist = l1 + l2 - 0.001;
  const clamped =
    dist > maxDist ? a.clone().addScaledVector(toTarget.normalize(), maxDist) : target.clone();
  dist = Math.min(dist, maxDist);
  const dir = clamped.clone().sub(a).normalize();
  const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  let pole = poleDir.clone().addScaledVector(dir, -poleDir.clone().dot(dir));
  if (pole.lengthSq() < 1e-6) pole = UP.clone().cross(dir);
  pole.normalize();
  const mid = a
    .clone()
    .addScaledVector(dir, l1 * cosA)
    .addScaledVector(pole, l1 * Math.sqrt(1 - cosA * cosA));
  const seg1 = mid.clone().sub(a).normalize();
  const seg2 = clamped.clone().sub(mid).normalize();

  const dir1Now = wp(midIdx).clone().sub(a).normalize();
  setWorldQuat(rootIdx, arcQuat(dir1Now, seg1).multiply(worldQuat[rootIdx]));
  const dir2Now = wp(endIdx).clone().sub(wp(midIdx)).normalize();
  setWorldQuat(midIdx, arcQuat(dir2Now, seg2).multiply(worldQuat[midIdx]));
  computeFK();
  const bend = Math.acos(THREE.MathUtils.clamp(seg1.dot(seg2), -1, 1)) / DEG;
  return {
    mid: wp(midIdx).clone(),
    end: wp(endIdx).clone(),
    seg1,
    seg2,
    bend,
    reachErr: target.distanceTo(wp(endIdx)),
  };
}

// ---------------------------------------------------------------------------
// Spine / clavicle deltas (applied in world space, before IK)
// ---------------------------------------------------------------------------
function applyWorldDelta(idx, deltaQuat) {
  computeFK();
  setWorldQuat(idx, deltaQuat.clone().multiply(worldQuat[idx]));
}
function chestYawDeviation() {
  computeFK();
  const side = wp(B('LeftArm'))
    .clone()
    .sub(wp(B('RightArm')));
  side.y = 0;
  side.normalize();
  // The L-R shoulder line naturally points along character LEFT (-RIGHT).
  const LEFT = RIGHT.clone().negate();
  const sin = new THREE.Vector3().crossVectors(LEFT, side).dot(UP);
  return Math.atan2(sin, LEFT.dot(side)) / DEG;
}
function applySpinePose({
  leanDeg,
  yawDeg,
  absoluteYawDeg = null,
  headLeanDeg = 0,
  headYawDeg = 0,
}) {
  if (absoluteYawDeg !== null) yawDeg = absoluteYawDeg - chestYawDeviation();
  const parts = [
    [B('Spine'), 0.22],
    [B('Spine1'), 0.33],
    [B('Spine2'), 0.45],
  ];
  for (const [idx, w] of parts) {
    const d = axisAngle(UP, yawDeg * w * DEG).multiply(axisAngle(RIGHT, -leanDeg * w * DEG));
    applyWorldDelta(idx, d);
  }
  applyWorldDelta(
    B('Neck'),
    axisAngle(UP, headYawDeg * DEG).multiply(axisAngle(RIGHT, -headLeanDeg * DEG)),
  );
  applyWorldDelta(
    B('Head'),
    axisAngle(UP, headYawDeg * 0.6 * DEG).multiply(axisAngle(RIGHT, headLeanDeg * 0.4 * DEG)),
  );
}
// Clavicle protraction sign is measured once from the reference pose.
locals = sampleSourceLocals('Idle_Loop', 0.35);
computeFK();
const clavicleSign = {};
for (const [side, jointName] of [
  ['left', 'LeftArm'],
  ['right', 'RightArm'],
]) {
  const sh = B(side === 'left' ? 'LeftShoulder' : 'RightShoulder');
  const j = B(jointName);
  const before = wp(j).clone();
  const rotated = wp(sh)
    .clone()
    .add(
      before
        .clone()
        .sub(wp(sh))
        .applyAxisAngle(UP, 10 * DEG),
    );
  const deltaS = fromWorld(rotated).s - fromWorld(before).s;
  clavicleSign[side] = deltaS >= 0 ? 1 : -1;
}
function applyClavicles({ leftDeg, rightDeg }) {
  applyWorldDelta(B('LeftShoulder'), axisAngle(UP, clavicleSign.left * leftDeg * DEG));
  applyWorldDelta(B('RightShoulder'), axisAngle(UP, clavicleSign.right * rightDeg * DEG));
}

// ---------------------------------------------------------------------------
// Weapon-hold pose: hands placed on a rifle grip / forend line
// ---------------------------------------------------------------------------
const HOLD = {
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
function gunLine(chestPos) {
  const pocket = chestPos
    .clone()
    .addScaledVector(RIGHT, HOLD.pocketRight)
    .addScaledVector(UP, HOLD.pocketUp)
    .addScaledVector(FWD, -HOLD.pocketBack);
  let dir = FWD.clone()
    .multiplyScalar(Math.cos(HOLD.gunYawDeg * DEG))
    .addScaledVector(RIGHT, -Math.sin(HOLD.gunYawDeg * DEG))
    .normalize();
  dir.addScaledVector(UP, -Math.tan(HOLD.gunDownDeg * DEG)).normalize();
  const grip = pocket
    .clone()
    .addScaledVector(dir, HOLD.gripDist)
    .addScaledVector(UP, -HOLD.gripDrop);
  const fore = grip.clone().addScaledVector(dir, HOLD.foreDist).addScaledVector(UP, -HOLD.foreDrop);
  return { pocket, dir, grip, fore };
}

const FINGER_CURL = { Index: 24, Middle: 26, Ring: 28, Pinky: 30, Thumb: 16 };
// Curl direction signs per hand, measured once in the posed grip (first
// poseWeaponArms call) so fingertips rotate toward the weapon grip.
const curlSign = {};
const thumbSign = {};
function measureCurlSigns() {
  computeFK();
  const { grip, fore } = REF_HOLD ? gunTargetsNow() : { grip: null, fore: null };
  for (const side of ['Left', 'Right']) {
    const goal = side === 'Right' ? grip : fore;
    const spread = wp(B(side + 'HandIndex1'))
      .clone()
      .sub(wp(B(side + 'HandPinky1')))
      .normalize();
    const pick = (tipName, joint) => {
      const tip = wp(B(side + tipName)).clone();
      const dir = tip
        .clone()
        .sub(wp(B(side + joint)))
        .normalize();
      const vel = new THREE.Vector3().crossVectors(spread, dir);
      return vel.dot(goal.clone().sub(tip).normalize()) >= 0 ? 1 : -1;
    };
    curlSign[side] = pick('HandMiddle3', 'Hand');
    thumbSign[side] = pick('HandThumb3', 'Hand');
  }
}
function gunTargetsNow() {
  const chest = wp(B('Spine2')).clone();
  const frameQuat = stabilizedFrameQuat(worldQuat[B('Spine2')].clone(), {});
  return {
    grip: chest.clone().add(REF_HOLD.gripLocal.clone().applyQuaternion(frameQuat)),
    fore: chest.clone().add(REF_HOLD.foreLocal.clone().applyQuaternion(frameQuat)),
  };
}

function poseFingers(side, handDelta, gripPoint) {
  const spreadRef = spreadRefs[side];
  const axis = spreadRef.clone().applyQuaternion(handDelta).normalize();
  const sign = curlSign[side];
  const chains = ['Index', 'Middle', 'Ring', 'Pinky'];
  for (const finger of chains) {
    for (let s = 1; s <= 3; s++) {
      const idx = B(`${side}Hand${finger}${s}`);
      if (idx === undefined) continue;
      applyWorldDelta(idx, axisAngle(axis, sign * FINGER_CURL[finger] * DEG));
    }
    const tipIdx = B(`${side}Hand${finger}4`);
    if (tipIdx !== undefined)
      applyWorldDelta(tipIdx, axisAngle(axis, sign * FINGER_CURL[finger] * 0.5 * DEG));
  }
  for (let s = 1; s <= 3; s++) {
    const idx = B(`${side}HandThumb${s}`);
    if (idx === undefined) continue;
    applyWorldDelta(idx, axisAngle(axis, (thumbSign[side] ?? sign) * FINGER_CURL.Thumb * DEG));
  }
}
// Spread direction per hand measured in the pre-IK reference pose each frame.
const spreadRefs = {};
function measureSpread(side) {
  computeFK();
  spreadRefs[side] = wp(B(side + 'HandIndex1'))
    .clone()
    .sub(wp(B(side + 'HandPinky1')))
    .normalize();
}

// Reference hold measured in chest-local space. Shoulders and targets are
// both rigid in the chest frame, so arm reach stays constant in every clip
// regardless of torso twist/pitch in the source gait.
let REF_HOLD = null;
function measureRefHold() {
  locals = sampleSourceLocals('Idle_Loop', 0.35);
  applySpinePose({ leanDeg: 17, absoluteYawDeg: -18, headLeanDeg: -11, headYawDeg: 10 });
  applyClavicles({ leftDeg: HOLD.clavicleLeft, rightDeg: HOLD.clavicleRight });
  computeFK();
  const chestPos = wp(B('Spine2')).clone();
  const chestQuat = worldQuat[B('Spine2')].clone();
  const { grip, fore, dir } = gunLine(chestPos);
  const inv = chestQuat.clone().invert();
  const deviation = chestYawDeviation();
  REF_HOLD = {
    gripLocal: grip.clone().sub(chestPos).applyQuaternion(inv),
    foreLocal: fore.clone().sub(chestPos).applyQuaternion(inv),
    dirLocal: dir.clone().applyQuaternion(inv),
    // Chest orientation with its yaw deviation removed (character-facing).
    anchorQuat: axisAngle(UP, -deviation * DEG).multiply(chestQuat),
  };
}
// The gun frame follows chest yaw (weapon sways with the torso) but only
// partially follows chest pitch/roll, like a shooter stabilizing the muzzle.
function stabilizedFrameQuat(chestQuat, { pitch = 0.35, yaw = 0.85, roll = 0.4 } = {}) {
  const rel = REF_HOLD.anchorQuat.clone().invert().multiply(chestQuat);
  const e = new THREE.Euler().setFromQuaternion(rel, 'YXZ');
  const scaled = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(e.x * pitch, e.y * yaw, e.z * roll, 'YXZ'),
  );
  return REF_HOLD.anchorQuat.clone().multiply(scaled);
}
function poseWeaponArms(stab = {}) {
  computeFK();
  const chest = wp(B('Spine2')).clone();
  const chestQuat = worldQuat[B('Spine2')].clone();
  const frameQuat = stabilizedFrameQuat(chestQuat, stab);
  const grip = chest.clone().add(REF_HOLD.gripLocal.clone().applyQuaternion(frameQuat));
  const fore = chest.clone().add(REF_HOLD.foreLocal.clone().applyQuaternion(frameQuat));
  const dir = REF_HOLD.dirLocal.clone().applyQuaternion(frameQuat).normalize();
  measureSpread('Left');
  measureSpread('Right');
  const handWorldBefore = {
    left: worldQuat[B('LeftHand')].clone(),
    right: worldQuat[B('RightHand')].clone(),
  };
  const foreDirBefore = {
    left: wp(B('LeftHand'))
      .clone()
      .sub(wp(B('LeftForeArm')))
      .normalize(),
    right: wp(B('RightHand'))
      .clone()
      .sub(wp(B('RightForeArm')))
      .normalize(),
  };
  const metrics = {};
  const rightPole = FWD.clone()
    .multiplyScalar(-0.55)
    .addScaledVector(UP, -0.85)
    .addScaledVector(RIGHT, 0.25);
  const leftPole = FWD.clone()
    .multiplyScalar(-0.25)
    .addScaledVector(UP, -0.9)
    .addScaledVector(RIGHT, -0.3);
  metrics.rightArm = solveIK(B('RightArm'), B('RightForeArm'), B('RightHand'), grip, rightPole);
  metrics.leftArm = solveIK(B('LeftArm'), B('LeftForeArm'), B('LeftHand'), fore, leftPole);
  // Hands follow the forearm rotation so grip orientation stays natural.
  for (const side of ['Left', 'Right']) {
    const key = side.toLowerCase();
    const foreDirAfter = wp(B(side + 'Hand'))
      .clone()
      .sub(wp(B(side + 'ForeArm')))
      .normalize();
    const desired = arcQuat(foreDirBefore[key], foreDirAfter).multiply(handWorldBefore[key]);
    setWorldQuat(B(side + 'Hand'), desired);
  }
  computeFK();
  // Wrist pitch: aim the finger line at the weapon (down-forward over the
  // pistol grip for the right hand, up-forward under the handguard for the
  // left) so the curl wraps the grip instead of pointing along the forearm.
  for (const side of ['Right', 'Left']) {
    computeFK();
    const fingerDir = wp(B(side + 'HandMiddle1'))
      .clone()
      .sub(wp(B(side + 'Hand')))
      .normalize();
    const desired =
      side === 'Right'
        ? dir
            .clone()
            .multiplyScalar(Math.cos(50 * DEG))
            .addScaledVector(UP, -Math.sin(50 * DEG))
        : dir
            .clone()
            .multiplyScalar(Math.cos(45 * DEG))
            .addScaledVector(UP, Math.sin(45 * DEG));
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
    applyWorldDelta(B(side + 'Hand'), axisAngle(axis, angle));
  }
  computeFK();
  const handDelta = {
    Left: worldQuat[B('LeftHand')].clone().multiply(handWorldBefore.left.clone().invert()),
    Right: worldQuat[B('RightHand')].clone().multiply(handWorldBefore.right.clone().invert()),
  };
  if (curlSign.Right === undefined) measureCurlSigns();
  poseFingers('Right', handDelta.Right, grip);
  poseFingers('Left', handDelta.Left, fore);
  computeFK();
  const foreDirR = wp(B('RightHand'))
    .clone()
    .sub(wp(B('RightForeArm')))
    .normalize();
  const gunOrigin = wp(B('RightHand'))
    .clone()
    .addScaledVector(foreDirR, 0.055)
    .addScaledVector(UP, -0.01);
  metrics.gun = {
    grip,
    fore,
    dir,
    gunOrigin,
    wristR: wp(B('RightHand')).clone(),
    wristL: wp(B('LeftHand')).clone(),
  };
  return metrics;
}


// ---------------------------------------------------------------------------
// Clip builders. Each returns {dur, frames: [{quat: Map idx->Quaternion,
// hipsPos: Vector3, gun?, metrics}]} sampled at 30 fps incl. end key.
// ---------------------------------------------------------------------------
const FPS = 30;
function frameTimes(dur) {
  const n = Math.max(1, Math.round(dur * FPS));
  return Array.from({ length: n + 1 }, (_, i) => (i * dur) / n);
}
function snapshot(metrics) {
  computeFK();
  return {
    quat: new Map(JOINTS.map((j) => [j, locals.quat[j].clone()])),
    hipsPos: locals.pos[HIPS].clone(),
    gun: metrics?.gun ?? null,
    metrics: metrics ?? null,
    jointsWorld: new Map(JOINTS.map((j) => [j, wp(j).clone()])),
  };
}

const WEAPON_YAW = -18; // chest bladed toward weapon side
function buildDerived({ source, leanAdd = 0, name, yawScale = 1, stab = {}, start = 0, end = null }) {
  const src = sourceClips.get(source);
  const e = end ?? src.dur;
  const dur = e - start;
  const frames = [];
  for (const t of frameTimes(dur)) {
    locals = sampleSourceLocals(source, start + t);
    applySpinePose({
      leanDeg: leanAdd,
      absoluteYawDeg: WEAPON_YAW * yawScale,
      headLeanDeg: -leanAdd * 0.7,
      headYawDeg: -WEAPON_YAW * 0.55 * yawScale,
    });
    applyClavicles({ leftDeg: HOLD.clavicleLeft, rightDeg: HOLD.clavicleRight });
    const metrics = poseWeaponArms(stab);
    frames.push(snapshot(metrics));
  }
  return { name, dur, frames };
}

// Verbatim resample of a source clip (Sprint: natural free-arm swing kept).
function buildVerbatim({ source, name }) {
  const { dur } = sourceClips.get(source);
  const frames = [];
  for (const t of frameTimes(dur)) {
    locals = sampleSourceLocals(source, t);
    frames.push(snapshot(null));
  }
  return { name, dur, frames };
}

function blendLocals(a, b, u) {
  const out = { quat: [], pos: [] };
  for (let i = 0; i < a.quat.length; i++) {
    out.quat.push(a.quat[i].clone().slerp(b.quat[i], u));
    out.pos.push(a.pos[i].clone().lerp(b.pos[i], u));
  }
  return out;
}

function buildSlide() {
  // Compose the source Slide_Start / Slide_Loop / Slide_Exit mocap into one
  // clip: entry drop, a held low loop segment, and the rise-out, joined with
  // short crossfades. The runtime time-scales it into the 0.72 s slide timer.
  const segs = [
    { source: 'Slide_Start', from: 0.0, to: 0.72 },
    { source: 'Slide_Loop', from: 0.25, to: 0.95 },
    { source: 'Slide_Exit', from: 0.02, to: 0.47 },
  ];
  const XFADE = 0.12;
  const starts = [0];
  for (let i = 1; i < segs.length; i++)
    starts.push(starts[i - 1] + (segs[i - 1].to - segs[i - 1].from) - XFADE);
  const dur = starts[segs.length - 1] + (segs[segs.length - 1].to - segs[segs.length - 1].from);
  const frames = [];
  for (const t of frameTimes(dur)) {
    let si = segs.length - 1;
    while (si > 0 && t < starts[si]) si--;
    locals = sampleSourceLocals(segs[si].source, segs[si].from + (t - starts[si]));
    if (si + 1 < segs.length && t > starts[si + 1]) {
      const u = (t - starts[si + 1]) / XFADE;
      const next = sampleSourceLocals(
        segs[si + 1].source,
        segs[si + 1].from + (t - starts[si + 1]),
      );
      locals = blendLocals(locals, next, u);
    }
    applySpinePose({
      leanDeg: 0,
      absoluteYawDeg: WEAPON_YAW * 0.5,
      headLeanDeg: 0,
      headYawDeg: -WEAPON_YAW * 0.3,
    });
    applyClavicles({ leftDeg: HOLD.clavicleLeft, rightDeg: HOLD.clavicleRight });
    const metrics = poseWeaponArms({ pitch: 0.4, yaw: 0.7 });
    frames.push(snapshot(metrics));
  }
  return { name: 'Slide', dur, frames };
}

// ---------------------------------------------------------------------------
// Build all clips
// ---------------------------------------------------------------------------
measureRefHold();
const clips = [
  buildDerived({ source: 'Idle_Loop', leanAdd: 2, name: 'Idle' }),
  buildDerived({ source: 'Walk_Loop', leanAdd: 4, name: 'Walk' }),
  buildDerived({ source: 'Jog_Fwd_Loop', leanAdd: 6, name: 'Run' }),
  buildVerbatim({ source: 'Sprint_Loop', name: 'Sprint' }),
  buildVerbatim({ source: 'Idle_Loop', name: 'IdleUnarmed' }),
  buildDerived({ source: 'Walk_L_Loop', leanAdd: 2, name: 'WalkLeft' }),
  buildDerived({ source: 'Walk_R_Loop', leanAdd: 2, name: 'WalkRight' }),
  buildDerived({ source: 'Walk_Bwd_Loop', leanAdd: 2, name: 'WalkBack' }),
  buildDerived({ source: 'Walk_Bwd_L_Loop', leanAdd: 2, name: 'WalkBackLeft' }),
  buildDerived({ source: 'Walk_Bwd_R_Loop', leanAdd: 2, name: 'WalkBackRight' }),
  buildDerived({ source: 'Walk_Fwd_L_Loop', leanAdd: 2, name: 'WalkFwdLeft' }),
  buildDerived({ source: 'Walk_Fwd_R_Loop', leanAdd: 2, name: 'WalkFwdRight' }),
  buildVerbatim({ source: 'Dance_Loop', name: 'Dance' }),
  buildDerived({ source: 'Crouch_Idle_Loop', leanAdd: 2, yawScale: 0.8, name: 'CrouchIdle' }),
  buildDerived({ source: 'Crouch_Fwd_Loop', leanAdd: 3, yawScale: 0.8, name: 'CrouchWalk' }),
  buildSlide(),
  buildDerived({ source: 'BK_Jump', leanAdd: 4, yawScale: 0.8, start: 0, end: 0.55, name: 'Jump' }),
  buildDerived({ source: 'Jump_Loop', leanAdd: 4, yawScale: 0.8, name: 'Fall' }),
];

// ---------------------------------------------------------------------------
// Grounding correction: lift each grounded clip's hips by the smallest
// amount that keeps the boot soles (toe/heel corners in foot space) at or
// above y=0, so feet never sink through the floor in any pose.
// ---------------------------------------------------------------------------
function liftGroundedClips() {
  const saved0 = locals;
  locals = restLocals();
  computeFK();
  const hipsParentWorldInv = worldQuat[parent[HIPS]].clone().invert();
  const hipsParentScale = cumScale[parent[HIPS]];
  locals = saved0;
  // Sole corners measured in foot-bone space at the flat bind pose.
  const savedLocals = locals;
  locals = restLocals();
  computeFK();
  const soleOffsets = {};
  for (const side of ['Left', 'Right']) {
    const ankle = wp(B(side + 'Foot')).clone();
    const toe = wp(B(side + 'ToeBase')).clone();
    const fwdH = toe.clone().sub(ankle);
    fwdH.y = 0;
    fwdH.normalize();
    const inv = worldQuat[B(side + 'Foot')].clone().invert();
    const corner = (worldPt) => worldPt.clone().sub(ankle).applyQuaternion(inv);
    // Sole plane at the bind pose: the toe (ball) joint sits just above
    // the sole, and the heel shares that height when the foot is flat.
    const soleY = toe.y - 0.006;
    const toeTip = toe.clone().addScaledVector(fwdH, 0.07);
    toeTip.y = soleY;
    const toeBase = toe.clone();
    toeBase.y = soleY;
    const heelSole = ankle.clone().addScaledVector(fwdH, -0.085);
    heelSole.y = soleY;
    const midSole = ankle.clone().addScaledVector(fwdH, 0.05);
    midSole.y = soleY;
    soleOffsets[side] = [corner(toeTip), corner(toeBase), corner(heelSole), corner(midSole)];
  }
  locals = savedLocals;
  for (const clip of clips) {
    if (clip.name === 'Jump' || clip.name === 'Fall') continue;
    for (const frame of clip.frames) {
      locals = {
        quat: restQuat.map((q) => q.clone()),
        pos: restPos.map((p) => p.clone()),
      };
      for (const [j, q] of frame.quat) locals.quat[j].copy(q);
      locals.pos[HIPS].copy(frame.hipsPos);
      computeFK();
      let minY = Infinity;
      for (const side of ['Left', 'Right']) {
        const ankleW = wp(B(side + 'Foot'));
        const q = worldQuat[B(side + 'Foot')];
        for (const off of soleOffsets[side]) {
          const c = off.clone().applyQuaternion(q).add(ankleW);
          minY = Math.min(minY, c.y);
        }
      }
      if (minY < -0.002) {
        const lift = Math.min(-minY - 0.002, 0.03);
        const localDelta = new THREE.Vector3(0, lift, 0)
          .applyQuaternion(hipsParentWorldInv)
          .divideScalar(hipsParentScale);
        frame.hipsPos.add(localDelta);
        for (const p of frame.jointsWorld.values()) p.y += lift;
      }
    }
  }
  locals = savedLocals;
}
liftGroundedClips();

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------
function reportMetrics() {
  console.log(
    'character basis  FWD',
    FWD.toArray()
      .map((v) => v.toFixed(2))
      .join(','),
    ' ANKLE_H',
    ANKLE_H.toFixed(3),
    ' HIPS_STAND_Y',
    HIPS_STAND_Y.toFixed(3),
  );
  console.log(
    `segments upperArm ${UPPER_ARM.toFixed(3)} foreArm ${FORE_ARM.toFixed(3)} thigh ${THIGH.toFixed(3)} shin ${SHIN.toFixed(3)}`,
  );
  for (const clip of clips) {
    let maxReach = 0;
    let minBend = 180;
    let minToeY = Infinity;
    for (const f of clip.frames) {
      const m = f.metrics;
      if (!m) continue;
      for (const arm of [m.rightArm, m.leftArm]) {
        if (arm) {
          maxReach = Math.max(maxReach, arm.reachErr);
          minBend = Math.min(minBend, arm.bend);
        }
      }
      if (m.legs) {
        for (const leg of Object.values(m.legs)) {
          maxReach = Math.max(maxReach, leg.reachErr);
          minBend = Math.min(minBend, leg.bend);
        }
        for (const toe of ['LeftToeBase', 'RightToeBase']) {
          const p = f.jointsWorld.get(B(toe));
          const c = fromWorld(p);
          if (!['CrouchWalk', 'CrouchIdle'].includes(clip.name) || c.y < 0.05)
            minToeY = Math.min(minToeY, c.y);
        }
      }
    }
    console.log(
      `${clip.name.padEnd(11)} dur ${clip.dur.toFixed(2)}s frames ${clip.frames.length} maxIKreachErr ${(maxReach * 1000).toFixed(1)}mm minBend ${minBend.toFixed(0)}deg minToeY ${Number.isFinite(minToeY) ? minToeY.toFixed(3) : 'n/a'}`,
    );
  }
  const idle0 = clips.find((c) => c.name === 'Idle').frames[0];
  console.log(
    'Idle[0] gunOrigin(char)',
    fromWorld(idle0.gun.gunOrigin),
    'wristR->gripLineErr mm',
    (idle0.gun.wristR.distanceTo(idle0.gun.grip) * 1000).toFixed(0),
    'wristL->fore mm',
    (idle0.gun.wristL.distanceTo(idle0.gun.fore) * 1000).toFixed(0),
  );
}

// ---------------------------------------------------------------------------
// Weapon socket: tune local transform from the authored Idle hold pose
// ---------------------------------------------------------------------------
function buildSocketNode() {
  const idleFrame = clips.find((c) => c.name === 'Idle').frames[0];
  const handIdx = B('RightHand');
  locals = { quat: restQuat.map((q) => q.clone()), pos: restPos.map((p) => p.clone()) };
  for (const [j, q] of idleFrame.quat) locals.quat[j].copy(q);
  locals.pos[HIPS].copy(idleFrame.hipsPos);
  computeFK();
  const handWorld = new THREE.Matrix4().compose(
    wp(handIdx),
    worldQuat[handIdx],
    new THREE.Vector3(cumScale[handIdx], cumScale[handIdx], cumScale[handIdx]),
  );
  const gun = idleFrame.gun;
  const zAxis = gun.dir.clone().normalize();
  const yAxis = UP.clone().addScaledVector(zAxis, -UP.dot(zAxis)).normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  const desired = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  desired.setPosition(gun.gunOrigin);
  const local = handWorld.clone().invert().multiply(desired);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  local.decompose(pos, quat, scale);
  // self-check
  const backWorld = handWorld.clone().multiply(local);
  const checkPos = new THREE.Vector3().setFromMatrixPosition(backWorld);
  console.log(
    `socket local scale ${scale.x.toFixed(1)} checkPosErr ${(checkPos.distanceTo(gun.gunOrigin) * 1000).toFixed(2)}mm`,
  );
  return {
    name: 'weapon_socket',
    translation: pos.toArray(),
    rotation: quat.toArray(),
    scale: scale.toArray(),
  };
}

// ---------------------------------------------------------------------------
// GLB writing: append new animation accessors to the binary chunk
// ---------------------------------------------------------------------------
function buildGlb() {
  const socketNode = buildSocketNode();
  const socketIdx = json.nodes.length;
  json.nodes.push(socketNode);
  const handIdx = B('RightHand');
  json.nodes[handIdx].children = [...(json.nodes[handIdx].children ?? []), socketIdx];

  const appended = [];
  let appendLen = 0;
  const align4 = (n) => (n + 3) & ~3;
  function appendFloats(arr) {
    const byteLen = arr.length * 4;
    const offset = align4(appendLen);
    appended.push({ offset, data: arr });
    appendLen = offset + byteLen;
    return { offset, byteLen };
  }
  const animations = [];
  for (const clip of clips) {
    const times = new Float32Array(clip.frames.length);
    clip.frames.forEach((f, i) => {
      times[i] = (i * clip.dur) / (clip.frames.length - 1);
    });
    const timeAcc = json.accessors.length;
    const tv = appendFloats(times);
    json.bufferViews.push({ buffer: 0, byteOffset: binLen + tv.offset, byteLength: tv.byteLen });
    json.accessors.push({
      bufferView: json.bufferViews.length - 1,
      componentType: 5126,
      count: times.length,
      type: 'SCALAR',
      min: [0],
      max: [clip.dur],
    });
    const channels = [];
    const samplers = [];
    const addTrack = (nodeIdx, path, makeValues) => {
      const values = makeValues();
      const accIdx = json.accessors.length;
      const v = appendFloats(values);
      json.bufferViews.push({ buffer: 0, byteOffset: binLen + v.offset, byteLength: v.byteLen });
      let min = null,
        max = null;
      if (path === 'translation') {
        min = [Infinity, Infinity, Infinity];
        max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < values.length; i += 3)
          for (let c = 0; c < 3; c++) {
            min[c] = Math.min(min[c], values[i + c]);
            max[c] = Math.max(max[c], values[i + c]);
          }
      }
      json.accessors.push({
        bufferView: json.bufferViews.length - 1,
        componentType: 5126,
        count: values.length / (path === 'rotation' ? 4 : 3),
        type: path === 'rotation' ? 'VEC4' : 'VEC3',
        ...(min ? { min, max } : {}),
      });
      samplers.push({ input: timeAcc, output: accIdx, interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node: nodeIdx, path } });
    };
    for (const j of JOINTS) {
      addTrack(j, 'rotation', () => {
        const out = new Float32Array(clip.frames.length * 4);
        let prev = null;
        clip.frames.forEach((f, i) => {
          const q = f.quat.get(j).clone().normalize();
          if (prev && q.dot(prev) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
          prev = q.clone();
          out.set([q.x, q.y, q.z, q.w], i * 4);
        });
        return out;
      });
    }
    addTrack(HIPS, 'translation', () => {
      const out = new Float32Array(clip.frames.length * 3);
      clip.frames.forEach((f, i) => out.set(f.hipsPos.toArray(), i * 3));
      return out;
    });
    animations.push({ name: clip.name, samplers, channels });
  }
  json.animations = animations;
  json.buffers[0].byteLength = binLen + align4(appendLen);

  const newBin = new Uint8Array(json.buffers[0].byteLength);
  newBin.set(bin.subarray(0, binLen), 0);
  for (const a of appended) {
    newBin.set(
      new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength),
      a.offset + binLen,
    );
  }
  const jsonStr = JSON.stringify(json);
  const jsonPadded = jsonStr + ' '.repeat((4 - (jsonStr.length % 4)) % 4);
  const total = 12 + 8 + jsonPadded.length + 8 + newBin.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonPadded.length, 12);
  out.write('JSON', 16, 'ascii');
  out.write(jsonPadded, 20, 'utf8');
  const binOfs = 20 + jsonPadded.length;
  out.writeUInt32LE(newBin.length, binOfs);
  out.write('BIN\0', binOfs + 4, 'ascii');
  out.set(newBin, binOfs + 8);
  return out;
}

// ---------------------------------------------------------------------------
// Output validation: reparse the generated GLB and verify structure + a
// world-space spot check that the socketed weapon points forward from the
// right hand in the Idle pose.
// ---------------------------------------------------------------------------
function validateGlb(buf) {
  const errors = [];
  const fail = (m) => errors.push(m);
  if (buf.readUInt32LE(0) !== 0x46546c67) fail('bad magic');
  const jsonLen2 = buf.readUInt32LE(12);
  const json2 = JSON.parse(buf.subarray(20, 20 + jsonLen2).toString('utf8'));
  const binOfs2 = 20 + jsonLen2;
  const binLen2 = buf.readUInt32LE(binOfs2);
  const bin2 = buf.subarray(binOfs2 + 8, binOfs2 + 8 + binLen2);
  if (binLen2 !== json2.buffers[0].byteLength)
    fail(`BIN length ${binLen2} != buffers[0].byteLength ${json2.buffers[0].byteLength}`);
  for (const [i, bv] of json2.bufferViews.entries()) {
    if ((bv.byteOffset ?? 0) + bv.byteLength > binLen2) fail(`bufferView ${i} out of range`);
  }
  const elemBytes = (acc) => COMP_SIZE[acc.componentType] * TYPE_COUNT[acc.type];
  for (const [i, acc] of json2.accessors.entries()) {
    if (acc.bufferView === undefined) continue;
    const bv = json2.bufferViews[acc.bufferView];
    const stride = bv.byteStride ?? elemBytes(acc);
    const need =
      (acc.byteOffset ?? 0) + (acc.count > 0 ? (acc.count - 1) * stride + elemBytes(acc) : 0);
    if (need > bv.byteLength) fail(`accessor ${i} overruns its bufferView`);
  }
  const read2 = (idx) => {
    const acc = json2.accessors[idx];
    const bv = json2.bufferViews[acc.bufferView];
    const size = COMP_SIZE[acc.componentType];
    const n = TYPE_COUNT[acc.type];
    const stride = bv.byteStride ?? n * size;
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const dv = new DataView(bin2.buffer, bin2.byteOffset, bin2.byteLength);
    const out = new Float32Array(acc.count * n);
    for (let i = 0; i < acc.count; i++)
      for (let c = 0; c < n; c++)
        out[i * n + c] = dv.getFloat32(base + i * stride + c * size, true);
    return out;
  };
  const expected = ['Idle', 'Walk', 'Run', 'Sprint', 'CrouchIdle', 'CrouchWalk', 'Slide', 'Jump', 'Fall', 'IdleUnarmed', 'Dance', 'WalkLeft', 'WalkRight', 'WalkBack', 'WalkBackLeft', 'WalkBackRight', 'WalkFwdLeft', 'WalkFwdRight'];
  const names = json2.animations.map((a) => a.name);
  for (const n of expected) if (!names.includes(n)) fail(`missing animation ${n}`);
  for (const anim of json2.animations) {
    for (const ch of anim.channels) {
      const s = anim.samplers[ch.sampler];
      const inCount = json2.accessors[s.input].count;
      const comps = ch.target.path === 'rotation' ? 4 : 3;
      if (json2.accessors[s.output].count !== inCount) fail(`${anim.name} sampler count mismatch`);
      if (json2.accessors[s.output].type !== (ch.target.path === 'rotation' ? 'VEC4' : 'VEC3'))
        fail(`${anim.name} bad accessor type`);
      if (
        comps * inCount !==
        json2.accessors[s.output].count * TYPE_COUNT[json2.accessors[s.output].type]
      )
        fail(`${anim.name} channel size mismatch`);
    }
  }
  const slide = json2.animations.find((a) => a.name === 'Slide');
  const slideDur = json2.accessors[slide.samplers[0].input].max[0];
  if (slideDur < 1.3 || slideDur > 2.0) fail(`Slide duration ${slideDur} outside composed range`);
  const socketIdx = json2.nodes.findIndex((n) => n.name === 'weapon_socket');
  if (socketIdx < 0) fail('weapon_socket node missing');
  else {
    const handIdx = json2.nodes.findIndex((n) => n.name === 'hand_r');
    if (!(json2.nodes[handIdx].children ?? []).includes(socketIdx))
      fail('weapon_socket is not a child of RightHand');
    const sc = json2.nodes[socketIdx].scale?.[0] ?? 0;
    if (Math.abs(sc - 1) > 0.05) fail(`weapon_socket scale ${sc} != ~1`);
  }
  // FK spot check on Idle frame 0.
  const idle = json2.animations.find((a) => a.name === 'Idle');
  const frameLocals = { quat: restQuat.map((q) => q.clone()), pos: restPos.map((p) => p.clone()) };
  for (const ch of idle.channels) {
    const vals = read2(idle.samplers[ch.sampler].output);
    if (ch.target.path === 'rotation') frameLocals.quat[ch.target.node].fromArray(vals, 0);
    else frameLocals.pos[ch.target.node].fromArray(vals, 0);
  }
  const saved = locals;
  locals = frameLocals;
  computeFK();
  const handPos = wp(B('RightHand')).clone();
  const handWorld = new THREE.Matrix4().compose(
    handPos,
    worldQuat[B('RightHand')],
    new THREE.Vector3(cumScale[B('RightHand')], cumScale[B('RightHand')], cumScale[B('RightHand')]),
  );
  const sock = json2.nodes[socketIdx];
  const sockLocal = new THREE.Matrix4().compose(
    new THREE.Vector3().fromArray(sock.translation),
    new THREE.Quaternion().fromArray(sock.rotation),
    new THREE.Vector3().fromArray(sock.scale),
  );
  const gunWorld = handWorld.clone().multiply(sockLocal);
  const gunPos = new THREE.Vector3().setFromMatrixPosition(gunWorld);
  const gunZ = new THREE.Vector3(0, 0, 1).transformDirection(gunWorld);
  const aimErr = Math.acos(THREE.MathUtils.clamp(gunZ.dot(FWD), -1, 1)) / DEG;
  if (gunPos.distanceTo(handPos) > 0.12)
    fail(`socket origin ${gunPos.distanceTo(handPos).toFixed(3)}m from hand`);
  if (aimErr > 25) fail(`gun aim error ${aimErr.toFixed(1)}deg`);
  locals = saved;
  computeFK();
  if (errors.length) throw new Error('GLB validation failed:\n - ' + errors.join('\n - '));
  console.log(
    `GLB validation passed (socket ${gunPos.distanceTo(handPos).toFixed(3)}m from hand, aim err ${aimErr.toFixed(1)}deg)`,
  );
}

reportMetrics();
const outBuf = buildGlb();
validateGlb(outBuf);
if (checkOnly) {
  const existing = readFileSync(outputPath);
  const same = existing.equals(outBuf);
  console.log(
    `--check ${outputPath}: ${same ? 'MATCHES generated output' : 'DIFFERS from generated output'} (${outBuf.length} bytes generated, ${existing.length} on disk)`,
  );
  if (!same) process.exitCode = 1;
} else {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, outBuf);
  console.log(`wrote ${outputPath} (${(outBuf.length / 1024).toFixed(0)} KiB)`);
}
if (dumpPath) {
  const dump = { clips: {} };
  for (const clip of clips) {
    dump.clips[clip.name] = clip.frames.map((f, i) => ({
      t: (i * clip.dur) / (clip.frames.length - 1),
      joints: Object.fromEntries(
        JOINTS.map((j) => [json.nodes[j].name, f.jointsWorld.get(j).toArray()]),
      ),
      gun: f.gun
        ? {
            origin: f.gun.gunOrigin.toArray(),
            dir: f.gun.dir.toArray(),
            grip: f.gun.grip.toArray(),
            fore: f.gun.fore.toArray(),
          }
        : null,
    }));
  }
  writeFileSync(dumpPath, JSON.stringify(dump));
  console.log(`dumped poses to ${dumpPath}`);
}
