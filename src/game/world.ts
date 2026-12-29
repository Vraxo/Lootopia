import * as THREE from 'three';
import { Scheduler, type System } from '../engine/core/scheduler';
import type { Collider } from './physics';
import type { LootChest, Pickup } from './types';
import { BuildingSystem } from './world/structures/buildings';
import { buildBackdrop } from './world/backdrop';
import { buildFoliage, type FoliageSystem } from './world/foliage';
import { makePOI } from './world/poi';
import { makeLootChest, makePickup } from './world/props';
import { SUN_DIR } from './world/sky';
import { makeSnowPOI, type SnowScene } from './world/snow';
import { buildStormWall, type StormWall } from './world/stormWall';
import { buildTerrain, type TerrainScene } from './world/terrain';
import { POI_CENTERS, SNOW_CENTER } from './world/terrainHeight';
import { buildForest, scatterRocks, VegetationDirector } from './world/vegetation';

const POI_NAMES = ['THE WILDS', 'OLD FORT', 'PINEWATCH', 'SUNSET CAMP'];

/** Per-frame context handed to every island subsystem. */
export interface IslandUpdateContext {
  dt: number;
  elapsed: number;
  playerPos: THREE.Vector3 | null;
  camera: THREE.PerspectiveCamera;
}

/**
 * The island: composition only. Terrain, POIs, vegetation, foliage, the snow
 * biome, and props live in src/game/world/*; this class wires them
 * together (in the original build order) and owns the group. Per-frame
 * updates run through the engine `Scheduler` in registration order — the
 * order below (terrain → backdrop/sea → storm → foliage → snow →
 * buildings) is the frame order, keep it deliberate when adding systems.
 */
export class IslandWorld {
  readonly group = new THREE.Group();
  readonly vegetation = new VegetationDirector();
  readonly storm: StormWall;
  readonly buildings: BuildingSystem;
  private readonly systems = new Scheduler<IslandUpdateContext>();
  private snow: SnowScene | null = null;
  private terrain: TerrainScene | null = null;
  private foliage: FoliageSystem | null = null;
  private backdrop: ReturnType<typeof buildBackdrop> | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly colliders: Collider[],
    private readonly pickups: Pickup[],
    private readonly chests: LootChest[],
  ) {
    this.scene.add(this.group);
    this.storm = buildStormWall(this.group, SUN_DIR);
    this.buildings = new BuildingSystem(scene);
  }

  /** Bind the Rapier world so doors can toggle their colliders. */
  setPhysics(physics: import('./physics').PhysicsWorld) {
    this.buildings.physics = physics;
  }

  buildIsland() {
    const { group, colliders, vegetation } = this;
    this.terrain = buildTerrain(group, colliders);
    POI_NAMES.forEach((name, i) => {
      const built = makePOI(group, colliders, POI_CENTERS[i][0], POI_CENTERS[i][1], name, i);
      built.doors.forEach((door, k) => this.buildings.addBuilding(door, built.lamps[k]));
    });
    this.snow = makeSnowPOI(group, colliders, vegetation, SNOW_CENTER[0], SNOW_CENTER[1]);
    this.snow.doors.forEach((door, i) => this.buildings.addBuilding(door, this.snow!.lamps[i]));
    const trees = buildForest(group, colliders, vegetation);
    scatterRocks(group, colliders, vegetation, trees);
    this.foliage = buildFoliage(group, vegetation, trees);
    makeLootChest(group, colliders, -2, 4, this.chests, this.pickups);
    makeLootChest(group, colliders, 27, 18, this.chests, this.pickups);
    makeLootChest(group, colliders, -32, -21, this.chests, this.pickups);
    makePickup(group, this.pickups, 0, 6, 'ammo');
    makePickup(group, this.pickups, 29, 18, 'shield');
    makePickup(group, this.pickups, -30, -20, 'ammo');
    this.backdrop = buildBackdrop(group);
    this.registerSystems();
  }

  /**
   * Assemble the per-frame systems in frame order. Registration happens once
   * at build time (after every subsystem exists); `update` itself is a
   * single scheduler run.
   */
  private registerSystems() {
    const systems: Array<System<IslandUpdateContext>> = [
      {
        name: 'terrain',
        update: ({ dt, elapsed, camera }) => this.terrain?.update(dt, elapsed, camera),
      },
      {
        name: 'backdrop',
        update: ({ elapsed }) => this.backdrop?.update(elapsed),
      },
      {
        name: 'storm',
        update: ({ elapsed, camera }) => this.storm.update(elapsed, camera),
      },
      {
        name: 'foliage',
        update: ({ elapsed, playerPos, camera }) =>
          this.foliage?.update(elapsed, playerPos, camera),
      },
      {
        name: 'snow',
        update: ({ dt, elapsed }) => this.snow?.update(dt, elapsed),
      },
      {
        name: 'buildings',
        update: ({ dt, playerPos }) => this.buildings.update(dt, playerPos),
      },
    ];
    for (const system of systems) this.systems.add(system);
  }

  /** Drifting clouds, sea, storm, vegetation streaming and wind, falling snow. */
  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3 | null,
    camera: THREE.PerspectiveCamera,
  ) {
    if (!this.group.visible) return;
    this.systems.run({ dt, elapsed, playerPos, camera });
  }
}
