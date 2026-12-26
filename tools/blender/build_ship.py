"""雪風のモデルを生成して public/models へ書き出す。

使い方: python tools/blender/build_ship.py [--fast]   （bpy 5.x が必要。--fast は AO 計算を粗くする）
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402

import bridge  # noqa: E402
import crew  # noqa: E402
import deck  # noqa: E402
import exterior  # noqa: E402
import machinery  # noqa: E402
import weapons  # noqa: E402
from kit import Zone  # noqa: E402

FAST = "--fast" in sys.argv
OUT = os.path.join(HERE, "..", "..", "public", "models")


def select(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def bake_ao(ob, size, dist, samples):
    """AO を 2 つ目の UV に焼く。実行時は直射日光と別に、環境光だけを暗くする"""
    select([ob])
    ob.data.uv_layers.new(name="AO")
    ob.data.uv_layers.active = ob.data.uv_layers["AO"]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin_method="FRACTION", margin=1.5 / size, rotate=True, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new(ob.name + "_ao", size, size, alpha=False, is_data=True)
    for mat in ob.data.materials:
        mat.use_nodes = True
        nd = mat.node_tree.nodes.new("ShaderNodeTexImage")
        nd.image = img
        mat.node_tree.nodes.active = nd
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.light_settings.distance = dist
    sc.render.bake.margin = 4
    sc.render.bake.use_clear = True
    bpy.ops.object.bake(type="AO")
    img.filepath_raw = os.path.join(OUT, ob.name + "_ao.png")
    img.file_format = "PNG"
    img.save()
    for mat in ob.data.materials:
        for nd in [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE"]:
            mat.node_tree.nodes.remove(nd)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    ext, inn, thin, decals = Zone("ext"), Zone("int"), Zone("thin"), Zone("decals")
    exterior.build(ext, thin, decals)
    bridge.build(ext, inn, thin)
    deck.build()
    boiler, engine = Zone("boiler"), Zone("engine")
    machinery.build(boiler, engine, ext, thin)
    weapons.placements()
    gunroom = Zone("turret")
    weapons.turret_room(gunroom)
    weapons.torpedo_stand(ext)
    obs = [z.build() for z in (ext, inn, thin, decals, boiler, engine, gunroom)]
    obs[3].hide_render = True  # 外板に密着しているので、AO に影を落とさせない

    parts = bridge.LAYOUT["parts"]
    movers = []
    for name, fn in (("wheel", bridge.wheel), ("lever", bridge.lever), ("crew_captain", crew.captain),
                     ("crew_helmsman", crew.helmsman), ("crew_telegraph", crew.telegraph),
                     ("crew_lookout", crew.lookout), ("binocular", bridge.binocular_head), ("crew_boiler", crew.boiler), ("crew_engine", crew.engine),
                     ("crew_gunner", crew.gunner), ("crew_loader", crew.loader), ("crew_torpedo", crew.torpedo),
                     ("turret_house", weapons.turret_house), ("turret_barrels", weapons.turret_barrels), ("tube_mount", weapons.tube_mount)):
        z = Zone(name)
        fn(z)
        ob = z.build()
        movers.append(ob)
        ob.hide_render = True
    for o in obs + movers:
        o.data.calc_loop_triangles()
        print(o.name, "tris", len(o.data.loop_triangles), "mats", len(o.data.materials))
    print("parts", list(parts))

    if "--no-bake" not in sys.argv:
        bake_ao(obs[0], 1024 if FAST else 2048, 6.0, 16 if FAST else 48)
        bake_ao(obs[1], 1024 if FAST else 2048, 1.6, 24 if FAST else 96)
        for o in obs[4:]:
            bake_ao(o, 1024, 1.6, 24 if FAST else 64)
        # 動く部品は単体で焼く
        for name in ("turret_house", "tube_mount"):
            target = next(o for o in movers if o.name == name)
            for o in obs + movers:
                o.hide_render = o != target
            bake_ao(target, 512, 2.0, 16 if FAST else 48)

    select(obs + movers)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, "yukikaze.glb"), export_format="GLB", use_selection=True,
        export_yup=True, export_apply=False, export_materials="EXPORT", export_animations=False,
        export_normals=True, export_texcoords=True,
    )
    for n in ("ext", "int", "boiler", "engine", "turret", "turret_house", "tube_mount"):
        png = os.path.join(OUT, n + "_ao.png")
        if os.path.exists(png):
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", png, "-pix_fmt", "yuv420p", "-quality", "90", png[:-3] + "webp"], check=True)
            os.remove(png)
    with open(os.path.join(OUT, "layout.json"), "w") as f:
        json.dump(bridge.LAYOUT, f, ensure_ascii=False, separators=(",", ":"))


main()
