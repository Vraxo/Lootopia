import * as THREE from 'three';
import type { Collider } from './physics';
import type { Pickup } from './types';
import { buildFoliage, type FoliageSystem } from './world/foliage';
import { makePOI } from './world/poi';
import { makeLootChest, makePickup } from './world/props';
import { makeSnowPOI, type SnowScene } from './world/snow';
import { buildBackdrop, buildTerrain, type TerrainScene } from './world/terrain';
import { scatterPines, scatterRocks } from './world/vegetation';

/**
 * The island: composition only. Terrain, POIs, vegetation, foliage, the snow
 * biome, and props live in src/game/world/*; this class wires them
 * together (in the original build order) and owns the group.
 */
export class IslandWorld {
  readonly group = new THREE.Group();
  private snow: SnowScene | null = null;
  private terrain: TerrainScene | null = null;
  private foliage: FoliageSystem | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly colliders: Collider[],
    private readonly pickups: Pickup[],
  ) {
    this.scene.add(this.group);
  }

  buildIsland() {
    this.terrain = buildTerrain(this.group, this.colliders);
    // A small, hand-built island with recognizable POIs, paths, broadleaf trees, pines, and boulders.
    makePOI(this.group, this.colliders, -31, -19, 'THE WILDS', 0x5da24c);
    makePOI(this.group, this.colliders, 31, 20, 'OLD FORT', 0xb28c55);
    makePOI(this.group, this.colliders, 4, -39, 'PINEWATCH', 0x4d9066);
    makePOI(this.group, this.colliders, -34, 34, 'SUNSET CAMP', 0xc48a4a);
    this.snow = makeSnowPOI(this.group, this.colliders, 36, -32);
    scatterPines(this.group, this.colliders);
    scatterRocks(this.group, this.colliders);
    this.foliage = buildFoliage(this.group);
    makeLootChest(this.group, this.colliders, -2, 4);
    makeLootChest(this.group, this.colliders, 27, 18);
    makeLootChest(this.group, this.colliders, -32, -21);
    makePickup(this.group, this.pickups, 0, 6, 'ammo');
    makePickup(this.group, this.pickups, 29, 18, 'shield');
    makePickup(this.group, this.pickups, -30, -20, 'ammo');
    buildBackdrop(this.group);
  }

  /** Animated clouds, swaying grass & wildflowers, and falling snow. */
  update(dt: number, elapsed: number, playerPos: THREE.Vector3 | null = null) {
    this.terrain?.update(dt, elapsed);
    this.foliage?.update(elapsed, playerPos);
    this.snow?.update(dt, elapsed);
  }
}
