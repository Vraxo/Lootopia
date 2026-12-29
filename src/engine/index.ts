/**
 * Lootopia engine core — the game's own hyper-specialized engine layer.
 *
 * Everything under `src/engine/` is game-agnostic infrastructure that exists
 * because Lootopia kept re-deriving it (math/noise/RNG, DOM wiring, shader
 * patching, canvas textures, collider vocabulary, frame scheduling).
 * Game-specific systems in `src/game/` build on it; shared client/server
 * wire types live in `src/shared/`. See `docs/ENGINE.md` for the layer map,
 * the extraction catalogue, and what deliberately stays un-abstracted.
 */
export * from './core/math';
export * from './core/dom';
export * from './core/scheduler';
export * from './render/canvasTexture';
export * from './render/mesh';
export * from './render/shaderPatch';
export * from './world/collider';
