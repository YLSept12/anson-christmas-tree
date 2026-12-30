"""Headless Blender 5.2 asset pipeline for E:\\Christmas T11 gingerbread bakery & residents.

Builds a restrained winter-storybook miniature gingerbread bakery and articulated
gingerbread cookie resident exported to:
  apps/web/public/assets/gingerbread.glb  (target <= 70 KB after Meshopt)

Coordinate convention (Three.js +Y up, +Z forward, Y=0 ground contact):
  - GingerbreadBakery      (~0.62m W x 0.50m D x 0.68m H, iced roof, glowing sugar panes,
                            chimney, signboard, front cookie tray, ZERO lights)
  - GingerbreadResident    (Parent empty, ~0.34m H)
      - GingerBody         (Plump cookie torso + legs + royal-icing buttons & cuffs)
      - GingerHead         (Pivot at Y=0.225m: cookie head, cocoa eyes, smile, rosy cheeks)
          - CrownStar      (Antique-gold 5-point crown, shown only on annual resident)
      - GingerArmL         (Pivot at (-0.072, 0.195, 0) for natural waving & warming)
      - GingerArmR         (Pivot at (+0.072, 0.195, 0) for natural waving & warming)
      - GingerScarf        (Dedicated Mat_GingerScarf slot for runtime recoloring)

Usage (from repository root):
  "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t13_gingerbread.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector


def repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))


ROOT = repo_root()
OUT_GLB = os.path.join(ROOT, "apps", "web", "public", "assets", "gingerbread.glb")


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


def make_pbr_mat(name, color, roughness=0.72, metallic=0.0, emission=None, emission_strength=0.0):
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
    me = bpy.data.meshes.new("_tmp_gb_merge")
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
            b_tmp,
            geom=b_tmp.edges[:],
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
        )
    m = Matrix.Translation(t2b(*pos)) @ rot_t2b_matrix(*rot)
    bmesh.ops.transform(b_tmp, matrix=m, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def bm_cyl(bm, r_bot, r_top, depth, segs=10, pos=(0, 0, 0), rot=(0, 0, 0)):
    b_tmp = bmesh.new()
    bmesh.ops.create_cone(
        b_tmp,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=depth,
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


def bm_gable_prism(bm, width, height, depth, pos=(0, 0, 0)):
    """Triangular gable prism aligned along Z with base at y=0, peak at y=height."""
    b_tmp = bmesh.new()
    hw = width * 0.5
    hd = depth * 0.5
    pts = [
        t2b(-hw, 0.0, -hd),
        t2b(hw, 0.0, -hd),
        t2b(0.0, height, -hd),
        t2b(-hw, 0.0, hd),
        t2b(hw, 0.0, hd),
        t2b(0.0, height, hd),
    ]
    verts = [b_tmp.verts.new(p) for p in pts]
    b_tmp.faces.new((verts[0], verts[2], verts[1]))
    b_tmp.faces.new((verts[3], verts[4], verts[5]))
    b_tmp.faces.new((verts[0], verts[1], verts[4], verts[3]))
    b_tmp.faces.new((verts[1], verts[2], verts[5], verts[4]))
    b_tmp.faces.new((verts[2], verts[0], verts[3], verts[5]))
    m = Matrix.Translation(t2b(*pos))
    bmesh.ops.transform(b_tmp, matrix=m, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def bm_torus_ring(bm, major_r, minor_r, maj_segs=14, min_segs=6, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    """Lightweight torus lying in XZ plane in Three.js coordinates."""
    b_tmp = bmesh.new()
    ring_verts = []
    for i in range(maj_segs):
        theta = (i / maj_segs) * math.pi * 2.0
        ct, st = math.cos(theta), math.sin(theta)
        loop = []
        for j in range(min_segs):
            phi = (j / min_segs) * math.pi * 2.0
            cp, sp = math.cos(phi), math.sin(phi)
            rad = major_r + minor_r * cp
            vx = rad * ct * scale[0]
            vy = minor_r * sp * scale[1]
            vz = rad * st * scale[2]
            loop.append(b_tmp.verts.new(t2b(vx, vy, vz)))
        ring_verts.append(loop)
    for i in range(maj_segs):
        ni = (i + 1) % maj_segs
        for j in range(min_segs):
            nj = (j + 1) % min_segs
            b_tmp.faces.new((ring_verts[i][j], ring_verts[ni][j], ring_verts[ni][nj], ring_verts[i][nj]))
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


def join_objects(objs, name, loc_t=(0, 0, 0), parent=None):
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
    if parent is not None:
        res.parent = parent
    return res


def build_bakery(mats):
    """Cozy miniature gingerbread bakery (~0.62m W x 0.50m D x 0.68m H, +Z front)."""
    parts = []

    # 1. Baked caramel gingerbread walls, gable infill, chimney & mini cookies on tray
    bm_cookie = bmesh.new()
    bm_box(bm_cookie, 0.52, 0.34, 0.42, pos=(0, 0.195, 0), bevel=0.012)
    bm_gable_prism(bm_cookie, 0.50, 0.25, 0.41, pos=(0, 0.36, 0))
    # Mini gingerbread chimney rising from right roof slope
    bm_box(bm_cookie, 0.092, 0.19, 0.092, pos=(0.155, 0.555, -0.055), bevel=0.008)
    # 3 tiny freshly baked cookies on the front-right wooden tray
    for cx, cz in ((0.19, 0.275), (0.245, 0.26), (0.22, 0.305)):
        bm_cyl(bm_cookie, 0.022, 0.022, 0.011, segs=8, pos=(cx, 0.052, cz))
    # Miniature gingerbread cookie emblem on the side signboard
    bm_sphere(bm_cookie, 0.024, 8, 5, pos=(-0.315, 0.255, 0.228), scale=(1.0, 1.15, 0.45))
    parts.append(make_obj("BakeryCookie", bm_cookie, mats["cookie"], smooth=True))

    # 2. Deeper toasted biscuit roof deck & arched front door panel
    bm_dark = bmesh.new()
    # Two sloped biscuit roof planes (meeting cleanly at ridge Y=0.625)
    slope_angle = math.radians(41.0)
    for side in (-1, 1):
        bm_box(
            bm_dark,
            0.39,
            0.032,
            0.50,
            pos=(side * 0.148, 0.486, 0.0),
            rot=(0.0, 0.0, -side * slope_angle),
            bevel=0.005,
        )
    # Arched front door recessed slightly into front wall (+Z = 0.214)
    bm_box(bm_dark, 0.132, 0.185, 0.022, pos=(0.0, 0.118, 0.208), bevel=0.006)
    bm_cyl(bm_dark, 0.066, 0.066, 0.022, segs=10, pos=(0.0, 0.205, 0.208), rot=(math.pi * 0.5, 0, 0))
    parts.append(make_obj("BakeryDark", bm_dark, mats["dark"], smooth=True))

    # 3. Thick creamy royal-icing snow roof, scalloped eaves, corner piping, chimney cap & plinth
    bm_icing = bmesh.new()
    # Soft snow-icing base skirt blending into snowfield
    bm_box(bm_icing, 0.64, 0.032, 0.54, pos=(0, 0.016, 0.02), bevel=0.012)
    # Plush icing blanket atop both roof slopes
    for side in (-1, 1):
        bm_box(
            bm_icing,
            0.395,
            0.036,
            0.515,
            pos=(side * 0.146, 0.512, 0.0),
            rot=(0.0, 0.0, -side * slope_angle),
            bevel=0.012,
        )
        # Scalloped icing beads hanging gently along front gable verge
        for k in range(5):
            u = k / 4.0
            gx = side * (0.04 + u * 0.255)
            gy = 0.618 - u * 0.235
            bm_sphere(bm_icing, 0.021, 7, 5, pos=(gx, gy, 0.252), scale=(1.0, 1.15, 0.8))
        # Scalloped icing beads along left/right eaves
        for k in range(6):
            gz = -0.22 + k * 0.088
            bm_sphere(bm_icing, 0.020, 7, 5, pos=(side * 0.305, 0.372, gz), scale=(0.9, 1.15, 1.0))
    # Icing ridge beam
    bm_cyl(bm_icing, 0.028, 0.028, 0.52, segs=8, pos=(0, 0.635, 0), rot=(math.pi * 0.5, 0, 0))
    # Chimney icing lip
    bm_box(bm_icing, 0.114, 0.028, 0.114, pos=(0.155, 0.654, -0.055), bevel=0.008)
    # Corner icing piping pillars & door arch trim
    for sx in (-0.256, 0.256):
        for sz in (-0.206, 0.206):
            bm_cyl(bm_icing, 0.016, 0.016, 0.33, segs=6, pos=(sx, 0.195, sz))
    # Window icing sills & mullions (front + sides)
    for sx in (-0.165, 0.165):
        bm_box(bm_icing, 0.112, 0.016, 0.032, pos=(sx, 0.172, 0.214), bevel=0.004)
        bm_box(bm_icing, 0.014, 0.095, 0.018, pos=(sx, 0.224, 0.215))
        bm_box(bm_icing, 0.095, 0.014, 0.018, pos=(sx, 0.224, 0.215))
    for sx in (-0.264, 0.264):
        bm_box(bm_icing, 0.030, 0.016, 0.132, pos=(sx, 0.172, 0.0), bevel=0.004)
        bm_box(bm_icing, 0.018, 0.098, 0.014, pos=(sx, 0.224, 0.0))
        bm_box(bm_icing, 0.018, 0.014, 0.112, pos=(sx, 0.224, 0.0))
    # Tiny icing dot on each tray cookie
    for cx, cz in ((0.19, 0.275), (0.245, 0.26), (0.22, 0.305)):
        bm_sphere(bm_icing, 0.008, 6, 4, pos=(cx, 0.059, cz), scale=(1.0, 0.65, 1.0))
    parts.append(make_obj("BakeryIcing", bm_icing, mats["icing"], smooth=True))

    # 4. Warm glowing amber sugar windows (front pair + side pair + attic oculus)
    bm_win = bmesh.new()
    for sx in (-0.165, 0.165):
        bm_box(bm_win, 0.092, 0.092, 0.018, pos=(sx, 0.224, 0.208))
    for sx in (-0.258, 0.258):
        bm_box(bm_win, 0.018, 0.092, 0.108, pos=(sx, 0.224, 0.0))
    # Cozy round gable attic window
    bm_cyl(bm_win, 0.044, 0.044, 0.020, segs=10, pos=(0.0, 0.468, 0.204), rot=(math.pi * 0.5, 0, 0))
    parts.append(make_obj("BakeryWindows", bm_win, mats["window"], smooth=False))

    # 5. Dark walnut wooden signboard post, cookie tray & step
    bm_wood = bmesh.new()
    # Front wooden doorstep
    bm_box(bm_wood, 0.18, 0.022, 0.085, pos=(0.0, 0.032, 0.255), bevel=0.004)
    # Mini wooden cookie tray on front-right
    bm_box(bm_wood, 0.135, 0.016, 0.105, pos=(0.22, 0.040, 0.28), bevel=0.003)
    # Mini bakery signpost on front-left
    bm_cyl(bm_wood, 0.014, 0.016, 0.34, segs=6, pos=(-0.315, 0.175, 0.21))
    bm_box(bm_wood, 0.115, 0.085, 0.022, pos=(-0.315, 0.255, 0.215), bevel=0.004)
    parts.append(make_obj("BakeryWood", bm_wood, mats["wood"], smooth=False))

    # 6. Pine wreath above front door
    bm_pine = bmesh.new()
    bm_torus_ring(
        bm_pine,
        major_r=0.042,
        minor_r=0.013,
        maj_segs=10,
        min_segs=5,
        pos=(0.0, 0.315, 0.224),
        rot=(math.pi * 0.5, 0, 0),
    )
    parts.append(make_obj("BakeryPine", bm_pine, mats["pine"], smooth=True))

    # 7. Muted wine-crimson berries on wreath & candy button accents
    bm_red = bmesh.new()
    for bx, by in ((-0.026, 0.338), (0.0, 0.354), (0.026, 0.338)):
        bm_sphere(bm_red, 0.009, 6, 4, pos=(bx, by, 0.236))
    for sx in (-0.235, 0.235):
        bm_sphere(bm_red, 0.014, 6, 4, pos=(sx, 0.315, 0.218))
    parts.append(make_obj("BakeryRed", bm_red, mats["red"], smooth=True))

    # 8. Antique brass doorknob & gable star trim
    bm_brass = bmesh.new()
    bm_sphere(bm_brass, 0.010, 6, 4, pos=(0.044, 0.122, 0.226))
    bm_torus_ring(
        bm_brass,
        major_r=0.047,
        minor_r=0.006,
        maj_segs=10,
        min_segs=5,
        pos=(0.0, 0.468, 0.212),
        rot=(math.pi * 0.5, 0, 0),
    )
    parts.append(make_obj("BakeryBrass", bm_brass, mats["brass"], smooth=True))

    return join_objects(parts, "GingerbreadBakery", loc_t=(0, 0, 0))


def build_star_crown_bm(bm, outer_r=0.036, inner_r=0.016, thickness=0.012, pos=(0, 0, 0)):
    """Compact 5-point antique-gold star badge for the annual gingerbread resident."""
    b_tmp = bmesh.new()
    pts_front = []
    pts_back = []
    hz = thickness * 0.5
    c_front = b_tmp.verts.new(t2b(0.0, 0.0, hz + 0.004))
    c_back = b_tmp.verts.new(t2b(0.0, 0.0, -hz - 0.004))
    for i in range(10):
        ang = math.pi * 0.5 + i * (math.pi / 5.0)
        r = outer_r if i % 2 == 0 else inner_r
        px = math.cos(ang) * r
        py = math.sin(ang) * r
        pts_front.append(b_tmp.verts.new(t2b(px, py, hz)))
        pts_back.append(b_tmp.verts.new(t2b(px, py, -hz)))
    for i in range(10):
        ni = (i + 1) % 10
        b_tmp.faces.new((c_front, pts_front[i], pts_front[ni]))
        b_tmp.faces.new((c_back, pts_back[ni], pts_back[i]))
        b_tmp.faces.new((pts_front[i], pts_back[i], pts_back[ni], pts_front[ni]))
    # Tiny antique crown band beneath the star
    m = Matrix.Translation(t2b(*pos))
    bmesh.ops.transform(b_tmp, matrix=m, verts=b_tmp.verts)
    _merge_bm(bm, b_tmp)


def build_resident(mats):
    """Articulated plump gingerbread cookie resident (~0.34m tall, Y=0 feet, +Z front)."""
    root = bpy.data.objects.new("GingerbreadResident", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.08
    bpy.context.collection.objects.link(root)

    # 1. Body (torso + two stubby legs + royal-icing buttons & ankle cuffs)
    body_parts = []
    bm_body_cookie = bmesh.new()
    # Plump cookie torso
    bm_sphere(bm_body_cookie, 0.078, 12, 8, pos=(0.0, 0.142, 0.0), scale=(1.02, 1.18, 0.62))
    # Two cute stubby gingerbread legs touching Y=0
    for sx in (-0.036, 0.036):
        bm_cyl(bm_body_cookie, 0.028, 0.032, 0.082, segs=8, pos=(sx, 0.045, 0.0))
        bm_sphere(bm_body_cookie, 0.029, 8, 5, pos=(sx, 0.018, 0.006), scale=(1.0, 0.65, 1.18))
    body_parts.append(make_obj("GB_BodyCookie", bm_body_cookie, mats["cookie"], smooth=True))

    bm_body_icing = bmesh.new()
    # Two creamy royal-icing buttons on chest
    for by in (0.168, 0.124):
        bm_sphere(bm_body_icing, 0.012, 7, 5, pos=(0.0, by, 0.048), scale=(1.0, 1.0, 0.55))
    # Icing trim bands around ankles
    for sx in (-0.036, 0.036):
        bm_torus_ring(bm_body_icing, 0.029, 0.006, maj_segs=10, min_segs=5, pos=(sx, 0.044, 0.0))
    body_parts.append(make_obj("GB_BodyIcing", bm_body_icing, mats["icing"], smooth=True))

    join_objects(body_parts, "GingerBody", loc_t=(0, 0, 0), parent=root)

    # 2. Head (pivoted at neck Y=0.225m so head tilts & nods naturally)
    head_parts = []
    bm_head_cookie = bmesh.new()
    bm_sphere(bm_head_cookie, 0.068, 12, 8, pos=(0.0, 0.056, 0.0), scale=(1.06, 0.96, 0.68))
    head_parts.append(make_obj("GB_HeadCookie", bm_head_cookie, mats["cookie"], smooth=True))

    bm_head_eye = bmesh.new()
    for sx in (-0.024, 0.024):
        bm_sphere(bm_head_eye, 0.0085, 6, 4, pos=(sx, 0.066, 0.044), scale=(1.0, 1.1, 0.7))
    # Gentle smile beads
    for ox, oy in ((-0.018, 0.036), (-0.009, 0.030), (0.0, 0.028), (0.009, 0.030), (0.018, 0.036)):
        bm_sphere(bm_head_eye, 0.0045, 5, 4, pos=(ox, oy, 0.045))
    head_parts.append(make_obj("GB_HeadEye", bm_head_eye, mats["eye"], smooth=True))

    bm_head_blush = bmesh.new()
    for sx in (-0.038, 0.038):
        bm_sphere(bm_head_blush, 0.011, 6, 4, pos=(sx, 0.047, 0.040), scale=(1.1, 0.75, 0.45))
    head_parts.append(make_obj("GB_HeadBlush", bm_head_blush, mats["blush"], smooth=True))

    bm_head_icing = bmesh.new()
    # Delicate wavy icing brow/hair swirl across top of cookie head
    for ox, oy in ((-0.030, 0.105), (-0.010, 0.114), (0.010, 0.114), (0.030, 0.105)):
        bm_sphere(bm_head_icing, 0.010, 6, 4, pos=(ox, oy, 0.026), scale=(1.1, 0.85, 0.7))
    head_parts.append(make_obj("GB_HeadIcing", bm_head_icing, mats["icing"], smooth=True))

    head_obj = join_objects(head_parts, "GingerHead", loc_t=(0.0, 0.225, 0.0), parent=root)

    # 3. CrownStar (child of GingerHead — visible ONLY on annual gingerbread resident!)
    bm_crown = bmesh.new()
    bm_torus_ring(bm_crown, 0.030, 0.006, maj_segs=10, min_segs=5, pos=(0.0, 0.118, 0.0))
    build_star_crown_bm(bm_crown, outer_r=0.034, inner_r=0.015, thickness=0.010, pos=(0.0, 0.146, 0.0))
    crown_obj = make_obj("CrownStar", bm_crown, mats["brass"], smooth=True)
    crown_obj.parent = head_obj

    # 4. Left & Right Arms (pivoted at shoulders (-/+0.072, 0.195, 0) for lively waving/warming)
    for side, name in ((-1, "GingerArmL"), (1, "GingerArmR")):
        arm_parts = []
        bm_ac = bmesh.new()
        # Stubby rounded cookie arm extending slightly outward-downward from shoulder pivot
        bm_cyl(
            bm_ac,
            0.022,
            0.025,
            0.076,
            segs=8,
            pos=(side * 0.024, -0.028, 0.0),
            rot=(0.0, 0.0, side * 0.62),
        )
        bm_sphere(bm_ac, 0.023, 7, 5, pos=(side * 0.048, -0.054, 0.0), scale=(1.0, 1.0, 0.75))
        arm_parts.append(make_obj(name + "_Cookie", bm_ac, mats["cookie"], smooth=True))

        bm_ai = bmesh.new()
        bm_torus_ring(
            bm_ai,
            0.023,
            0.0055,
            maj_segs=9,
            min_segs=5,
            pos=(side * 0.034, -0.040, 0.0),
            rot=(0.0, 0.0, side * 0.62),
        )
        arm_parts.append(make_obj(name + "_Icing", bm_ai, mats["icing"], smooth=True))

        join_objects(arm_parts, name, loc_t=(side * 0.072, 0.195, 0.0), parent=root)

    # 5. Cozy knitted scarf with dedicated recolorable material Mat_GingerScarf
    bm_scarf = bmesh.new()
    bm_torus_ring(
        bm_scarf,
        major_r=0.054,
        minor_r=0.017,
        maj_segs=12,
        min_segs=6,
        pos=(0.0, 0.214, 0.0),
        scale=(1.05, 0.92, 0.85),
    )
    # Draped front tail
    bm_box(bm_scarf, 0.028, 0.068, 0.014, pos=(0.026, 0.174, 0.046), rot=(0.14, 0.0, 0.12), bevel=0.005)
    scarf_obj = make_obj("GingerScarf", bm_scarf, mats["scarf"], smooth=True)
    scarf_obj.parent = root

    return root


def main():
    clear_scene()
    print("=== Building T11 gingerbread.glb ===")

    mats = {
        "cookie": make_pbr_mat("Mat_GingerCookie", (0.32, 0.145, 0.055), roughness=0.84, metallic=0.0),
        "dark": make_pbr_mat("Mat_GingerDark", (0.18, 0.075, 0.028), roughness=0.86, metallic=0.0),
        "icing": make_pbr_mat("Mat_IcingCream", (0.84, 0.80, 0.72), roughness=0.68, metallic=0.0),
        "window": make_pbr_mat(
            "Mat_BakeryWindow",
            (1.0, 0.74, 0.36),
            roughness=0.22,
            metallic=0.0,
            emission=(1.0, 0.68, 0.28),
            emission_strength=1.45,
        ),
        "wood": make_pbr_mat("Mat_BakeryWood", (0.14, 0.08, 0.04), roughness=0.80, metallic=0.02),
        "pine": make_pbr_mat("Mat_BakeryPine", (0.07, 0.20, 0.11), roughness=0.82, metallic=0.0),
        "red": make_pbr_mat("Mat_BakeryRed", (0.36, 0.06, 0.08), roughness=0.45, metallic=0.04),
        "brass": make_pbr_mat("Mat_BakeryBrass", (0.78, 0.58, 0.24), roughness=0.30, metallic=0.85),
        "eye": make_pbr_mat("Mat_GingerEye", (0.05, 0.025, 0.015), roughness=0.35, metallic=0.0),
        "blush": make_pbr_mat("Mat_GingerBlush", (0.58, 0.18, 0.14), roughness=0.78, metallic=0.0),
        "scarf": make_pbr_mat("Mat_GingerScarf", (0.36, 0.06, 0.08), roughness=0.82, metallic=0.0),
    }

    build_bakery(mats)
    build_resident(mats)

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
    print(f"Size: {sz / 1024:.1f} KB (target <= 70 KB after Meshopt)")


if __name__ == "__main__":
    main()
