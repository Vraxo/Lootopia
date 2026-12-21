import * as THREE from 'three';
import { addBuildings, addSigns } from './lobby/buildings';
import { addPads, addStreetProps, type StageMaterial } from './lobby/props';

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

  const std: StageMaterial = (color: number, roughness = 0.9, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });

  // Ground plane fading into the fog, a lit disc, and the raised platform.
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), std(0x070a14, 1));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.04;
  stage.add(outer);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(11, 48), std(0x161c2e, 0.95));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  stage.add(ground);
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(4.7, 4.95, 0.12, 56), std(0x1f2942, 0.8, 0.15));
  platform.position.set(0, 0.06, 0.35);
  platform.receiveShadow = true;
  stage.add(platform);
  const edge = new THREE.Mesh(
    new THREE.TorusGeometry(4.7, 0.035, 8, 90),
    new THREE.MeshBasicMaterial({ color: 0x59d8ff, toneMapped: false }),
  );
  edge.rotation.x = Math.PI / 2;
  edge.position.set(0, 0.125, 0.35);
  stage.add(edge);

  addPads(stage, std);
  addBuildings(stage);
  addSigns(stage);
  addStreetProps(stage, std);

  return stage;
}
