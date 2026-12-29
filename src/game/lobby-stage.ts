import * as THREE from 'three';
import { addMesh, basicMaterial, standardMaterial } from '../engine/render/mesh';
import { addBuildings, addSigns } from './lobby/buildings';
import { addPads, addStreetProps } from './lobby/props';

/**
 * Dedicated lobby diorama: a dark neon street with glowing party pads,
 * shown only while in the lobby (the island group is hidden meanwhile).
 * The local hero stands on the front-center pad facing the camera.
 */
export function buildLobbyStage(): THREE.Group {
  const stage = new THREE.Group();

  // Night lighting: dim blue wash, moon key light for the hero's shadow,
  // and pink/cyan neon pools from the signs.
  stage.add(new THREE.HemisphereLight(0x8fb8ff, 0x1a1426, 0.55));
  const moon = new THREE.DirectionalLight(0xbdd4ff, 1.7);
  moon.position.set(4, 9, -3);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -7;
  moon.shadow.camera.right = 7;
  moon.shadow.camera.top = 7;
  moon.shadow.camera.bottom = -7;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 25;
  moon.shadow.bias = -0.0004;
  stage.add(moon);
  const pink = new THREE.PointLight(0xff4fa3, 30, 20, 2);
  pink.position.set(-4.2, 3.4, -4.5);
  stage.add(pink);
  const cyan = new THREE.PointLight(0x35d6ff, 26, 18, 2);
  cyan.position.set(4.2, 2.8, -4);
  stage.add(cyan);

  // Ground plane fading into the fog, a lit disc, and the raised platform.
  addMesh(
    stage,
    new THREE.PlaneGeometry(90, 90),
    standardMaterial({ color: 0x070a14, roughness: 1 }),
    {
      rotation: [-Math.PI / 2, 0, 0],
      position: [0, -0.04, 0],
    },
  );
  addMesh(
    stage,
    new THREE.CircleGeometry(11, 48),
    standardMaterial({ color: 0x161c2e, roughness: 0.95 }),
    {
      rotation: [-Math.PI / 2, 0, 0],
      receiveShadow: true,
    },
  );
  addMesh(
    stage,
    new THREE.CylinderGeometry(4.7, 4.95, 0.12, 56),
    standardMaterial({ color: 0x1f2942, roughness: 0.8, metalness: 0.15 }),
    { position: [0, 0.06, 0.35], receiveShadow: true },
  );
  addMesh(
    stage,
    new THREE.TorusGeometry(4.7, 0.035, 8, 90),
    basicMaterial({ color: 0x59d8ff, toneMapped: false }),
    {
      rotation: [Math.PI / 2, 0, 0],
      position: [0, 0.125, 0.35],
    },
  );

  addPads(stage);
  addBuildings(stage);
  addSigns(stage);
  addStreetProps(stage);

  return stage;
}
