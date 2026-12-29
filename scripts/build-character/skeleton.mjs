import * as THREE from 'three';

export const arcQuat = (fromDir, toDir) =>
  new THREE.Quaternion().setFromUnitVectors(fromDir.clone().normalize(), toDir.clone().normalize());
export const axisAngle = (axis, rad) =>
  new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), rad);
export const DEG = Math.PI / 180;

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
for (const [side, suf] of [
  ['Left', 'l'],
  ['Right', 'r'],
]) {
  for (const [finger, ual] of [
    ['Index', 'index'],
    ['Middle', 'middle'],
    ['Ring', 'ring'],
    ['Pinky', 'pinky'],
  ]) {
    for (let s = 1; s <= 4; s++)
      BONE_MAP[`${side}Hand${finger}${s}`] =
        s <= 3 ? `${ual}_0${s}_${suf}` : `${ual}_04_leaf_${suf}`;
  }
  for (let s = 1; s <= 3; s++) BONE_MAP[`${side}HandThumb${s}`] = `thumb_0${s}_${suf}`;
}

/**
 * Skeleton rig: GLB hierarchy, forward kinematics, source-clip sampling,
 * reference measurements, two-bone IK, and spine/clavicle posing. All
 * mutable build state (current locals, world transforms) lives here.
 */
export class SkeletonRig {
  wp = (idx) => this.worldPos[idx];
  B = (name) => this.byName.get(BONE_MAP[name] ?? name);
  toWorld = (x, y, s) =>
    this.ORIGIN.clone()
      .addScaledVector(this.RIGHT, x)
      .addScaledVector(this.UP, y)
      .addScaledVector(this.FWD, s);
  fromWorld = (v) => {
    const d = v.clone().sub(this.ORIGIN);
    return { x: d.dot(this.RIGHT), y: d.dot(this.UP), s: d.dot(this.FWD) };
  };

  // ---------------------------------------------------------------------------

  constructor(json, bin, binView, binLen, readAccessor) {
    this.json = json;
    this.bin = bin;
    this.binView = binView;
    this.binLen = binLen;
    this.readAccessor = readAccessor;
    this.nodeCount = this.json.nodes.length;
    this.parent = new Array(this.nodeCount).fill(-1);
    this.children = this.json.nodes.map((n) => n.children ?? []);
    this.children.forEach((kids, i) => kids.forEach((k) => (this.parent[k] = i)));
    this.topo = [];
    const walk = (i) => {
      this.topo.push(i);
      this.children[i].forEach(walk);
    };
    walk(this.json.scenes[0].nodes[0]);
    this.restPos = this.json.nodes.map((n) =>
      new THREE.Vector3().fromArray(n.translation ?? [0, 0, 0]),
    );
    this.restQuat = this.json.nodes.map((n) =>
      n.rotation ? new THREE.Quaternion().fromArray(n.rotation) : new THREE.Quaternion(),
    );
    this.restScale = this.json.nodes.map((n) =>
      new THREE.Vector3().fromArray(n.scale ?? [1, 1, 1]),
    );
    this.byName = new Map(this.json.nodes.map((n, i) => [n.name, i]));
    this.JOINTS = this.json.skins[0].joints;
    this.HIPS = this.B('Hips');
    this.worldPos = Array.from({ length: this.nodeCount }, () => new THREE.Vector3());
    this.worldQuat = Array.from({ length: this.nodeCount }, () => new THREE.Quaternion());
    this.cumScale = new Float32Array(this.nodeCount).fill(1);
    this.sourceClips = new Map();
    for (const anim of this.json.animations) {
      const chans = new Map();
      for (const ch of anim.channels) {
        const s = anim.samplers[ch.sampler];
        chans.set(ch.target.node + ':' + ch.target.path, {
          times: this.readAccessor(s.input),
          values: this.readAccessor(s.output),
        });
      }
      let dur = 0;
      for (const c of chans.values()) dur = Math.max(dur, c.times[c.times.length - 1]);
      this.sourceClips.set(anim.name, { chans, dur });
    }
    this.locals = this.restLocals();
    this.computeFK();
    this.toeL = this.wp(this.B('LeftToeBase')).clone();
    this.toeR = this.wp(this.B('RightToeBase')).clone();
    this.footL0 = this.wp(this.B('LeftFoot')).clone();
    this.footR0 = this.wp(this.B('RightFoot')).clone();
    this.FWD = this.toeL.clone().sub(this.footL0).add(this.toeR.clone().sub(this.footR0));
    this.FWD.y = 0;
    this.FWD.normalize(); // character forward (faces -Z in GLB space)
    this.UP = new THREE.Vector3(0, 1, 0);
    this.RIGHT = new THREE.Vector3().crossVectors(this.FWD, this.UP).normalize(); // character right
    this.ANKLE_H = (this.footL0.y + this.footR0.y) / 2;
    const segLen = (a, b) => this.wp(this.B(a)).distanceTo(this.wp(this.B(b)));
    this.UPPER_ARM = segLen('LeftArm', 'LeftForeArm');
    this.FORE_ARM = segLen('LeftForeArm', 'LeftHand');
    this.THIGH = segLen('LeftUpLeg', 'LeftLeg');
    this.SHIN = segLen('LeftLeg', 'LeftFoot');

    this.locals = this.sampleSourceLocals('Idle_Loop', 0);
    this.computeFK();
    this.ORIGIN = new THREE.Vector3(this.wp(this.HIPS).x, 0, this.wp(this.HIPS).z);
    this.HIPS_STAND_Y = this.wp(this.HIPS).y;
    this.measureClavicleSigns();
  }

  computeFK() {
    for (const i of this.topo) {
      const p = this.parent[i];
      if (p < 0) {
        this.cumScale[i] = this.restScale[i].x;
        this.worldQuat[i].copy(this.locals.quat[i]);
        this.worldPos[i].copy(this.locals.pos[i]);
      } else {
        this.cumScale[i] = this.cumScale[p] * this.restScale[i].x;
        this.worldQuat[i].copy(this.worldQuat[p]).multiply(this.locals.quat[i]);
        this.worldPos[i]
          .copy(this.locals.pos[i])
          .multiplyScalar(this.cumScale[p])
          .applyQuaternion(this.worldQuat[p])
          .add(this.worldPos[p]);
      }
    }
  }

  setWorldQuat(idx, qWorld) {
    const p = this.parent[idx];
    this.locals.quat[idx].copy(this.worldQuat[p]).invert().multiply(qWorld).normalize();
    this.computeFK();
  }

  worldToLocalPos(idx, world) {
    const p = this.parent[idx];
    return world
      .clone()
      .sub(this.worldPos[p])
      .divideScalar(this.cumScale[p])
      .applyQuaternion(this.worldQuat[p].clone().invert());
  }

  sampleSourceLocals(clipName, t) {
    const { chans, dur } = this.sourceClips.get(clipName);
    const tt = dur > 0 ? ((t % dur) + dur) % dur : 0;
    const quats = this.restQuat.map((q) => q.clone());
    const poss = this.restPos.map((p) => p.clone());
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

  restLocals() {
    return { quat: this.restQuat.map((q) => q.clone()), pos: this.restPos.map((p) => p.clone()) };
  }

  solveIK(rootIdx, midIdx, endIdx, target, poleDir) {
    this.computeFK();
    const a = this.wp(rootIdx).clone();
    const l1 = a.distanceTo(this.wp(midIdx));
    const l2 = this.wp(midIdx).distanceTo(this.wp(endIdx));
    const toTarget = target.clone().sub(a);
    let dist = toTarget.length();
    const maxDist = l1 + l2 - 0.001;
    const clamped =
      dist > maxDist ? a.clone().addScaledVector(toTarget.normalize(), maxDist) : target.clone();
    dist = Math.min(dist, maxDist);
    const dir = clamped.clone().sub(a).normalize();
    const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    let pole = poleDir.clone().addScaledVector(dir, -poleDir.clone().dot(dir));
    if (pole.lengthSq() < 1e-6) pole = this.UP.clone().cross(dir);
    pole.normalize();
    const mid = a
      .clone()
      .addScaledVector(dir, l1 * cosA)
      .addScaledVector(pole, l1 * Math.sqrt(1 - cosA * cosA));
    const seg1 = mid.clone().sub(a).normalize();
    const seg2 = clamped.clone().sub(mid).normalize();

    const dir1Now = this.wp(midIdx).clone().sub(a).normalize();
    this.setWorldQuat(rootIdx, arcQuat(dir1Now, seg1).multiply(this.worldQuat[rootIdx]));
    const dir2Now = this.wp(endIdx).clone().sub(this.wp(midIdx)).normalize();
    this.setWorldQuat(midIdx, arcQuat(dir2Now, seg2).multiply(this.worldQuat[midIdx]));
    this.computeFK();
    const bend = Math.acos(THREE.MathUtils.clamp(seg1.dot(seg2), -1, 1)) / DEG;
    return {
      mid: this.wp(midIdx).clone(),
      end: this.wp(endIdx).clone(),
      seg1,
      seg2,
      bend,
      reachErr: target.distanceTo(this.wp(endIdx)),
    };
  }

  applyWorldDelta(idx, deltaQuat) {
    this.computeFK();
    this.setWorldQuat(idx, deltaQuat.clone().multiply(this.worldQuat[idx]));
  }

  chestYawDeviation() {
    this.computeFK();
    const side = this.wp(this.B('LeftArm'))
      .clone()
      .sub(this.wp(this.B('RightArm')));
    side.y = 0;
    side.normalize();
    // The L-R shoulder line naturally points along character LEFT (-this.RIGHT).
    const LEFT = this.RIGHT.clone().negate();
    const sin = new THREE.Vector3().crossVectors(LEFT, side).dot(this.UP);
    return Math.atan2(sin, LEFT.dot(side)) / DEG;
  }

  applySpinePose({ leanDeg, yawDeg, absoluteYawDeg = null, headLeanDeg = 0, headYawDeg = 0 }) {
    if (absoluteYawDeg !== null) yawDeg = absoluteYawDeg - this.chestYawDeviation();
    const parts = [
      [this.B('Spine'), 0.22],
      [this.B('Spine1'), 0.33],
      [this.B('Spine2'), 0.45],
    ];
    for (const [idx, w] of parts) {
      const d = axisAngle(this.UP, yawDeg * w * DEG).multiply(
        axisAngle(this.RIGHT, -leanDeg * w * DEG),
      );
      this.applyWorldDelta(idx, d);
    }
    this.applyWorldDelta(
      this.B('Neck'),
      axisAngle(this.UP, headYawDeg * DEG).multiply(axisAngle(this.RIGHT, -headLeanDeg * DEG)),
    );
    this.applyWorldDelta(
      this.B('Head'),
      axisAngle(this.UP, headYawDeg * 0.6 * DEG).multiply(
        axisAngle(this.RIGHT, headLeanDeg * 0.4 * DEG),
      ),
    );
  }

  measureClavicleSigns() {
    // Clavicle protraction sign is measured once from the reference pose.
    this.locals = this.sampleSourceLocals('Idle_Loop', 0.35);
    this.computeFK();
    this.clavicleSign = {};
    for (const [side, jointName] of [
      ['left', 'LeftArm'],
      ['right', 'RightArm'],
    ]) {
      const sh = this.B(side === 'left' ? 'LeftShoulder' : 'RightShoulder');
      const j = this.B(jointName);
      const before = this.wp(j).clone();
      const rotated = this.wp(sh)
        .clone()
        .add(
          before
            .clone()
            .sub(this.wp(sh))
            .applyAxisAngle(this.UP, 10 * DEG),
        );
      const deltaS = this.fromWorld(rotated).s - this.fromWorld(before).s;
      this.clavicleSign[side] = deltaS >= 0 ? 1 : -1;
    }
  }

  applyClavicles({ leftDeg, rightDeg }) {
    this.applyWorldDelta(
      this.B('LeftShoulder'),
      axisAngle(this.UP, this.clavicleSign.left * leftDeg * DEG),
    );
    this.applyWorldDelta(
      this.B('RightShoulder'),
      axisAngle(this.UP, this.clavicleSign.right * rightDeg * DEG),
    );
  }
}
