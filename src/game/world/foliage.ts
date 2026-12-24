import * as THREE from 'three';
import { buildGrassField } from './foliage/grassField';
import { buildUnderstory } from './foliage/understory';
import { createBarkMaterial } from './surface/foliageMaterial';
import { windUniforms } from './surface/materials';
import type { VegetationDirector } from './vegetation';
import type { FieldItem } from './vegetation/instanceField';

export interface FoliageSystem {
  update: (
    elapsed: number,
    playerPos: THREE.Vector3 | null,
    camera: THREE.PerspectiveCamera,
  ) => void;
}

const FAR_AWAY = new THREE.Vector3(0, -100, 0);

/** Ground vegetation: streamed grass field plus clustered flowers, ferns, weeds and shrubs. */
export function buildFoliage(
  group: THREE.Group,
  director: VegetationDirector,
  trees: ReadonlyArray<FieldItem>,
): FoliageSystem {
  const grass = buildGrassField(group);
  buildUnderstory(group, director, createBarkMaterial('bark_oak', 0.12), trees);
  const eye = new THREE.Vector3();
  return {
    update(elapsed, playerPos, camera) {
      windUniforms.uTime.value = elapsed;
      windUniforms.uPlayerPos.value.copy(playerPos ?? FAR_AWAY);
      director.update(camera);
      eye.setFromMatrixPosition(camera.matrixWorld);
      grass.update(eye, director.lodScale);
    },
  };
}
