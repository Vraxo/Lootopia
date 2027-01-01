// Engine core smoke test: guards the extracted primitives every system now
// shares (math/noise/RNG, scheduler, colliders, shader patches, weapon data).
// DOM and canvas helpers are browser-only and are exercised by the game
// loads in the multiplayer/browser checks instead.
import * as THREE from 'three';
import {
  byte01,
  clamp01,
  createRng,
  fbm2D,
  nearestPointDistance2D,
  polylineDistance2D,
  rngRange,
  sampleClosedSpline,
  segmentDistance2D,
  smoothstep,
} from '../src/engine/core/math.ts';
import { Scheduler } from '../src/engine/core/scheduler.ts';
import { afterChunk, applyShaderPatch, patchMaterial } from '../src/engine/render/shaderPatch.ts';
import {
  addBox,
  addCylinder,
  boxCollider,
  cylinderCollider,
} from '../src/engine/world/collider.ts';
import { WEAPON_DEFS, weaponDef } from '../src/game/weapons.ts';
import {
  ammoOf,
  reserveOf,
  resetAmmo,
  setAmmo,
  setReserve,
  type AmmoState,
} from '../src/game/weaponAmmo.ts';

let failures = 0;
const check = (name: string, cond: boolean, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
  if (!cond) failures++;
};
const approx = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

// Seeded RNG: same seed reproduces the same stream (worldgen determinism).
{
  const a = createRng(42);
  const b = createRng(42);
  const seqA = Array.from({ length: 8 }, () => a());
  const seqB = Array.from({ length: 8 }, () => b());
  check(
    'rng: deterministic per seed',
    seqA.every((v, i) => v === seqB[i]),
  );
  check(
    'rng: values in [0,1)',
    seqA.every((v) => v >= 0 && v < 1),
  );
  const c = createRng(7);
  check(
    'rngRange: respects bounds',
    Array.from({ length: 64 }, () => rngRange(c, 2, 3)).every((v) => v >= 2 && v < 3),
  );
}

// Noise: bounded and repeatable (terrain/vegetation masks depend on it).
{
  let ok = true;
  for (let i = -8; i <= 8; i++) {
    for (let j = -8; j <= 8; j++) {
      const v = fbm2D(i * 1.7, j * 2.3, 4);
      if (v < 0 || v > 1 || v !== fbm2D(i * 1.7, j * 2.3, 4)) ok = false;
    }
  }
  check('fbm2D: deterministic and within [0,1]', ok);
}

// Scalar helpers.
check(
  'clamp01/byte01 edges',
  clamp01(-1) === 0 && clamp01(2) === 1 && byte01(0.5) === 128 && byte01(2) === 255,
);
check(
  'smoothstep edges',
  smoothstep(0, 10, -5) === 0 && smoothstep(0, 10, 5) === 0.5 && smoothstep(0, 10, 99) === 1,
);

// 2D distance queries (roads/trails/POIs).
check(
  'segmentDistance2D: on-segment and perpendicular',
  approx(segmentDistance2D(5, 0, 0, 0, 10, 0), 0) &&
    approx(segmentDistance2D(5, 3, 0, 0, 10, 0), 3),
);
check(
  'polylineDistance2D: open and closed loop',
  approx(
    polylineDistance2D(5, 2, [
      [0, 0],
      [10, 0],
      [10, 10],
    ]),
    2,
  ) &&
    approx(
      polylineDistance2D(
        5,
        -2,
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
        true,
      ),
      2,
    ),
);
check(
  'nearestPointDistance2D',
  approx(
    nearestPointDistance2D(0, 0, [
      [3, 4],
      [10, 10],
    ]),
    5,
  ),
);

// Closed spline sampling (road centerline).
{
  const pts: Array<readonly [number, number]> = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  const samples = sampleClosedSpline(pts, 40);
  check(
    'sampleClosedSpline: count + start point',
    samples.length === 40 && approx(samples[0][0], 0) && approx(samples[0][1], 0),
  );
}

// Scheduler: registration order, enabled() skips.
{
  const order: string[] = [];
  const scheduler = new Scheduler<{ skip: boolean }>([
    { name: 'a', update: () => order.push('a') },
    { name: 'b', enabled: (ctx) => !ctx.skip, update: () => order.push('b') },
    { name: 'c', update: () => order.push('c') },
  ]);
  scheduler.run({ skip: false });
  scheduler.run({ skip: true });
  check('scheduler: order + enabled skip', order.join(',') === 'a,b,c,a,c', order.join(','));
}

// Colliders: builders produce the documented shapes and append in order.
{
  const list: Array<ReturnType<typeof cylinderCollider> | ReturnType<typeof boxCollider>> = [];
  const cyl = addCylinder(list, 1, 2, 0.5, -1, 3);
  const box = addBox(list, 4, 5, 0.25, 0.75, 0.5, 0, 2, { enabled: false });
  check(
    'colliders: builders + append order',
    list.length === 2 &&
      list[0] === cyl &&
      list[1] === box &&
      cyl.kind === 'cylinder' &&
      cyl.r === 0.5 &&
      cyl.minY === -1 &&
      box.kind === 'box' &&
      box.halfZ === 0.75 &&
      box.yaw === 0.5 &&
      box.enabled === false,
  );
}

// Shader patches: rules apply in order, uniforms merge, cache key installs.
{
  const shader = {
    vertexShader: '#include <common>\nvoid main() {}',
    fragmentShader: '#include <common>\n#include <map_fragment>',
    uniforms: {} as Record<string, unknown>,
  } as Parameters<typeof applyShaderPatch>[0];
  applyShaderPatch(shader, {
    uniforms: { uTime: { value: 3 } },
    vertex: [afterChunk('common', 'varying float vX;')],
    fragment: [
      afterChunk('common', 'uniform float uTime;'),
      afterChunk('map_fragment', 'diffuseColor.rgb = vec3(1.0);'),
    ],
  });
  check(
    'shaderPatch: rules + uniforms',
    shader.vertexShader.includes('#include <common>\nvarying float vX;') &&
      shader.fragmentShader.includes('diffuseColor.rgb = vec3(1.0);') &&
      (shader.uniforms.uTime as { value: number }).value === 3,
  );

  const material = new THREE.MeshStandardMaterial();
  patchMaterial(material, { cacheKey: 'test-v1', uniforms: { uX: { value: 1 } } });
  check(
    'patchMaterial: cache key + onBeforeCompile installed',
    material.customProgramCacheKey() === 'test-v1' &&
      typeof material.onBeforeCompile === 'function',
  );
}

// Weapon data table: slots cover the hotbar, ammo helpers map slot→field once.
{
  const am = {
    ammo: 1,
    reserve: 2,
    shotgunAmmo: 3,
    shotgunReserve: 4,
    potions: 5,
  } satisfies AmmoState;
  check(
    'weapons: five hotbar slots defined',
    WEAPON_DEFS.length === 5 &&
      WEAPON_DEFS.every((d, i) => d.slot === i) &&
      weaponDef(0).kind === 'firearm' &&
      weaponDef(2).kind === 'consumable' &&
      weaponDef(99).kind === 'empty',
  );
  check(
    'weapons: ammoOf/reserveOf slot mapping',
    ammoOf(am, 0) === 1 &&
      ammoOf(am, 1) === 3 &&
      ammoOf(am, 2) === 5 &&
      ammoOf(am, 4) === 0 &&
      reserveOf(am, 1) === 4 &&
      reserveOf(am, 2) === 0,
  );
  setAmmo(am, 1, 7);
  setReserve(am, 0, 9);
  check(
    'weapons: setAmmo/setReserve write the right fields',
    am.shotgunAmmo === 7 && am.reserve === 9,
  );
  const fresh = {
    ammo: 0,
    reserve: 0,
    shotgunAmmo: 0,
    shotgunReserve: 0,
    potions: 0,
  } satisfies AmmoState;
  resetAmmo(fresh);
  check(
    'weapons: resetAmmo applies definition starting amounts',
    fresh.ammo === weaponDef(0).startAmmo &&
      fresh.reserve === weaponDef(0).startReserve &&
      fresh.shotgunAmmo === weaponDef(1).startAmmo &&
      fresh.shotgunReserve === weaponDef(1).startReserve &&
      fresh.potions === weaponDef(2).startAmmo,
  );
}

// Storm fog: patched per material at the CSM attach point — importing the
// module must not mutate THREE's global shader chunks, and the patch must
// insert the storm code at the fog chunk anchors with its uniforms.
{
  const fogBefore = THREE.ShaderChunk.fog_pars_fragment;
  const { patchStormFog, stormUniforms } = await import('../src/game/world/surface/stormFog.ts');
  check(
    'stormFog: import leaves global ShaderChunks untouched',
    THREE.ShaderChunk.fog_pars_fragment === fogBefore &&
      !THREE.ShaderChunk.fog_fragment.includes('applyStorm'),
  );
  const shader = {
    vertexShader: '#include <fog_pars_vertex>\n#include <fog_vertex>',
    fragmentShader: '#include <fog_pars_fragment>\n#include <fog_fragment>',
    uniforms: {},
  } as Parameters<typeof patchStormFog>[0];
  patchStormFog(shader);
  check(
    'stormFog: patch inserts storm code at fog anchors + uniforms',
    shader.vertexShader.includes('varying vec3 vStormView') &&
      shader.vertexShader.includes('vStormView = mvPosition.xyz') &&
      shader.fragmentShader.includes('applyStorm(gl_FragColor.rgb)') &&
      shader.uniforms.uStorm === stormUniforms.uStorm &&
      shader.uniforms.uStormColor === stormUniforms.uStormColor,
  );
}

if (failures > 0) {
  console.error(`\n${failures} engine check(s) failed`);
  process.exit(1);
}
console.log('\nAll engine checks passed');
