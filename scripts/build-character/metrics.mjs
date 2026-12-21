// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------
export function reportMetrics(rig, clips) {
  console.log(
    'character basis  rig.FWD',
    rig.FWD.toArray()
      .map((v) => v.toFixed(2))
      .join(','),
    ' rig.ANKLE_H',
    rig.ANKLE_H.toFixed(3),
    ' rig.HIPS_STAND_Y',
    rig.HIPS_STAND_Y.toFixed(3),
  );
  console.log(
    `segments upperArm ${rig.UPPER_ARM.toFixed(3)} foreArm ${rig.FORE_ARM.toFixed(3)} thigh ${rig.THIGH.toFixed(3)} shin ${rig.SHIN.toFixed(3)}`,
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
          const p = f.jointsWorld.get(rig.B(toe));
          const c = rig.fromWorld(p);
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
    rig.fromWorld(idle0.gun.gunOrigin),
    'wristR->gripLineErr mm',
    (idle0.gun.wristR.distanceTo(idle0.gun.grip) * 1000).toFixed(0),
    'wristL->fore mm',
    (idle0.gun.wristL.distanceTo(idle0.gun.fore) * 1000).toFixed(0),
  );
}
