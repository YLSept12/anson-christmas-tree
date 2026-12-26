"""Headless Blender 5.2 optimization & assembly pipeline for E:\\Christmas T4 sleigh upgrade.

Reads verified CC0 1.0 high-poly source GLBs from tools/models/cc0/:
  - realistic-santa-sleigh-light.glb  (400k tris -> ~6,800 tris, watertight welded + smooth)
  - santa-claus-light.glb             (396k tris -> ~4,400 tris, posed forward seated BEFORE decimation)
  - reindeer-light.glb                (400k tris -> ~4,600 tris, neutral pose + COLOR_0 leg weights)

Key visual upgrades over v1/v2.1:
  - Welds split glTF UV-chart vertices via BMesh (preserving per-loop UVs) so surfaces stay
    100% watertight with continuous smooth normals and zero cracked seams.
  - Fixes Santa forward orientation (+90 deg Z so face/beard/boots face +X flight dir),
    computes clean rigid-hand arm/leg masks from rest coordinates BEFORE decimation, and
    replaces noisy metallic ORM with warm storybook velvet/wool PBR.
  - Uses crisp 640px albedo + 256px ORM for the sleigh's burgundy lacquer & antique gold
    scrollwork, and clean 512px albedo + matte fur PBR for Santa & the winter reindeer.
  - Aligns ReinsLeftAnchor (+Y Blender -> -Z Three.js) / ReinsRightAnchor (-Y Blender -> +Z Three.js)
    directly to Santa's gloved hands so reins never cross.

Exported named nodes for Three.js (sleigh.js):
  - SleighRoot       (decimated sleigh + seated Santa)
  - ReindeerMaster   (single reindeer master cloned x4 in 2x2 wedge, linear COLOR_0 leg weights)
  - LanternAnchor    (empty node marking the hanging prow lantern position)
  - ReinsLeftAnchor  / ReinsRightAnchor (driver-hand anchor empties)

Usage (from repository root):
  "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t8_sleigh.py
"""

import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Matrix


def repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))


ROOT = repo_root()
SRC_DIR = os.path.join(ROOT, "tools", "models", "cc0")
OUT_GLB = os.path.join(ROOT, "apps", "web", "public", "assets", "sleigh.glb")

SLEIGH_SRC = os.path.join(SRC_DIR, "realistic-santa-sleigh-light.glb")
SANTA_SRC = os.path.join(SRC_DIR, "santa-claus-light.glb")
DEER_SRC = os.path.join(SRC_DIR, "reindeer-light.glb")

# Generous storybook silhouettes staying comfortably under <= 650 KB after Meshopt
SLEIGH_TARGET_TRIS = 6400
SANTA_TARGET_TRIS = 4000
DEER_TARGET_TRIS = 4200

SLEIGH_ALBEDO_SIZE = 640
SLEIGH_ORM_SIZE = 256
CHAR_ALBEDO_SIZE = 512
JPEG_QUALITY = 78
DEER_SCALE = 0.86


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rotate_pts_around(co, pivot, axis, angle_rad, weight):
    """Smoothly rotate 3D numpy points around a pivot + axis with per-vertex weights."""
    if not np.any(weight > 1e-4):
        return co
    p = np.array(pivot, dtype=np.float32)
    rel = co - p
    k = np.array(axis, dtype=np.float32)
    k = k / (np.linalg.norm(k) + 1e-8)
    ang = (angle_rad * weight).astype(np.float32)
    ca = np.cos(ang)[:, None]
    sa = np.sin(ang)[:, None]
    dot = (rel * k).sum(axis=1, keepdims=True)
    cross = np.cross(k, rel)
    rotated = rel * ca + cross * sa + k * dot * (1.0 - ca)
    return p + rotated


def import_single_mesh(filepath, new_name):
    """Import a GLB and return its primary mesh object, preserving materials/textures."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=filepath)
    added = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in added if o.type == "MESH"]
    for o in added:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    if not meshes:
        raise RuntimeError(f"No mesh found in {filepath}")
    obj = meshes[0]
    obj.name = new_name
    obj.data.name = new_name + "_mesh"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def weld_and_decimate(obj, target_tris, weld_dist=0.0005):
    """Weld split UV-island boundary vertices (preserving per-loop UVs) so decimation
    produces a clean watertight mesh with continuous smooth normals, zero cracks."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    v_before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=weld_dist)
    v_after = len(bm.verts)
    bm.to_mesh(me)
    bm.free()
    me.update()
    print(f"   [weld] {obj.name}: {v_before} -> {v_after} verts")

    for pass_i in range(2):
        cur_tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
        if cur_tris <= target_tris * 1.06:
            break
        ratio = max(0.005, float(target_tris) / float(cur_tris))
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        mod = obj.modifiers.new(name=f"Decimate_{pass_i}", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        mod.use_symmetry = False
        bpy.ops.object.modifier_apply(modifier=mod.name)

    for p in obj.data.polygons:
        p.use_smooth = True
    me.validate(verbose=False)
    return sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)


def configure_material(obj, new_name, keep_orm, roughness, metallic, albedo_size, orm_size=0):
    """Clean PBR setup: keep sleigh ORM for lacquer/gold contrast; use clean scalar PBR for Santa & deer."""
    for mat in obj.data.materials:
        if not mat or not mat.node_tree:
            continue
        mat.name = new_name
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue

        base_img_node = None
        if bsdf.inputs["Base Color"].is_linked:
            src_node = bsdf.inputs["Base Color"].links[0].from_node
            if src_node.type == "TEX_IMAGE":
                base_img_node = src_node

        for node in list(nt.nodes):
            if node.type != "TEX_IMAGE" or not node.image:
                continue
            img = node.image
            if node == base_img_node:
                w, h = img.size[0], img.size[1]
                if w > albedo_size or h > albedo_size:
                    img.scale(albedo_size, albedo_size)
                img.pack()
                print(f"  [tex] {new_name} albedo: {w}x{h} -> {img.size[0]}x{img.size[1]}")
            else:
                if keep_orm and orm_size > 0:
                    w, h = img.size[0], img.size[1]
                    if w > orm_size or h > orm_size:
                        img.scale(orm_size, orm_size)
                    img.pack()
                    print(f"  [tex] {new_name} ORM: {w}x{h} -> {img.size[0]}x{img.size[1]}")
                else:
                    old_img = img
                    nt.nodes.remove(node)
                    if old_img.users == 0:
                        bpy.data.images.remove(old_img)

        if not keep_orm:
            for sock_name in ("Roughness", "Metallic"):
                sock = bsdf.inputs.get(sock_name)
                if sock:
                    for lk in list(sock.links):
                        nt.links.remove(lk)
            bsdf.inputs["Roughness"].default_value = roughness
            bsdf.inputs["Metallic"].default_value = metallic


def pose_santa_seated(obj):
    """Deform standing Santa A-pose (at full high-res BEFORE decimation) into a warm,
    natural seated driving pose facing +X (Blender), with rigid gloved hands (zero finger stretch).

    Source Santa stands z=[0, 1.80], facing -Y, arms out along +-X.
    Rotating +90 deg around Z maps -Y (front) -> +X (flight direction),
    +X (left arm) -> +Y (left), -X (right arm) -> -Y (right).
    """
    me = obj.data
    me.transform(Matrix.Rotation(math.pi * 0.5, 4, "Z"))

    arr = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", arr)
    orig = arr.reshape((-1, 3)).copy()
    co = orig.copy()

    # Compute clean arm & forearm masks strictly from rest coordinates so the entire
    # gloved hand (|y| > 0.45 in rest pose) moves rigidly with w = 1.0 (no finger stretching!).
    for side in (-1.0, 1.0):
        y_side = orig[:, 1] * side
        arm_z = smoothstep(0.56, 0.68, orig[:, 2]) * (1.0 - smoothstep(1.38, 1.48, orig[:, 2]))
        w_arm = smoothstep(0.20, 0.30, y_side) * arm_z
        w_fore = smoothstep(0.35, 0.44, y_side) * arm_z

        shoulder = (0.00, side * 0.23, 1.32)
        # Drop upper arm down toward sides & pitch comfortably forward (+X)
        co = rotate_pts_around(co, shoulder, (1, 0, 0), -side * math.radians(16.0), w_arm)
        co = rotate_pts_around(co, shoulder, (0, 1, 0), -math.radians(38.0), w_arm)

        # Compute actual transformed elbow pivot so forearm bends cleanly around true elbow
        elbow_rest = np.array([[0.00, side * 0.38, 1.12]], dtype=np.float32)
        elbow_pt = rotate_pts_around(elbow_rest, shoulder, (1, 0, 0), -side * math.radians(16.0), np.array([1.0]))
        elbow_pt = rotate_pts_around(elbow_pt, shoulder, (0, 1, 0), -math.radians(38.0), np.array([1.0]))[0]

        # Swing forearm + gloved hand inward & forward toward reins (well clear of seat)
        co = rotate_pts_around(co, elbow_pt, (0, 0, 1), -side * math.radians(26.0), w_fore)
        co = rotate_pts_around(co, elbow_pt, (0, 1, 0), -math.radians(26.0), w_fore)

    # 2. Bend ONLY the legs (|y| < 0.30, strictly excluding hanging arms/gloves!) at hip
    in_legs = 1.0 - smoothstep(0.25, 0.34, np.abs(orig[:, 1]))
    w_hip = (1.0 - smoothstep(0.66, 0.84, orig[:, 2])) * in_legs
    hip_pivot = (0.02, 0.00, 0.78)
    co = rotate_pts_around(co, hip_pivot, (0, 1, 0), -math.radians(76.0), w_hip)

    # 3. Bend lower legs smoothly downward at knees so boots tuck cleanly in footwell
    w_knee = (1.0 - smoothstep(0.40, 0.54, orig[:, 2])) * in_legs
    knee_rest = np.array([[0.02, 0.00, 0.46]], dtype=np.float32)
    knee_pt = rotate_pts_around(knee_rest, hip_pivot, (0, 1, 0), -math.radians(76.0), np.array([1.0]))[0]
    co = rotate_pts_around(co, knee_pt, (0, 1, 0), math.radians(66.0), w_knee)

    # Measure final gloved hand centers from rest hand mask (|y| > 0.48)
    lh_mask = (orig[:, 1] > 0.48) & (orig[:, 2] > 0.66) & (orig[:, 2] < 1.15)
    rh_mask = (orig[:, 1] < -0.48) & (orig[:, 2] > 0.66) & (orig[:, 2] < 1.15)
    lh = co[lh_mask].mean(axis=0) if np.any(lh_mask) else np.array([0.42, 0.28, 1.05])
    rh = co[rh_mask].mean(axis=0) if np.any(rh_mask) else np.array([0.42, -0.28, 1.05])

    me.vertices.foreach_set("co", co.ravel())
    me.update()
    return lh, rh


def prepare_deer_neutral_with_leg_weights(obj):
    """Orient Grab3D Reindeer to face +X in neutral standing pose and bake linear
    per-vertex 4-leg smooth weights into COLOR_0 (R=FL, G=FR, B=BL, A=BR).
    """
    me = obj.data
    me.transform(Matrix.Rotation(math.pi * 0.5, 4, "Z"))

    arr = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", arr)
    orig = arr.reshape((-1, 3)).copy()

    legs = orig[orig[:, 2] < 0.45]
    fl_pts = legs[(legs[:, 0] > -0.20) & (legs[:, 1] > 0.045)]
    fr_pts = legs[(legs[:, 0] > -0.20) & (legs[:, 1] < 0.045)]
    bl_pts = legs[(legs[:, 0] < -0.20) & (legs[:, 1] > 0.045)]
    br_pts = legs[(legs[:, 0] < -0.20) & (legs[:, 1] < 0.045)]

    l_y = float(np.concatenate([fl_pts[:, 1], bl_pts[:, 1]]).mean())
    r_y = float(np.concatenate([fr_pts[:, 1], br_pts[:, 1]]).mean())
    y_mid = 0.5 * (l_y + r_y)

    f_x = float(np.concatenate([fl_pts[:, 0], fr_pts[:, 0]]).mean())
    b_x = float(np.concatenate([bl_pts[:, 0], br_pts[:, 0]]).mean())
    x_mid = 0.5 * (f_x + b_x)

    is_l = smoothstep(y_mid - 0.035, y_mid + 0.035, orig[:, 1])
    is_r = 1.0 - is_l
    is_f = smoothstep(x_mid - 0.10, x_mid + 0.10, orig[:, 0])
    is_b = 1.0 - is_f

    w_front_z = 1.0 - smoothstep(0.46, 0.72, orig[:, 2])
    w_front_x = 1.0 - smoothstep(0.24, 0.36, orig[:, 0]) * smoothstep(0.44, 0.56, orig[:, 2])
    w_back_z = 1.0 - smoothstep(0.48, 0.74, orig[:, 2])
    w_back_x = smoothstep(-0.28, -0.44, orig[:, 0]) * smoothstep(0.44, 0.56, orig[:, 2]) + (
        1.0 - smoothstep(0.44, 0.56, orig[:, 2])
    )
    w_back_x = np.clip(w_back_x, 0.0, 1.0)

    w_fl = (is_f * is_l * w_front_z * w_front_x).astype(np.float32)
    w_fr = (is_f * is_r * w_front_z * w_front_x).astype(np.float32)
    w_bl = (is_b * is_l * w_back_z * w_back_x).astype(np.float32)
    w_br = (is_b * is_r * w_back_z * w_back_x).astype(np.float32)

    while len(me.color_attributes) > 0:
        me.color_attributes.remove(me.color_attributes[0])
    col_attr = me.color_attributes.new(name="LegWeights", type="FLOAT_COLOR", domain="POINT")
    rgba = np.stack([w_fl, w_fr, w_bl, w_br], axis=1).astype(np.float32)
    col_attr.data.foreach_set("color", rgba.ravel())
    me.color_attributes.active_color = col_attr
    me.color_attributes.render_color_index = 0

    print(
        f"   [weights] LegWeights verts >0.5: "
        f"FL={int((w_fl > 0.5).sum())} FR={int((w_fr > 0.5).sum())} "
        f"BL={int((w_bl > 0.5).sum())} BR={int((w_br > 0.5).sum())} "
        f"(y_mid={y_mid:.3f}, x_mid={x_mid:.3f}, total_verts={len(me.vertices)})"
    )

    co = orig.copy()
    co[:, 2] -= 0.82
    me.vertices.foreach_set("co", co.ravel())
    me.update()

    s = DEER_SCALE
    f_pivot_z = 0.64
    b_pivot_z = 0.68
    f_knee_z = 0.30
    b_hock_z = 0.33
    print(f"   [const] FRONT_PIVOT = [{f_x * s:.4f}, {(f_pivot_z - 0.82) * s:.4f}]")
    print(f"   [const] FRONT_KNEE_Y = {(f_knee_z - 0.82) * s:.4f}")
    print(f"   [const] BACK_PIVOT  = [{b_x * s:.4f}, {(b_pivot_z - 0.82) * s:.4f}]")
    print(f"   [const] BACK_HOCK_Y = {(b_hock_z - 0.82) * s:.4f}")

    snout_mask = (np.abs(co[:, 1]) < 0.25) & (co[:, 2] > 0.08) & (co[:, 2] < 0.25)
    snout_pts = co[snout_mask]
    nt = snout_pts[int(np.argmax(snout_pts[:, 0]))]
    print(f"   [const] DEER_NOSE_LOCAL = ({nt[0] * s:.4f}, {nt[2] * s:.4f}, {-nt[1] * s:.4f})")

    neck_mask = (co[:, 0] > 0.15) & (co[:, 0] < 0.45) & (co[:, 2] > 0.05) & (co[:, 2] < 0.35)
    neck_pts = co[neck_mask]
    if len(neck_pts):
        nc = neck_pts.mean(axis=0)
        print(f"   [const] DEER_NECK_LOCAL = ({nc[0] * s:.4f}, {nc[2] * s:.4f}, {-nc[1] * s:.4f})")


def make_empty(name, location_b, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.12
    e.location = location_b
    bpy.context.collection.objects.link(e)
    if parent:
        e.parent = parent
    return e


def main():
    clear_scene()

    print("1. Importing, welding & decimating Realistic Santa Sleigh (CC0 1.0)...")
    sleigh = import_single_mesh(SLEIGH_SRC, "SleighMesh")
    sleigh.data.transform(Matrix.Rotation(math.pi, 4, "Z"))
    sleigh.data.transform(Matrix.Translation((0.0, 0.0, -0.58)))
    sleigh_tris = weld_and_decimate(sleigh, SLEIGH_TARGET_TRIS)
    configure_material(
        sleigh,
        "Mat_Sleigh",
        keep_orm=True,
        roughness=0.42,
        metallic=0.35,
        albedo_size=SLEIGH_ALBEDO_SIZE,
        orm_size=SLEIGH_ORM_SIZE,
    )
    print(f"   SleighMesh tris: {sleigh_tris}")

    print("2. Importing, posing seated (high-res), welding & decimating Santa Claus (CC0 1.0)...")
    santa = import_single_mesh(SANTA_SRC, "SantaMesh")
    lh_raw, rh_raw = pose_santa_seated(santa)
    santa_tris = weld_and_decimate(santa, SANTA_TARGET_TRIS)
    configure_material(
        santa,
        "Mat_Santa",
        keep_orm=False,
        roughness=0.74,
        metallic=0.04,
        albedo_size=CHAR_ALBEDO_SIZE,
    )
    santa_scale = 0.80
    santa_offset = (-0.11, 0.0, -0.42)
    santa.scale = (santa_scale, santa_scale, santa_scale)
    santa.location = santa_offset
    bpy.ops.object.select_all(action="DESELECT")
    santa.select_set(True)
    bpy.context.view_layer.objects.active = santa
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    lh_sleigh = (
        float(lh_raw[0] * santa_scale + santa_offset[0]),
        float(lh_raw[1] * santa_scale + santa_offset[1]),
        float(lh_raw[2] * santa_scale + santa_offset[2]),
    )
    rh_sleigh = (
        float(rh_raw[0] * santa_scale + santa_offset[0]),
        float(rh_raw[1] * santa_scale + santa_offset[1]),
        float(rh_raw[2] * santa_scale + santa_offset[2]),
    )
    print(f"   SantaMesh tris: {santa_tris}")
    print(f"   [const] Santa hands (SleighRoot local Blender): L={tuple(round(v, 3) for v in lh_sleigh)} R={tuple(round(v, 3) for v in rh_sleigh)}")

    print("3. Importing, welding, decimating & baking Reindeer leg weights (CC0 1.0)...")
    deer = import_single_mesh(DEER_SRC, "ReindeerMaster")
    deer_tris = weld_and_decimate(deer, DEER_TARGET_TRIS)
    prepare_deer_neutral_with_leg_weights(deer)
    configure_material(
        deer,
        "Mat_Reindeer",
        keep_orm=False,
        roughness=0.84,
        metallic=0.0,
        albedo_size=CHAR_ALBEDO_SIZE,
    )
    deer.scale = (DEER_SCALE, DEER_SCALE, DEER_SCALE)
    bpy.ops.object.select_all(action="DESELECT")
    deer.select_set(True)
    bpy.context.view_layer.objects.active = deer
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    print(f"   ReindeerMaster tris: {deer_tris}")

    sleigh_root = make_empty("SleighRoot", (-1.85, 0.0, 0.0))
    sleigh.parent = sleigh_root
    santa.parent = sleigh_root

    # Blender +Y -> Three.js -Z (LEFT); Blender -Y -> Three.js +Z (RIGHT)
    make_empty("LanternAnchor", (1.14, 0.0, 0.68), parent=sleigh_root)
    make_empty("ReinsLeftAnchor", lh_sleigh, parent=sleigh_root)
    make_empty("ReinsRightAnchor", rh_sleigh, parent=sleigh_root)

    deer.location = (0.0, 0.0, 0.0)

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    print("4. Exporting apps/web/public/assets/sleigh.glb ...")
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=JPEG_QUALITY,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )

    sz = os.path.getsize(OUT_GLB)
    print("=== T4 Upgraded Sleigh GLB Export Complete (pre-Meshopt) ===")
    print(f"Output:         {OUT_GLB}")
    print(f"Raw GLB Size:   {sz / 1024:.1f} KB")
    print(f"SleighMesh:     {sleigh_tris} tris")
    print(f"SantaMesh:      {santa_tris} tris")
    print(f"ReindeerMaster: {deer_tris} tris (x4 in Three.js = {deer_tris * 4})")
    print(f"Total unique:   {sleigh_tris + santa_tris + deer_tris} tris")


if __name__ == "__main__":
    main()
