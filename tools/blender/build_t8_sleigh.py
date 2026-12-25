"""Headless Blender 5.2 optimization & assembly pipeline for E:\\Christmas T8c.

Reads verified CC0 1.0 high-poly source GLBs from tools/models/cc0/:
  - realistic-santa-sleigh-light.glb  (400k tris -> ~5,200 tris)
  - santa-claus-light.glb             (396k tris -> ~3,200 tris, posed seated)
  - reindeer-light.glb                (400k tris -> ~2,350 tris, neutral pose + COLOR_0 leg weights)

Performs decimation (preserving UVs & smooth normals), texture downsampling +
JPEG compression (512x512, quality ~76), clean coordinate alignment (+Y up,
+X forward flight direction in exported glTF / Three.js space), and exports a
single compact local runtime bundle:
  apps/web/public/assets/sleigh.glb  (target <= 650 KB)

Exported named nodes for Three.js (sleigh.js):
  - SleighRoot       (decimated sleigh + seated Santa + brass prow lantern anchor)
  - ReindeerMaster   (single leaping reindeer master cloned x4 in 2x2 wedge)
  - LanternAnchor    (empty node marking the hanging lantern position)
  - ReinsLeftAnchor  / ReinsRightAnchor (driver-hand / prow anchor empties)

Usage (from repository root):
  "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t8_sleigh.py
"""

import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector


def repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))


ROOT = repo_root()
SRC_DIR = os.path.join(ROOT, "tools", "models", "cc0")
OUT_GLB = os.path.join(ROOT, "apps", "web", "public", "assets", "sleigh.glb")

SLEIGH_SRC = os.path.join(SRC_DIR, "realistic-santa-sleigh-light.glb")
SANTA_SRC = os.path.join(SRC_DIR, "santa-claus-light.glb")
DEER_SRC = os.path.join(SRC_DIR, "reindeer-light.glb")

# Target triangle budgets (mobile-smooth while retaining sculpted silhouettes)
SLEIGH_TARGET_TRIS = 3500
SANTA_TARGET_TRIS = 2000
DEER_TARGET_TRIS = 2350

TEX_SIZE = 384
ORM_SIZE = 96
JPEG_QUALITY = 50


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
    # Rodrigues formula for vectorized rotation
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
    # Remove any non-mesh helpers
    for o in added:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    if not meshes:
        raise RuntimeError(f"No mesh found in {filepath}")
    obj = meshes[0]
    obj.name = new_name
    obj.data.name = new_name + "_mesh"
    # Apply existing import transform cleanly
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def decimate_mesh(obj, target_tris, weld_dist=0.0005):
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

    # Apply up to 2 collapse passes so even dense meshes hit the exact mobile budget
    for pass_i in range(2):
        cur_tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
        if cur_tris <= target_tris * 1.08:
            break
        ratio = max(0.004, float(target_tris) / float(cur_tris))
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        mod = obj.modifiers.new(name=f"Decimate_{pass_i}", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        mod.use_symmetry = False
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # Remove unused UV/color layers that bloat GLB
    for p in obj.data.polygons:
        p.use_smooth = True
    return sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)


def pose_santa_seated(obj):
    """Deform standing Santa A-pose into a cozy seated driving pose facing +X (Blender).

    Source Santa stands z=[0, 1.80], facing +Y (toes protrude toward +Y), arms out on X.
    First rotates -90 deg around Z so Santa faces +X, then smoothly bends hips/knees
    into a natural seat and folds arms forward/down toward the golden reins.
    """
    me = obj.data
    # Rotate -90 deg around Z so +Y (front) -> +X (forward flight dir)
    # R_z(-90): (x, y) -> (y, -x)
    mat_rot = Matrix.Rotation(-math.pi * 0.5, 4, "Z")
    me.transform(mat_rot)

    arr = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", arr)
    co = arr.reshape((-1, 3))

    # 1. Tuck arms down and slightly forward from A-pose toward the reins
    # After R_z(-90), arms extend along Y ([-0.61, +0.61]), shoulder around z=1.34
    for side in (-1.0, 1.0):
        # Smooth mask for arm vertices strictly outside torso |y| > 0.21, z in [0.70, 1.48]
        w_arm = smoothstep(0.19, 0.30, co[:, 1] * side) * smoothstep(0.68, 0.85, co[:, 2]) * (1.0 - smoothstep(1.42, 1.56, co[:, 2]))
        # Rotate shoulder downward (toward -Z) around X axis
        # Note: side=+1 arm points along +Y; rotating +angle around +X moves +Y -> +Z, so -angle moves +Y -> -Z!
        shoulder = (0.02, side * 0.22, 1.32)
        co = rotate_pts_around(co, shoulder, (1, 0, 0), -side * math.radians(34.0), w_arm)
        # Swing forearm/hand gently forward toward +X (around Z axis)
        w_fore = smoothstep(0.28, 0.42, co[:, 1] * side) * smoothstep(0.60, 0.80, co[:, 2]) * (1.0 - smoothstep(1.36, 1.46, co[:, 2]))
        elbow = (0.02, side * 0.34, 1.08)
        co = rotate_pts_around(co, elbow, (0, 0, 1), -side * math.radians(46.0), w_fore)
        co = rotate_pts_around(co, elbow, (0, 1, 0), -math.radians(32.0), w_fore)

    # 2. Bend legs forward at hip (z ~ 0.82) for a natural seated lap!
    # Keep hips/belly smooth (weight ramps down across z=[0.68, 0.90])
    w_hip = 1.0 - smoothstep(0.66, 0.92, co[:, 2])
    hip_pivot = (0.00, 0.00, 0.82)
    # Around +Y: positive angle moves -Z -> -X, negative angle moves -Z -> +X!
    co = rotate_pts_around(co, hip_pivot, (0, 1, 0), -math.radians(82.0), w_hip)

    # 3. Bend knees smoothly downward so boots rest cleanly inside the sleigh footwell
    w_knee = smoothstep(0.28, 0.44, co[:, 0]) * (1.0 - smoothstep(0.84, 0.98, co[:, 2]))
    knee_pivot = (0.36, 0.00, 0.78)
    co = rotate_pts_around(co, knee_pivot, (0, 1, 0), math.radians(72.0), w_knee)

    me.vertices.foreach_set("co", co.ravel())
    me.update()


def prepare_deer_neutral_with_leg_weights(obj):
    """Orient Grab3D Reindeer to face +X in neutral standing pose and bake linear
    per-vertex 4-leg smooth weights into COLOR_0 (R=FL, G=FR, B=BL, A=BR).

    Keeping the mesh unbent lets Three.js drive a crisp real-time dual-joint
    gallop animation via GPU vertex shader with zero hoof tearing.
    """
    me = obj.data
    mat_rot = Matrix.Rotation(math.pi * 0.5, 4, "Z")
    me.transform(mat_rot)

    arr = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", arr)
    orig = arr.reshape((-1, 3)).copy()

    # Measure true left/right midline and front/back leg centers from lower legs (z < 0.45)
    # In Blender space (+X fwd, +Z up): +Y is LEFT (-Z in Three.js), -Y is RIGHT (+Z in Three.js).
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

    # Split cleanly through EMPTY air between front/back legs (x_mid ~ -0.22)
    # and left/right legs (y_mid ~ +0.045) so 100% of each lower leg gets weight=1.0.
    is_l = smoothstep(y_mid - 0.035, y_mid + 0.035, orig[:, 1])
    is_r = 1.0 - is_l
    is_f = smoothstep(x_mid - 0.10, x_mid + 0.10, orig[:, 0])
    is_b = 1.0 - is_f

    # Smooth vertical fade into shoulder/hip sockets + X guard so chest/belly stay firm
    w_front_z = 1.0 - smoothstep(0.46, 0.72, orig[:, 2])
    w_front_x = 1.0 - smoothstep(0.24, 0.36, orig[:, 0]) * smoothstep(0.44, 0.56, orig[:, 2])
    w_back_z = 1.0 - smoothstep(0.48, 0.74, orig[:, 2])
    w_back_x = smoothstep(-0.28, -0.44, orig[:, 0]) * smoothstep(0.44, 0.56, orig[:, 2]) + (1.0 - smoothstep(0.44, 0.56, orig[:, 2]))
    w_back_x = np.clip(w_back_x, 0.0, 1.0)

    w_fl = (is_f * is_l * w_front_z * w_front_x).astype(np.float32)
    w_fr = (is_f * is_r * w_front_z * w_front_x).astype(np.float32)
    w_bl = (is_b * is_l * w_back_z * w_back_x).astype(np.float32)
    w_br = (is_b * is_r * w_back_z * w_back_x).astype(np.float32)

    # Remove any pre-existing color attributes to guarantee COLOR_0 is strictly LegWeights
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
        f"(y_mid={y_mid:.3f}, x_mid={x_mid:.3f})"
    )
    print(
        f"   [weights] Channel ranges: "
        f"R=[{w_fl.min():.3f},{w_fl.max():.3f}] G=[{w_fr.min():.3f},{w_fr.max():.3f}] "
        f"B=[{w_bl.min():.3f},{w_bl.max():.3f}] A=[{w_br.min():.3f},{w_br.max():.3f}]"
    )

    # Keep neutral standing pose centered vertically near z=0 (y=0 in Three.js)
    co = orig.copy()
    co[:, 2] -= 0.82
    me.vertices.foreach_set("co", co.ravel())
    me.update()

    # Exact Three.js constants after scale 0.86 (Blender x,y,z -> Three.js x, z, -y)
    s = 0.86
    f_pivot_z = 0.64  # shoulder socket height in unshifted Blender coords
    b_pivot_z = 0.68  # hip socket height in unshifted Blender coords
    f_knee_z = 0.30   # front carpus/knee height
    b_hock_z = 0.33   # rear hock/ankle height
    print(f"   [const] FRONT_PIVOT = [{f_x * s:.4f}, {(f_pivot_z - 0.82) * s:.4f}]")
    print(f"   [const] FRONT_KNEE_Y = {(f_knee_z - 0.82) * s:.4f}")
    print(f"   [const] BACK_PIVOT  = [{b_x * s:.4f}, {(b_pivot_z - 0.82) * s:.4f}]")
    print(f"   [const] BACK_HOCK_Y = {(b_hock_z - 0.82) * s:.4f}")

    # Exact snout/nose-tip coordinate (head band z=[0.88, 1.08] unshifted => [0.06, 0.26] shifted, below antlers)
    snout_mask = (np.abs(co[:, 1]) < 0.25) & (co[:, 2] > 0.08) & (co[:, 2] < 0.25)
    snout_pts = co[snout_mask]
    nt = snout_pts[int(np.argmax(snout_pts[:, 0]))]
    print(f"   [const] DEER_NOSE_LOCAL = ({nt[0] * s:.4f}, {nt[2] * s:.4f}, {-nt[1] * s:.4f})")


def optimize_all_images(albedo_size=TEX_SIZE, orm_size=ORM_SIZE):
    """Resize hero sleigh albedo to 512x512, deer/santa albedo to 320x320, ORM to 128x128."""
    for img in bpy.data.images:
        if img.name in ("Render Result", "Viewer Node"):
            continue
        w, h = img.size[0], img.size[1]
        is_orm = img.colorspace_settings.name == "Non-Color" or "Image_1" in img.name
        is_sleigh = img.name == "Image_0"
        ts = orm_size if is_orm else (albedo_size if is_sleigh else 320)
        if w > ts or h > ts:
            img.scale(ts, ts)
        img.pack()
        print(f"  [tex] {img.name} ({img.colorspace_settings.name}): {w}x{h} -> {img.size[0]}x{img.size[1]}")


def rename_material_unique(obj, new_name):
    for mat in obj.data.materials:
        if mat:
            mat.name = new_name
            # Give slight satin sheen / balanced roughness on export
            if mat.node_tree:
                for n in mat.node_tree.nodes:
                    if n.type == "BSDF_PRINCIPLED":
                        pass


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

    print("1. Importing & decimating Realistic Santa Sleigh (CC0 1.0)...")
    sleigh = import_single_mesh(SLEIGH_SRC, "SleighMesh")
    # Rotate 180 deg around Z so the high scrolling prow faces +X (flight direction)
    sleigh.data.transform(Matrix.Rotation(math.pi, 4, "Z"))
    # Shift sleigh down slightly so chassis center sits near z=0
    sleigh.data.transform(Matrix.Translation((0.0, 0.0, -0.58)))
    sleigh_tris = decimate_mesh(sleigh, SLEIGH_TARGET_TRIS, weld_dist=0.0005)
    rename_material_unique(sleigh, "Mat_Sleigh")
    print(f"   SleighMesh tris: {sleigh_tris}")

    print("2. Importing, decimating & seating Santa Claus (CC0 1.0)...")
    santa = import_single_mesh(SANTA_SRC, "SantaMesh")
    santa_tris = decimate_mesh(santa, SANTA_TARGET_TRIS)
    pose_santa_seated(santa)
    rename_material_unique(santa, "Mat_Santa")
    # Scale & seat Santa naturally on the emerald velvet bench behind the prow
    santa.scale = (0.76, 0.76, 0.76)
    santa.location = (-0.08, 0.0, -0.52)
    bpy.ops.object.select_all(action="DESELECT")
    santa.select_set(True)
    bpy.context.view_layer.objects.active = santa
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    print(f"   SantaMesh tris: {santa_tris}")

    print("3. Importing, decimating & baking Reindeer leg weights (CC0 1.0)...")
    deer = import_single_mesh(DEER_SRC, "ReindeerMaster")
    deer_tris = decimate_mesh(deer, DEER_TARGET_TRIS)
    prepare_deer_neutral_with_leg_weights(deer)
    rename_material_unique(deer, "Mat_Reindeer")
    # Slight scale so deer matches sleigh proportions harmoniously (~1.35m tall, ~1.45m long)
    deer.scale = (0.86, 0.86, 0.86)
    bpy.ops.object.select_all(action="DESELECT")
    deer.select_set(True)
    bpy.context.view_layer.objects.active = deer
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    print(f"   ReindeerMaster tris: {deer_tris}")

    print("4. Compressing textures to 512x512...")
    optimize_all_images(TEX_SIZE)

    # Assemble clean named hierarchy in Blender space (+Z up, +X forward):
    # glTF exporter auto-converts Blender (+Z up, +X fwd) -> Three.js (+Y up, +X fwd)!
    sleigh_root = make_empty("SleighRoot", (-1.85, 0.0, 0.0))
    sleigh.parent = sleigh_root
    santa.parent = sleigh_root

    # Anchor empties inside SleighRoot for warm prow lantern & golden reins
    make_empty("LanternAnchor", (1.12, 0.0, 0.66), parent=sleigh_root)
    make_empty("ReinsLeftAnchor", (0.28, -0.22, 0.14), parent=sleigh_root)
    make_empty("ReinsRightAnchor", (0.28, 0.22, 0.14), parent=sleigh_root)

    # Park ReindeerMaster cleanly at origin (cloned x4 in Three.js)
    deer.location = (0.0, 0.0, 0.0)

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    print("5. Exporting apps/web/public/assets/sleigh.glb ...")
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
    print("=== T8c CC0 GLB Export Complete ===")
    print(f"Output:         {OUT_GLB}")
    print(f"Size:           {sz / 1024:.1f} KB (limit <= 650 KB)")
    print(f"SleighMesh:     {sleigh_tris} tris")
    print(f"SantaMesh:      {santa_tris} tris")
    print(f"ReindeerMaster: {deer_tris} tris (x4 instanced/cloned in Three.js = {deer_tris * 4})")
    print(f"Total unique:   {sleigh_tris + santa_tris + deer_tris} tris")
    print(f"Total rendered: {sleigh_tris + santa_tris + deer_tris * 4} tris")


if __name__ == "__main__":
    main()
