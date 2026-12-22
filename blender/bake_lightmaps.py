"""
One-command Blender Cycles GI lightmap + AO baker for Lootopia's island `.glb` pipeline.

Usage (run locally where Blender 3.6+ or 4.x is installed):
    blender --background island.blend --python blender/bake_lightmaps.py -- \
        --out public/assets/world --res 2048 --samples 64

What it does:
  1. Collects all visible static meshes in the collection named `StaticWorld`
     (falls back to all visible meshes if `StaticWorld` does not exist).
  2. Creates / selects a clean second UV map (`UVMap_Light`) exported as glTF `TEXCOORD_1` (`uv1`).
  3. Performs a non-overlapping Smart UV Project across all static meshes together.
  4. Bakes:
       - `lightmap.png`: indirect diffuse global illumination (bounce light + sky occlusion)
       - `ao.png`: baked ambient occlusion
  5. Exports `island.glb` (with UV0 + UV1 preserved) and writes `manifest.json` compatible
     with `src/game/world/assetLoader.ts`.

After running, optionally compress textures & geometry for fast startup with:
    npx @gltf-transform/cli optimize public/assets/world/island.glb \
        public/assets/world/island.opt.glb --compress meshopt --texture-compress webp
"""

import argparse
import json
import os
import sys
import bpy


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Bake UV2 Cycles GI lightmap + AO for Lootopia")
    parser.add_argument("--out", default="public/assets/world", help="Output directory")
    parser.add_argument("--res", type=int, default=2048, help="Lightmap texture resolution")
    parser.add_argument("--samples", type=int, default=64, help="Cycles samples")
    parser.add_argument("--margin", type=float, default=0.008, help="UV island pack margin")
    return parser.parse_args(argv)


def get_static_meshes():
    col = bpy.data.collections.get("StaticWorld")
    if col is not None:
        return [o for o in col.objects if o.type == "MESH" and not o.hide_render]
    return [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.hide_render]


def ensure_uv2_and_pack(objs, margin):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
        mesh = obj.data
        if len(mesh.uv_layers) == 0:
            mesh.uv_layers.new(name="UVMap")
        if "UVMap_Light" not in mesh.uv_layers:
            mesh.uv_layers.new(name="UVMap_Light")
        uv_layer = mesh.uv_layers["UVMap_Light"]
        uv_layer.active = True
        uv_layer.active_render = False

    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15192, island_margin=margin, area_weight=0.0)
    bpy.ops.uv.pack_islands(margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def create_bake_image(name, res, colorspace):
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    img = bpy.data.images.new(name, width=res, height=res, alpha=False, float_buffer=False)
    img.colorspace_settings.name = colorspace
    return img


def attach_active_bake_node(objs, img):
    temp_nodes = []
    seen_mats = set()
    for obj in objs:
        for slot in obj.material_slots:
            mat = slot.material
            if not mat or not mat.use_nodes or mat in seen_mats:
                continue
            seen_mats.add(mat)
            nt = mat.node_tree
            node = nt.nodes.new("ShaderNodeTexImage")
            node.image = img
            node.select = True
            nt.nodes.active = node
            temp_nodes.append((nt, node))
    return temp_nodes


def remove_temp_nodes(temp_nodes):
    for nt, node in temp_nodes:
        nt.nodes.remove(node)


def bake_pass(objs, bake_type, pass_filter, img, out_path, margin_px=6):
    temp_nodes = attach_active_bake_node(objs, img)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    bpy.context.scene.render.bake.margin = margin_px
    bpy.context.scene.render.bake.use_clear = True
    if pass_filter is not None:
        bpy.ops.object.bake(type=bake_type, pass_filter=pass_filter)
    else:
        bpy.ops.object.bake(type=bake_type)

    img.filepath_raw = out_path
    img.file_format = "PNG"
    img.save()
    remove_temp_nodes(temp_nodes)


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    objs = get_static_meshes()
    if not objs:
        raise RuntimeError("No static mesh objects found to bake.")

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True

    ensure_uv2_and_pack(objs, args.margin)

    light_img = create_bake_image("LootopiaLightmap", args.res, "sRGB")
    bake_pass(
        objs,
        bake_type="DIFFUSE",
        pass_filter={"INDIRECT"},
        img=light_img,
        out_path=os.path.join(args.out, "lightmap.png"),
    )

    ao_img = create_bake_image("LootopiaAO", args.res, "Non-Color")
    bake_pass(
        objs,
        bake_type="AO",
        pass_filter=None,
        img=ao_img,
        out_path=os.path.join(args.out, "ao.png"),
    )

    # Reset active UV back to UV0 so glTF exports albedo on TEXCOORD_0 and lightmap on TEXCOORD_1
    for obj in objs:
        obj.data.uv_layers[0].active = True
        obj.data.uv_layers[0].active_render = True

    glb_path = os.path.join(args.out, "island.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        use_selection=True,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )

    manifest_path = os.path.join(args.out, "manifest.json")
    manifest = {
        "version": 1,
        "scene": {
            "url": "./assets/world/island.glb",
            "lightMap": "./assets/world/lightmap.png",
            "lightMapIntensity": 1.15,
            "aoMap": "./assets/world/ao.png",
            "aoMapIntensity": 0.85,
            "castShadow": True,
            "receiveShadow": True,
        },
        "props": [],
    }
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"[bake_lightmaps] Saved {glb_path}, lightmap.png, ao.png, and {manifest_path}")


if __name__ == "__main__":
    main()
