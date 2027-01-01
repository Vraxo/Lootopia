import * as THREE from 'three';
import { audio } from '../audio';
import { basicMaterial } from '../engine/render/mesh';

/**
 * Muzzle flash + tracer effects: pooled meshes and the gunshot sound hook.
 * Combat (local shots) and peers (remote shots) both fire through here.
 */

/**
 * Muzzle flash + tracer pool, one per scene: shared geometry/materials and
 * meshes recycled across shots. This used to allocate a sphere, a line
 * geometry and two materials per shot and dispose them 70 ms later — a
 * steady churn of GPU buffers and GC pressure in every firefight. Pooled
 * objects stay in the scene graph while idle (invisible, so they cost no
 * draw calls) and return to the pool when their flash lifetime expires;
 * the pool only grows to the peak number of simultaneous shots. Shared
 * geometries/materials are never disposed: they live as long as the scene.
 */
interface MuzzlePool {
  flashes: THREE.Mesh[];
  beams: THREE.Line[];
  flashGeometry: THREE.SphereGeometry;
  flashMaterial: THREE.MeshBasicMaterial;
  beamMaterial: THREE.LineBasicMaterial;
}

const muzzlePools = new WeakMap<THREE.Scene, MuzzlePool>();
const MUZZLE_LIFETIME_MS = 70;

function muzzlePool(scene: THREE.Scene): MuzzlePool {
  let pool = muzzlePools.get(scene);
  if (!pool) {
    pool = {
      flashes: [],
      beams: [],
      flashGeometry: new THREE.SphereGeometry(0.12, 6, 6),
      flashMaterial: basicMaterial({ color: 0xffeab0 }),
      beamMaterial: new THREE.LineBasicMaterial({
        color: 0xffd868,
        transparent: true,
        opacity: 0.5,
      }),
    };
    muzzlePools.set(scene, pool);
  }
  return pool;
}

function retire(object: THREE.Object3D, release: () => void) {
  setTimeout(() => {
    object.visible = false;
    release();
  }, MUZZLE_LIFETIME_MS);
}

const _beamEnd = new THREE.Vector3();

export function makeMuzzle(
  host: { scene: THREE.Scene },
  pos: THREE.Vector3,
  dir: THREE.Vector3,
  audible = true,
  shotgun = false,
  volume = 1,
  length = 12,
) {
  if (audible) audio.playGunshot(shotgun, volume);
  const pool = muzzlePool(host.scene);
  const flash =
    pool.flashes.pop() ??
    (() => {
      const mesh = new THREE.Mesh(pool.flashGeometry, pool.flashMaterial);
      mesh.visible = false;
      host.scene.add(mesh);
      return mesh;
    })();
  flash.position.copy(pos);
  flash.visible = true;
  retire(flash, () => pool.flashes.push(flash));

  const beam =
    pool.beams.pop() ??
    (() => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(6, 3).setUsage(THREE.DynamicDrawUsage),
      );
      const line = new THREE.Line(geometry, pool.beamMaterial);
      // Points are rewritten per shot in world space; a computed bounding
      // sphere would go stale, so never cull pooled beams.
      line.frustumCulled = false;
      line.visible = false;
      host.scene.add(line);
      return line;
    })();
  _beamEnd.copy(pos).addScaledVector(dir, length);
  const positions = beam.geometry.getAttribute('position') as THREE.BufferAttribute;
  positions.setXYZ(0, pos.x, pos.y, pos.z);
  positions.setXYZ(1, _beamEnd.x, _beamEnd.y, _beamEnd.z);
  positions.needsUpdate = true;
  beam.visible = true;
  retire(beam, () => pool.beams.push(beam));
}
