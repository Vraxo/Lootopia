/**
 * Gameplay math now lives in the engine core (`src/engine/core/math.ts`);
 * this module is the stable import path existing systems use. New code in
 * the engine layer imports the core directly.
 */
export * from '../engine/core/math';
