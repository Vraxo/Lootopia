# Lootopia's internal engine

Lootopia does not use a game engine — it is steadily growing its own,
hyper-specialized for this one game: a fixed island, ~25 actors, one set of
PBR surface shaders, and a lobby/match loop. This document is the map of
that engine: what has been extracted from game code into reusable core,
where it lives, the rules new code should follow, and what is deliberately
_not_ abstracted (yet).

## Layers

```
src/shared/wire.ts          Client↔server wire types. Dependency-free on purpose.
src/engine/                 Game-agnostic core. No gameplay knowledge:
  core/math.ts              scalars, seeded RNG, value noise/fBm, 2D distance,
                            spline sampling, critically-damped smoothing
  core/dom.ts               $, $$, findEl, on, setHidden/setText
  core/scheduler.ts         ordered per-frame System list (IslandWorld runs on it)
  render/shaderPatch.ts     onBeforeCompile rule lists + program cache keys
  render/canvasTexture.ts   procedural CanvasTextures (makeCanvasTexture, radialGlowTexture)
  render/mesh.ts            standardMaterial/basicMaterial, addMesh, v3
  world/collider.ts         Collider data + addCylinder/addBox builders
src/game/                   The game itself, built on the core:
  weapons.ts                WEAPON_DEFS table + AmmoState helpers
  world/terrainHeight.ts    island layout + height field (engine math, island policy)
  world/surface/materials.ts  Lootopia's packed-KTX2 PBR adaptation (engine patch kit)
  physics.ts                Rapier translation of engine Collider data
  *Host interfaces          systems written against minimal structural hosts
server/                     Node host; imports stormRules + shared/wire types
```

`src/game/math.ts` and the `smoothstep`/`createRng`/… re-exports from
`terrainHeight.ts` are compatibility shims: existing import paths keep
working while new code imports the engine directly.

## Extraction catalogue (what was duplicated → where it lives now)

| Pattern (was open-coded everywhere)                                                                                                                                   | Engine home                                                         | Notes                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clamp`/`smoothstep`/`fbm`/`createRng` defined in `terrainHeight.ts`, a second copy in `audio/ambient.ts`, inline `Math.max(0, Math.min(1, …))` in ~15 files          | `engine/core/math.ts`                                               | `clamp01`, `byte01`, `expDamp` (was `1 - exp(-k·dt)` ×4)                                                                                                        |
| road/trail point-to-segment distance loops, POI nearest loops                                                                                                         | `segmentDistance2D`, `polylineDistance2D`, `nearestPointDistance2D` | `terrainHeight` road/trail/POI queries are now one-liners                                                                                                       |
| duplicated `$` DOM helper in 5 modules; per-frame `getElementById` in prompts/minimap                                                                                 | `engine/core/dom.ts`                                                | pickup/door prompts and minimap canvases now cache their element once                                                                                           |
| "create canvas → draw → CanvasTexture" ×8 (lobby, snow, glow, cottage glass, POI labels)                                                                              | `engine/render/canvasTexture.ts`                                    | `makeCanvasTexture` (wrap/colour-space/aniso in one options object), `radialGlowTexture`, `makeCanvas`                                                          |
| chained `shader.replace('#include <…>', …)` + hand-set `customProgramCacheKey` in 6 materials                                                                         | `engine/render/shaderPatch.ts`                                      | `applyShaderPatch` rule lists, `afterChunk`, `patchMaterial` (composes `onBeforeCompile`, owns the cache key). GLSL bodies unchanged — only the mechanics moved |
| storm volume appended to the global `THREE.ShaderChunk.fog_*` on import (compiled into every fogged program, import-order dependent)                                  | `surface/stormFog.ts` `patchStormFog` via the CSM attach point      | same fog-chunk insertion points, scoped to materials that receive `stormUniforms`; engine smoke test guards that importing it leaves `ShaderChunk` untouched    |
| muzzle flash + tracer allocating a sphere/line geometry and two materials per shot, disposed 70 ms later                                                              | `combat.ts` muzzle pool (per scene)                                 | shared geometry/materials recycled across shots; pool grows only to peak concurrent shots                                                                       |
| `{ kind: 'cylinder' \| 'box', … }` collider literals at 15+ sites                                                                                                     | `engine/world/collider.ts`                                          | `Collider` type moved here; `addCylinder`/`addBox` append (indices stay load-bearing for doors)                                                                 |
| hard-coded slot ternaries for names/ammo/damage/range in combat, HUD sync, match reset (`ammo=30, reserve=90…` in three places)                                       | `game/weapons.ts` `WEAPON_DEFS`                                     | one table; `ammoOf/reserveOf/setAmmo/setReserve/resetAmmo`. A new weapon is a new row                                                                           |
| movement/vital/ammo reset duplicated in `resetMatchState` and `showLobby`; lobby hero built in two places                                                             | `matchFlow` helpers                                                 | `clearActors`, `resetMovementState`, `spawnLobbyHero`, `START_HEALTH/SHIELD`                                                                                    |
| nearest-door search written twice in `game.ts` (and divergently — the prompt compared against `door.range`, not best distance), ignoring `BuildingSystem.nearestDoor` | `buildings.nearestDoor`                                             | now the single search: nearest door within _its own_ range                                                                                                      |
| hand-wired `IslandWorld.update` call list                                                                                                                             | `engine/core/scheduler.ts`                                          | terrain → backdrop → storm → foliage → snow → buildings, registered once                                                                                        |
| client `NetworkPeer` vs server roster shape maintained by eye                                                                                                         | `src/shared/wire.ts`                                                | server `rosterView` is annotated `: NetworkPeer[]`; client `state` heartbeat is a `PlayerStateMessage`                                                          |
| "new MeshStandardMaterial + set transform + add" in lobby/weapons/props; local `V()` vectors                                                                          | `engine/render/mesh.ts`                                             | `standardMaterial`, `basicMaterial`, `addMesh`, `v3`; lobby `StageMaterial` plumbing deleted                                                                    |

## Rules for new code

- **Check the engine first.** If a helper exists there, use it; if a second
  caller needs what you just wrote, promote it to the engine instead of
  copying it. The test is duplication across systems, not line count.
- **Weapons are data.** Add a row to `WEAPON_DEFS` (+ model builder in
  `weapons.ts`); never branch on raw slot numbers for stats.
- **Shaders go through the patch kit.** `patchMaterial` with an explicit
  `cacheKey` — a patched material without a unique key silently shares a
  compiled program with an unrelated one.
- **No global `ShaderChunk` surgery in game code.** Patch per material
  (the storm volume goes through `patchStormFog` at the CSM attach point);
  the benchmark's debug-channel rewrite is the one deliberate exception,
  guarded to run once.
- **Procedural textures go through `makeCanvasTexture`.** It owns
  colour-space/wrapping defaults.
- **World builders append colliders via `addCylinder`/`addBox`.** Never
  insert or reorder the collider array: doors toggle by index.
- **Per-frame DOM is cached.** Resolve elements once (lazy cache next to the
  system, as in `combat.ts`/`minimap.ts`); HUD state at 2 Hz may query.
- **New island subsystems register with the `Scheduler`** in deliberate
  frame order instead of extending a hand-written call list.
- **Keep `*Host` interfaces minimal and structural** (movement, bots,
  peers…). They are how systems stay testable without the whole game;
  widening one is a deliberate act, shared fields belong on `AmmoState`-
  style sub-interfaces.
- **Deterministic worldgen uses `createRng`/core noise only.** Unseeded
  `Math.random` is for gameplay jitter (bot aim, audio variation) and must
  never place world geometry.

## Deliberately not abstracted

These are already the right abstractions, or are exactly the specialized
parts a general engine would slow down:

- `world/surface/meshKit.ts` (`MeshKit`, `place`) — build-time geometry
  batching; allocation there is one-off at load, not per frame.
- `game/physics.ts` — the Rapier translation + analytic fallback is
  Lootopia-specific by design ("bullets blocked by the geometry that blocks
  movement").
- `characters.ts`/`clips.ts`/`aim.ts`, `vegetation/instanceField.ts`
  (`InstanceField`/`VegetationDirector`), `plantGeometry.ts` — the
  performance-critical instancing and animation machinery.
- `audio/*` — already split by host interfaces (synth/ambient/music).

## Performance notes & next extractions (in order)

1. **Scratch/out-param smoothing.** `smoothDampAngle`/`smoothDampVec3`
   allocate small result objects per call (camera, peers, player facing).
   Add state-object variants and migrate the per-frame callers.
2. **Scratch vectors** in `cameraRig`/`bots` shots (currently a few
   `new THREE.Vector3` per frame; negligible today, first place to look if
   GC hitches appear in profiles). `combat.shoot` and `peers.playRemoteShot`
   already run allocation-free on module scratch vectors + the muzzle pool.
3. **One `GameWorld` context.** The per-system `*Host` interfaces overlap
   heavily (`MatchFlowHost` alone lists ~50 fields). Fold them into a
   single world/context object systems receive, keeping the minimal-view
   interfaces as derived `Pick<>`s where useful.
4. **Spatial hashing** for `separateActors` (currently O(n²), fine at ~25
   actors) and a generic `nearestItem` in engine math when a third
   nearest-search caller appears.
5. **Fixed-step simulation** only if replay/determinism ever becomes a
   requirement — the current clamped variable `dt` is otherwise cheaper
   and simpler.
6. **HUD refs object**: `hud.ts` re-queries ~12 elements per sync (2 Hz, so
   harmless); fold into the cached-element pattern if HUD rate grows.

## Checks

`npm run test:engine` guards the core (RNG determinism, noise bounds,
distance queries, scheduler order, collider builders, shader patching,
weapon table). `npm run check` runs it with the character, multiplayer and
physics suites plus the production build.
