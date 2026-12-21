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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAllClips, liftGroundedClips } from './build-character/clips.mjs';
import { buildGlb, validateGlb } from './build-character/glb.mjs';
import { loadGlb } from './build-character/gltf.mjs';
import { reportMetrics } from './build-character/metrics.mjs';
import { SkeletonRig } from './build-character/skeleton.mjs';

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

const { json, bin, binView, binLen, readAccessor } = loadGlb(inputPath);
const rig = new SkeletonRig(json, bin, binView, binLen, readAccessor);
const clips = buildAllClips(rig);
liftGroundedClips(rig, clips);
reportMetrics(rig, clips);
const outBuf = buildGlb(rig, clips);
validateGlb(rig, outBuf);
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
        rig.JOINTS.map((j) => [rig.json.nodes[j].name, f.jointsWorld.get(j).toArray()]),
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
