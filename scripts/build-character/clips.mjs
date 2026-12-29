import * as THREE from 'three';
import { HOLD, measureRefHold, poseWeaponArms } from './weaponPose.mjs';

// ---------------------------------------------------------------------------
// Clip builders. Each returns {dur, frames: [{quat: Map idx->Quaternion,
// hipsPos: Vector3, gun?, metrics}]} sampled at 30 fps incl. end key.
// ---------------------------------------------------------------------------
const FPS = 30;
function frameTimes(dur) {
  const n = Math.max(1, Math.round(dur * FPS));
  return Array.from({ length: n + 1 }, (_, i) => (i * dur) / n);
}
function snapshot(rig, metrics) {
  rig.computeFK();
  return {
    quat: new Map(rig.JOINTS.map((j) => [j, rig.locals.quat[j].clone()])),
    hipsPos: rig.locals.pos[rig.HIPS].clone(),
    gun: metrics?.gun ?? null,
    metrics: metrics ?? null,
    jointsWorld: new Map(rig.JOINTS.map((j) => [j, rig.wp(j).clone()])),
  };
}

const WEAPON_YAW = -18; // chest bladed toward weapon side
function buildDerived(
  rig,
  { source, leanAdd = 0, name, yawScale = 1, stab = {}, start = 0, end = null },
) {
  const src = rig.sourceClips.get(source);
  const e = end ?? src.dur;
  const dur = e - start;
  const frames = [];
  for (const t of frameTimes(dur)) {
    rig.locals = rig.sampleSourceLocals(source, start + t);
    rig.applySpinePose({
      leanDeg: leanAdd,
      absoluteYawDeg: WEAPON_YAW * yawScale,
      headLeanDeg: -leanAdd * 0.7,
      headYawDeg: -WEAPON_YAW * 0.55 * yawScale,
    });
    rig.applyClavicles({ leftDeg: HOLD.clavicleLeft, rightDeg: HOLD.clavicleRight });
    const metrics = poseWeaponArms(rig, stab);
    frames.push(snapshot(rig, metrics));
  }
  return { name, dur, frames };
}

// Verbatim resample of a source clip (Sprint: natural free-arm swing kept).
function buildVerbatim(rig, { source, name }) {
  const { dur } = rig.sourceClips.get(source);
  const frames = [];
  for (const t of frameTimes(dur)) {
    rig.locals = rig.sampleSourceLocals(source, t);
    frames.push(snapshot(rig, null));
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

function buildSlide(rig) {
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
    rig.locals = rig.sampleSourceLocals(segs[si].source, segs[si].from + (t - starts[si]));
    if (si + 1 < segs.length && t > starts[si + 1]) {
      const u = (t - starts[si + 1]) / XFADE;
      const next = rig.sampleSourceLocals(
        segs[si + 1].source,
        segs[si + 1].from + (t - starts[si + 1]),
      );
      rig.locals = blendLocals(rig.locals, next, u);
    }
    rig.applySpinePose({
      leanDeg: 0,
      absoluteYawDeg: WEAPON_YAW * 0.5,
      headLeanDeg: 0,
      headYawDeg: -WEAPON_YAW * 0.3,
    });
    rig.applyClavicles({ leftDeg: HOLD.clavicleLeft, rightDeg: HOLD.clavicleRight });
    const metrics = poseWeaponArms(rig, { pitch: 0.4, yaw: 0.7 });
    frames.push(snapshot(rig, metrics));
  }
  return { name: 'Slide', dur, frames };
}

// ---------------------------------------------------------------------------

export function buildAllClips(rig) {
  measureRefHold(rig);
  return [
    buildDerived(rig, { source: 'Idle_Loop', leanAdd: 2, name: 'Idle' }),
    buildDerived(rig, { source: 'Walk_Loop', leanAdd: 4, name: 'Walk' }),
    buildDerived(rig, { source: 'Jog_Fwd_Loop', leanAdd: 6, name: 'Run' }),
    buildVerbatim(rig, { source: 'Sprint_Loop', name: 'Sprint' }),
    buildVerbatim(rig, { source: 'Idle_Loop', name: 'IdleUnarmed' }),
    buildDerived(rig, { source: 'Walk_L_Loop', leanAdd: 2, name: 'WalkLeft' }),
    buildDerived(rig, { source: 'Walk_R_Loop', leanAdd: 2, name: 'WalkRight' }),
    buildDerived(rig, { source: 'Walk_Bwd_Loop', leanAdd: 2, name: 'WalkBack' }),
    buildDerived(rig, { source: 'Walk_Bwd_L_Loop', leanAdd: 2, name: 'WalkBackLeft' }),
    buildDerived(rig, { source: 'Walk_Bwd_R_Loop', leanAdd: 2, name: 'WalkBackRight' }),
    buildDerived(rig, { source: 'Walk_Fwd_L_Loop', leanAdd: 2, name: 'WalkFwdLeft' }),
    buildDerived(rig, { source: 'Walk_Fwd_R_Loop', leanAdd: 2, name: 'WalkFwdRight' }),
    buildVerbatim(rig, { source: 'Dance_Loop', name: 'Dance' }),
    buildDerived(rig, {
      source: 'Crouch_Idle_Loop',
      leanAdd: 2,
      yawScale: 0.8,
      name: 'CrouchIdle',
    }),
    buildDerived(rig, { source: 'Crouch_Fwd_Loop', leanAdd: 3, yawScale: 0.8, name: 'CrouchWalk' }),
    buildSlide(rig),
    buildDerived(rig, {
      source: 'BK_Jump',
      leanAdd: 4,
      yawScale: 0.8,
      start: 0,
      end: 0.55,
      name: 'Jump',
    }),
    buildDerived(rig, { source: 'Jump_Loop', leanAdd: 4, yawScale: 0.8, name: 'Fall' }),
  ];
}

export function liftGroundedClips(rig, clips) {
  const saved0 = rig.locals;
  rig.locals = rig.restLocals();
  rig.computeFK();
  const hipsParentWorldInv = rig.worldQuat[rig.parent[rig.HIPS]].clone().invert();
  const hipsParentScale = rig.cumScale[rig.parent[rig.HIPS]];
  rig.locals = saved0;
  // Sole corners measured in foot-bone space at the flat bind pose.
  const savedLocals = rig.locals;
  rig.locals = rig.restLocals();
  rig.computeFK();
  const soleOffsets = {};
  for (const side of ['Left', 'Right']) {
    const ankle = rig.wp(rig.B(side + 'Foot')).clone();
    const toe = rig.wp(rig.B(side + 'ToeBase')).clone();
    const fwdH = toe.clone().sub(ankle);
    fwdH.y = 0;
    fwdH.normalize();
    const inv = rig.worldQuat[rig.B(side + 'Foot')].clone().invert();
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
  rig.locals = savedLocals;
  for (const clip of clips) {
    if (clip.name === 'Jump' || clip.name === 'Fall') continue;
    for (const frame of clip.frames) {
      rig.locals = {
        quat: rig.restQuat.map((q) => q.clone()),
        pos: rig.restPos.map((p) => p.clone()),
      };
      for (const [j, q] of frame.quat) rig.locals.quat[j].copy(q);
      rig.locals.pos[rig.HIPS].copy(frame.hipsPos);
      rig.computeFK();
      let minY = Infinity;
      for (const side of ['Left', 'Right']) {
        const ankleW = rig.wp(rig.B(side + 'Foot'));
        const q = rig.worldQuat[rig.B(side + 'Foot')];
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
  rig.locals = savedLocals;
}
