// Physics smoke test: Rapier-backed capsule movement regression checks.
//
// The critical one is #1: while walking over the height field the feet
// must track the rendered ground without popping. (The controller's own snap-to-ground /
// contact nudges used to limit-cycle ±30mm several times a second —
// visible as constant character jitter. Vertical motion is therefore
// resolved analytically in PhysicsWorld.moveBody; this test guards it.)
import { PhysicsWorld } from '../src/game/physics.ts';
import { stormDamageAt, stormRadiusAt } from '../src/game/stormRules.ts';
import { terrainHeightAt, walkHeightAt } from '../src/game/world/terrainHeight.ts';

let failures = 0;
const check = (name: string, cond: boolean, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
  if (!cond) failures++;
};
const approx = (a: number, b: number, eps = 0.02) => Math.abs(a - b) <= eps;

// World: wall box at x in [4.5,5.5], platform cylinder top 0.35 at (0,-8),
// rock cylinder top 1.2 at (-6,0), rotated box at (8,12) yaw 45deg,
// lintel box underside 1.35 at (20,20) (crouch-under / ceiling checks).
const world = PhysicsWorld.create([
  { kind: 'box', x: 5, z: 0, halfX: 0.5, halfZ: 10, yaw: 0, minY: 0, maxY: 3 },
  { kind: 'cylinder', x: 0, z: -8, r: 4, minY: -0.4, maxY: 0.35 },
  { kind: 'cylinder', x: -6, z: 0, r: 1.2, minY: 0, maxY: 1.2 },
  { kind: 'box', x: 8, z: 12, halfX: 1.5, halfZ: 1.5, yaw: Math.PI / 4, minY: 0, maxY: 2 },
  { kind: 'box', x: 20, z: 20, halfX: 2, halfZ: 2, yaw: 0, minY: 1.35, maxY: 2.2 },
  { kind: 'cylinder', x: 30, z: 30, r: 1.125, minY: 1.71, maxY: 4.32 },
]);

// Pre-init fallback grounding: this block runs synchronously, before
// `ready` resolves and the Rapier world exists. Characters must still
// stand on terrain/platforms and bonk ceilings analytically — the
// regression this guards: if WASM init fails in the browser, the old
// collision-free fallback let everyone sink through raised surfaces.
{
  const fb = (pos: any, st: any, vx: number, vz: number, dt = 1 / 60, height = 1.8) =>
    world.moveBody(pos, st, { x: vx, z: vz }, dt, { height });
  const pos = { x: 0, y: 0, z: 0 };
  const st = { velY: 0, grounded: false };
  for (let i = 0; i < 60; i++) fb(pos, st, 0, 4);
  check(
    'fallback: settles and walks on terrain',
    approx(pos.y, terrainHeightAt(pos.x, pos.z) + 0.01, 0.02) && st.grounded,
    `y=${pos.y.toFixed(3)} ground=${terrainHeightAt(pos.x, pos.z).toFixed(3)}`,
  );
  const pos2 = { x: 0, y: 0, z: -13 };
  const st2 = { velY: 0, grounded: true };
  for (let i = 0; i < 96; i++) fb(pos2, st2, 0, 4);
  check(
    'fallback: stands on platform top',
    approx(pos2.y, 0.36, 0.02) && st2.grounded,
    `y=${pos2.y.toFixed(3)}`,
  );
  for (let i = 0; i < 110; i++) fb(pos2, st2, 0, -4);
  check(
    'fallback: walks off platform, lands on terrain',
    approx(pos2.y, 0.01, 0.015) && st2.grounded,
    `y=${pos2.y.toFixed(3)}`,
  );
  const pos3 = { x: 0, y: 0, z: 2 };
  const st3 = { velY: 8.8, grounded: false };
  let apex = 0;
  for (let i = 0; i < 90; i++) {
    fb(pos3, st3, 0, 0);
    apex = Math.max(apex, pos3.y);
  }
  check(
    'fallback: jump apex and landing',
    approx(apex, 1.76, 0.12) && approx(pos3.y, 0.01, 0.015),
    `apex=${apex.toFixed(2)} y=${pos3.y.toFixed(3)}`,
  );
  const pos4 = { x: 20, y: 0.01, z: 20 };
  const st4 = { velY: 8.8, grounded: false };
  let apex4 = 0;
  for (let i = 0; i < 60; i++) {
    fb(pos4, st4, 0, 0, 1 / 60, 1.3);
    apex4 = Math.max(apex4, pos4.y);
  }
  check(
    'fallback: ceiling caps jump',
    apex4 < 0.1 && approx(pos4.y, 0.01, 0.015),
    `apex=${apex4.toFixed(3)} y=${pos4.y.toFixed(3)}`,
  );
}

await world.ready;

const step = (pos: any, st: any, vx: number, vz: number, dt = 1 / 60, height = 1.8) =>
  world.moveBody(pos, st, { x: vx, z: vz }, dt, { height });

// The live Rapier terrain mesh must ground actors at hill height, not at y=0.
{
  const x = 20,
    z = 0;
  const pos = { x, y: 0, z };
  const st = { velY: 0, grounded: false };
  for (let i = 0; i < 60; i++) step(pos, st, 0, 0);
  const expectedY = terrainHeightAt(x, z) + 0.01;
  check(
    'Rapier: grounds on raised terrain mesh',
    terrainHeightAt(x, z) > 0.4 && approx(pos.y, expectedY, 0.02) && st.grounded,
    `y=${pos.y.toFixed(3)} expected=${expectedY.toFixed(3)}`,
  );
  const terrainHit = world.raycast({ x, y: 5, z }, { x: 0, y: -1, z: 0 }, 10);
  check(
    'raycasts: raised terrain blocks shots',
    terrainHit !== null && approx(terrainHit, 5 - terrainHeightAt(x, z), 0.02),
    `hit=${terrainHit?.toFixed(3) ?? 'none'}`,
  );
}

/** Run at constant velocity; track the largest per-frame feet-height
 *  change after the settle window. Returns final pos/state. */
function runFlat(name: string, vx: number, vz: number, start = { x: 0, y: 0, z: 0 }, secs = 3) {
  const pos = { ...start };
  const st = { velY: 0, grounded: true };
  let maxGroundError = 0;
  const frames = Math.round(secs * 60);
  for (let i = 0; i < frames; i++) {
    step(pos, st, vx, vz);
    if (i >= 30) {
      maxGroundError = Math.max(
        maxGroundError,
        Math.abs(pos.y - terrainHeightAt(pos.x, pos.z) - 0.01),
      );
    }
  }
  const expectedY = terrainHeightAt(pos.x, pos.z) + 0.01;
  check(
    `${name}: follows terrain without popping`,
    maxGroundError <= 0.02 && approx(pos.y, expectedY, 0.015) && st.grounded,
    `max ground error=${(maxGroundError * 1000).toFixed(2)}mm endY=${pos.y.toFixed(3)} expected=${expectedY.toFixed(3)}`,
  );
}

runFlat('walk forward', 0, 8);
runFlat('sprint forward', 0, 12.5);
// Clear-ground starts so obstacle step-ups don't pollute the dy metric.
runFlat('strafe left', -8, 0, { x: 10, y: 0, z: -20 });
runFlat('backpedal', 0, -8, { x: 0, y: 0, z: -16 });

// Step up onto the 0.35 platform (autostep traversal at walking speed)
{
  const pos = { x: 0, y: 0, z: -13 };
  const st = { velY: 0, grounded: true };
  for (let t = 0; t < 1.6; t += 1 / 60) step(pos, st, 0, 4);
  check(
    'steps onto 0.35 platform',
    approx(pos.y, 0.36, 0.03) && st.grounded,
    `y=${pos.y.toFixed(3)}`,
  );
}

// Walk off the platform edge: falls, lands grounded, stable afterwards
{
  const pos = { x: 0, y: 0.35, z: -8 };
  const st = { velY: 0, grounded: true };
  let prevY = pos.y;
  let maxDyAfterLand = 0;
  let landedFrame = -1;
  for (let i = 0; i < 120; i++) {
    step(pos, st, 0, -4);
    if (landedFrame < 0 && st.grounded && pos.y < 0.05) landedFrame = i;
    else if (landedFrame >= 0) maxDyAfterLand = Math.max(maxDyAfterLand, Math.abs(pos.y - prevY));
    prevY = pos.y;
  }
  check(
    'walks off platform, lands stable',
    approx(pos.y, 0.01, 0.015) && st.grounded && maxDyAfterLand <= 0.002,
    `y=${pos.y.toFixed(3)} max|dy|after=${(maxDyAfterLand * 1000).toFixed(2)}mm`,
  );
}

// Jump apex and landing
{
  const pos = { x: 0, y: 0, z: 0 };
  const st = { velY: 8.8, grounded: false };
  let apex = 0;
  for (let t = 0; t < 1.2; t += 1 / 60) {
    step(pos, st, 0, 0);
    apex = Math.max(apex, pos.y);
  }
  check(
    'jump apex ~1.76m and lands',
    approx(apex, 1.76, 0.1) && approx(pos.y, 0.01, 0.015),
    `apex=${apex.toFixed(2)} y=${pos.y.toFixed(3)}`,
  );
}

// Inside-geometry eject: a capsule that ends up inside a collider
// stack (or under the terrain slab) must pop back on top in a frame
// or two — never freeze inside the geometry.
{
  const pos = { x: 5, y: 0.01, z: 0 };
  const st = { velY: 0, grounded: false };
  for (let i = 0; i < 5; i++) step(pos, st, 0, 0);
  check(
    'inside wall box: ejected on top',
    approx(pos.y, 3.01, 0.05) && st.grounded,
    `y=${pos.y.toFixed(3)}`,
  );
  const pos2 = { x: 0, y: -2, z: 0 };
  const st2 = { velY: 0, grounded: false };
  for (let i = 0; i < 5; i++) step(pos2, st2, 0, 0);
  check(
    'under terrain slab: ejected back on surface',
    approx(pos2.y, 0.01, 0.02) && st2.grounded,
    `y=${pos2.y.toFixed(3)}`,
  );
}

// Overhead poke is NOT entrapment: feet in free space under the
// lintel (cast origin inside it while jumping) must not teleport
// the capsule on top of the lintel — it grounds on the terrain.
{
  const pos = { x: 20, y: 0.9, z: 20 };
  const st = { velY: 2, grounded: false };
  for (let i = 0; i < 90; i++) step(pos, st, 0, 0, 1 / 60, 1.3);
  check(
    'overhead poke: falls past lintel to terrain',
    approx(pos.y, 0.01, 0.02) && st.grounded,
    `y=${pos.y.toFixed(3)}`,
  );
}

// Jump apex just under a canopy: soles in free space below the
// canopy bottom (cast origin and lower capsule inside it) must not
// eject the capsule onto the treetop on every jump.
{
  const pos = { x: 30.8, y: 1.7, z: 30 };
  const st = { velY: 0.5, grounded: false };
  for (let i = 0; i < 120; i++) step(pos, st, 0, 0);
  check(
    'jump apex under canopy: no eject to treetop',
    approx(pos.y, 0.01, 0.02) && st.grounded,
    `y=${pos.y.toFixed(3)}`,
  );
}

// Wall block + slide (horizontal collision unaffected by Y ownership)
{
  const pos = { x: 0, y: 0, z: 0 };
  const st = { velY: 0, grounded: true };
  for (let t = 0; t < 1.5; t += 1 / 60) step(pos, st, 8, 0);
  check('wall blocks at radius', approx(pos.x, 4.5 - 0.42, 0.02), `x=${pos.x.toFixed(3)}`);
  const pos2 = { x: 3, y: 0, z: -5 };
  const st2 = { velY: 0, grounded: true };
  for (let t = 0; t < 1.2; t += 1 / 60) step(pos2, st2, 8, 8);
  check(
    'wall slide preserves tangent',
    approx(pos2.x, 4.5 - 0.42, 0.05) && pos2.z > 1,
    `x=${pos2.x.toFixed(2)} z=${pos2.z.toFixed(2)}`,
  );
}

// Door collider toggle: a door's gap collider must block the player when
// enabled (closed) and let them pass when disabled (open). Mirrors the real
// BuildingSystem -> setColliderEnabled flow.
{
  const doorWorld = PhysicsWorld.create([
    { kind: 'box', x: 0, z: 0, halfX: 0.5, halfZ: 0.5, yaw: 0, minY: 0, maxY: 3 },
  ]);
  await doorWorld.ready;
  const stepDoor = (pos: any, st: any, vx: number, vz: number) =>
    doorWorld.moveBody(pos, st, { x: vx, z: vz }, 1 / 60, { height: 1.8 });

  // Closed (collider enabled): player walking +X into the door is blocked.
  const closed = { x: -3, y: 0, z: 0 };
  const closedSt = { velY: 0, grounded: true };
  for (let t = 0; t < 1.5; t += 1 / 60) stepDoor(closed, closedSt, 8, 0);
  check(
    'door closed: blocks at front face',
    approx(closed.x, -0.5 - 0.42, 0.03),
    `x=${closed.x.toFixed(3)}`,
  );

  // Open (collider disabled): player walks straight through.
  doorWorld.setColliderEnabled(0, false);
  check('door open: collider disabled', !doorWorld.isColliderEnabled(0));
  const open = { x: -3, y: 0, z: 0 };
  const openSt = { velY: 0, grounded: true };
  for (let t = 0; t < 1.5; t += 1 / 60) stepDoor(open, openSt, 8, 0);
  check('door open: passes through', open.x > 0.5, `x=${open.x.toFixed(3)}`);

  // Re-closed: blocks again.
  doorWorld.setColliderEnabled(0, true);
  check('door re-closed: collider enabled', doorWorld.isColliderEnabled(0));
  const reclosed = { x: -3, y: 0, z: 0 };
  const reclosedSt = { velY: 0, grounded: true };
  for (let t = 0; t < 1.5; t += 1 / 60) stepDoor(reclosed, reclosedSt, 8, 0);
  check(
    'door re-closed: blocks at front face',
    approx(reclosed.x, -0.5 - 0.42, 0.03),
    `x=${reclosed.x.toFixed(3)}`,
  );
}

// Rotated box: capsule must never penetrate; sliding around the corner
// tip is legitimate, so assert the invariant rather than an exact stop.
{
  const pos = { x: 4, y: 0, z: 12 };
  const st = { velY: 0, grounded: true };
  const distToBox = (x: number, z: number) => {
    const dx = x - 8,
      dz = z - 12;
    const c = Math.cos(-Math.PI / 4),
      s = Math.sin(-Math.PI / 4);
    const lx = dx * c - dz * s,
      lz = dx * s + dz * c;
    return Math.hypot(Math.max(Math.abs(lx) - 1.5, 0), Math.max(Math.abs(lz) - 1.5, 0));
  };
  let minD = Infinity;
  for (let t = 0; t < 1.2; t += 1 / 60) {
    step(pos, st, 6, 0);
    minD = Math.min(minD, distToBox(pos.x, pos.z));
  }
  check(
    'rotated box: no penetration',
    minD >= 0.4 && pos.x < 7,
    `minDist=${minD.toFixed(3)} endX=${pos.x.toFixed(2)}`,
  );
}

// The storm is the only world limit: running outwards from the centre is never blocked by
// the edge of the meadow, and the storm alone makes sure nobody gets away with it.
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2 + 0.2;
  const pos = { x: Math.cos(a) * 70, y: 0, z: Math.sin(a) * 70 };
  pos.y = walkHeightAt(pos.x, pos.z) + 0.01;
  const st = { velY: 0, grounded: true };
  for (let t = 0; t < 8; t += 1 / 60) step(pos, st, Math.cos(a) * 11, Math.sin(a) * 11);
  const r = Math.hypot(pos.x, pos.z);
  check(
    `open world: runs on past 150 m (${Math.round((a * 180) / Math.PI)} deg)`,
    r > 150 && pos.y >= walkHeightAt(pos.x, pos.z) - 0.02,
    `r=${r.toFixed(1)}`,
  );
}
{
  let health = 150;
  let r = stormRadiusAt(0);
  while (health > 0 && r < 1000) {
    r += 12.5;
    health -= stormDamageAt(r - stormRadiusAt(0));
  }
  check('storm: a sprint straight out is fatal before 150 m', r < 150, `r=${r.toFixed(1)}`);
}

// Hull collider (boulders, crags): a slab leaning towards the walker stops the body at its
// visible face, and never lets it through to be ejected on top.
{
  const lean = 0.6; // metres the top overhangs the foot
  const points = new Float32Array(
    [
      [-1, 0, -2],
      [1, 0, -2],
      [1, 0, 2],
      [-1, 0, 2],
      [-1 - lean, 3, -2],
      [1, 3, -2],
      [1, 3, 2],
      [-1 - lean, 3, 2],
    ].flat(),
  );
  const n = Math.hypot(3, lean);
  const planes = new Float32Array(
    [
      [-3 / n, -lean / n, 0, -3 / n],
      [1, 0, 0, -1],
      [0, 0, -1, -2],
      [0, 0, 1, -2],
      [0, 1, 0, -3],
      [0, -1, 0, 0],
    ].flat(),
  );
  const hulls = PhysicsWorld.create([
    { kind: 'hull', x: 3, z: 1, r: 2.7, minY: 0, maxY: 3, points, planes },
  ]);
  await hulls.ready;
  const pos = { x: 0, y: 0.01, z: 1 };
  const st = { velY: 0, grounded: true };
  let top = 0;
  for (let t = 0; t < 2; t += 1 / 60) {
    hulls.moveBody(pos, st, { x: 6, z: 0 }, 1 / 60, { height: 1.8 });
    top = Math.max(top, pos.y);
  }
  check(
    'hull: overhang stops the body at its face, no hop',
    pos.x > 1.05 && pos.x < 1.6 && top < 0.1,
    `x=${pos.x.toFixed(2)} top=${top.toFixed(2)}`,
  );
  const shot = hulls.raycast({ x: 0, y: 1.5, z: 1 }, { x: 1, y: 0, z: 0 }, 10);
  check(
    'hull: blocks shots at its face',
    shot !== null && approx(shot, 2 - lean / 2, 0.02),
    `hit=${shot?.toFixed(2)}`,
  );
  const drop = { x: 3, y: 5, z: 1 };
  const falling = { velY: 0, grounded: false };
  for (let t = 0; t < 2; t += 1 / 60)
    hulls.moveBody(drop, falling, { x: 0, z: 0 }, 1 / 60, { height: 1.8 });
  check('hull: can be stood on', approx(drop.y, 3.01, 0.02), `y=${drop.y.toFixed(2)}`);
}

if (failures) {
  console.error(`\n${failures} physics check(s) FAILED`);
  process.exit(1);
}
console.log('\nAll physics checks passed.');
