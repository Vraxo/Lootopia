import * as THREE from 'three';
import { COMP_SIZE, TYPE_COUNT } from './gltf.mjs';
import { DEG } from './skeleton.mjs';

// ---------------------------------------------------------------------------
// Weapon socket: tune local transform from the authored Idle hold pose
// ---------------------------------------------------------------------------
function buildSocketNode(rig, clips) {
  const idleFrame = clips.find((c) => c.name === 'Idle').frames[0];
  const handIdx = rig.B('RightHand');
  rig.locals = { quat: rig.restQuat.map((q) => q.clone()), pos: rig.restPos.map((p) => p.clone()) };
  for (const [j, q] of idleFrame.quat) rig.locals.quat[j].copy(q);
  rig.locals.pos[rig.HIPS].copy(idleFrame.hipsPos);
  rig.computeFK();
  const handWorld = new THREE.Matrix4().compose(
    rig.wp(handIdx),
    rig.worldQuat[handIdx],
    new THREE.Vector3(rig.cumScale[handIdx], rig.cumScale[handIdx], rig.cumScale[handIdx]),
  );
  const gun = idleFrame.gun;
  const zAxis = gun.dir.clone().normalize();
  const yAxis = rig.UP.clone().addScaledVector(zAxis, -rig.UP.dot(zAxis)).normalize();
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

export function buildGlb(rig, clips) {
  const socketNode = buildSocketNode(rig, clips);
  const socketIdx = rig.json.nodes.length;
  rig.json.nodes.push(socketNode);
  const handIdx = rig.B('RightHand');
  rig.json.nodes[handIdx].children = [...(rig.json.nodes[handIdx].children ?? []), socketIdx];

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
    const timeAcc = rig.json.accessors.length;
    const tv = appendFloats(times);
    rig.json.bufferViews.push({
      buffer: 0,
      byteOffset: rig.binLen + tv.offset,
      byteLength: tv.byteLen,
    });
    rig.json.accessors.push({
      bufferView: rig.json.bufferViews.length - 1,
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
      const accIdx = rig.json.accessors.length;
      const v = appendFloats(values);
      rig.json.bufferViews.push({
        buffer: 0,
        byteOffset: rig.binLen + v.offset,
        byteLength: v.byteLen,
      });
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
      rig.json.accessors.push({
        bufferView: rig.json.bufferViews.length - 1,
        componentType: 5126,
        count: values.length / (path === 'rotation' ? 4 : 3),
        type: path === 'rotation' ? 'VEC4' : 'VEC3',
        ...(min ? { min, max } : {}),
      });
      samplers.push({ input: timeAcc, output: accIdx, interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node: nodeIdx, path } });
    };
    for (const j of rig.JOINTS) {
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
    addTrack(rig.HIPS, 'translation', () => {
      const out = new Float32Array(clip.frames.length * 3);
      clip.frames.forEach((f, i) => out.set(f.hipsPos.toArray(), i * 3));
      return out;
    });
    animations.push({ name: clip.name, samplers, channels });
  }
  rig.json.animations = animations;
  rig.json.buffers[0].byteLength = rig.binLen + align4(appendLen);

  const newBin = new Uint8Array(rig.json.buffers[0].byteLength);
  newBin.set(rig.bin.subarray(0, rig.binLen), 0);
  for (const a of appended) {
    newBin.set(
      new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength),
      a.offset + rig.binLen,
    );
  }
  const jsonStr = JSON.stringify(rig.json);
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

export function validateGlb(rig, buf) {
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
  const expected = [
    'Idle',
    'Walk',
    'Run',
    'Sprint',
    'CrouchIdle',
    'CrouchWalk',
    'Slide',
    'Jump',
    'Fall',
    'IdleUnarmed',
    'Dance',
    'WalkLeft',
    'WalkRight',
    'WalkBack',
    'WalkBackLeft',
    'WalkBackRight',
    'WalkFwdLeft',
    'WalkFwdRight',
  ];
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
  const frameLocals = {
    quat: rig.restQuat.map((q) => q.clone()),
    pos: rig.restPos.map((p) => p.clone()),
  };
  for (const ch of idle.channels) {
    const vals = read2(idle.samplers[ch.sampler].output);
    if (ch.target.path === 'rotation') frameLocals.quat[ch.target.node].fromArray(vals, 0);
    else frameLocals.pos[ch.target.node].fromArray(vals, 0);
  }
  const saved = rig.locals;
  rig.locals = frameLocals;
  rig.computeFK();
  const handPos = rig.wp(rig.B('RightHand')).clone();
  const handWorld = new THREE.Matrix4().compose(
    handPos,
    rig.worldQuat[rig.B('RightHand')],
    new THREE.Vector3(
      rig.cumScale[rig.B('RightHand')],
      rig.cumScale[rig.B('RightHand')],
      rig.cumScale[rig.B('RightHand')],
    ),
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
  const aimErr = Math.acos(THREE.MathUtils.clamp(gunZ.dot(rig.FWD), -1, 1)) / DEG;
  if (gunPos.distanceTo(handPos) > 0.12)
    fail(`socket origin ${gunPos.distanceTo(handPos).toFixed(3)}m from hand`);
  if (aimErr > 25) fail(`gun aim error ${aimErr.toFixed(1)}deg`);
  rig.locals = saved;
  rig.computeFK();
  if (errors.length) throw new Error('GLB validation failed:\n - ' + errors.join('\n - '));
  console.log(
    `GLB validation passed (socket ${gunPos.distanceTo(handPos).toFixed(3)}m from hand, aim err ${aimErr.toFixed(1)}deg)`,
  );
}
