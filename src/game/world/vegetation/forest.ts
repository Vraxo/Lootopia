import * as THREE from 'three';
import type { Collider } from '../../physics';
import { coniferFactor, woodlandFactor } from '../biomes';
import { createBarkMaterial, createFoliageMaterial } from '../surface/foliageMaterial';
import {
  createRng,
  nearestPoiDistance,
  POI_CENTERS,
  ROAD_WIDTH,
  roadDistance,
  SEA_LEVEL,
  seaDistance,
  snowFactor,
  SOLID_RADIUS,
  terrainHeightAt,
  terrainNormalAt,
  terrainProfileAt,
  trailDistance,
} from '../terrainHeight';
import {
  InstanceField,
  type FieldItem,
  type FieldLevel,
  type VegetationDirector,
} from './instanceField';
import { SPECIES, type SpeciesId, type TreeModel } from './treeSpecies';

/** Horizontal spacing each species claims (crown-limited). */
const SPACING: Record<SpeciesId, number> = {
  oakA: 5.2,
  oakB: 5.6,
  oakYoung: 2.7,
  birchA: 3.0,
  birchB: 3.4,
  maple: 4.2,
  spruceA: 3.5,
  spruceB: 3.0,
  fir: 2.4,
  pine: 3.6,
};

interface TreeSite {
  id: SpeciesId;
  item: FieldItem;
}

const models = new Map<SpeciesId, TreeModel>();
function modelOf(id: SpeciesId) {
  let model = models.get(id);
  if (!model) {
    model = SPECIES.find((s) => s.id === id)!.grow();
    models.set(id, model);
  }
  return model;
}

/** Tints that shift hue/value per tree without leaving the art direction. */
function treeTint(id: SpeciesId, rng: () => number) {
  const k = 0.86 + rng() * 0.26;
  const w = (rng() - 0.5) * 0.2;
  if (id === 'maple') return new THREE.Color(k * 1.02, k * (0.86 + rng() * 0.24), k * 0.8);
  return new THREE.Color(k * (1 + w), k, k * (1 - w * 0.8));
}

function pickSpecies(x: number, z: number, wood: number, rng: () => number): SpeciesId {
  const roll = rng();
  if (rng() < coniferFactor(x, z)) {
    if (roll < 0.36) return 'spruceA';
    if (roll < 0.62) return 'spruceB';
    if (roll < 0.8) return 'fir';
    return 'pine';
  }
  // Autumn maples gather around Sunset Camp, with the odd one elsewhere.
  const [sx, sz] = POI_CENTERS[3];
  const autumn = Math.hypot(x - sx, z - sz) < 27 ? 0.34 : 0.05;
  if (rng() < autumn) return 'maple';
  // Young growth and birches favour grove margins; mature oaks hold the interior.
  if (wood < 0.45)
    return roll < 0.42 ? 'birchA' : roll < 0.66 ? 'oakYoung' : roll < 0.82 ? 'birchB' : 'oakA';
  if (roll < 0.36) return 'oakA';
  if (roll < 0.6) return 'oakB';
  if (roll < 0.8) return 'birchA';
  return roll < 0.9 ? 'birchB' : 'oakYoung';
}

/** Dart-throwing with species-dependent spacing: organic groves without grid or overlap. */
function scatterTrees(
  rng: () => number,
  attempts: number,
  sampleXZ: () => [number, number],
  accept: (x: number, z: number) => number,
  heightAt: (x: number, z: number) => number,
  scaleRange: [number, number],
  sites: TreeSite[],
) {
  const cell = 6;
  const grid = new Map<string, TreeSite[]>();
  const keyOf = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (const site of sites) {
    const key = keyOf(site.item.x, site.item.z);
    grid.set(key, [...(grid.get(key) ?? []), site]);
  }
  for (let i = 0; i < attempts; i++) {
    const [x, z] = sampleXZ();
    const chance = accept(x, z);
    if (rng() > chance) continue;
    const id = pickSpecies(x, z, woodlandFactor(x, z), rng);
    const scale = scaleRange[0] + rng() * (scaleRange[1] - scaleRange[0]);
    const need = SPACING[id] * scale;
    let clear = true;
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    for (let gz = cz - 1; gz <= cz + 1 && clear; gz++) {
      for (let gx = cx - 1; gx <= cx + 1 && clear; gx++) {
        for (const other of grid.get(`${gx},${gz}`) ?? []) {
          const gap = (need + SPACING[other.id] * other.item.scale) * 0.5;
          if (Math.hypot(other.item.x - x, other.item.z - z) < gap) {
            clear = false;
            break;
          }
        }
      }
    }
    if (!clear) continue;
    const site: TreeSite = {
      id,
      item: {
        x,
        y: heightAt(x, z) - 0.04,
        z,
        yaw: rng() * Math.PI * 2,
        scale,
        scaleY: scale * (0.93 + rng() * 0.16),
        tiltX: (rng() - 0.5) * 0.07,
        tiltZ: (rng() - 0.5) * 0.07,
        color: treeTint(id, rng),
      },
    };
    sites.push(site);
    const key = keyOf(x, z);
    grid.set(key, [...(grid.get(key) ?? []), site]);
  }
}

/** Trees on the walkable island (with colliders) and across the surrounding hill country. */
export function buildForest(
  group: THREE.Group,
  colliders: Collider[],
  director: VegetationDirector,
) {
  const rng = createRng(10421);
  const sites: TreeSite[] = [];

  // Hand-placed anchors frame the spawn vista and village approaches.
  const anchors: Array<[SpeciesId, number, number, number]> = [
    ['oakB', 9.5, 19.5, 1.05],
    ['birchA', -8.6, 17.4, 1.0],
    ['birchB', -10.8, 20.6, 0.95],
    ['spruceA', 23.6, 3.2, 1.05],
    ['spruceB', 26.2, 5.4, 0.95],
    ['oakA', -22.5, 6.5, 1.1],
    ['maple', -21.4, 21.8, 1.0],
  ];
  for (const [id, x, z, scale] of anchors) {
    if (roadDistance(x, z) < ROAD_WIDTH * 0.5 + 1.8) continue;
    sites.push({
      id,
      item: {
        x,
        y: terrainHeightAt(x, z) - 0.04,
        z,
        yaw: x * 1.7,
        scale,
        color: treeTint(id, rng),
      },
    });
  }

  scatterTrees(
    rng,
    2600,
    () => [(rng() - 0.5) * 156, (rng() - 0.5) * 156],
    (x, z) => {
      const r = Math.hypot(x, z);
      if (r < 13 || r > 79) return 0;
      if (snowFactor(x, z) > 0.12 || nearestPoiDistance(x, z) < 13.2) return 0;
      if (roadDistance(x, z) < ROAD_WIDTH * 0.5 + 2.4 || trailDistance(x, z) < 2.9) return 0;
      if (terrainNormalAt(x, z)[1] < 0.82) return 0;
      return 0.012 + woodlandFactor(x, z) * 0.62;
    },
    terrainHeightAt,
    [0.78, 1.18],
    sites,
  );

  for (const { id, item } of sites) {
    const m = modelOf(id);
    const s = item.scale;
    const y = item.y;
    // Trunk plus a crown volume that stops shots, as the previous trees did.
    colliders.push(
      {
        kind: 'cylinder',
        x: item.x,
        z: item.z,
        r: Math.max(0.24, m.trunkRadius * 1.15) * s,
        minY: y,
        maxY: y + Math.max(2.6, m.crownBase) * s,
      },
      {
        kind: 'cylinder',
        x: item.x,
        z: item.z,
        r: m.crownRadius * 0.52 * s,
        minY: y + Math.max(2.6, m.crownBase * 1.05) * s,
        maxY: y + m.height * 0.8 * s,
      },
    );
  }

  const inner = sites.length;

  // Foothills around the meadows, then the far ridges.
  const outer = (
    attempts: number,
    r0: number,
    r1: number,
    density: number,
    range: [number, number],
  ) =>
    scatterTrees(
      rng,
      attempts,
      () => {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(r0 * r0 + rng() * (r1 * r1 - r0 * r0));
        return [Math.cos(a) * r, Math.sin(a) * r];
      },
      (x, z) => {
        const sea = seaDistance(x, z);
        if (sea > -7 && sea < 200) return 0;
        const y = terrainProfileAt(x, z);
        if (y < SEA_LEVEL + 3 || y > 72) return 0;
        return 0.03 + woodlandFactor(x, z) * density;
      },
      terrainProfileAt,
      range,
      sites,
    );
  outer(2400, 80, 130, 0.8, [0.85, 1.3]);
  outer(5200, 130, 330, 0.85, [1.1, 1.75]);
  // Out here only trunks are solid: people pass through on their way back from the storm.
  for (const { id, item } of sites.slice(inner)) {
    if (Math.hypot(item.x, item.z) > SOLID_RADIUS) continue;
    const m = modelOf(id);
    colliders.push({
      kind: 'cylinder',
      x: item.x,
      z: item.z,
      r: Math.max(0.24, m.trunkRadius * 1.15) * item.scale,
      minY: item.y - 0.5,
      maxY: item.y + Math.max(2.6, m.crownBase) * item.scale,
    });
  }

  const foliage = createFoliageMaterial();
  const barks = {
    bark_oak: createBarkMaterial('bark_oak'),
    bark_birch: createBarkMaterial('bark_birch'),
    bark_pine: createBarkMaterial('bark_pine'),
  };
  for (const species of SPECIES) {
    const items = sites.filter((s) => s.id === species.id).map((s) => s.item);
    if (items.length === 0) continue;
    const model = modelOf(species.id);
    director.add(
      new InstanceField(
        group,
        `tree:${species.id}`,
        items,
        treeLevels(model, barks[species.bark], foliage),
        {
          radius: model.height * 0.62,
          centerY: model.height * 0.5,
          shadowReach: 26,
          scaleDistance: true,
        },
      ),
    );
  }
  return sites.map((s) => s.item);
}

function treeLevels(model: TreeModel, bark: THREE.Material, foliage: THREE.Material): FieldLevel[] {
  const until = [24, 58, 125, 420];
  return model.levels.map((level, i) => ({
    until: until[i],
    parts: [
      { geometry: level.leaves, material: foliage, castShadow: i < 3 },
      { geometry: level.bark, material: bark, castShadow: i < 3 },
    ],
  }));
}

/** Snow-laden spruces for the Frosty Peaks biome. */
export function buildSnowSpruces(
  group: THREE.Group,
  colliders: Collider[],
  director: VegetationDirector,
  spots: ReadonlyArray<readonly [number, number, number]>,
) {
  const rng = createRng(777);
  const foliage = createFoliageMaterial({ snow: 0.95, translucency: 0.35, sway: 0.18 });
  const bark = createBarkMaterial('bark_pine', 0.18);
  (['spruceB', 'fir'] as const).forEach((id, k) => {
    const model = modelOf(id);
    const items = spots
      .filter((_, i) => i % 2 === k)
      .map(([x, z, s]) => ({
        x,
        y: terrainHeightAt(x, z) - 0.05,
        z,
        yaw: rng() * 6.28,
        scale: s * (id === 'fir' ? 0.95 : 0.78),
        color: new THREE.Color(0.82, 0.92, 1.0),
      }));
    if (items.length === 0) return;
    for (const item of items) {
      colliders.push(
        {
          kind: 'cylinder',
          x: item.x,
          z: item.z,
          r: 0.3 * item.scale,
          minY: item.y,
          maxY: item.y + 2.2 * item.scale,
        },
        {
          kind: 'cylinder',
          x: item.x,
          z: item.z,
          r: 1.25 * item.scale,
          minY: item.y + 1.8 * item.scale,
          maxY: item.y + model.height * 0.75 * item.scale,
        },
      );
    }
    director.add(
      new InstanceField(group, `snowTree:${id}`, items, treeLevels(model, bark, foliage), {
        radius: model.height * 0.62,
        centerY: model.height * 0.5,
        shadowReach: 26,
        scaleDistance: true,
      }),
    );
  });
}
