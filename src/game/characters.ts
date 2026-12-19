import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { audio } from '../audio';
import type { Actor } from './types';

export class CharacterFactory {
  private readonly loader = new GLTFLoader();
  private model: THREE.Group | null = null;
  private clips: THREE.AnimationClip[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  async loadHero(actors: Actor[], onError: (message: string) => void) {
    try {
      const gltf = await this.loader.loadAsync(`${import.meta.env.BASE_URL}assets/soldier.glb`);
      this.model = gltf.scene;
      this.clips = gltf.animations;
      this.model.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material instanceof THREE.MeshStandardMaterial) {
            o.material.roughness = 0.78;
          }
        }
      });
      const bounds = new THREE.Box3().setFromObject(this.model);
      const size = bounds.getSize(new THREE.Vector3());
      const s = 1.88 / Math.max(size.y, 0.01);
      this.model.scale.setScalar(s);
      const scaled = new THREE.Box3().setFromObject(this.model);
      this.model.position.y = -scaled.min.y;
      actors.forEach((actor) => this.attachModel(actor));
    } catch (error) {
      console.error('Unable to load bundled animated character', error);
      onError('Character asset could not load. Refresh after checking the downloaded game files.');
    }
  }
  createActor(name: string, bot: boolean, remote: boolean): Actor {
    const group = new THREE.Group();
    group.position.y = 0;
    this.scene.add(group);
    const actor: Actor = {
      id: crypto.randomUUID(),
      root: group,
      mixer: null,
      health: 100,
      maxHealth: 100,
      alive: true,
      bot,
      remote,
      cooldown: 0.6 + Math.random(),
      walk: false,
      name,
      color: bot ? '#e4bf55' : '#d4fc58',
      targetX: 0,
      targetZ: 0,
      targetYaw: 0,
      idleAction: null,
      walkAction: null,
      activeAction: null,
      hand: null,
      gun: null,
      footstepTimer: 0,
    };
    this.attachModel(actor);
    this.createRifle(actor);
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 18),
      new THREE.MeshBasicMaterial({
        color: 0x10160f,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    group.add(shadow);
    if (bot) {
      const marker = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.42, 5),
        new THREE.MeshBasicMaterial({ color: 0xffd467 }),
      );
      marker.position.y = 2.45;
      marker.rotation.x = Math.PI;
      marker.name = 'enemy-marker';
      group.add(marker);
    }
    return actor;
  }
  private attachModel(actor: Actor) {
    if (!this.model || actor.root.children.some((c) => c.userData.heroModel)) return;
    const visual = clone(this.model);
    visual.userData.heroModel = true;
    visual.position.y = 0;
    visual.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.userData.sharedAsset = true;
      }
    });
    actor.root.add(visual);
    actor.mixer = new THREE.AnimationMixer(visual);
    const idle = this.clips.find((c) => /idle/i.test(c.name)),
      move =
        this.clips.find((c) => /walk/i.test(c.name)) ?? this.clips.find((c) => /run/i.test(c.name)),
      fallback = idle ?? move ?? this.clips[0];
    actor.idleAction = actor.mixer.clipAction(idle ?? fallback);
    actor.walkAction = actor.mixer.clipAction(move ?? fallback);
    actor.activeAction = actor.idleAction;
    actor.activeAction?.play();
    actor.hand =
      visual.getObjectByName('mixamorig:RightHand') ??
      visual.getObjectByName('mixamorigRightHand') ??
      null;
  }
  tickActor(actor: Actor, dt: number) {
    if (!actor.mixer) return;
    const idle = actor.idleAction,
      walk = actor.walkAction;
    if (idle && walk && idle !== walk) {
      const next = actor.walk ? walk : idle;
      if (actor.activeAction !== next) {
        actor.activeAction?.fadeOut(0.18);
        next.reset().fadeIn(0.18).play();
        actor.activeAction = next;
      }
    } else if (actor.activeAction) {
      actor.activeAction.timeScale = actor.walk ? 1 : 0.18;
    }
    actor.mixer.update(dt);
    if (actor.hand && actor.gun) {
      actor.root.updateMatrixWorld(true);
      const handWorld = actor.hand.getWorldPosition(new THREE.Vector3()),
        local = actor.root.worldToLocal(handWorld);
      actor.gun.position.set(local.x, local.y, local.z + 0.1);
      actor.gun.rotation.set(0, 0, 0);
    }
    if (!actor.bot && !actor.remote) {
      if (actor.walk) {
        actor.footstepTimer -= dt;
        if (actor.footstepTimer <= 0) {
          audio.play('step', 0.32);
          actor.footstepTimer = 0.46;
        }
      } else actor.footstepTimer = 0.16;
    }
  }
  private createRifle(actor: Actor) {
    const gun = new THREE.Group();
    gun.name = 'rifle';
    const metal = new THREE.MeshStandardMaterial({
      color: 0x2c3637,
      metalness: 0.62,
      roughness: 0.38,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x141a1a, roughness: 0.72 });
    const accent = new THREE.MeshStandardMaterial({
      color: actor.bot ? 0xd1a844 : 0xd4fc58,
      metalness: 0.25,
      roughness: 0.45,
    });
    const part = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
    ) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      gun.add(mesh);
    };
    part(new THREE.BoxGeometry(0.17, 0.18, 0.63), metal, 0, 0, 0);
    part(new THREE.BoxGeometry(0.08, 0.09, 0.46), dark, 0, 0.04, 0.48);
    part(new THREE.BoxGeometry(0.15, 0.14, 0.26), dark, 0, 0, -0.4);
    part(new THREE.BoxGeometry(0.08, 0.24, 0.12), dark, 0, -0.17, -0.06);
    part(new THREE.BoxGeometry(0.22, 0.035, 0.22), accent, 0, 0.105, 0.03);
    part(new THREE.BoxGeometry(0.12, 0.04, 0.22), metal, 0, 0.105, 0.48);
    gun.position.set(0.34, 1.14, 0.24);
    actor.root.add(gun);
    actor.gun = gun;
  }
}
