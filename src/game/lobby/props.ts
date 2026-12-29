import * as THREE from 'three';
import { basicMaterial, standardMaterial } from '../../engine/render/mesh';
import { radialGlowTexture } from './textures';

export function addPads(stage: THREE.Group) {
  // Party pads: the hero pad glows bright; the others sit dimmer behind/beside.
  const glowTex = radialGlowTexture();
  function pad(x: number, z: number, hero: boolean) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 1.02, 0.08, 36),
      standardMaterial({ color: 0x2b3656, roughness: 0.6, metalness: 0.2 }),
    );
    base.position.y = 0.16;
    base.receiveShadow = true;
    g.add(base);
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(0.8, 36),
      basicMaterial({ color: hero ? 0xcfefff : 0x2e5f8f, toneMapped: false }),
    );
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.201;
    g.add(top);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(hero ? 3.6 : 2.4, hero ? 3.6 : 2.4),
      basicMaterial({
        map: glowTex,
        transparent: true,
        opacity: hero ? 0.55 : 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.135;
    g.add(glow);
    if (hero) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.0, 0.028, 8, 56),
        basicMaterial({ color: 0x7fe3ff, toneMapped: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.2;
      g.add(ring);
    }
    stage.add(g);
  }
  pad(0, -0.3, true);
  pad(-1.85, 0.35, false);
  pad(1.85, 0.35, false);
  pad(3.55, 0.95, false);
}

export function addStreetProps(stage: THREE.Group) {
  // Street lamps, crates and barrels for foreground depth.
  const lamp = (x: number, z: number, lit: boolean) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.065, 3, 10),
      standardMaterial({ color: 0x141a28, roughness: 0.7, metalness: 0.4 }),
    );
    pole.position.y = 1.5;
    pole.castShadow = true;
    g.add(pole);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 14, 10),
      basicMaterial({ color: lit ? 0xffdf9e : 0x5a6c8a, toneMapped: false }),
    );
    bulb.position.y = 3.05;
    g.add(bulb);
    if (lit) {
      const light = new THREE.PointLight(0xffc98a, 12, 9, 2);
      light.position.y = 3.0;
      g.add(light);
    }
    stage.add(g);
  };
  lamp(-2.9, -1.7, true);
  lamp(3.2, -2.3, false);

  const crate = (x: number, y: number, z: number, s: number, color: number, ry: number) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(s, s, s),
      standardMaterial({ color: color, roughness: 0.9 }),
    );
    m.position.set(x, y + s / 2, z);
    m.rotation.y = ry;
    m.castShadow = true;
    m.receiveShadow = true;
    stage.add(m);
  };
  crate(-3.5, 0, -3.1, 0.85, 0x3a2c1e, 0.3);
  crate(-3.35, 0.85, -3.0, 0.6, 0x243447, -0.15);
  crate(3.6, 0, -3.2, 0.75, 0x2c3e57, 0.5);
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.85, 18),
    standardMaterial({ color: 0x274b63, roughness: 0.6, metalness: 0.3 }),
  );
  barrel.position.set(3.05, 0.43, -2.7);
  barrel.castShadow = true;
  stage.add(barrel);
}
