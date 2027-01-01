import { WEAPON_DEFS } from './weapons';

/**
 * Ammo state: the flat ammo fields every host (game, combat, match flow)
 * carries, plus the slot→field accessors. Slot→field mapping lives here
 * exactly once; weapon definitions themselves live in weapons.ts.
 */

/**
 * The flat ammo fields every host (game, combat, match flow) carries.
 * Slot→field mapping lives here exactly once.
 */
export interface AmmoState {
  ammo: number;
  reserve: number;
  shotgunAmmo: number;
  shotgunReserve: number;
  potions: number;
}

export function ammoOf(state: AmmoState, slot: number): number {
  switch (slot) {
    case 0:
      return state.ammo;
    case 1:
      return state.shotgunAmmo;
    case 2:
      return state.potions;
    default:
      return 0;
  }
}

export function reserveOf(state: AmmoState, slot: number): number {
  switch (slot) {
    case 0:
      return state.reserve;
    case 1:
      return state.shotgunReserve;
    default:
      return 0;
  }
}

export function setAmmo(state: AmmoState, slot: number, value: number) {
  switch (slot) {
    case 0:
      state.ammo = value;
      break;
    case 1:
      state.shotgunAmmo = value;
      break;
    case 2:
      state.potions = value;
      break;
  }
}

export function setReserve(state: AmmoState, slot: number, value: number) {
  switch (slot) {
    case 0:
      state.reserve = value;
      break;
    case 1:
      state.shotgunReserve = value;
      break;
  }
}

/** Reset every pool to its definition's starting amounts. */
export function resetAmmo(state: AmmoState) {
  for (const def of WEAPON_DEFS) {
    if (def.kind === 'empty') continue;
    setAmmo(state, def.slot, def.startAmmo);
    setReserve(state, def.slot, def.startReserve);
  }
}
