"""Headless Blender 5.2 asset pipeline for E:\\Christmas T9 clearing & cabin props.

Combines the verified CC0 1.0 realistic snowman (from tools/models/cc0/) with
precision-sculpted hard-surface architecture, layered 3D evergreen wreath,
three editorial wrapped gift boxes, and an articulated vintage plush teddy bear
into a single compact local GLB bundle:
  apps/web/public/assets/clearing-props.glb  (hard limit <= 500 KB, <= 18k rendered tris)

Exported named root nodes (Three.js +Y up, +Z front):
  - SnowmanBody        (CC0 realistic snowman, UV-welded & decimated)
  - CabinWreath        (Layered 3D pine-sprig wreath, pinecones, berries & velvet bow)
  - GiftStack          (Burgundy tartan box + forest bow + stacked mini gold box -> giftIndex 0)
  - GiftBoxCream       (Cream-gold pinstripe box + crimson satin bow -> giftIndex 1)
  - GiftBoxGreen       (Forest-green gold-dot box + antique gold bow -> giftIndex 2)
  - CabinDoor          (Paneled crimson door, trim casing, hinges, knocker)
  - CabinWindowFront   (Deep mullion window casing + slim louvered shutters, 0.70x0.86)
  - CabinWindowSide    (Deep mullion window casing + louvered shutters, 0.62x0.76)
  - CabinPorchLantern  (Hexagonal wrought-iron hanging lantern cage, pivot at top hook)
  - BearBody           (Articulated vintage plush teddy bear torso/legs/scarf/bell)
  - BearHead           (Origin at neck pivot (0, 0.90, 0) in Three.js)
  - BearHat            (Origin at (0, 0.98, 0))
  - BearArmL           (Origin at left shoulder (-0.28, 0.72, 0.02))
  - BearArmR           (Origin at right shoulder (0.28, 0.72, 0.02))
  - PathLanternMaster  (Ornate iron/timber cage path lantern + snow cap, instanced x3)
  - MailboxBody        (European cast-iron pedestal + crimson arch box + envelope + snow)
  - MailboxFlag        (Brass signal flag, pivot at (0.275, 1.30, 0.22))
  - SignpostFrame      (Carved timber post + wrought-iron scrollwork + molded frame + holly)
  - ParkBench          (Warm timber slats + scrolled wrought-iron frame + soft snow drift)
  - StreetLamp         (Victorian fluted iron lamppost + curved arm + hex amber lantern at (-0.48, 2.48, 0))
  - CocoaMug           (Burgundy ceramic mug + dark cocoa + toasted cream marshmallows)
  - RobinBody          (European robin torso, legs, brick-red breast & upturned tail, feet at origin)
  - RobinHead          (Origin at neck pivot (0, 0.215, 0.065))
  - RobinWingL         (Origin at left wing pivot (-0.072, 0.175, 0.015))
  - RobinWingR         (Origin at right wing pivot (0.072, 0.175, 0.015))
  - OwlBody            (Storybook winter owl torso, frost belly, tail & talons, feet at origin)
  - OwlHead            (Origin at neck pivot (0, 0.278, 0.012) with ear tufts & amber eyes)
  - OwlWingL           (Origin at left shoulder pivot (-0.106, 0.222, 0.002))
  - OwlWingR           (Origin at right shoulder pivot (0.106, 0.222, 0.002))
  - FenceSegment       (Low rustic winter timber fence, 2.40m wide, snow-capped posts)

Usage (from repository root):
  "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t9_props.py
"""

import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector, Euler


def repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))


ROOT = repo_root()
SRC_DIR = os.path.join(ROOT, "tools", "models", "cc0")
OUT_GLB = os.path.join(ROOT, "apps", "web", "public", "assets", "clearing-props.glb")
SNOWMAN_SRC = os.path.join(SRC_DIR, "realistic-snowman-light.glb")

SNOWMAN_TRIS = 1980
CC0_TEX_SNOWMAN = 360
JPEG_QUALITY = 54


# ---------------------------------------------------------------------------
# Coordinate helpers: author in Three.js (+Y up, +Z front),
# convert to Blender (+Z up, -Y front) so glTF export_yup=True maps 1:1 back.
# ---------------------------------------------------------------------------

def t2b(x, y, z):
    return Vector((x, -z, y))


def rot_t2b_matrix(rx=0.0, ry=0.0, rz=0.0):
    C = Matrix.Rotation(math.pi * 0.5, 4, "X")
    Mt = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
    return C @ Mt @ C.inverted()


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj, smooth=True):
    for p in obj.data.polygons:
        p.use_smooth = smooth


def tri_count(obj):
    if not obj or obj.type != "MESH":
        return 0
    return sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)


def make_obj(name, bm, mat=None, smooth=True, parent=None, loc_t=(0, 0, 0)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    obj.location = t2b(*loc_t)
    if mat is not None:
        me.materials.append(mat)
    set_smooth(obj, smooth)
    if parent is not None:
        obj.parent = parent
    return obj


def join_objects(objs, name, loc_t=(0, 0, 0), parent=None, shift_mesh=True):
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    if len(objs) == 1:
        o = objs[0]
        o.name = name
        o.location = t2b(*loc_t)
        if parent is not None:
            o.parent = parent
        return o
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = name
    res.data.name = name + "_mesh"
    target_b = t2b(*loc_t)
    if shift_mesh:
        delta = target_b - res.location
        res.data.transform(Matrix.Translation(-delta))
    res.location = target_b
    if parent is not None:
        res.parent = parent
    return res


def make_pbr_mat(name, color, roughness=0.7, metallic=0.0, image=None, normal_image=None, normal_strength=0.6):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if normal_image is not None:
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = normal_image
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_image_from_rgba(name, rgba_float, colorspace="sRGB"):
    h, w, _ = rgba_float.shape
    img = bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(rgba_float.ravel().astype(np.float32))
    img.pack()
    return img


# ---------------------------------------------------------------------------
# Compact procedural textures (embedded into GLB as compact JPEGs)
# ---------------------------------------------------------------------------

def make_gift_paper_tex(name, bg_rgb, dot_rgb, mode="dots", size=256):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    img = np.ones((size, size, 4), dtype=np.float32)
    img[:, :, 0] = bg_rgb[0]
    img[:, :, 1] = bg_rgb[1]
    img[:, :, 2] = bg_rgb[2]

    rng = np.random.default_rng({"dots": 123, "plaid": 456, "tartan": 789}.get(mode, 123))
    grain = (rng.random((size, size)).astype(np.float32) - 0.5) * 0.042
    for c in range(3):
        img[:, :, c] = np.clip(img[:, :, c] + grain, 0.0, 1.0)

    if mode == "dots":
        grid = 8.0
        gx = xx * grid
        gy = yy * grid
        row = np.floor(gy)
        fx = (gx + (row % 2) * 0.5) % 1.0 - 0.5
        fy = gy % 1.0 - 0.5
        d = np.sqrt(fx * fx + fy * fy)
        m = np.clip((0.12 - d) / 0.03, 0.0, 1.0)
        for c in range(3):
            img[:, :, c] = img[:, :, c] * (1 - m) + dot_rgb[c] * m
    elif mode == "tartan":
        # Rich heritage burgundy/forest/antique-gold tartan check
        def stripe(coord, freq, width):
            return np.clip((width - np.abs((coord * freq) % 1.0 - 0.5)) / 0.015, 0.0, 1.0)
        dark_band = np.maximum(stripe(xx, 4.0, 0.14), stripe(yy, 4.0, 0.14))
        for c in range(3):
            img[:, :, c] = img[:, :, c] * (1 - dark_band * 0.55) + 0.04 * dark_band
        green_band = np.maximum(stripe(xx + 0.125, 4.0, 0.055), stripe(yy + 0.125, 4.0, 0.055))
        g_col = (0.09, 0.22, 0.14)
        for c in range(3):
            img[:, :, c] = img[:, :, c] * (1 - green_band * 0.72) + g_col[c] * green_band * 0.72
        gold_line = np.maximum(stripe(xx + 0.04, 4.0, 0.018), stripe(yy + 0.04, 4.0, 0.018))
        for c in range(3):
            img[:, :, c] = img[:, :, c] * (1 - gold_line * 0.85) + dot_rgb[c] * gold_line * 0.85
    else:
        p1 = np.abs(((xx + yy) * 6.0) % 1.0 - 0.5) < 0.030
        p2 = np.abs(((xx - yy + 2.0) * 6.0) % 1.0 - 0.5) < 0.018
        m = np.clip(np.where(p1, 0.65, 0.0) + np.where(p2, 0.45, 0.0), 0.0, 1.0)
        for c in range(3):
            img[:, :, c] = img[:, :, c] * (1 - m) + dot_rgb[c] * m
        gx = ((xx + yy) * 6.0) % 1.0 - 0.5
        gy = ((xx - yy + 2.0) * 6.0) % 1.0 - 0.5
        star = (np.abs(gx) + np.abs(gy)) < 0.08
        for c in range(3):
            img[:, :, c] = np.where(star, np.clip(dot_rgb[c] * 1.08, 0, 1), img[:, :, c])

    return make_image_from_rgba(name, img, "sRGB")


def make_plush_knit_normal(name="PlushNormal", size=256):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    rng = np.random.default_rng(771)
    coarse = np.sin(xx * math.tau * 22) * np.cos(yy * math.tau * 22) * 0.25
    fine = rng.normal(0.0, 0.35, (size, size)).astype(np.float32)
    h = coarse + fine
    for _ in range(2):
        h = (h + np.roll(h, 1, 0) + np.roll(h, -1, 0) + np.roll(h, 1, 1) + np.roll(h, -1, 1)) * 0.2
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2.2
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 2.2
    nz = np.ones_like(dx)
    ln = np.sqrt(dx * dx + dy * dy + nz * nz) + 1e-6
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, 0] = (-dx / ln) * 0.5 + 0.5
    rgba[:, :, 1] = (-dy / ln) * 0.5 + 0.5
    rgba[:, :, 2] = (nz / ln) * 0.5 + 0.5
    return make_image_from_rgba(name, rgba, "Non-Color")


# ---------------------------------------------------------------------------
# CC0 Snowman Import + UV-Weld + Decimate + Texture Compress
# ---------------------------------------------------------------------------

def import_and_decimate_cc0(filepath, name, target_tris, tex_size):
    before = set(bpy.data.objects)
    before_imgs = set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=filepath)
    added = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in added if o.type == "MESH"]
    for o in added:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    if not meshes:
        raise RuntimeError(f"No mesh found in {filepath}")
    obj = meshes[0]
    obj.name = name
    obj.data.name = name + "_mesh"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Gentle seam welding preserves tiny coal eyes/smile/buttons & scarf edges
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    v_before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.00018)
    v_after = len(bm.verts)
    bm.to_mesh(me)
    bm.free()
    me.update()

    # Pass 0 preserves UV seam boundaries so red/white scarf stripes stay sharp
    for pass_i in range(2):
        cur = tri_count(obj)
        if cur <= target_tris * 1.08:
            break
        ratio = max(0.003, float(target_tris) / float(cur))
        mod = obj.modifiers.new(name=f"Dec_{pass_i}", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        if pass_i == 0:
            mod.delimit = {"UV"}
        bpy.ops.object.modifier_apply(modifier=mod.name)

    set_smooth(obj, True)
    obj.data.validate(verbose=False)

    # Drop ORM texture (matte packed snow) and keep crisp resized albedo
    new_imgs = [i for i in bpy.data.images if i not in before_imgs]
    for mat in obj.data.materials:
        if not mat:
            continue
        mat.name = "Mat_" + name
        if mat.node_tree:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                for sock in ("Metallic", "Roughness"):
                    inp = bsdf.inputs.get(sock)
                    if inp and inp.is_linked:
                        for lk in list(inp.links):
                            mat.node_tree.links.remove(lk)
                bsdf.inputs["Metallic"].default_value = 0.0
                bsdf.inputs["Roughness"].default_value = 0.90
            for n in list(mat.node_tree.nodes):
                if n.type == "TEX_IMAGE" and n.image in new_imgs:
                    img = n.image
                    if img.colorspace_settings.name == "Non-Color":
                        mat.node_tree.nodes.remove(n)
                        continue
                    w, h = img.size[0], img.size[1]
                    if w > tex_size or h > tex_size:
                        img.scale(tex_size, tex_size)
                    img.pack()
    print(f"  [CC0] {name}: weld {v_before}->{v_after}, final_tris={tri_count(obj)}, tex={tex_size}px")
    return obj


def center_base_origin(obj, target_height=None):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    zmin = min(zs)
    h = max(zs) - min(zs)
    sc = (target_height / h) if (target_height is not None and h > 1e-5) else 1.0
    mat = Matrix.Scale(sc, 4) @ Matrix.Translation((-cx, -cy, -zmin))
    obj.data.transform(mat)
    obj.location = (0, 0, 0)
    return obj


# ---------------------------------------------------------------------------
# Geometry building primitives (in Three.js coordinates)
# ---------------------------------------------------------------------------

def _merge_bm(dst, src):
    me = bpy.data.meshes.new("_tmp_merge")
    src.to_mesh(me)
    src.free()
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def bm_box(bm, sx, sy, sz, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, segs=1):
    b_tmp = bmesh.new()
    bmesh.ops.create_cube(b_tmp, size=1.0)
    bmesh.ops.scale(b_tmp, vec=(sx, sz, sy), verts=b_tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            b_tmp, geom=b_tmp.edges[:], offset=bevel,
            segments=segs, affect="EDGES", clamp_overlap=True,
        )
    M = Matrix.Translation(t2b(*pos)) @ rot_t2b_matrix(*rot)
    bmesh.ops.transform(b_tmp, matrix=M, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def bm_cyl(bm, r_bot, r_top, depth, segs=10, pos=(0, 0, 0), rot=(0, 0, 0)):
    b_tmp = bmesh.new()
    bmesh.ops.create_cone(
        b_tmp, cap_ends=True, cap_tris=False, segments=segs,
        radius1=r_bot, radius2=r_top, depth=depth,
    )
    M = Matrix.Translation(t2b(*pos)) @ rot_t2b_matrix(*rot)
    bmesh.ops.transform(b_tmp, matrix=M, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def bm_sphere(bm, r, u_segs=12, v_segs=8, pos=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), noise_amp=0.0, noise_seed=1):
    b_tmp = bmesh.new()
    bmesh.ops.create_uvsphere(b_tmp, u_segments=u_segs, v_segments=v_segs, radius=r)
    for v in b_tmp.verts:
        p = v.co
        if noise_amp > 0.0:
            n = (
                math.sin(p.x * 11.3 + noise_seed) * math.cos(p.y * 9.7 - noise_seed * 0.7) * 0.5
                + math.sin(p.z * 14.1 + p.x * 7.2 + noise_seed * 1.9) * 0.35
                + math.cos((p.x + p.y) * 19.0) * 0.15
            )
            v.co = p * (1.0 + n * noise_amp)
        v.co.x *= scale[0]
        v.co.y *= scale[2]
        v.co.z *= scale[1]
    M = Matrix.Translation(t2b(*pos)) @ rot_t2b_matrix(*rot)
    bmesh.ops.transform(b_tmp, matrix=M, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def bm_tube(bm, points_t, radii, radial_segs=6, closed=False, cap_ends=True):
    pts = [Vector(p) for p in points_t]
    n = len(pts)
    if n < 2:
        return
    rings = []
    prev_t = None
    prev_n = None
    for i in range(n):
        p = pts[i]
        if closed:
            tan = (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
        elif i == 0:
            tan = (pts[1] - p).normalized()
        elif i == n - 1:
            tan = (p - pts[n - 2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        if tan.length < 1e-6:
            tan = Vector((0, 1, 0))
        if prev_n is None:
            ref = Vector((0, 0, 1)) if abs(tan.z) < 0.85 else Vector((1, 0, 0))
            nrm = tan.cross(ref).normalized()
        else:
            axis = prev_t.cross(tan)
            if axis.length > 1e-6:
                ang = prev_t.angle(tan)
                nrm = (Matrix.Rotation(ang, 3, axis.normalized()) @ prev_n).normalized()
            else:
                nrm = prev_n
            nrm = (nrm - tan * nrm.dot(tan)).normalized()
        binrm = tan.cross(nrm).normalized()
        prev_t = tan
        prev_n = nrm
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        ring = []
        for s in range(radial_segs):
            a = (s / radial_segs) * math.tau
            pt = p + (nrm * math.cos(a) + binrm * math.sin(a)) * r
            ring.append(bm.verts.new(t2b(pt.x, pt.y, pt.z)))
        rings.append(ring)
    count = n if closed else n - 1
    for i in range(count):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for s in range(radial_segs):
            sn = (s + 1) % radial_segs
            bm.faces.new((r0[s], r1[s], r1[sn], r0[sn]))
    if not closed and cap_ends:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])


def bm_ribbon_loop(bm, pts_t, half_w, thickness=0.004, closed=False):
    pts = [Vector(p) for p in pts_t]
    n = len(pts)
    rings = []
    for i in range(n):
        p = pts[i]
        if closed:
            tan = (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
        elif i == 0:
            tan = (pts[1] - p).normalized()
        elif i == n - 1:
            tan = (p - pts[n - 2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        up = Vector((0, 1, 0)) if abs(tan.y) < 0.92 else Vector((0, 0, 1))
        side = tan.cross(up).normalized()
        nrm = side.cross(tan).normalized()
        w = half_w[i] if isinstance(half_w, (list, tuple)) else half_w
        corners = [
            p - side * w + nrm * thickness * 0.5,
            p + side * w + nrm * thickness * 0.5,
            p + side * w - nrm * thickness * 0.5,
            p - side * w - nrm * thickness * 0.5,
        ]
        rings.append([bm.verts.new(t2b(c.x, c.y, c.z)) for c in corners])
    count = n if closed else n - 1
    for i in range(count):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for s in range(4):
            sn = (s + 1) % 4
            bm.faces.new((r0[s], r1[s], r1[sn], r0[sn]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])


def add_box_uv(obj, scale=2.2):
    me = obj.data
    uv_layer = me.uv_layers.active or me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            elif ay >= ax and ay >= az:
                u, v = co.x * scale, co.z * scale
            else:
                u, v = co.x * scale, co.y * scale
            uv_layer.data[li].uv = (u, v)


# ---------------------------------------------------------------------------
# Asset Builders
# ---------------------------------------------------------------------------

def add_single_gift_bms(bm_paper, bm_rib, w, h, d, offset=(0, 0, 0), rot_y=0.0):
    """Append a folded-lid gift box + satin cross-ribbons + lush 4-loop bow."""
    ox, oy, oz = offset
    M = Matrix.Translation(t2b(ox, oy, oz)) @ rot_t2b_matrix(0, rot_y, 0)

    tmp_p = bmesh.new()
    bm_box(tmp_p, w, h * 0.86, d, pos=(0, h * 0.43, 0), bevel=0.008, segs=1)
    lid_h = h * 0.24
    lid_y = h * 0.88
    bm_box(tmp_p, w * 1.06, lid_h, d * 1.06, pos=(0, lid_y, 0), bevel=0.008, segs=1)
    bmesh.ops.transform(tmp_p, matrix=M, verts=tmp_p.verts)
    _merge_bm(bm_paper, tmp_p)

    tmp_r = bmesh.new()
    rw = min(w, d) * 0.145
    bm_box(tmp_r, rw, h * 0.88, d * 1.028, pos=(0, h * 0.44, 0))
    bm_box(tmp_r, w * 1.028, h * 0.88, rw, pos=(0, h * 0.44, 0))
    bm_box(tmp_r, rw, lid_h + 0.012, d * 1.088, pos=(0, lid_y + 0.002, 0))
    bm_box(tmp_r, w * 1.088, lid_h + 0.012, rw, pos=(0, lid_y + 0.002, 0))

    bow_y = lid_y + lid_h * 0.5 + 0.006
    bm_sphere(tmp_r, rw * 0.56, 8, 6, pos=(0, bow_y + 0.014, 0), scale=(1.1, 0.82, 0.92))
    loop_r = min(w, d) * 0.30
    for idx, ang in enumerate((0.28, -0.34, math.pi + 0.32, math.pi - 0.28)):
        pts = []
        hw = []
        pitch = 0.42 if idx in (0, 2) else 0.28
        for s in range(10):
            t = s / 9.0
            a = t * math.pi
            rad = math.sin(a) * loop_r
            lx = math.cos(ang) * rad
            lz = math.sin(ang) * rad * 0.72 + (0.014 if idx in (1, 3) else -0.014) * math.sin(a)
            ly = bow_y + 0.012 + math.sin(a) ** 2 * (loop_r * (0.48 + pitch * 0.25)) + (0.016 if idx < 2 else 0.006)
            pts.append((lx, ly, lz))
            hw.append(rw * (0.36 + 0.54 * math.sin(a)))
        bm_ribbon_loop(tmp_r, pts, hw, thickness=0.005)
    for side in (-1, 1):
        pts = [
            (side * 0.014, bow_y + 0.012, 0.012),
            (side * w * 0.16, bow_y + 0.008, d * 0.24),
            (side * w * 0.24, bow_y - 0.002, d * 0.44),
            (side * w * 0.26, lid_y - 0.004, d * 0.545),
        ]
        bm_ribbon_loop(tmp_r, pts, [rw * 0.42, rw * 0.46, rw * 0.48, rw * 0.38], thickness=0.004)
    bmesh.ops.transform(tmp_r, matrix=M, verts=tmp_r.verts)
    _merge_bm(bm_rib, tmp_r)


def build_sculpted_gift(name, w, h, d, paper_mat, ribbon_mat):
    bm_p = bmesh.new()
    bm_r = bmesh.new()
    add_single_gift_bms(bm_p, bm_r, w, h, d)
    op = make_obj(name + "_paper", bm_p, paper_mat, smooth=True)
    add_box_uv(op, scale=2.6)
    orib = make_obj(name + "_ribbon", bm_r, ribbon_mat, smooth=True)
    return join_objects([op, orib], name, loc_t=(0, 0, 0))


def build_gift_stack(mats):
    """Hero two-tier gift stack: heritage burgundy tartan box + forest bow + mini cream/gold parcel."""
    parts = []
    bm_p = bmesh.new()
    bm_r = bmesh.new()
    add_single_gift_bms(bm_p, bm_r, 0.36, 0.24, 0.34, offset=(0, 0, 0), rot_y=0.0)
    op = make_obj("GiftStack_base", bm_p, mats["giftTartan"], smooth=True)
    add_box_uv(op, scale=2.3)
    parts.append(op)
    parts.append(make_obj("GiftStack_baseRib", bm_r, mats["ribbonForest"], smooth=True))

    # Smaller cream-gold angled parcel stacked cleanly on top-left
    bm_p2 = bmesh.new()
    bm_r2 = bmesh.new()
    add_single_gift_bms(bm_p2, bm_r2, 0.21, 0.16, 0.20, offset=(-0.03, 0.242, -0.02), rot_y=0.42)
    op2 = make_obj("GiftStack_top", bm_p2, mats["giftCream"], smooth=True)
    add_box_uv(op2, scale=3.0)
    parts.append(op2)
    parts.append(make_obj("GiftStack_topRib", bm_r2, mats["ribbonGold"], smooth=True))
    return join_objects(parts, "GiftStack", loc_t=(0, 0, 0))


def build_cabin_wreath(mats):
    """Lush layered 3D evergreen wreath with pinecones, crimson berries, gold micro-beads & velvet bow."""
    parts = []
    bm_pine = bmesh.new()
    ring_pts = [(math.cos(i / 14.0 * math.tau) * 0.195, math.sin(i / 14.0 * math.tau) * 0.195, 0.0) for i in range(14)]
    bm_tube(bm_pine, ring_pts, 0.050, radial_segs=6, closed=True)
    for i in range(18):
        a = (i / 18.0) * math.tau
        rad = 0.195 + (0.015 if i % 2 else -0.015)
        ox = math.cos(a) * rad
        oy = math.sin(a) * rad
        oz = 0.032 + (0.014 if i % 3 == 0 else 0.0)
        bm_cyl(bm_pine, 0.046, 0.008, 0.148, segs=4, pos=(ox, oy, oz), rot=(0.28, 0.16 * (1 if i % 2 else -1), a + 0.18))
    parts.append(make_obj("WreathPine", bm_pine, mats["holly"], smooth=True))

    bm_cone = bmesh.new()
    for a in (0.72, 2.38, 3.85, 5.45):
        cx, cy = math.cos(a) * 0.192, math.sin(a) * 0.192
        bm_sphere(bm_cone, 0.036, 6, 4, pos=(cx, cy, 0.068), scale=(0.82, 1.25, 0.78), rot=(0.35, 0.25, a))
    parts.append(make_obj("WreathCones", bm_cone, mats["wood"], smooth=True))

    bm_berry = bmesh.new()
    for a in (0.15, 1.52, 2.95, 4.35, 5.95):
        bx, by = math.cos(a) * 0.198, math.sin(a) * 0.198
        for ox, oy, oz in ((0, 0, 0.078), (0.022, 0.014, 0.072), (-0.016, 0.018, 0.074)):
            bm_sphere(bm_berry, 0.017, 5, 4, pos=(bx + ox, by + oy, oz))
    parts.append(make_obj("WreathBerries", bm_berry, mats["crimson"], smooth=True))

    bm_gold = bmesh.new()
    for i in range(6):
        a = (i / 6.0) * math.tau + 0.42
        bm_sphere(bm_gold, 0.016, 5, 4, pos=(math.cos(a) * 0.185, math.sin(a) * 0.185, 0.076))
    parts.append(make_obj("WreathGold", bm_gold, mats["brass"], smooth=True))

    bm_bow = bmesh.new()
    by = -0.195
    bm_sphere(bm_bow, 0.032, 6, 5, pos=(0, by, 0.082), scale=(1.1, 0.85, 0.75))
    for side in (-1, 1):
        pts = [
            (0, by, 0.082),
            (side * 0.065, by + 0.032, 0.098),
            (side * 0.118, by - 0.008, 0.092),
            (side * 0.075, by - 0.042, 0.084),
            (0, by, 0.080),
        ]
        bm_ribbon_loop(bm_bow, pts, [0.016, 0.032, 0.036, 0.028, 0.016], thickness=0.006)
        tail = [
            (side * 0.016, by - 0.015, 0.078),
            (side * 0.042, by - 0.095, 0.075),
            (side * 0.068, by - 0.175, 0.068),
        ]
        bm_ribbon_loop(bm_bow, tail, [0.022, 0.026, 0.020], thickness=0.005)
    parts.append(make_obj("WreathBow", bm_bow, mats["ribbonBurg"], smooth=True))

    return join_objects(parts, "CabinWreath", loc_t=(0, 0, 0))


def build_cabin_door(mats):
    parts = []
    bm_wood = bmesh.new()
    fw, fh = 0.96, 1.88
    bm_box(bm_wood, 0.10, fh, 0.10, pos=(-0.44, 0.0, -0.025), bevel=0.008)
    bm_box(bm_wood, 0.10, fh, 0.10, pos=(0.44, 0.0, -0.025), bevel=0.008)
    bm_box(bm_wood, fw + 0.04, 0.11, 0.11, pos=(0, 0.89, -0.02), bevel=0.008)
    bm_box(bm_wood, fw + 0.14, 0.06, 0.14, pos=(0, 0.965, 0.005), bevel=0.008)
    parts.append(make_obj("DoorFrame", bm_wood, mats["woodDark"], smooth=True))

    bm_door = bmesh.new()
    bm_box(bm_door, 0.78, 1.72, 0.055, pos=(0, 0, -0.01))
    bm_box(bm_door, 0.13, 1.72, 0.036, pos=(-0.325, 0, 0.024), bevel=0.005)
    bm_box(bm_door, 0.13, 1.72, 0.036, pos=(0.325, 0, 0.024), bevel=0.005)
    bm_box(bm_door, 0.56, 0.14, 0.036, pos=(0, 0.79, 0.024), bevel=0.005)
    bm_box(bm_door, 0.56, 0.16, 0.036, pos=(0, -0.02, 0.024), bevel=0.005)
    bm_box(bm_door, 0.56, 0.18, 0.036, pos=(0, -0.77, 0.024), bevel=0.005)
    bm_box(bm_door, 0.44, 0.56, 0.022, pos=(0, 0.39, 0.018), bevel=0.010)
    bm_box(bm_door, 0.44, 0.50, 0.022, pos=(0, -0.40, 0.018), bevel=0.010)
    parts.append(make_obj("DoorLeaf", bm_door, mats["crimson"], smooth=True))

    bm_iron = bmesh.new()
    for hy in (0.56, -0.52):
        bm_box(bm_iron, 0.30, 0.045, 0.016, pos=(-0.24, hy, 0.046))
        bm_cyl(bm_iron, 0.018, 0.018, 0.12, segs=6, pos=(-0.385, hy, 0.048))
        for rx in (-0.31, -0.22, -0.14):
            bm_sphere(bm_iron, 0.012, 6, 4, pos=(rx, hy, 0.055))
    parts.append(make_obj("DoorHinges", bm_iron, mats["iron"], smooth=True))

    bm_brass = bmesh.new()
    bm_box(bm_brass, 0.06, 0.22, 0.016, pos=(0.30, -0.05, 0.046))
    bm_cyl(bm_brass, 0.018, 0.024, 0.04, segs=8, pos=(0.30, -0.02, 0.065), rot=(math.pi * 0.5, 0, 0))
    bm_sphere(bm_brass, 0.036, 10, 7, pos=(0.30, -0.02, 0.092), scale=(1.0, 1.0, 0.85))
    bm_sphere(bm_brass, 0.014, 6, 4, pos=(0.30, -0.11, 0.056), scale=(0.8, 1.2, 0.5))
    knocker_pts = [(math.cos(s / 10.0 * math.tau) * 0.042, -0.18 + math.sin(s / 10.0 * math.tau) * 0.042, 0.048) for s in range(10)]
    bm_tube(bm_brass, knocker_pts, 0.007, radial_segs=5, closed=True)
    bm_sphere(bm_brass, 0.020, 6, 5, pos=(0, -0.135, 0.048))
    parts.append(make_obj("DoorBrass", bm_brass, mats["brass"], smooth=True))

    return join_objects(parts, "CabinDoor", loc_t=(0, 0, 0))


def add_smooth_uv(obj, scale=3.2):
    """Continuous planar/cylindrical UVs (zero per-face seam splitting)."""
    me = obj.data
    uv_layer = me.uv_layers.active or me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            ang = math.atan2(co.y, co.x) / math.tau + 0.5
            uv_layer.data[li].uv = (ang * scale * 0.65, co.z * scale)


def build_cabin_window(name, w, h, shutter_w, mats):
    parts = []
    bm_frame = bmesh.new()
    fw, fh = w + 0.16, h + 0.16
    bm_box(bm_frame, 0.085, fh, 0.11, pos=(-w * 0.5 - 0.042, 0, 0.025))
    bm_box(bm_frame, 0.085, fh, 0.11, pos=(w * 0.5 + 0.042, 0, 0.025))
    bm_box(bm_frame, fw, 0.085, 0.11, pos=(0, h * 0.5 + 0.042, 0.025))
    bm_box(bm_frame, fw, 0.075, 0.11, pos=(0, -h * 0.5 - 0.038, 0.025))
    bm_box(bm_frame, fw + 0.10, 0.055, 0.14, pos=(0, h * 0.5 + 0.10, 0.04))
    bm_box(bm_frame, 0.032, h + 0.01, 0.036, pos=(0, 0, 0.072))
    for hy in (-h * 0.17, h * 0.19):
        bm_box(bm_frame, w + 0.01, 0.028, 0.036, pos=(0, hy, 0.072))
    parts.append(make_obj(name + "_frame", bm_frame, mats["woodDark"], smooth=False))

    bm_shut = bmesh.new()
    sh_h = h + 0.06
    for side in (-1, 1):
        sx = side * (w * 0.5 + 0.09 + shutter_w * 0.5 + 0.012)
        bm_box(bm_shut, 0.030, sh_h, 0.034, pos=(sx - shutter_w * 0.42, 0, 0.05))
        bm_box(bm_shut, 0.030, sh_h, 0.034, pos=(sx + shutter_w * 0.42, 0, 0.05))
        bm_box(bm_shut, shutter_w, 0.048, 0.034, pos=(sx, sh_h * 0.5 - 0.024, 0.05))
        bm_box(bm_shut, shutter_w, 0.048, 0.034, pos=(sx, -sh_h * 0.5 + 0.024, 0.05))
        bm_box(bm_shut, shutter_w, 0.040, 0.032, pos=(sx, 0.0, 0.05))
        for bay_y in (sh_h * 0.24, -sh_h * 0.24):
            for k in range(-1, 2):
                ly = bay_y + k * 0.088
                bm_box(bm_shut, shutter_w - 0.045, 0.044, 0.018, pos=(sx, ly, 0.052), rot=(0.42, 0, 0))
    parts.append(make_obj(name + "_shutters", bm_shut, mats["shutter"], smooth=False))

    bm_iron = bmesh.new()
    for side in (-1, 1):
        hx = side * (w * 0.5 + 0.095)
        for hy in (h * 0.30, -h * 0.30):
            bm_box(bm_iron, 0.055, 0.022, 0.014, pos=(hx + side * 0.015, hy, 0.068))
    parts.append(make_obj(name + "_hinges", bm_iron, mats["iron"], smooth=False))

    return join_objects(parts, name, loc_t=(0, 0, 0))


def build_porch_lantern(mats):
    parts = []
    bm_iron = bmesh.new()
    for k in range(3):
        ry = 0.055 + k * 0.072
        ang_y = (math.pi * 0.5) if (k % 2) else 0.0
        pts = []
        for s in range(8):
            a = (s / 8.0) * math.tau
            x = math.cos(a) * 0.014
            y = ry + math.sin(a) * 0.034
            pts.append((x * math.cos(ang_y), y, x * math.sin(ang_y)))
        bm_tube(bm_iron, pts, 0.0055, radial_segs=4, closed=True)
    bm_cyl(bm_iron, 0.048, 0.022, 0.045, segs=6, pos=(0, 0.058, 0))
    bm_cyl(bm_iron, 0.145, 0.042, 0.075, segs=6, pos=(0, 0.012, 0))
    bm_cyl(bm_iron, 0.118, 0.118, 0.018, segs=6, pos=(0, -0.022, 0))
    bm_cyl(bm_iron, 0.088, 0.100, 0.022, segs=6, pos=(0, -0.175, 0))
    bm_cyl(bm_iron, 0.010, 0.042, 0.065, segs=6, pos=(0, -0.215, 0))
    for i in range(6):
        a = (i / 6.0) * math.tau
        bm_tube(bm_iron, [
            (math.cos(a) * 0.115, -0.022, math.sin(a) * 0.115),
            (math.cos(a) * 0.088, -0.175, math.sin(a) * 0.088),
        ], 0.007, radial_segs=4)
    parts.append(make_obj("PorchLantern_iron", bm_iron, mats["iron"], smooth=True))

    bm_brass = bmesh.new()
    bm_cyl(bm_brass, 0.024, 0.024, 0.018, segs=8, pos=(0, 0.082, 0))
    bm_cyl(bm_brass, 0.092, 0.092, 0.012, segs=6, pos=(0, -0.168, 0))
    parts.append(make_obj("PorchLantern_brass", bm_brass, mats["brass"], smooth=True))

    return join_objects(parts, "CabinPorchLantern", loc_t=(0, 0, 0))


def build_vintage_bear(mats):
    """Smooth-shaded articulated vintage stitched plush teddy bear (~3,100 tris total)."""
    body_parts = []
    bm_fur = bmesh.new()
    bm_sphere(bm_fur, 0.30, 12, 8, pos=(0, 0.44, 0.0), scale=(1.04, 1.12, 0.94), noise_amp=0.025, noise_seed=3)
    bm_sphere(bm_fur, 0.24, 10, 7, pos=(0, 0.68, -0.01), scale=(1.06, 0.85, 0.90), noise_amp=0.02, noise_seed=5)
    for side in (-1, 1):
        bm_sphere(bm_fur, 0.145, 9, 6, pos=(side * 0.22, 0.22, 0.06), scale=(0.95, 0.90, 1.32), rot=(0.08, side * 0.24, 0), noise_amp=0.02, noise_seed=7 + side)
        bm_sphere(bm_fur, 0.125, 9, 6, pos=(side * 0.24, 0.115, 0.20), scale=(0.92, 0.82, 1.15), rot=(0.15, side * 0.22, 0))
    bm_sphere(bm_fur, 0.085, 7, 5, pos=(0, 0.27, -0.27), scale=(1.0, 0.92, 0.85))
    body_parts.append(make_obj("BearTorso", bm_fur, mats["bearFur"], smooth=True))

    bm_cream = bmesh.new()
    bm_sphere(bm_cream, 0.205, 10, 7, pos=(0, 0.46, 0.215), scale=(0.88, 1.06, 0.42))
    # Paw pads offset cleanly along each foot's rotated forward normal (+0.016m proud)
    # to eliminate close-up z-fighting against the plush foot sphere.
    for side in (-1, 1):
        rx, ry = 0.15, side * 0.22
        fx, fy, fz = math.sin(ry) * math.cos(rx), -math.sin(rx), math.cos(ry) * math.cos(rx)
        pad_d = 0.132
        bm_sphere(
            bm_cream, 0.082, 8, 5,
            pos=(side * 0.24 + fx * pad_d, 0.115 + fy * pad_d, 0.20 + fz * pad_d),
            scale=(0.82, 0.88, 0.36),
            rot=(rx, ry, 0),
        )
    body_parts.append(make_obj("BearBellyPads", bm_cream, mats["bearCream"], smooth=True))

    bm_scarf = bmesh.new()
    collar_pts = [(math.cos(s / 14.0 * math.tau) * 0.245, 0.785 + math.sin(s / 14.0 * math.tau) * 0.018, math.sin(s / 14.0 * math.tau) * 0.235) for s in range(14)]
    bm_tube(bm_scarf, collar_pts, 0.068, radial_segs=6, closed=True)
    bm_ribbon_loop(bm_scarf, [(0.11, 0.755, 0.22), (0.15, 0.635, 0.285), (0.18, 0.495, 0.295), (0.19, 0.375, 0.255)], [0.065, 0.068, 0.072, 0.070], thickness=0.036)
    for k in range(4):
        bm_cyl(bm_scarf, 0.008, 0.011, 0.075, segs=4, pos=(0.14 + k * 0.032, 0.325, 0.245), rot=(0.25, 0, (k - 1.5) * 0.12))
    body_parts.append(make_obj("BearScarf", bm_scarf, mats["knitRed"], smooth=True))

    bm_saccent = bmesh.new()
    bm_ribbon_loop(bm_saccent, [(0.175, 0.47, 0.292), (0.184, 0.43, 0.282)], [0.073, 0.073], thickness=0.040)
    body_parts.append(make_obj("BearScarfStripe", bm_saccent, mats["bearCream"], smooth=True))

    bm_bell = bmesh.new()
    bm_sphere(bm_bell, 0.042, 8, 6, pos=(0.04, 0.69, 0.285))
    bm_cyl(bm_bell, 0.016, 0.016, 0.014, segs=6, pos=(0.04, 0.73, 0.282))
    body_parts.append(make_obj("BearBell", bm_bell, mats["brass"], smooth=True))
    bear_body = join_objects(body_parts, "BearBody", loc_t=(0, 0, 0))

    # BearHead (origin at neck pivot (0, 0.90, 0))
    head_parts = []
    bm_hf = bmesh.new()
    bm_sphere(bm_hf, 0.275, 12, 8, pos=(0, 0.10, 0.0), scale=(1.08, 0.96, 0.98), noise_amp=0.018, noise_seed=11)
    for side in (-1, 1):
        bm_sphere(bm_hf, 0.12, 8, 6, pos=(side * 0.15, 0.03, 0.16), scale=(1.0, 0.85, 0.75))
        bm_sphere(bm_hf, 0.105, 8, 6, pos=(side * 0.22, 0.29, -0.02), scale=(1.0, 1.02, 0.58), rot=(0, side * 0.20, -side * 0.28))
    head_parts.append(make_obj("HeadSkull", bm_hf, mats["bearFur"], smooth=True))

    bm_hc = bmesh.new()
    bm_sphere(bm_hc, 0.128, 10, 7, pos=(0, 0.025, 0.225), scale=(1.10, 0.82, 0.78))
    for side in (-1, 1):
        bm_sphere(bm_hc, 0.062, 8, 5, pos=(side * 0.22, 0.29, 0.035), scale=(0.95, 0.95, 0.35), rot=(0, side * 0.20, -side * 0.28))
    head_parts.append(make_obj("HeadCream", bm_hc, mats["bearCream"], smooth=True))

    bm_dark = bmesh.new()
    bm_sphere(bm_dark, 0.036, 7, 5, pos=(0, 0.062, 0.322), scale=(1.22, 0.86, 0.72))
    bm_tube(bm_dark, [(0, 0.038, 0.322), (0, -0.008, 0.312)], 0.007, radial_segs=4)
    for side in (-1, 1):
        bm_tube(bm_dark, [(0, -0.008, 0.312), (side * 0.038, -0.026, 0.298), (side * 0.062, -0.012, 0.282)], 0.006, radial_segs=4)
    head_parts.append(make_obj("HeadNoseMouth", bm_dark, mats["darkGloss"], smooth=True))
    bear_head = join_objects(head_parts, "BearHead", loc_t=(0, 0.90, 0), shift_mesh=False)

    # BearHat (origin at (0, 0.98, 0))
    hat_parts = []
    bm_cap = bmesh.new()
    bm_sphere(bm_cap, 0.258, 12, 7, pos=(0, 0.14, -0.01), scale=(1.04, 0.98, 1.00), noise_amp=0.02, noise_seed=19)
    bm_tube(bm_cap, [(0.0, 0.26, -0.02), (0.06, 0.34, -0.04), (0.14, 0.37, -0.06), (0.20, 0.33, -0.07)], [0.14, 0.095, 0.058, 0.032], radial_segs=6)
    hat_parts.append(make_obj("HatBody", bm_cap, mats["knitRed"], smooth=True))

    bm_trim = bmesh.new()
    brim_pts = [(math.cos(s / 14.0 * math.tau) * (0.255 + math.sin(s / 14.0 * math.tau * 8) * 0.006), 0.145, math.sin(s / 14.0 * math.tau) * 0.242 - 0.01) for s in range(14)]
    bm_tube(bm_trim, brim_pts, 0.048, radial_segs=6, closed=True)
    bm_sphere(bm_trim, 0.066, 8, 6, pos=(0.22, 0.315, -0.07), noise_amp=0.09, noise_seed=23)
    hat_parts.append(make_obj("HatTrim", bm_trim, mats["bearCream"], smooth=True))
    bear_hat = join_objects(hat_parts, "BearHat", loc_t=(0, 0.98, 0), shift_mesh=False)

    def make_arm(name, side, sx):
        arm_parts = []
        bm_a = bmesh.new()
        bm_sphere(bm_a, 0.092, 9, 7, pos=(0, -0.02, 0), scale=(1.0, 1.0, 0.95))
        bm_cyl(bm_a, 0.078, 0.088, 0.28, segs=9, pos=(0, -0.17, 0.01))
        bm_sphere(bm_a, 0.095, 9, 7, pos=(0, -0.32, 0.02), scale=(0.98, 1.10, 0.92))
        arm_parts.append(make_obj(name + "_fur", bm_a, mats["bearFur"], smooth=True))
        bm_p = bmesh.new()
        bm_sphere(bm_p, 0.062, 8, 6, pos=(-side * 0.045, -0.33, 0.055), scale=(0.62, 0.85, 0.72))
        arm_parts.append(make_obj(name + "_pad", bm_p, mats["bearCream"], smooth=True))
        return join_objects(arm_parts, name, loc_t=(sx, 0.72, 0.02), shift_mesh=False)

    return [bear_body, bear_head, bear_hat, make_arm("BearArmL", -1, -0.28), make_arm("BearArmR", 1, 0.28)]


def build_path_lantern(mats):
    parts = []
    bm_iron = bmesh.new()
    bm_cyl(bm_iron, 0.11, 0.092, 0.06, segs=6, pos=(0, 0.03, 0))
    bm_cyl(bm_iron, 0.078, 0.056, 0.10, segs=6, pos=(0, 0.11, 0))
    bm_cyl(bm_iron, 0.054, 0.054, 0.026, segs=6, pos=(0, 0.62, 0))
    bm_cyl(bm_iron, 0.072, 0.112, 0.045, segs=6, pos=(0, 0.655, 0))
    bm_cyl(bm_iron, 0.175, 0.042, 0.10, segs=6, pos=(0, 0.885, 0))
    bm_cyl(bm_iron, 0.022, 0.008, 0.06, segs=6, pos=(0, 0.96, 0))
    for i in range(6):
        a = (i / 6.0) * math.tau
        bm_tube(bm_iron, [(math.cos(a) * 0.102, 0.675, math.sin(a) * 0.102), (math.cos(a) * 0.128, 0.842, math.sin(a) * 0.128)], 0.0085, radial_segs=4)
    parts.append(make_obj("PathLantern_iron", bm_iron, mats["iron"], smooth=True))

    bm_wood = bmesh.new()
    bm_cyl(bm_wood, 0.048, 0.042, 0.48, segs=6, pos=(0, 0.39, 0))
    parts.append(make_obj("PathLantern_wood", bm_wood, mats["woodDark"], smooth=True))

    bm_snow = bmesh.new()
    bm_sphere(bm_snow, 0.16, 12, 8, pos=(0, 0.916, 0), scale=(1.10, 0.34, 1.06), noise_amp=0.06, noise_seed=31)
    bm_sphere(bm_snow, 0.175, 10, 6, pos=(0, 0.015, 0), scale=(1.10, 0.24, 1.05), noise_amp=0.07, noise_seed=33)
    parts.append(make_obj("PathLantern_snow", bm_snow, mats["snow"], smooth=True))

    return join_objects(parts, "PathLanternMaster", loc_t=(0, 0, 0))


def build_vintage_mailbox(mats):
    parts = []
    bm_iron = bmesh.new()
    bm_cyl(bm_iron, 0.20, 0.16, 0.08, segs=10, pos=(0, 0.04, 0))
    bm_cyl(bm_iron, 0.135, 0.105, 0.14, segs=10, pos=(0, 0.15, 0))
    bm_cyl(bm_iron, 0.068, 0.056, 0.80, segs=10, pos=(0, 0.60, 0))
    bm_box(bm_iron, 0.56, 0.045, 0.72, pos=(0, 1.01, 0))
    for sz in (-1, 1):
        bm_tube(bm_iron, [(0, 0.70, sz * 0.06), (0, 0.80, sz * 0.16), (0, 0.91, sz * 0.28), (0, 0.99, sz * 0.30)], 0.018, radial_segs=5)
    for sx in (-1, 1):
        bm_tube(bm_iron, [(sx * 0.06, 0.78, 0), (sx * 0.14, 0.86, 0), (sx * 0.22, 0.96, 0), (sx * 0.24, 1.00, 0)], 0.016, radial_segs=5)
    parts.append(make_obj("MailboxIron", bm_iron, mats["iron"], smooth=True))

    bm_red = bmesh.new()
    bw, bh, bl = 0.52, 0.30, 0.78
    bm_box(bm_red, bw, bh, bl, pos=(0, 1.18, 0), bevel=0.012, segs=1)
    bm_cyl(bm_red, bw * 0.5, bw * 0.5, bl, segs=16, pos=(0, 1.33, 0), rot=(math.pi * 0.5, 0, 0))
    bm_box(bm_red, 0.36, 0.052, 0.055, pos=(0, 1.425, 0.40), rot=(-0.25, 0, 0))
    parts.append(make_obj("MailboxRed", bm_red, mats["crimson"], smooth=True))

    bm_brass = bmesh.new()
    bm_cyl(bm_brass, 0.088, 0.088, 0.028, segs=10, pos=(0, 0.23, 0))
    bm_cyl(bm_brass, 0.072, 0.072, 0.024, segs=10, pos=(0, 0.92, 0))
    bm_box(bm_brass, bw + 0.028, 0.032, bl + 0.028, pos=(0, 1.065, 0))
    bm_box(bm_brass, 0.42, 0.018, 0.022, pos=(0, 1.10, 0.398))
    bm_box(bm_brass, 0.42, 0.018, 0.022, pos=(0, 1.44, 0.398))
    bm_box(bm_brass, 0.018, 0.34, 0.022, pos=(-0.20, 1.27, 0.398))
    bm_box(bm_brass, 0.018, 0.34, 0.022, pos=(0.20, 1.27, 0.398))
    bm_sphere(bm_brass, 0.030, 8, 6, pos=(0.14, 1.22, 0.415))
    bm_box(bm_brass, 0.31, 0.016, 0.024, pos=(0, 1.385, 0.402))
    parts.append(make_obj("MailboxBrass", bm_brass, mats["brass"], smooth=True))

    bm_slot = bmesh.new()
    bm_box(bm_slot, 0.28, 0.034, 0.022, pos=(0, 1.39, 0.398))
    parts.append(make_obj("MailboxSlot", bm_slot, mats["darkGloss"], smooth=False))

    bm_env = bmesh.new()
    bm_box(bm_env, 0.21, 0.009, 0.14, pos=(0.01, 1.36, 0.44), rot=(0.55, 0, 0.08))
    parts.append(make_obj("MailboxEnv", bm_env, mats["bearCream"], smooth=False))
    bm_seal = bmesh.new()
    bm_cyl(bm_seal, 0.022, 0.022, 0.010, segs=8, pos=(0.01, 1.335, 0.478), rot=(0.55 + math.pi * 0.5, 0, 0.08))
    parts.append(make_obj("MailboxSeal", bm_seal, mats["crimson"], smooth=True))

    bm_snow = bmesh.new()
    bm_sphere(bm_snow, 0.26, 10, 7, pos=(0.01, 1.565, -0.02), scale=(0.94, 0.28, 1.48), noise_amp=0.09, noise_seed=41)
    bm_sphere(bm_snow, 0.18, 9, 6, pos=(-0.06, 1.59, 0.08), scale=(0.9, 0.22, 1.1), noise_amp=0.08, noise_seed=43)
    bm_sphere(bm_snow, 0.38, 10, 6, pos=(0, 0.025, 0), scale=(1.15, 0.28, 1.05), noise_amp=0.09, noise_seed=47)
    parts.append(make_obj("MailboxSnow", bm_snow, mats["snow"], smooth=True))

    mb_body = join_objects(parts, "MailboxBody", loc_t=(0, 0, 0))

    bm_flag = bmesh.new()
    bm_cyl(bm_flag, 0.018, 0.018, 0.04, segs=6, pos=(0, 0, 0), rot=(0, 0, math.pi * 0.5))
    bm_box(bm_flag, 0.020, 0.36, 0.028, pos=(0.01, 0.16, 0))
    bm_box(bm_flag, 0.020, 0.14, 0.21, pos=(0.01, 0.29, -0.10))
    flag_obj = make_obj("MailboxFlag", bm_flag, mats["brass"], smooth=True, loc_t=(0.275, 1.30, 0.22))
    return [mb_body, flag_obj]


def build_signpost_frame(mats):
    parts = []
    plank_y, plank_z, tilt = 1.06, 0.075, -0.03

    bm_wood = bmesh.new()
    bm_box(bm_wood, 0.16, 0.18, 0.16, pos=(0, 0.09, 0), bevel=0.010)
    bm_cyl(bm_wood, 0.072, 0.060, 1.24, segs=8, pos=(0, 0.72, 0))
    bm_sphere(bm_wood, 0.072, 8, 6, pos=(0, 1.39, 0), scale=(1.0, 0.85, 1.0))
    bm_box(bm_wood, 1.34, 0.48, 0.064, pos=(0, plank_y, plank_z), rot=(0, 0, tilt))
    parts.append(make_obj("SignWood", bm_wood, mats["wood"], smooth=True))

    bm_trim = bmesh.new()
    for sy in (-1, 1):
        bm_box(bm_trim, 1.46, 0.056, 0.088, pos=(0, plank_y + sy * 0.258, plank_z + 0.004), rot=(0, 0, tilt), bevel=0.006)
    for sx in (-1, 1):
        bm_box(bm_trim, 0.062, 0.56, 0.090, pos=(sx * 0.695, plank_y, plank_z + 0.004), rot=(0, 0, tilt), bevel=0.006)
    parts.append(make_obj("SignTrim", bm_trim, mats["woodDark"], smooth=True))

    bm_iron = bmesh.new()
    bm_cyl(bm_iron, 0.076, 0.076, 0.032, segs=8, pos=(0, 0.74, 0))
    bm_cyl(bm_iron, 0.068, 0.068, 0.030, segs=8, pos=(0, 1.33, 0))
    for sx in (-1, 1):
        bm_tube(bm_iron, [(sx * 0.055, 0.56, 0.045), (sx * 0.18, 0.65, 0.06), (sx * 0.34, 0.76, 0.072), (sx * 0.42, 0.80, 0.075)], 0.015, radial_segs=4)
        for sy in (-1, 1):
            bm_sphere(bm_iron, 0.015, 6, 4, pos=(sx * 0.69, plank_y + sy * 0.25, plank_z + 0.050))
    parts.append(make_obj("SignIron", bm_iron, mats["iron"], smooth=True))

    bm_snow = bmesh.new()
    bm_sphere(bm_snow, 0.44, 14, 8, pos=(-0.02, plank_y + 0.312, plank_z + 0.01), scale=(1.70, 0.18, 0.25), rot=(0, 0, tilt), noise_amp=0.08, noise_seed=53)
    bm_sphere(bm_snow, 0.34, 10, 6, pos=(0.01, 0.03, 0.01), scale=(1.12, 0.28, 1.02), noise_amp=0.08, noise_seed=61)
    parts.append(make_obj("SignSnow", bm_snow, mats["snow"], smooth=True))

    bm_holly = bmesh.new()
    for k, (ox, oy, oz, rz) in enumerate(((-0.50, 0.35, 0.06, 0.42), (-0.40, 0.365, 0.07, -0.35), (-0.45, 0.315, 0.08, 0.05))):
        bm_sphere(bm_holly, 0.055, 7, 5, pos=(ox, plank_y + oy, plank_z + oz), scale=(1.35, 0.42, 0.24), rot=(0.25, 0.18 * (k - 1), rz))
    parts.append(make_obj("SignHolly", bm_holly, mats["holly"], smooth=True))

    bm_berry = bmesh.new()
    for ox, oy, oz in ((-0.455, 0.34, 0.092), (-0.42, 0.355, 0.098), (-0.44, 0.318, 0.102)):
        bm_sphere(bm_berry, 0.022, 6, 5, pos=(ox, plank_y + oy, plank_z + oz))
    parts.append(make_obj("SignBerries", bm_berry, mats["crimson"], smooth=True))

    return join_objects(parts, "SignpostFrame", loc_t=(0, 0, 0))


# ---------------------------------------------------------------------------
# T11 Clearing Props: Bench, Victorian Streetlamp, Cocoa Mug, Robin, Fence
# ---------------------------------------------------------------------------

def build_park_bench(mats):
    """Warm aged-wood slatted bench with scrolled wrought-iron legs/armrests & snow corner."""
    parts = []
    bm_wood = bmesh.new()
    # Four slightly contoured seat slats spanning x in [-0.78, +0.78], top surface ~Y=0.44
    seat_specs = (
        (0.426, 0.175, 0.10, 0.092),
        (0.428, 0.072, 0.03, 0.094),
        (0.424, -0.032, -0.03, 0.094),
        (0.416, -0.135, -0.08, 0.090),
    )
    for sy, sz, rx, sd in seat_specs:
        bm_box(bm_wood, 1.56, 0.028, sd, pos=(0, sy, sz), rot=(rx, 0, 0))
    # Three backrest slats rising to Y=0.896 at top edge (x=+0.46 kept clear for the robin)
    back_specs = (
        (0.57, -0.248, -0.22, 0.092),
        (0.71, -0.279, -0.22, 0.092),
        (0.85, -0.310, -0.22, 0.095),
    )
    for by, bz, rx, bh in back_specs:
        bm_box(bm_wood, 1.56, bh, 0.028, pos=(0, by, bz), rot=(rx, 0, 0))
    parts.append(make_obj("BenchWood", bm_wood, mats["wood"], smooth=False))

    bm_iron = bmesh.new()
    for sx in (-0.69, 0.69):
        # Front & rear swept cast-iron legs
        bm_tube(bm_iron, [
            (sx, 0.0, 0.21),
            (sx, 0.20, 0.185),
            (sx, 0.425, 0.16),
        ], [0.026, 0.022, 0.024], radial_segs=5)
        bm_tube(bm_iron, [
            (sx, 0.0, -0.24),
            (sx, 0.22, -0.195),
            (sx, 0.415, -0.205),
            (sx, 0.86, -0.315),
        ], [0.026, 0.022, 0.024, 0.020], radial_segs=5)
        # Foot pads
        bm_box(bm_iron, 0.075, 0.022, 0.09, pos=(sx, 0.011, 0.215))
        bm_box(bm_iron, 0.075, 0.022, 0.09, pos=(sx, 0.011, -0.245))
        # Seat cradle bar
        bm_tube(bm_iron, [
            (sx, 0.412, 0.195),
            (sx, 0.400, -0.20),
        ], 0.020, radial_segs=4)
        # Curved Victorian armrest
        bm_tube(bm_iron, [
            (sx, 0.635, -0.255),
            (sx, 0.642, -0.04),
            (sx, 0.618, 0.15),
            (sx, 0.560, 0.21),
            (sx, 0.420, 0.165),
        ], [0.018, 0.020, 0.019, 0.018, 0.018], radial_segs=4)
        # Decorative inner scroll ring between front leg & seat
        bm_tube(bm_iron, [
            (sx, 0.20, 0.18),
            (sx, 0.16, 0.02),
            (sx, 0.28, -0.06),
            (sx, 0.36, 0.04),
        ], 0.012, radial_segs=4)
    # Cross tie-rod underneath seat for solidity
    bm_tube(bm_iron, [(-0.69, 0.24, -0.02), (0.69, 0.24, -0.02)], 0.014, radial_segs=4)
    parts.append(make_obj("BenchIron", bm_iron, mats["iron"], smooth=True))

    bm_brass = bmesh.new()
    for sx in (-0.69, 0.69):
        for sy, sz in ((0.440, 0.15), (0.438, -0.03), (0.71, -0.265), (0.85, -0.296)):
            bm_sphere(bm_brass, 0.012, 5, 3, pos=(sx, sy, sz))
    parts.append(make_obj("BenchBrass", bm_brass, mats["brass"], smooth=True))

    # Soft snow drift resting snugly on left backrest corner & left armrest
    # (keeps right backrest at x=+0.46 bare for the robin, and seat at x=-0.42 clear for cocoa)
    bm_snow = bmesh.new()
    bm_sphere(bm_snow, 0.28, 9, 5, pos=(-0.44, 0.896, -0.320), scale=(1.22, 0.12, 0.20), rot=(-0.18, 0, -0.03), noise_amp=0.10, noise_seed=71)
    bm_sphere(bm_snow, 0.19, 8, 4, pos=(-0.03, 0.892, -0.322), scale=(1.05, 0.09, 0.16), rot=(-0.18, 0, 0.02), noise_amp=0.09, noise_seed=73)
    bm_sphere(bm_snow, 0.085, 7, 4, pos=(-0.69, 0.654, -0.06), scale=(0.60, 0.22, 1.25), noise_amp=0.08, noise_seed=79)
    for sx in (-0.69, 0.69):
        bm_sphere(bm_snow, 0.095, 7, 4, pos=(sx, 0.012, 0.215), scale=(1.10, 0.22, 1.10), noise_amp=0.10, noise_seed=83 + int(sx * 5))
        bm_sphere(bm_snow, 0.095, 7, 4, pos=(sx, 0.012, -0.245), scale=(1.10, 0.22, 1.10), noise_amp=0.10, noise_seed=89 + int(sx * 5))
    parts.append(make_obj("BenchSnow", bm_snow, mats["snow"], smooth=True))

    return join_objects(parts, "ParkBench", loc_t=(0, 0, 0))


def build_street_lamp(mats):
    """Slender Victorian wrought-iron lamppost with scrolled bracket arm (-X).
    Lantern amber glass center is at (-0.48, 2.48, 0.0) in Three.js coordinates.
    """
    parts = []
    bm_iron = bmesh.new()
    # Stepped octagonal base & plinth
    bm_cyl(bm_iron, 0.24, 0.21, 0.08, segs=8, pos=(0, 0.04, 0))
    bm_cyl(bm_iron, 0.18, 0.125, 0.16, segs=8, pos=(0, 0.16, 0))
    bm_cyl(bm_iron, 0.115, 0.095, 0.42, segs=8, pos=(0, 0.45, 0))
    bm_cyl(bm_iron, 0.115, 0.072, 0.10, segs=8, pos=(0, 0.71, 0))
    # Tapered fluted column
    bm_cyl(bm_iron, 0.068, 0.042, 1.92, segs=8, pos=(0, 1.72, 0))
    bm_sphere(bm_iron, 0.056, 7, 5, pos=(0, 2.71, 0))
    bm_cyl(bm_iron, 0.036, 0.008, 0.14, segs=6, pos=(0, 2.82, 0))
    # Ladder rest crossbar (classic Victorian detail)
    bm_cyl(bm_iron, 0.015, 0.015, 0.48, segs=6, pos=(0, 2.30, 0), rot=(0, 0, math.pi * 0.5))
    bm_sphere(bm_iron, 0.024, 5, 4, pos=(0.245, 2.30, 0))
    bm_sphere(bm_iron, 0.024, 5, 4, pos=(-0.245, 2.30, 0))
    # Arched hanging bracket arm curving cleanly over -X to (-0.48, 2.78, 0)
    bm_tube(bm_iron, [
        (0.0, 2.52, 0.0),
        (-0.10, 2.74, 0.0),
        (-0.26, 2.90, 0.0),
        (-0.42, 2.90, 0.0),
        (-0.48, 2.81, 0.0),
    ], [0.024, 0.020, 0.018, 0.016, 0.015], radial_segs=5)
    # Lower scroll brace beneath bracket arm
    bm_tube(bm_iron, [
        (-0.045, 2.26, 0.0),
        (-0.18, 2.40, 0.0),
        (-0.29, 2.58, 0.0),
        (-0.28, 2.76, 0.0),
        (-0.34, 2.84, 0.0),
    ], 0.012, radial_segs=4)

    # Hexagonal lantern cage centered at (-0.48, 2.48, 0.0)
    lx, ly = -0.48, 2.48
    bm_cyl(bm_iron, 0.014, 0.014, 0.08, segs=6, pos=(lx, 2.76, 0))
    bm_cyl(bm_iron, 0.21, 0.045, 0.11, segs=6, pos=(lx, 2.665, 0))
    bm_cyl(bm_iron, 0.032, 0.008, 0.07, segs=6, pos=(lx, 2.745, 0))
    bm_cyl(bm_iron, 0.18, 0.18, 0.024, segs=6, pos=(lx, 2.602, 0))
    bm_cyl(bm_iron, 0.115, 0.135, 0.030, segs=6, pos=(lx, 2.335, 0))
    bm_cyl(bm_iron, 0.012, 0.052, 0.068, segs=6, pos=(lx, 2.288, 0))
    for i in range(6):
        a = (i / 6.0) * math.tau
        bm_tube(bm_iron, [
            (lx + math.cos(a) * 0.168, 2.596, math.sin(a) * 0.168),
            (lx + math.cos(a) * 0.125, 2.345, math.sin(a) * 0.125),
        ], 0.010, radial_segs=4)
    parts.append(make_obj("LampIron", bm_iron, mats["iron"], smooth=True))

    bm_brass = bmesh.new()
    bm_cyl(bm_brass, 0.082, 0.082, 0.028, segs=8, pos=(0, 0.78, 0))
    bm_cyl(bm_brass, 0.062, 0.062, 0.026, segs=8, pos=(0, 1.85, 0))
    bm_cyl(bm_brass, 0.056, 0.056, 0.028, segs=8, pos=(0, 2.52, 0))
    bm_cyl(bm_brass, 0.128, 0.128, 0.018, segs=6, pos=(lx, 2.352, 0))
    parts.append(make_obj("LampBrass", bm_brass, mats["brass"], smooth=True))

    # Warm amber translucent-look inner glass lantern body
    bm_glass = bmesh.new()
    bm_cyl(bm_glass, 0.108, 0.148, 0.24, segs=6, pos=(lx, ly, 0))
    parts.append(make_obj("LampGlass", bm_glass, mats["lampAmber"], smooth=False))

    # Soft snow cap on lantern peak + light snow rim at pedestal base
    bm_snow = bmesh.new()
    bm_sphere(bm_snow, 0.175, 8, 4, pos=(lx, 2.705, 0), scale=(1.12, 0.30, 1.12), noise_amp=0.07, noise_seed=97)
    bm_sphere(bm_snow, 0.26, 8, 4, pos=(0, 0.02, 0), scale=(1.15, 0.22, 1.08), noise_amp=0.08, noise_seed=101)
    parts.append(make_obj("LampSnow", bm_snow, mats["snow"], smooth=True))

    return join_objects(parts, "StreetLamp", loc_t=(0, 0, 0))


def build_cocoa_mug(mats):
    """Cozy deep burgundy ceramic hot-cocoa mug with handle & 3 toasted marshmallows."""
    parts = []
    bm_mug = bmesh.new()
    # Slightly generous scale (~0.165m tall) so it reads warmly on bench seat
    bm_cyl(bm_mug, 0.064, 0.074, 0.165, segs=11, pos=(0, 0.0825, 0))
    # Rounded rim collar
    rim_pts = [(math.cos(s / 11.0 * math.tau) * 0.074, 0.165, math.sin(s / 11.0 * math.tau) * 0.074) for s in range(11)]
    bm_tube(bm_mug, rim_pts, 0.0085, radial_segs=4, closed=True)
    # Curved mug handle (+X)
    bm_tube(bm_mug, [
        (0.070, 0.132, 0.0),
        (0.118, 0.128, 0.0),
        (0.128, 0.086, 0.0),
        (0.110, 0.046, 0.0),
        (0.065, 0.044, 0.0),
    ], 0.0115, radial_segs=5)
    parts.append(make_obj("CocoaBody", bm_mug, mats["crimson"], smooth=True))

    # Rich dark hot cocoa liquid surface recessed slightly inside rim
    bm_liq = bmesh.new()
    bm_cyl(bm_liq, 0.065, 0.065, 0.012, segs=9, pos=(0, 0.153, 0))
    parts.append(make_obj("CocoaLiquid", bm_liq, mats["cocoaDark"], smooth=True))

    # 3 soft floating cream marshmallows
    bm_m = bmesh.new()
    bm_cyl(bm_m, 0.019, 0.019, 0.022, segs=6, pos=(-0.020, 0.163, 0.015), rot=(0.18, 0.4, 0.2))
    bm_cyl(bm_m, 0.017, 0.017, 0.020, segs=6, pos=(0.022, 0.162, -0.008), rot=(-0.15, 0.9, -0.25))
    bm_cyl(bm_m, 0.016, 0.016, 0.019, segs=6, pos=(0.002, 0.161, -0.032), rot=(0.24, -0.5, 0.12))
    parts.append(make_obj("CocoaMarshmallows", bm_m, mats["bearCream"], smooth=True))

    return join_objects(parts, "CocoaMug", loc_t=(0, 0, 0))


def build_robin(mats):
    """Articulated European robin perched on the bench backrest (feet at Y=0)."""
    # RobinBody: torso, legs, cream lower belly, brick-red breast, upturned tail
    body_parts = []
    bm_br = bmesh.new()
    bm_sphere(bm_br, 0.088, 9, 6, pos=(0, 0.148, 0.0), scale=(0.94, 0.98, 1.32), rot=(0.36, 0, 0))
    # Soft upturned tail feathers extending toward -Z
    bm_box(bm_br, 0.064, 0.014, 0.125, pos=(0, 0.175, -0.142), rot=(0.42, 0, 0))
    bm_box(bm_br, 0.044, 0.012, 0.115, pos=(0, 0.183, -0.152), rot=(0.48, 0, 0))
    body_parts.append(make_obj("RobinTorso", bm_br, mats["robinBrown"], smooth=True))

    bm_red = bmesh.new()
    bm_sphere(bm_red, 0.070, 8, 5, pos=(0, 0.162, 0.062), scale=(0.92, 1.02, 0.72), rot=(0.25, 0, 0))
    body_parts.append(make_obj("RobinBreast", bm_red, mats["robinRed"], smooth=True))

    bm_belly = bmesh.new()
    bm_sphere(bm_belly, 0.060, 7, 4, pos=(0, 0.105, 0.025), scale=(0.88, 0.72, 0.95), rot=(0.18, 0, 0))
    body_parts.append(make_obj("RobinBelly", bm_belly, mats["bearCream"], smooth=True))

    bm_legs = bmesh.new()
    for sx in (-0.024, 0.024):
        bm_tube(bm_legs, [(sx, 0.0, 0.0), (sx, 0.042, -0.008), (sx, 0.076, -0.004)], 0.0055, radial_segs=4)
        bm_tube(bm_legs, [(sx, 0.002, -0.020), (sx, 0.002, 0.028)], 0.0045, radial_segs=3)
    body_parts.append(make_obj("RobinLegs", bm_legs, mats["iron"], smooth=True))
    robin_body = join_objects(body_parts, "RobinBody", loc_t=(0, 0, 0))

    # RobinHead: origin at neck pivot (0, 0.215, 0.065)
    head_parts = []
    bm_h = bmesh.new()
    bm_sphere(bm_h, 0.056, 8, 5, pos=(0, 0.028, 0.008), scale=(0.96, 0.92, 1.06))
    head_parts.append(make_obj("RobinSkull", bm_h, mats["robinBrown"], smooth=True))
    bm_hr = bmesh.new()
    bm_sphere(bm_hr, 0.045, 7, 4, pos=(0, 0.014, 0.032), scale=(0.92, 0.88, 0.72))
    head_parts.append(make_obj("RobinFace", bm_hr, mats["robinRed"], smooth=True))
    bm_eye = bmesh.new()
    for sx in (-0.037, 0.037):
        bm_sphere(bm_eye, 0.010, 5, 4, pos=(sx, 0.038, 0.038))
    # Slender dark pointed beak
    bm_cyl(bm_eye, 0.011, 0.0015, 0.056, segs=5, pos=(0, 0.024, 0.080), rot=(math.pi * 0.5 + 0.06, 0, 0))
    head_parts.append(make_obj("RobinEyesBeak", bm_eye, mats["darkGloss"], smooth=True))
    robin_head = join_objects(head_parts, "RobinHead", loc_t=(0, 0.215, 0.065), shift_mesh=False)

    # RobinWingL / RobinWingR: origins at wing shoulder pivots (±0.072, 0.175, 0.015)
    def make_wing(name, side):
        bm_w = bmesh.new()
        bm_sphere(
            bm_w, 0.062, 7, 5,
            pos=(side * 0.016, -0.026, -0.042),
            scale=(0.32, 0.72, 1.48),
            rot=(0.34, side * -0.18, side * 0.12),
        )
        bm_sphere(
            bm_w, 0.042, 6, 4,
            pos=(side * 0.020, -0.040, -0.088),
            scale=(0.24, 0.48, 1.22),
            rot=(0.38, side * -0.10, side * 0.06),
        )
        return make_obj(name, bm_w, mats["robinBrown"], smooth=True, loc_t=(side * 0.072, 0.175, 0.015))

    return [robin_body, robin_head, make_wing("RobinWingL", -1), make_wing("RobinWingR", 1)]


def build_owl(mats):
    """Storybook winter little owl perched on the carved signpost snow edge (feet at Y=0)."""
    # OwlBody: plump oval winter torso, frosty belly, tucked tail & gripping talons
    body_parts = []
    bm_main = bmesh.new()
    bm_sphere(bm_main, 0.118, 8, 6, pos=(0, 0.155, 0.0), scale=(1.04, 1.24, 0.96), rot=(0.12, 0, 0))
    bm_box(bm_main, 0.048, 0.014, 0.132, pos=(0, 0.068, -0.112), rot=(0.72, 0, 0))
    body_parts.append(make_obj("OwlTorsoMain", bm_main, mats["owlFeather"], smooth=True))

    bm_dark = bmesh.new()
    bm_sphere(bm_dark, 0.104, 7, 4, pos=(0, 0.232, -0.024), scale=(1.05, 0.56, 0.90), rot=(0.16, 0, 0))
    bm_box(bm_dark, 0.074, 0.015, 0.126, pos=(0, 0.072, -0.104), rot=(0.68, 0, 0))
    for fx, fy, fz in ((0.0, 0.168, 0.118), (-0.036, 0.134, 0.112), (0.036, 0.134, 0.112)):
        bm_sphere(bm_dark, 0.013, 4, 3, pos=(fx, fy, fz), scale=(1.35, 0.52, 0.42))
    body_parts.append(make_obj("OwlTorsoDark", bm_dark, mats["owlDark"], smooth=True))

    bm_frost = bmesh.new()
    bm_sphere(bm_frost, 0.092, 8, 5, pos=(0, 0.152, 0.062), scale=(0.94, 1.12, 0.62))
    for sx in (-0.038, 0.038):
        bm_sphere(bm_frost, 0.026, 5, 3, pos=(sx, 0.028, 0.012), scale=(1.0, 0.85, 1.05))
    body_parts.append(make_obj("OwlBellyFrost", bm_frost, mats["owlFrost"], smooth=True))

    bm_talons = bmesh.new()
    for sx in (-0.038, 0.038):
        bm_tube(bm_talons, [(sx, 0.004, -0.022), (sx, 0.010, 0.012), (sx, 0.003, 0.044)], 0.006, radial_segs=3)
        bm_tube(bm_talons, [(sx, 0.010, 0.012), (sx - 0.015, 0.004, 0.038)], 0.005, radial_segs=3)
        bm_tube(bm_talons, [(sx, 0.010, 0.012), (sx + 0.015, 0.004, 0.038)], 0.005, radial_segs=3)
    body_parts.append(make_obj("OwlTalons", bm_talons, mats["owlBeak"], smooth=True))
    owl_body = join_objects(body_parts, "OwlBody", loc_t=(0, 0, 0))

    # OwlHead: origin at neck pivot (0, 0.278, 0.012)
    head_parts = []
    bm_hmain = bmesh.new()
    bm_sphere(bm_hmain, 0.096, 9, 6, pos=(0, 0.062, 0.0), scale=(1.12, 0.94, 0.98))
    head_parts.append(make_obj("OwlHeadMain", bm_hmain, mats["owlFeather"], smooth=True))

    bm_hdark = bmesh.new()
    bm_sphere(bm_hdark, 0.088, 7, 4, pos=(0, 0.094, -0.012), scale=(1.08, 0.56, 0.94))
    for side in (-1, 1):
        bm_tube(
            bm_hdark,
            [(0.0, 0.086, 0.076), (side * 0.042, 0.105, 0.072), (side * 0.074, 0.136, 0.034)],
            [0.009, 0.012, 0.008],
            radial_segs=3,
        )
        bm_cyl(
            bm_hdark, 0.022, 0.005, 0.068, segs=5,
            pos=(side * 0.076, 0.142, -0.002), rot=(-0.14, 0, -side * 0.42),
        )
    head_parts.append(make_obj("OwlHeadDark", bm_hdark, mats["owlDark"], smooth=True))

    bm_hfrost = bmesh.new()
    for side in (-1, 1):
        bm_sphere(
            bm_hfrost, 0.048, 7, 4,
            pos=(side * 0.038, 0.062, 0.064), scale=(1.02, 1.04, 0.44), rot=(0, side * 0.12, 0),
        )
        bm_cyl(
            bm_hfrost, 0.013, 0.004, 0.048, segs=4,
            pos=(side * 0.064, 0.134, 0.014), rot=(-0.08, 0, -side * 0.36),
        )
    head_parts.append(make_obj("OwlFaceDisc", bm_hfrost, mats["owlFrost"], smooth=True))

    bm_amber = bmesh.new()
    for sx in (-0.038, 0.038):
        bm_sphere(bm_amber, 0.021, 7, 4, pos=(sx, 0.065, 0.082), scale=(1.0, 1.0, 0.72))
    head_parts.append(make_obj("OwlAmberEyes", bm_amber, mats["owlAmber"], smooth=True))

    bm_pupil = bmesh.new()
    for sx in (-0.038, 0.038):
        bm_sphere(bm_pupil, 0.0125, 5, 3, pos=(sx, 0.065, 0.095), scale=(1.0, 1.0, 0.55))
    head_parts.append(make_obj("OwlPupils", bm_pupil, mats["darkGloss"], smooth=True))

    bm_beak = bmesh.new()
    bm_cyl(bm_beak, 0.015, 0.003, 0.038, segs=4, pos=(0, 0.044, 0.098), rot=(math.pi * 0.5 + 0.38, 0, 0))
    head_parts.append(make_obj("OwlBeak", bm_beak, mats["owlBeak"], smooth=True))

    owl_head = join_objects(head_parts, "OwlHead", loc_t=(0, 0.278, 0.012), shift_mesh=False)

    # OwlWingL / OwlWingR: origins at shoulder pivots (±0.106, 0.222, 0.002)
    def make_owl_wing(name, side):
        w_parts = []
        bm_wm = bmesh.new()
        bm_sphere(
            bm_wm, 0.062, 6, 4,
            pos=(side * 0.012, -0.056, -0.016),
            scale=(0.40, 1.46, 1.16),
            rot=(0.24, side * -0.14, side * 0.12),
        )
        w_parts.append(make_obj(name + "_main", bm_wm, mats["owlFeather"], smooth=True))
        bm_wd = bmesh.new()
        bm_sphere(
            bm_wd, 0.044, 5, 3,
            pos=(side * 0.010, -0.118, -0.052),
            scale=(0.30, 1.22, 0.94),
            rot=(0.34, side * -0.10, side * 0.06),
        )
        w_parts.append(make_obj(name + "_tip", bm_wd, mats["owlDark"], smooth=True))
        return join_objects(w_parts, name, loc_t=(side * 0.106, 0.222, 0.002), shift_mesh=False)

    return [owl_body, owl_head, make_owl_wing("OwlWingL", -1), make_owl_wing("OwlWingR", 1)]


def build_fence_segment(mats):
    """Low rustic winter wood fence section (2.40m wide, 0.78m tall) for InstancedMesh."""
    parts = []
    bm_wood = bmesh.new()
    for sx in (-1.14, 1.14):
        bm_box(bm_wood, 0.11, 0.78, 0.11, pos=(sx, 0.39, 0))
    bm_box(bm_wood, 2.38, 0.09, 0.055, pos=(0, 0.56, 0))
    bm_box(bm_wood, 2.34, 0.085, 0.052, pos=(0, 0.27, 0))
    parts.append(make_obj("FenceWood", bm_wood, mats["woodDark"], smooth=False))

    bm_snow = bmesh.new()
    for sx in (-1.14, 1.14):
        bm_sphere(bm_snow, 0.095, 7, 4, pos=(sx, 0.79, 0), scale=(1.05, 0.38, 1.05), noise_amp=0.09, noise_seed=109 + int(sx * 5))
    bm_sphere(bm_snow, 0.52, 8, 4, pos=(0, 0.618, 0), scale=(2.05, 0.09, 0.10), noise_amp=0.10, noise_seed=113)
    parts.append(make_obj("FenceSnow", bm_snow, mats["snow"], smooth=True))

    return join_objects(parts, "FenceSegment", loc_t=(0, 0, 0))


def main():
    clear_scene()
    print("=== Building T9 clearing-props.glb ===")

    plush_nrm = make_plush_knit_normal("PlushNormal", size=128)
    tartan_img = make_gift_paper_tex("GiftTartanTex", (0.44, 0.09, 0.11), (0.76, 0.62, 0.34), mode="tartan", size=256)
    green_paper_img = make_gift_paper_tex("GiftGreenTex", (0.14, 0.26, 0.18), (0.76, 0.62, 0.34), mode="dots", size=256)
    cream_paper_img = make_gift_paper_tex("GiftCreamTex", (0.79, 0.72, 0.59), (0.56, 0.22, 0.20), mode="plaid", size=256)

    mats = {
        "wood": make_pbr_mat("Mat_AgedWood", (0.30, 0.19, 0.11), roughness=0.86, metallic=0.0),
        "woodDark": make_pbr_mat("Mat_DarkWood", (0.15, 0.09, 0.06), roughness=0.88, metallic=0.0),
        "shutter": make_pbr_mat("Mat_ShutterWood", (0.18, 0.24, 0.20), roughness=0.82, metallic=0.0),
        "crimson": make_pbr_mat("Mat_CrimsonEnamel", (0.44, 0.11, 0.12), roughness=0.46, metallic=0.10),
        "iron": make_pbr_mat("Mat_WroughtIron", (0.09, 0.10, 0.12), roughness=0.58, metallic=0.72),
        "brass": make_pbr_mat("Mat_AntiqueBrass", (0.72, 0.56, 0.28), roughness=0.32, metallic=0.88),
        "snow": make_pbr_mat("Mat_SoftSnow", (0.80, 0.85, 0.92), roughness=0.92, metallic=0.0),
        "holly": make_pbr_mat("Mat_HollyLeaf", (0.12, 0.26, 0.15), roughness=0.76, metallic=0.0),
        "bearFur": make_pbr_mat("Mat_BearFur", (0.42, 0.27, 0.17), roughness=0.94, metallic=0.0, normal_image=plush_nrm, normal_strength=0.55),
        "bearCream": make_pbr_mat("Mat_BearCream", (0.78, 0.71, 0.59), roughness=0.92, metallic=0.0, normal_image=plush_nrm, normal_strength=0.32),
        "knitRed": make_pbr_mat("Mat_KnitBurgundy", (0.46, 0.12, 0.14), roughness=0.90, metallic=0.0, normal_image=plush_nrm, normal_strength=0.65),
        "darkGloss": make_pbr_mat("Mat_DarkGloss", (0.05, 0.04, 0.04), roughness=0.22, metallic=0.05),
        "giftTartan": make_pbr_mat("Mat_GiftTartanPaper", (1, 1, 1), roughness=0.74, metallic=0.03, image=tartan_img),
        "giftGreen": make_pbr_mat("Mat_GiftGreenPaper", (1, 1, 1), roughness=0.72, metallic=0.04, image=green_paper_img),
        "giftCream": make_pbr_mat("Mat_GiftCreamPaper", (1, 1, 1), roughness=0.70, metallic=0.06, image=cream_paper_img),
        "ribbonGold": make_pbr_mat("Mat_RibbonGold", (0.72, 0.54, 0.24), roughness=0.36, metallic=0.38),
        "ribbonBurg": make_pbr_mat("Mat_RibbonBurgundy", (0.48, 0.11, 0.15), roughness=0.40, metallic=0.14),
        "ribbonForest": make_pbr_mat("Mat_RibbonForest", (0.14, 0.28, 0.18), roughness=0.42, metallic=0.10),
        "cocoaDark": make_pbr_mat("Mat_CocoaDark", (0.14, 0.07, 0.04), roughness=0.20, metallic=0.04),
        "robinBrown": make_pbr_mat("Mat_RobinBrown", (0.28, 0.21, 0.15), roughness=0.88, metallic=0.0),
        "robinRed": make_pbr_mat("Mat_RobinRed", (0.64, 0.22, 0.11), roughness=0.84, metallic=0.0),
        "owlFeather": make_pbr_mat("Mat_OwlFeather", (0.36, 0.31, 0.27), roughness=0.90, metallic=0.0),
        "owlDark": make_pbr_mat("Mat_OwlDark", (0.21, 0.17, 0.14), roughness=0.88, metallic=0.0),
        "owlFrost": make_pbr_mat("Mat_OwlFrost", (0.80, 0.77, 0.73), roughness=0.92, metallic=0.0),
        "owlAmber": make_pbr_mat("Mat_OwlAmber", (0.92, 0.58, 0.16), roughness=0.22, metallic=0.04),
        "owlBeak": make_pbr_mat("Mat_OwlBeak", (0.46, 0.34, 0.18), roughness=0.45, metallic=0.08),
        "lampAmber": make_pbr_mat("Mat_LampAmber", (0.98, 0.72, 0.34), roughness=0.24, metallic=0.0),
    }
    # Subtle warm iris glow on owl amber eyes so they read warmly at winter night
    bsdf_owl_eye = next((n for n in mats["owlAmber"].node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf_owl_eye and "Emission Color" in bsdf_owl_eye.inputs:
        bsdf_owl_eye.inputs["Emission Color"].default_value = (0.96, 0.62, 0.18, 1.0)
        bsdf_owl_eye.inputs["Emission Strength"].default_value = 0.35
    # Gentle warm self-emission on the Victorian streetlamp glass panes
    bsdf_lamp = next((n for n in mats["lampAmber"].node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf_lamp and "Emission Color" in bsdf_lamp.inputs:
        bsdf_lamp.inputs["Emission Color"].default_value = (1.0, 0.72, 0.32, 1.0)
        bsdf_lamp.inputs["Emission Strength"].default_value = 1.6

    print("1. Processing CC0 1.0 Realistic Snowman...")
    snowman = import_and_decimate_cc0(SNOWMAN_SRC, "SnowmanBody", SNOWMAN_TRIS, CC0_TEX_SNOWMAN)
    center_base_origin(snowman, target_height=1.74)

    print("2. Sculpting wreath, 3 gift boxes, cabin details, bear, lantern, mailbox, signpost & T11 clearing props...")
    build_cabin_wreath(mats)
    build_gift_stack(mats)
    build_sculpted_gift("GiftBoxCream", 0.27, 0.23, 0.26, mats["giftCream"], mats["ribbonBurg"])
    build_sculpted_gift("GiftBoxGreen", 0.30, 0.25, 0.29, mats["giftGreen"], mats["ribbonGold"])
    build_cabin_door(mats)
    win_front = build_cabin_window("CabinWindowFront", 0.70, 0.86, 0.175, mats)
    build_cabin_window("CabinWindowSide", 0.62, 0.76, 0.165, mats)
    build_porch_lantern(mats)
    bear_objs = build_vintage_bear(mats)
    path_lantern = build_path_lantern(mats)
    build_vintage_mailbox(mats)
    build_signpost_frame(mats)
    build_park_bench(mats)
    build_street_lamp(mats)
    build_cocoa_mug(mats)
    build_robin(mats)
    build_owl(mats)
    fence_seg = build_fence_segment(mats)

    for bo in bear_objs:
        add_smooth_uv(bo, scale=3.2)

    # Strip unused UV layers from untextured hard-surface meshes to avoid
    # per-face vertex splitting and keep clearing-props.glb compact.
    keep_uv_prefixes = ("SnowmanBody", "Gift", "Bear")
    for o in bpy.data.objects:
        if o.type == "MESH" and not o.name.startswith(keep_uv_prefixes):
            while o.data.uv_layers:
                o.data.uv_layers.remove(o.data.uv_layers[0])

    all_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    total_unique = 0
    print("=== Triangle Breakdown ===")
    for o in sorted(all_objs, key=lambda x: x.name):
        tc = tri_count(o)
        total_unique += tc
        print(f"  {o.name:20s}: {tc:5d} tris")
    extra = tri_count(path_lantern) * 2 + tri_count(win_front) + tri_count(fence_seg) * 5
    print(f"  Total unique tris   : {total_unique}")
    print(f"  Total rendered est. : {total_unique + extra} (budget <= 23,000)")

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=JPEG_QUALITY,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    sz = os.path.getsize(OUT_GLB)
    print(f"=== Exported {OUT_GLB} ===")
    print(f"Size: {sz / 1024:.1f} KB (hard limit <= 540 KB)")


if __name__ == "__main__":
    main()
