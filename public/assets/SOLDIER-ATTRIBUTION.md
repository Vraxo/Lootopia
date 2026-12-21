# Animated character asset credit

The bundled `soldier-armed.glb` is derived from `soldier.glb`, the **Soldier** Mixamo character used by the Three.js skeletal-animation-blending example. The Three.js example credits [Mixamo](https://www.mixamo.com/) as the model source. Use and redistribution are subject to the applicable Mixamo/Adobe terms. The character is not a Fortnite asset.

Source: [`mrdoob/three.js` — `examples/models/gltf/Soldier.glb`](https://github.com/mrdoob/three.js/blob/dev/examples/models/gltf/Soldier.glb) and [`webgl_animation_skinning_blending.html`](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_animation_skinning_blending.html).

## Animations and weapon socket in `soldier-armed.glb`

The source model ships only Idle, Walk, Run, and T-Pose clips with relaxed empty hands. `soldier-armed.glb` is produced from it by [`scripts/build-character.mjs`](../../scripts/build-character.mjs) (`npm run build:character`), which authors and bakes additional clips directly into the model:

- **Idle / Walk / Run** — the source clips with both arms re-posed (two-bone IK) to hold a rifle at the ready, fingers curled around the grip and forend.
- **CrouchIdle / CrouchWalk** — authored crouch with planted feet and an IK stepping gait.
- **Slide** — authored 0.72 s slide (extended lead leg, tucked trail leg, reclined torso) matching the game's slide timer.
- **Jump / Fall** — authored airborne poses with the weapon held.

The rig also gains a `weapon_socket` bone under `mixamorig:RightHand`, pre-tuned from the authored hold pose. Weapons are parented to that socket in the engine, so the rifle/shotgun follow the animated hand with no per-frame attachment code. `soldier.glb` is kept in the repository as the unmodified source master for the generator. Run `npm run test:character` to verify the shipped model matches the generator output.
