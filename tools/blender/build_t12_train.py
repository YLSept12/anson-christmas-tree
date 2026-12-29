"""Headless Blender 5.2 asset pipeline for E:\\Christmas T7 vintage toy steam train.

Builds a restrained heritage storybook 3-car narrow-gauge winter steam train
(deep fir-green & burgundy enamel, burnished antique brass, warm walnut timber,
and softly glowing amber headlamp/caboose windows) exported to:
  apps/web/public/assets/steam-train.glb  (target <= 100 KB after Meshopt)

Coordinate convention (Three.js +Y up, +Z forward, Y=0 rail-top contact):
  - TrainLoco               (Locomotive chassis, boiler, funnel, cowcatcher, cab, headlamp)
  - TrainTender             (Walnut gift/tender car carrying mini parcels & pine sprigs)
  - TrainCaboose            (Burgundy observation caboose with warm windows & rear deck)
  - CaboosePassengerAnchor  (Empty anchor at (0, 0.125, -0.22) for T11 gingerbread rider)
  - TrainWheelPair          (Flanged brass-rimmed wheelset, radius=0.068m, gauge=0.24m)

Usage (from repository root):
  "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t12_train.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector


def repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))


ROOT = repo_root()
OUT_GLB = os.path.join(ROOT, "apps", "web", "public", "assets", "steam-train.glb")

GAUGE_HALF = 0.12
WHEEL_R = 0.068


def t2b(x, y, z):
    return Vector((x, -z, y))


def rot_t2b_matrix(rx=0.0, ry=0.0, rz=0.0):
    c_mat = Matrix.Rotation(math.pi * 0.5, 4, "X")
    m_t = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
    return c_mat @ m_t @ c_mat.inverted()


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj, smooth=True):
    for p in obj.data.polygons:
        p.use_smooth = smooth


def tri_count(obj):
    if not obj or obj.type != "MESH":
        return 0
    return sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)


def make_pbr_mat(name, color, roughness=0.5, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0.0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _merge_bm(dst, src):
    me = bpy.data.meshes.new("_tmp_train_merge")
    src.to_mesh(me)
    src.free()
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def bm_box(bm, sx, sy, sz, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0):
    b_tmp = bmesh.new()
    bmesh.ops.create_cube(b_tmp, size=1.0)
    bmesh.ops.scale(b_tmp, vec=(sx, sz, sy), verts=b_tmp.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            b_tmp, geom=b_tmp.edges[:], offset=bevel, segments=1,
            affect="EDGES", clamp_overlap=True,
        )
    m = Matrix.Translation(t2b(*pos)) @ rot_t2b_matrix(*rot)
    bmesh.ops.transform(b_tmp, matrix=m, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def bm_cyl(bm, r_bot, r_top, depth, segs=12, pos=(0, 0, 0), rot=(0, 0, 0)):
    b_tmp = bmesh.new()
    bmesh.ops.create_cone(
        b_tmp, cap_ends=True, cap_tris=False, segments=segs,
        radius1=r_bot, radius2=r_top, depth=depth,
    )
    m = Matrix.Translation(t2b(*pos)) @ rot_t2b_matrix(*rot)
    bmesh.ops.transform(b_tmp, matrix=m, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def bm_sphere(bm, r, u_segs=10, v_segs=6, pos=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0)):
    b_tmp = bmesh.new()
    bmesh.ops.create_uvsphere(b_tmp, u_segments=u_segs, v_segments=v_segs, radius=r)
    for v in b_tmp.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[2]
        v.co.z *= scale[1]
    m = Matrix.Translation(t2b(*pos)) @ rot_t2b_matrix(*rot)
    bmesh.ops.transform(b_tmp, matrix=m, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def make_obj(name, bm, mat=None, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        me.materials.append(mat)
    set_smooth(obj, smooth)
    return obj


def join_objects(objs, name, loc_t=(0, 0, 0)):
    objs = [o for o in objs if o is not None]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = name
    res.data.name = name + "_mesh"
    res.location = t2b(*loc_t)
    return res


def build_locomotive(mats):
    """Heritage winter steam locomotive (+Z forward, length ~0.78m, max H=0.48m)."""
    parts = []

    # 1. Cast-iron undercarriage, smokebox, chimney body, cab roof & cowcatcher
    bm_iron = bmesh.new()
    bm_box(bm_iron, 0.27, 0.045, 0.68, pos=(0, 0.098, 0.01), bevel=0.004)
    # Running boards along both sides
    for sx in (-1, 1):
        bm_box(bm_iron, 0.055, 0.022, 0.66, pos=(sx * 0.145, 0.125, 0.01))
        # Side steam cylinder casings near front wheels
        bm_cyl(bm_iron, 0.036, 0.036, 0.14, segs=10, pos=(sx * 0.145, 0.088, 0.20), rot=(math.pi * 0.5, 0, 0))
    # Front buffer beam & angled cowcatcher bars
    bm_box(bm_iron, 0.31, 0.052, 0.042, pos=(0, 0.092, 0.355), bevel=0.004)
    bm_box(bm_iron, 0.22, 0.018, 0.018, pos=(0, 0.032, 0.42))
    for k in range(-2, 3):
        bx = k * 0.046
        bm_box(bm_iron, 0.014, 0.014, 0.105, pos=(bx * 0.85, 0.062, 0.392), rot=(0.56, -bx * 0.6, 0))
    # Rear coupler bar
    bm_box(bm_iron, 0.04, 0.022, 0.075, pos=(0, 0.095, -0.355))
    # Smokebox cylinder front
    bm_cyl(bm_iron, 0.104, 0.104, 0.135, segs=14, pos=(0, 0.228, 0.258), rot=(math.pi * 0.5, 0, 0))
    bm_sphere(bm_iron, 0.094, 12, 6, pos=(0, 0.228, 0.322), scale=(1.0, 1.0, 0.28))
    # Flared vintage funnel chimney centered at (0, 0.32..0.47, 0.262)
    bm_cyl(bm_iron, 0.030, 0.044, 0.135, segs=12, pos=(0, 0.382, 0.262))
    bm_cyl(bm_iron, 0.044, 0.058, 0.032, segs=12, pos=(0, 0.458, 0.262))
    # Arched cab roof
    bm_box(bm_iron, 0.34, 0.026, 0.285, pos=(0, 0.425, -0.175), bevel=0.008)
    bm_cyl(bm_iron, 0.165, 0.165, 0.275, segs=12, pos=(0, 0.415, -0.175), rot=(math.pi * 0.5, 0, 0))
    parts.append(make_obj("LocoIron", bm_iron, mats["iron"], smooth=True))

    # 2. Deep fir-green enamel boiler & lower valance
    bm_green = bmesh.new()
    bm_cyl(bm_green, 0.102, 0.102, 0.32, segs=16, pos=(0, 0.228, 0.045), rot=(math.pi * 0.5, 0, 0))
    # Boiler cradle saddle
    bm_box(bm_green, 0.21, 0.085, 0.34, pos=(0, 0.155, 0.06))
    parts.append(make_obj("LocoGreen", bm_green, mats["green"], smooth=True))

    # 3. Vintage burgundy engineer cab & front buffer accents
    bm_burg = bmesh.new()
    # Cab lower body + corner pillars leaving open recessed window bays
    bm_box(bm_burg, 0.295, 0.155, 0.245, pos=(0, 0.205, -0.175), bevel=0.005)
    bm_box(bm_burg, 0.295, 0.045, 0.245, pos=(0, 0.392, -0.175), bevel=0.004)
    for sx in (-0.132, 0.132):
        for sz in (-0.282, -0.068):
            bm_box(bm_burg, 0.032, 0.145, 0.032, pos=(sx, 0.325, sz))
    bm_box(bm_burg, 0.23, 0.145, 0.026, pos=(0, 0.325, -0.285))
    # Front painted buffer beam trim
    bm_box(bm_burg, 0.318, 0.030, 0.020, pos=(0, 0.092, 0.372))
    parts.append(make_obj("LocoBurgundy", bm_burg, mats["burgundy"], smooth=True))

    # 4. Antique burnished brass boiler bands, dome, bell, funnel crown, handrails & headlamp casing
    bm_brass = bmesh.new()
    for bz in (-0.03, 0.07, 0.175):
        bm_cyl(bm_brass, 0.106, 0.106, 0.016, segs=16, pos=(0, 0.228, bz), rot=(math.pi * 0.5, 0, 0))
    # Steam dome + safety valve
    bm_cyl(bm_brass, 0.046, 0.042, 0.052, segs=12, pos=(0, 0.342, 0.055))
    bm_sphere(bm_brass, 0.043, 10, 6, pos=(0, 0.368, 0.055), scale=(1.0, 0.85, 1.0))
    # Brass bell ahead of steam dome
    bm_cyl(bm_brass, 0.026, 0.014, 0.034, segs=10, pos=(0, 0.348, 0.155))
    # Funnel rim crown
    bm_cyl(bm_brass, 0.060, 0.056, 0.018, segs=12, pos=(0, 0.474, 0.262))
    # Smokebox door center star/wheel
    bm_cyl(bm_brass, 0.026, 0.026, 0.014, segs=10, pos=(0, 0.228, 0.352), rot=(math.pi * 0.5, 0, 0))
    # Side brass handrails
    for sx in (-1, 1):
        bm_cyl(bm_brass, 0.006, 0.006, 0.34, segs=6, pos=(sx * 0.118, 0.258, 0.095), rot=(math.pi * 0.5, 0, 0))
        # Front buffer plates
        bm_cyl(bm_brass, 0.018, 0.018, 0.024, segs=8, pos=(sx * 0.11, 0.092, 0.388), rot=(math.pi * 0.5, 0, 0))
    # Headlamp brass housing at (0, 0.335, 0.326)
    bm_cyl(bm_brass, 0.034, 0.038, 0.054, segs=12, pos=(0, 0.336, 0.326), rot=(math.pi * 0.5, 0, 0))
    bm_box(bm_brass, 0.042, 0.035, 0.036, pos=(0, 0.305, 0.315))
    parts.append(make_obj("LocoBrass", bm_brass, mats["brass"], smooth=True))

    # 5. Warm glowing headlamp lens
    bm_lamp = bmesh.new()
    bm_sphere(bm_lamp, 0.030, 10, 6, pos=(0, 0.336, 0.352), scale=(1.0, 1.0, 0.45))
    parts.append(make_obj("LocoHeadlamp", bm_lamp, mats["lamp"], smooth=True))

    # 6. Warm glowing cab windows (side + front lookout panes)
    bm_win = bmesh.new()
    bm_box(bm_win, 0.268, 0.112, 0.165, pos=(0, 0.325, -0.175))
    bm_box(bm_win, 0.215, 0.105, 0.018, pos=(0, 0.330, -0.056))
    parts.append(make_obj("LocoWindows", bm_win, mats["window"], smooth=False))

    return join_objects(parts, "TrainLoco", loc_t=(0, 0, 0))


def build_tender(mats):
    """Walnut & burgundy holiday gift/tender car (+Z forward, length ~0.52m)."""
    parts = []

    bm_iron = bmesh.new()
    bm_box(bm_iron, 0.26, 0.040, 0.48, pos=(0, 0.095, 0), bevel=0.004)
    bm_box(bm_iron, 0.038, 0.020, 0.56, pos=(0, 0.095, 0))
    parts.append(make_obj("TenderIron", bm_iron, mats["iron"], smooth=True))

    bm_wood = bmesh.new()
    # Open-top slatted walnut cargo sides & floor
    bm_box(bm_wood, 0.295, 0.025, 0.46, pos=(0, 0.125, 0))
    for sx in (-0.138, 0.138):
        bm_box(bm_wood, 0.022, 0.145, 0.46, pos=(sx, 0.205, 0), bevel=0.003)
    for sz in (-0.222, 0.222):
        bm_box(bm_wood, 0.295, 0.145, 0.022, pos=(0, 0.205, sz), bevel=0.003)
    parts.append(make_obj("TenderWood", bm_wood, mats["wood"], smooth=False))

    bm_brass = bmesh.new()
    # Corner brass strips & upper rail trim
    for sx in (-0.148, 0.148):
        for sz in (-0.226, 0.226):
            bm_box(bm_brass, 0.016, 0.155, 0.016, pos=(sx, 0.205, sz))
        bm_box(bm_brass, 0.028, 0.014, 0.47, pos=(sx * 0.94, 0.280, 0))
    # Gift ribbons
    bm_box(bm_brass, 0.138, 0.136, 0.024, pos=(-0.038, 0.242, 0.068), rot=(0, 0.18, 0))
    bm_box(bm_brass, 0.024, 0.136, 0.138, pos=(-0.038, 0.242, 0.068), rot=(0, 0.18, 0))
    bm_box(bm_brass, 0.112, 0.114, 0.020, pos=(0.052, 0.232, -0.095), rot=(0, -0.26, 0))
    bm_box(bm_brass, 0.020, 0.114, 0.112, pos=(0.052, 0.232, -0.095), rot=(0, -0.26, 0))
    parts.append(make_obj("TenderBrass", bm_brass, mats["brass"], smooth=True))

    # Holiday parcel 1 (burgundy)
    bm_burg = bmesh.new()
    bm_box(bm_burg, 0.132, 0.132, 0.132, pos=(-0.038, 0.242, 0.068), rot=(0, 0.18, 0), bevel=0.005)
    # Ribbon on cream parcel
    bm_box(bm_burg, 0.104, 0.108, 0.018, pos=(0.048, 0.295, 0.025), rot=(0.08, 0.45, -0.06))
    bm_box(bm_burg, 0.018, 0.108, 0.104, pos=(0.048, 0.295, 0.025), rot=(0.08, 0.45, -0.06))
    parts.append(make_obj("TenderBurgundy", bm_burg, mats["burgundy"], smooth=True))

    # Holiday parcel 2 (deep fir green)
    bm_green = bmesh.new()
    bm_box(bm_green, 0.106, 0.110, 0.106, pos=(0.052, 0.232, -0.095), rot=(0, -0.26, 0), bevel=0.005)
    parts.append(make_obj("TenderGreen", bm_green, mats["green"], smooth=True))

    # Holiday parcel 3 (warm cream)
    bm_cream = bmesh.new()
    bm_box(bm_cream, 0.098, 0.102, 0.098, pos=(0.048, 0.295, 0.025), rot=(0.08, 0.45, -0.06), bevel=0.004)
    parts.append(make_obj("TenderCream", bm_cream, mats["cream"], smooth=True))

    # Evergreen pine sprigs tucked at the back of the cargo bed
    bm_pine = bmesh.new()
    for ox, oy, oz, ry, rz in (
        (-0.055, 0.285, -0.11, 0.4, 0.35),
        (-0.015, 0.295, -0.14, -0.3, -0.25),
        (0.025, 0.282, -0.16, 0.2, 0.42),
    ):
        bm_cyl(bm_pine, 0.036, 0.005, 0.115, segs=5, pos=(ox, oy, oz), rot=(0.65, ry, rz))
    parts.append(make_obj("TenderPine", bm_pine, mats["pine"], smooth=True))

    return join_objects(parts, "TrainTender", loc_t=(0, 0, 0))


def build_caboose(mats):
    """Burgundy & walnut observation caboose (+Z forward, length ~0.60m) with rear deck anchor."""
    parts = []

    bm_iron = bmesh.new()
    bm_box(bm_iron, 0.27, 0.040, 0.58, pos=(0, 0.095, 0), bevel=0.004)
    bm_box(bm_iron, 0.038, 0.020, 0.64, pos=(0, 0.095, 0))
    # Arched main roof + raised cupola roof
    bm_box(bm_iron, 0.34, 0.024, 0.45, pos=(0, 0.378, 0.045), bevel=0.008)
    bm_box(bm_iron, 0.22, 0.020, 0.18, pos=(0, 0.448, 0.055), bevel=0.006)
    parts.append(make_obj("CabooseIron", bm_iron, mats["iron"], smooth=True))

    # Warm walnut deck planking & side trim
    bm_wood = bmesh.new()
    bm_box(bm_wood, 0.30, 0.022, 0.58, pos=(0, 0.116, 0))
    parts.append(make_obj("CabooseWood", bm_wood, mats["wood"], smooth=False))

    # Vintage burgundy cabin shell (Z in [-0.14, +0.25], leaving rear deck Z in [-0.29, -0.14] open!)
    bm_burg = bmesh.new()
    bm_box(bm_burg, 0.295, 0.115, 0.385, pos=(0, 0.184, 0.055), bevel=0.004)
    bm_box(bm_burg, 0.295, 0.048, 0.385, pos=(0, 0.345, 0.055), bevel=0.004)
    # Cabin pillars framing 2 side windows + end walls
    for sx in (-0.132, 0.132):
        for sz in (-0.128, 0.055, 0.236):
            bm_box(bm_burg, 0.032, 0.105, 0.032, pos=(sx, 0.285, sz))
    bm_box(bm_burg, 0.26, 0.105, 0.026, pos=(0, 0.285, 0.238))
    bm_box(bm_burg, 0.26, 0.105, 0.026, pos=(0, 0.285, -0.128))
    # Clerestory cupola walls
    bm_box(bm_burg, 0.19, 0.058, 0.155, pos=(0, 0.412, 0.055), bevel=0.004)
    parts.append(make_obj("CabooseBurgundy", bm_burg, mats["burgundy"], smooth=True))

    # Antique brass rear observation deck railings + tail lantern
    bm_brass = bmesh.new()
    # Rear deck posts & top rail at Z = -0.285, Y = 0.12..0.24
    for sx in (-0.135, -0.055, 0.055, 0.135):
        bm_cyl(bm_brass, 0.006, 0.006, 0.118, segs=6, pos=(sx, 0.184, -0.282))
    bm_box(bm_brass, 0.28, 0.012, 0.012, pos=(0, 0.242, -0.282))
    for sx in (-0.135, 0.135):
        bm_box(bm_brass, 0.012, 0.012, 0.155, pos=(sx, 0.242, -0.205))
        bm_cyl(bm_brass, 0.006, 0.006, 0.255, segs=6, pos=(sx, 0.248, -0.278))
    # Tail lantern casing
    bm_cyl(bm_brass, 0.016, 0.016, 0.032, segs=8, pos=(0.0, 0.265, -0.288))
    parts.append(make_obj("CabooseBrass", bm_brass, mats["brass"], smooth=True))

    # Warm glowing amber cabin + cupola + rear door windows
    bm_win = bmesh.new()
    bm_box(bm_win, 0.276, 0.095, 0.32, pos=(0, 0.285, 0.055))
    bm_box(bm_win, 0.198, 0.032, 0.112, pos=(0, 0.415, 0.055))
    bm_box(bm_win, 0.095, 0.105, 0.018, pos=(0, 0.272, -0.142))
    parts.append(make_obj("CabooseWindows", bm_win, mats["window"], smooth=False))

    # Glowing tail marker lamp
    bm_tail = bmesh.new()
    bm_sphere(bm_tail, 0.014, 6, 4, pos=(0.0, 0.265, -0.302))
    parts.append(make_obj("CabooseTailLamp", bm_tail, mats["lamp"], smooth=True))

    caboose = join_objects(parts, "TrainCaboose", loc_t=(0, 0, 0))

    # Pre-wired rear observation platform anchor for T11 gingerbread rider
    anchor = bpy.data.objects.new("CaboosePassengerAnchor", None)
    anchor.empty_display_type = "PLAIN_AXES"
    anchor.empty_display_size = 0.08
    anchor.location = t2b(0.0, 0.125, -0.215)
    anchor.parent = caboose
    bpy.context.collection.objects.link(anchor)

    return caboose


def build_wheel_pair(mats):
    """Single flanged narrow-gauge wheelset centered at origin (R=0.068m, gauge=0.24m)."""
    parts = []

    bm_iron = bmesh.new()
    # Axle shaft spanning X in [-0.14, +0.14]
    bm_cyl(bm_iron, 0.012, 0.012, 0.275, segs=8, pos=(0, 0, 0), rot=(0, 0, math.pi * 0.5))
    parts.append(make_obj("WheelAxle", bm_iron, mats["iron"], smooth=True))

    bm_burg = bmesh.new()
    for sx in (-GAUGE_HALF, GAUGE_HALF):
        bm_cyl(bm_burg, WHEEL_R * 0.82, WHEEL_R * 0.82, 0.022, segs=12, pos=(sx, 0, 0), rot=(0, 0, math.pi * 0.5))
    parts.append(make_obj("WheelHub", bm_burg, mats["burgundy"], smooth=True))

    bm_brass = bmesh.new()
    for sx in (-GAUGE_HALF, GAUGE_HALF):
        # Outer tread + inner rail flange
        bm_cyl(bm_brass, WHEEL_R, WHEEL_R, 0.018, segs=14, pos=(sx, 0, 0), rot=(0, 0, math.pi * 0.5))
        flange_x = sx + (-0.010 if sx > 0 else 0.010)
        bm_cyl(bm_brass, WHEEL_R * 1.14, WHEEL_R * 1.14, 0.006, segs=14, pos=(flange_x, 0, 0), rot=(0, 0, math.pi * 0.5))
    parts.append(make_obj("WheelRim", bm_brass, mats["brass"], smooth=True))

    return join_objects(parts, "TrainWheelPair", loc_t=(0, 0, 0))


def main():
    clear_scene()
    print("=== Building T7 steam-train.glb ===")

    mats = {
        "green": make_pbr_mat("Mat_TrainGreen", (0.07, 0.22, 0.14), roughness=0.38, metallic=0.14),
        "burgundy": make_pbr_mat("Mat_TrainBurgundy", (0.42, 0.09, 0.11), roughness=0.38, metallic=0.12),
        "iron": make_pbr_mat("Mat_TrainIron", (0.09, 0.10, 0.12), roughness=0.58, metallic=0.72),
        "brass": make_pbr_mat("Mat_TrainBrass", (0.76, 0.58, 0.26), roughness=0.28, metallic=0.88),
        "wood": make_pbr_mat("Mat_TrainWood", (0.30, 0.18, 0.10), roughness=0.76, metallic=0.02),
        "cream": make_pbr_mat("Mat_TrainCream", (0.80, 0.74, 0.62), roughness=0.78, metallic=0.0),
        "pine": make_pbr_mat("Mat_TrainPine", (0.11, 0.26, 0.15), roughness=0.84, metallic=0.0),
        "lamp": make_pbr_mat(
            "Mat_TrainLamp", (1.0, 0.82, 0.44), roughness=0.20, metallic=0.0,
            emission=(1.0, 0.78, 0.36), emission_strength=2.1,
        ),
        "window": make_pbr_mat(
            "Mat_TrainWindow", (1.0, 0.74, 0.36), roughness=0.24, metallic=0.0,
            emission=(1.0, 0.68, 0.28), emission_strength=1.55,
        ),
    }

    build_locomotive(mats)
    build_tender(mats)
    build_caboose(mats)
    build_wheel_pair(mats)

    # Strip unused UV layers from untextured scalar-PBR meshes for compact binary size
    for o in bpy.data.objects:
        if o.type == "MESH":
            while o.data.uv_layers:
                o.data.uv_layers.remove(o.data.uv_layers[0])

    all_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    total_tris = 0
    print("=== Triangle Breakdown ===")
    for o in sorted(all_objs, key=lambda x: x.name):
        tc = tri_count(o)
        total_tris += tc
        print(f"  {o.name:20s}: {tc:5d} tris")
    print(f"  Total unique tris   : {total_tris}")

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    sz = os.path.getsize(OUT_GLB)
    print(f"=== Exported {OUT_GLB} ===")
    print(f"Size: {sz / 1024:.1f} KB (target <= 100 KB after Meshopt)")


if __name__ == "__main__":
    main()
