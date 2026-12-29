import * as THREE from 'three';

/**
 * Mesh/material one-liners: `new THREE.Mesh(geo, mat)` followed by the same
 * position/rotation/shadow boilerplate is the most-copied snippet in the
 * lobby, weapons and props code. `addMesh` does it in one call; the material
 * factories keep the common parameter shapes spelled once.
 */

/** Short constructor alias used throughout the world builders (`V(x, y, z)`). */
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function standardMaterial(
  params: THREE.MeshStandardMaterialParameters,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial(params);
}

export function basicMaterial(params: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial(params);
}

export interface MeshOptions {
  name?: string;
  position?: THREE.Vector3 | readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: THREE.Vector3 | readonly [number, number, number];
  castShadow?: boolean;
  receiveShadow?: boolean;
  renderOrder?: number;
}

/** Create a mesh, apply transform/shadow options, add it to `parent`, return it. */
export function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  options: MeshOptions = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  if (options.name !== undefined) mesh.name = options.name;
  if (options.position !== undefined) {
    if (options.position instanceof THREE.Vector3) mesh.position.copy(options.position);
    else mesh.position.set(options.position[0], options.position[1], options.position[2]);
  }
  if (options.rotation !== undefined)
    mesh.rotation.set(options.rotation[0], options.rotation[1], options.rotation[2]);
  if (options.scale !== undefined) {
    if (options.scale instanceof THREE.Vector3) mesh.scale.copy(options.scale);
    else mesh.scale.set(options.scale[0], options.scale[1], options.scale[2]);
  }
  if (options.castShadow !== undefined) mesh.castShadow = options.castShadow;
  if (options.receiveShadow !== undefined) mesh.receiveShadow = options.receiveShadow;
  if (options.renderOrder !== undefined) mesh.renderOrder = options.renderOrder;
  parent.add(mesh);
  return mesh;
}
