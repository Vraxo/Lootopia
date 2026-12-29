// Slide dynamics guard: momentum, friction, slope response, limited steering and
// the end conditions in src/game/slide.ts. Pure maths, so it runs headless.
import { SLIDE, slideEntryVelocity, stepSlide, type SlideMotion } from '../src/game/slide.ts';

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) console.log(`PASS ${name}`);
  else {
    failures++;
    console.error(`FAIL ${name} ${detail}`);
  }
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const FLAT = { x: 0, z: 0 };

/** Run steps until the slide ends (or the cap is hit); returns the final state and steps taken. */
function run(
  start: SlideMotion,
  steer: { x: number; z: number } | null,
  grade: { x: number; z: number },
  dt = 1 / 60,
  cap = 60 * 30,
) {
  let m: SlideMotion = start;
  let steps = 0;
  let last = stepSlide(m, steer, grade, dt);
  while (!last.ended && steps < cap) {
    m = last;
    last = stepSlide(m, steer, grade, dt);
    steps++;
  }
  return { state: last, steps };
}

// 1. Momentum: flat ground decelerates at the flat friction rate.
{
  const r = stepSlide({ vx: 8, vz: 0, time: 0 }, null, FLAT, 1);
  check(
    'flat ground bleeds speed at flat friction',
    near(Math.hypot(r.vx, r.vz), 8 - SLIDE.flatFriction, 0.01),
    `got ${Math.hypot(r.vx, r.vz)}`,
  );
  check('a 1 s flat slide from 8 m/s is still going', !r.ended);
}

// 2. A flat slide ends on its own, and well before the timeout.
{
  const { state, steps } = run({ vx: 8, vz: 0, time: 0 }, null, FLAT);
  check('flat slide ends once speed drops below crouch speed', state.ended);
  check(
    'flat slide ends before the time limit',
    state.time < SLIDE.maxTime - 0.5,
    `t=${state.time}`,
  );
  check(
    'flat slide is short (under 3 s from sprint speed)',
    steps / 60 < 3,
    `took ${(steps / 60).toFixed(2)} s`,
  );
}

// 3. Downhill speeds the slide up and makes it last longer than flat ground.
{
  const down = { x: -0.3, z: 0 }; // height falls along +x, so moving +x is downhill
  const r = stepSlide({ vx: 8, vz: 0, time: 0 }, null, down, 1);
  check('downhill adds speed over flat friction', Math.hypot(r.vx, r.vz) > 8, `v=${r.vx}`);
  const flat = run({ vx: 8, vz: 0, time: 0 }, null, FLAT).steps;
  const slope = run({ vx: 8, vz: 0, time: 0 }, null, down).steps;
  check('downhill slide lasts longer than flat', slope > flat, `flat=${flat} down=${slope}`);
}

// 4. Uphill bleeds speed fast and the slide ends on an incline.
{
  const up = { x: 0.3, z: 0 };
  const r = stepSlide({ vx: 8, vz: 0, time: 0 }, null, up, 1);
  check('uphill bleeds speed faster than flat', Math.hypot(r.vx, r.vz) < 8 - SLIDE.flatFriction);
  const { state, steps } = run({ vx: 8, vz: 0, time: 0 }, null, up);
  check(
    'uphill slide ends quickly',
    state.ended && steps / 60 < 1.5,
    `took ${(steps / 60).toFixed(2)} s`,
  );
}

// 5. Steering: cannot reverse, turns no faster than the steer rate.
{
  const dt = 0.1;
  const r = stepSlide({ vx: 8, vz: 0, time: 0 }, { x: -1, z: 0 }, FLAT, dt);
  const angle = Math.atan2(r.vz, r.vx);
  check('input behind the slide cannot reverse the course', r.vx > 0, `vx=${r.vx}`);
  check(
    'steering turns no faster than the steer rate',
    Math.abs(angle) <= SLIDE.steerRate * dt + 1e-6,
    `angle=${angle}`,
  );
  const side = stepSlide({ vx: 8, vz: 0, time: 0 }, { x: 0, z: 1 }, FLAT, 0.05);
  check('sideways input bends the course toward it', side.vz > 0, `vz=${side.vz}`);
  const still = stepSlide({ vx: 8, vz: 0, time: 0 }, null, FLAT, dt);
  check('no input keeps the course straight', near(still.vz, 0, 1e-9));
}

// 6. Caps: speed ceiling on long steep descents, and the time limit.
{
  const steep = { x: -5, z: 0 }; // clamped to maxGrade inside stepSlide
  const { state } = run({ vx: 8, vz: 0, time: 0 }, null, steep);
  check(
    'speed never exceeds the slide ceiling',
    Math.hypot(state.vx, state.vz) <= SLIDE.maxSpeed + 1e-9,
  );
  const { state: long, steps } = run({ vx: 8, vz: 0, time: 0 }, null, { x: -0.9, z: 0 });
  check(
    'a long descent still ends at the time limit',
    long.ended && long.time <= SLIDE.maxTime + 0.05,
    `t=${long.time} steps=${steps}`,
  );
}

// 7. Degenerate input and entry speed.
{
  const r = stepSlide({ vx: 0, vz: 0, time: 0 }, null, FLAT, 0.1);
  check('a stopped slide ends immediately', r.ended);
  const e = slideEntryVelocity(20, 0);
  check('entry speed is capped', near(Math.hypot(e.x, e.z), SLIDE.maxEntrySpeed, 1e-9));
  const keep = slideEntryVelocity(6, 0);
  check('entry keeps sub-cap momentum', near(keep.x, 6, 1e-9));
}

if (failures > 0) {
  console.error(`\n${failures} slide check(s) failed`);
  process.exit(1);
}
console.log('\nAll slide checks passed');
