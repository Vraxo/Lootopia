import { CELL } from './plantGeometry';
import {
  growBroadleaf,
  growConifer,
  growScotsPine,
  type BroadleafSpec,
  type TreeModel,
} from './treeSpecies';

/**
 * Species catalog: the roster of tree species the forest plants, each with its
 * bark material and growth parameters. Growth algorithms live in treeSpecies.ts;
 * this table is the data that drives them (seeds, dimensions, tints per species).
 */

export type SpeciesId =
  | 'oakA'
  | 'oakB'
  | 'oakYoung'
  | 'birchA'
  | 'birchB'
  | 'maple'
  | 'spruceA'
  | 'spruceB'
  | 'fir'
  | 'pine';

export interface Species {
  id: SpeciesId;
  bark: 'bark_oak' | 'bark_birch' | 'bark_pine';
  grow: () => TreeModel;
}

const OAK: Omit<BroadleafSpec, 'seed'> = {
  height: 9.4,
  trunkRadius: 0.36,
  clear: 0.27,
  crownRadius: 4.0,
  limbs: 14,
  subs: 5,
  twigs: 2,
  spread: [1.32, 0.35],
  lift: 0.42,
  lean: 0.06,
  crook: 0.42,
  card: 1.12,
  lobe: [17, 0.34],
  cluster: [CELL.oakA, CELL.oakB],
  spray: CELL.oakSpray,
  tint: [1, 1, 1],
  tintSpread: 0.24,
  barkTile: 0.55,
};

export const SPECIES: ReadonlyArray<Species> = [
  { id: 'oakA', bark: 'bark_oak', grow: () => growBroadleaf({ ...OAK, seed: 1187 }) },
  {
    id: 'oakB',
    bark: 'bark_oak',
    grow: () =>
      growBroadleaf({
        ...OAK,
        seed: 9041,
        height: 11.2,
        trunkRadius: 0.42,
        crownRadius: 4.3,
        clear: 0.32,
        limbs: 12,
        lean: 0.12,
        crook: 0.5,
        tint: [0.9, 0.95, 0.96],
      }),
  },
  {
    id: 'oakYoung',
    bark: 'bark_oak',
    grow: () =>
      growBroadleaf({
        ...OAK,
        seed: 377,
        height: 5.8,
        trunkRadius: 0.16,
        crownRadius: 2.3,
        clear: 0.24,
        limbs: 9,
        subs: 4,
        twigs: 2,
        card: 0.9,
        lobe: [13, 0.36],
        spread: [1.1, 0.25],
        tint: [1.1, 1.08, 0.94],
      }),
  },
  {
    id: 'birchA',
    bark: 'bark_birch',
    grow: () =>
      growBroadleaf({
        seed: 733,
        height: 10.6,
        trunkRadius: 0.17,
        clear: 0.3,
        crownRadius: 2.5,
        limbs: 15,
        subs: 5,
        twigs: 3,
        spread: [1.05, 0.3],
        lift: -0.22,
        lean: 0.07,
        crook: 0.3,
        card: 0.86,
        lobe: [12, 0.36],
        cluster: [CELL.birch],
        spray: CELL.birchSpray,
        tint: [1, 1, 1],
        tintSpread: 0.22,
        barkTile: 0.62,
      }),
  },
  {
    id: 'birchB',
    bark: 'bark_birch',
    grow: () =>
      growBroadleaf({
        seed: 2719,
        height: 9.0,
        trunkRadius: 0.13,
        clear: 0.26,
        crownRadius: 2.2,
        limbs: 11,
        subs: 5,
        twigs: 3,
        stems: 3,
        spread: [1.0, 0.3],
        lift: -0.18,
        lean: 0.1,
        crook: 0.34,
        card: 0.84,
        lobe: [11, 0.36],
        cluster: [CELL.birch],
        spray: CELL.birchSpray,
        tint: [1.05, 1.02, 0.92],
        tintSpread: 0.22,
        barkTile: 0.62,
      }),
  },
  {
    id: 'maple',
    bark: 'bark_oak',
    grow: () =>
      growBroadleaf({
        ...OAK,
        seed: 5519,
        height: 7.8,
        trunkRadius: 0.24,
        crownRadius: 3.1,
        clear: 0.26,
        limbs: 10,
        subs: 5,
        card: 1.02,
        lobe: [15, 0.35],
        spread: [1.15, 0.28],
        cluster: [CELL.autumn],
        spray: CELL.autumnSpray,
        tint: [1, 0.98, 0.9],
        tintSpread: 0.3,
      }),
  },
  {
    id: 'spruceA',
    bark: 'bark_pine',
    grow: () =>
      growConifer({
        seed: 61,
        height: 12.6,
        trunkRadius: 0.27,
        clear: 0.08,
        radius: 2.75,
        whorlGap: 0.5,
        boughs: 9,
        droop: 0.42,
        taper: 0.86,
        cell: CELL.bough,
        tint: [1.26, 1.18, 1.0],
        barkTile: 0.6,
      }),
  },
  {
    id: 'spruceB',
    bark: 'bark_pine',
    grow: () =>
      growConifer({
        seed: 877,
        height: 9.4,
        trunkRadius: 0.21,
        clear: 0.05,
        radius: 2.35,
        whorlGap: 0.46,
        boughs: 9,
        droop: 0.3,
        taper: 0.95,
        cell: CELL.bough,
        tint: [1.32, 1.24, 1.12],
        barkTile: 0.6,
      }),
  },
  {
    id: 'fir',
    bark: 'bark_pine',
    grow: () =>
      growConifer({
        seed: 4201,
        height: 7.0,
        trunkRadius: 0.15,
        clear: 0.05,
        radius: 1.9,
        whorlGap: 0.42,
        boughs: 8,
        droop: 0.12,
        taper: 1.0,
        cell: CELL.bough,
        tint: [1.42, 1.36, 1.1],
        barkTile: 0.6,
      }),
  },
  { id: 'pine', bark: 'bark_pine', grow: () => growScotsPine(3313, 13.2) },
];
