"""Headless Blender 5.2 builder for E:\\Christmas T7 sculpted 3D assets.

Builds and exports a single compact glTF 2.0 binary bundle:
  apps/web/public/assets/t7-sculpted.glb

Usage (from repository root):
  "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t7_assets.py
  npm run assets:optimize

Coordinate convention:
  Authoring helpers use Three.js coordinates directly (+Y up, +Z toward viewer).
  Before creating Blender meshes, vertices are mapped via (x, y, z) -> (x, -z, y)
  (a proper +90 deg rotation around X, det = +1, preserving triangle winding).
  On export, coordinates and normals are mapped back via (bx, by, bz) -> (bx, bz, -by)
  and packed directly into glTF 2.0 (+Y up, +Z front) with raw linear float32 COLOR_0
  attributes (no sRGB conversion) so vertex-color shaders stay bit-accurate.
"""

import json
import math
import os
import struct
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector


# ---------------------------------------------------------------------------
# Paths & coordinate conversion
# ---------------------------------------------------------------------------

def repo_root():
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.abspath(os.path.join(here, "..", ".."))


OUT_PATH = os.path.join(repo_root(), "apps", "web", "public", "assets", "t7-sculpted.glb")


def t2b(x, y, z):
    """Three.js (+Y up, +Z front) -> Blender (+Z up, -Y front)."""
    return Vector((x, -z, y))


def b2t(v):
    """Blender (+Z up, -Y front) -> Three.js (+Y up, +Z front)."""
    return (v.x, v.z, -v.y)


# ---------------------------------------------------------------------------
# Deterministic smooth noise for organic snow drifts
# ---------------------------------------------------------------------------

def _hash2(ix, iy, seed=0):
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = (n ^ (n >> 16)) & 0xFFFFFFFF
    return n / 4294967295.0


def _fade(t):
    return t * t * (3.0 - 2.0 * t)


def vnoise2(x, y, seed=0):
    ix = math.floor(x)
    iy = math.floor(y)
    fx = _fade(x - ix)
    fy = _fade(y - iy)
    a = _hash2(ix, iy, seed)
    b = _hash2(ix + 1, iy, seed)
    c = _hash2(ix, iy + 1, seed)
    d = _hash2(ix + 1, iy + 1, seed)
    return (a * (1.0 - fx) + b * fx) * (1.0 - fy) + (c * (1.0 - fx) + d * fx) * fy


def fbm2(x, y, octaves=3, seed=17):
    val = 0.0
    amp = 0.5
    freq = 1.0
    norm = 0.0
    for i in range(octaves):
        val += amp * vnoise2(x * freq, y * freq, seed + i * 31)
        norm += amp
        amp *= 0.5
        freq *= 2.07
    return (val / norm) if norm > 0 else 0.0


def clamp(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# Blender mesh export helpers
# ---------------------------------------------------------------------------

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def finalize_and_export_bm(bm, name, material, flat=False, uv_fn=None, col_fn=None, r_prec=4):
    """Triangulate a bmesh, verify outward normals, and pack into compact JSON dict."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.normal_update()

    pos = []
    norm = []
    uv = []
    col = [] if col_fn is not None else None
    idx = []

    if flat:
        # Unshared vertices per face for razor-sharp faceted reflections.
        for f in bm.faces:
            fn = b2t(f.normal)
            fn_len = math.sqrt(fn[0] * fn[0] + fn[1] * fn[1] + fn[2] * fn[2]) or 1.0
            nx, ny, nz = fn[0] / fn_len, fn[1] / fn_len, fn[2] / fn_len
            for loop in f.loops:
                tx, ty, tz = b2t(loop.vert.co)
                vi = len(pos) // 3
                pos.extend((round(tx, r_prec), round(ty, r_prec), round(tz, r_prec)))
                norm.extend((round(nx, r_prec), round(ny, r_prec), round(nz, r_prec)))
                if uv_fn is not None:
                    u, v = uv_fn(tx, ty, tz)
                else:
                    u, v = tx * 0.5 + 0.5, ty * 0.5 + 0.5
                uv.extend((round(u, 4), round(v, 4)))
                if col_fn is not None:
                    r, g, b = col_fn(tx, ty, tz, nx, ny, nz)
                    col.extend((round(clamp(r, 0.0, 1.0), 3),
                                round(clamp(g, 0.0, 1.0), 3),
                                round(clamp(b, 0.0, 1.0), 3)))
                idx.append(vi)
    else:
        bm.verts.ensure_lookup_table()
        bm.verts.index_update()
        # Use Blender's smooth vertex normals after recalc_face_normals.
        for v in bm.verts:
            tx, ty, tz = b2t(v.co)
            tn = b2t(v.normal)
            tl = math.sqrt(tn[0] * tn[0] + tn[1] * tn[1] + tn[2] * tn[2]) or 1.0
            nx, ny, nz = tn[0] / tl, tn[1] / tl, tn[2] / tl
            pos.extend((round(tx, r_prec), round(ty, r_prec), round(tz, r_prec)))
            norm.extend((round(nx, r_prec), round(ny, r_prec), round(nz, r_prec)))
            if uv_fn is not None:
                u, v_coord = uv_fn(tx, ty, tz)
            else:
                u, v_coord = tx * 0.25 + 0.5, tz * 0.25 + 0.5
            uv.extend((round(u, 4), round(v_coord, 4)))
            if col_fn is not None:
                r, g, b = col_fn(tx, ty, tz, nx, ny, nz)
                col.extend((round(clamp(r, 0.0, 1.0), 3),
                            round(clamp(g, 0.0, 1.0), 3),
                            round(clamp(b, 0.0, 1.0), 3)))
        for f in bm.faces:
            if len(f.verts) == 3:
                idx.extend((f.verts[0].index, f.verts[1].index, f.verts[2].index))

    bm.free()
    out = {
        "name": name,
        "material": material,
        "pos": pos,
        "norm": norm,
        "uv": uv,
        "idx": idx,
    }
    if col is not None:
        out["col"] = col
    return out


def add_swept_tube(bm, points, radii, radial_segs=8, closed=False, cap_ends=True):
    """Add a smooth parallel-transport swept tube along 3D Three.js points."""
    n = len(points)
    rings = []
    prev_t = None
    prev_n = None

    for i in range(n):
        p = points[i]
        if closed:
            p_prev = points[(i - 1) % n]
            p_next = points[(i + 1) % n]
            tan = (p_next - p_prev).normalized()
        elif i == 0:
            tan = (points[1] - p).normalized()
        elif i == n - 1:
            tan = (p - points[n - 2]).normalized()
        else:
            tan = (points[i + 1] - points[i - 1]).normalized()

        if tan.length < 1e-6:
            tan = Vector((0, 1, 0))

        if prev_n is None:
            ref = Vector((0, 0, 1)) if abs(tan.z) < 0.85 else Vector((1, 0, 0))
            nrm = tan.cross(ref).normalized()
        else:
            axis = prev_t.cross(tan)
            if axis.length > 1e-6:
                ang = prev_t.angle(tan)
                rot = Matrix.Rotation(ang, 3, axis.normalized())
                nrm = (rot @ prev_n).normalized()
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
            offset = (nrm * math.cos(a) + binrm * math.sin(a)) * r
            pt = p + offset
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


# ---------------------------------------------------------------------------
# Asset 1: Sculpted 3D Bethlehem Star Topper
# ---------------------------------------------------------------------------

def build_star_body():
    """True double-sided faceted 8-point Bethlehem star with 8 valley spurs."""
    bm = bmesh.new()

    # 16 points around the star perimeter (alternating rays and valleys).
    # Ray 0 = top (+Y), Ray 4 = bottom (-Y, elongated for elegant silhouette).
    outer_pts = []
    # 8 main/secondary rays with 8 subtle interstitial spurs: 32 perimeter verts.
    # Actually 16 rays? Better: 4 primary + 4 secondary + 8 delicate valley spurs.
    # Pattern per 45-degree quadrant:
    #   ray (even index = primary, odd index = secondary)
    #   valley_a
    #   spur (delicate slender point peeking from the valley)
    #   valley_b
    profile = []
    for k in range(8):
        ang_ray = math.pi * 0.5 - k * (math.pi * 0.25)
        if k == 0:
            r_ray = 0.41      # graceful top spire
        elif k == 4:
            r_ray = 0.375     # slightly elongated bottom spire seating cleanly inside ferrule cup
        elif k % 2 == 0:
            r_ray = 0.36      # left / right primary rays
        else:
            r_ray = 0.255     # diagonal secondary rays

        # Mid-valley angles between ray k and ray k+1
        a_next = math.pi * 0.5 - (k + 1) * (math.pi * 0.25)
        a_v1 = ang_ray - (math.pi * 0.088)
        a_spur = 0.5 * (ang_ray + a_next)
        a_v2 = a_next + (math.pi * 0.088)

        # Spine peak z depends on primary vs secondary for faceted jewel depth.
        z_mid = 0.056 if (k % 2 == 0) else 0.044
        r_mid = r_ray * 0.36

        profile.append(("ray", ang_ray, r_ray, r_mid, z_mid))
        profile.append(("valley", a_v1, 0.092, 0.0, 0.024))
        profile.append(("spur", a_spur, 0.148, 0.098, 0.026))
        profile.append(("valley", a_v2, 0.092, 0.0, 0.024))

    ring_outer = []
    for kind, ang, r, _rm, _zm in profile:
        x = math.cos(ang) * r
        y = math.sin(ang) * r
        ring_outer.append(bm.verts.new(t2b(x, y, 0.0)))

    # Double-sided center hub vertices & elevated ridge shoulders on primary/secondary rays.
    center_f = bm.verts.new(t2b(0.0, 0.0, 0.118))
    center_b = bm.verts.new(t2b(0.0, 0.0, -0.118))

    # Add crisp mid-ridge bevel vertices on each ray so the cross-section swells like a cut diamond.
    m = len(profile)
    shoulders_f = {}
    shoulders_b = {}
    for i, (kind, ang, _r, r_mid, z_mid) in enumerate(profile):
        if kind == "ray":
            x = math.cos(ang) * r_mid
            y = math.sin(ang) * r_mid
            shoulders_f[i] = bm.verts.new(t2b(x, y, z_mid))
            shoulders_b[i] = bm.verts.new(t2b(x, y, -z_mid))

    # Fan crisp diamond facets on both +Z and -Z sides.
    for i in range(m):
        j = (i + 1) % m
        oi = ring_outer[i]
        oj = ring_outer[j]
        if i in shoulders_f:
            sf, sb = shoulders_f[i], shoulders_b[i]
            bm.faces.new((center_f, sf, oj))
            bm.faces.new((sf, oi, oj))
            bm.faces.new((center_b, oj, sb))
            bm.faces.new((sb, oj, oi))
        elif j in shoulders_f:
            sf, sb = shoulders_f[j], shoulders_b[j]
            bm.faces.new((center_f, oi, sf))
            bm.faces.new((sf, oi, oj))
            bm.faces.new((center_b, sb, oi))
            bm.faces.new((sb, oj, oi))
        else:
            bm.faces.new((center_f, oi, oj))
            bm.faces.new((center_b, oj, oi))

    # Add a very subtle chamfer along the sharp outer edges for jewel glint catchlights.
    outer_edges = [
        e for e in bm.edges
        if e.verts[0] in ring_outer and e.verts[1] in ring_outer
    ]
    if outer_edges:
        bmesh.ops.bevel(
            bm,
            geom=outer_edges,
            offset=0.0038,
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )

    # Also subtly bevel the primary ray ridges so they catch warm specular ribbons.
    ridge_edges = []
    for e in bm.edges:
        v0, v1 = e.verts[0], e.verts[1]
        if (v0 in (center_f, center_b) and (v1 in shoulders_f.values() or v1 in shoulders_b.values())) or \
           (v1 in (center_f, center_b) and (v0 in shoulders_f.values() or v0 in shoulders_b.values())):
            ridge_edges.append(e)
    if ridge_edges:
        bmesh.ops.bevel(
            bm,
            geom=ridge_edges,
            offset=0.0032,
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )

    def star_col(tx, ty, tz, nx, ny, nz):
        # Soft luminous warm-gold gradient radiating smoothly from heart to tips
        # so 360-degree silhouettes glow evenly with subtle ridge depth.
        rad = math.sqrt(tx * tx + ty * ty)
        t = clamp(rad / 0.41, 0.0, 1.0)
        ridge = clamp(abs(tz) / 0.118, 0.0, 1.0)
        r = 1.00 - 0.06 * t + 0.02 * ridge
        g = 0.94 - 0.18 * t + 0.03 * ridge
        b = 0.78 - 0.34 * t + 0.06 * ridge
        return r, g, b

    return finalize_and_export_bm(
        bm,
        name="star-body",
        material="gold",
        flat=True,
        uv_fn=lambda x, y, z: (x * 1.1 + 0.5, y * 1.1 + 0.5),
        col_fn=star_col,
    )


def build_star_filigree():
    """Double-sided openwork gold wire halo, inner crystal bezels, radial spokes and finial beads."""
    bm = bmesh.new()

    # Outer delicate star-halo ring weaving through the valleys (centered on Z=0 for 360 symmetry).
    halo_pts = []
    segs = 48
    for i in range(segs):
        a = (i / segs) * math.tau
        # Subtle scalloped harmonic echoing the 8 star valleys.
        r = 0.168 + 0.011 * math.cos(a * 8.0)
        z = 0.007 * math.sin(a * 8.0)
        halo_pts.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
    add_swept_tube(bm, halo_pts, 0.0072, radial_segs=7, closed=True)

    # Secondary inner filigree ring hugging the diamond bezel on BOTH +Z and -Z faces.
    for side in (1.0, -1.0):
        bezel_pts = []
        bsegs = 28
        for i in range(bsegs):
            a = (i / bsegs) * math.tau
            r = 0.082
            bezel_pts.append(Vector((math.cos(a) * r, math.sin(a) * r, side * 0.044)))
        add_swept_tube(bm, bezel_pts, 0.0074, radial_segs=6, closed=True)

        # 8 fine curved filigree ribs bridging the bezel to the valley halo ring.
        for k in range(8):
            a0 = math.pi * 0.5 - (k + 0.5) * (math.pi * 0.25)
            rib_pts = []
            for s in range(6):
                t = s / 5.0
                r = 0.082 + t * (0.168 - 0.082)
                z = side * (0.044 * (1.0 - t) * (1.0 - t) + 0.016 * math.sin(t * math.pi))
                rib_pts.append(Vector((math.cos(a0) * r, math.sin(a0) * r, z)))
            add_swept_tube(bm, rib_pts, 0.0046, radial_segs=5, closed=False, cap_ends=True)

    # 8 small gold finial beads perched cleanly along the halo in each valley.
    for k in range(8):
        a = math.pi * 0.5 - (k + 0.5) * (math.pi * 0.25)
        r = 0.168 + 0.011 * math.cos(a * 8.0)
        bx = math.cos(a) * r
        by = math.sin(a) * r
        bmesh.ops.create_icosphere(
            bm,
            subdivisions=1,
            radius=0.012,
            matrix=Matrix.Translation(t2b(bx, by, 0.0)),
        )

    return finalize_and_export_bm(
        bm,
        name="star-filigree",
        material="filigree",
        flat=False,
        uv_fn=lambda x, y, z: (x * 2.0 + 0.5, y * 2.0 + 0.5),
    )


def build_star_crystal():
    """Symmetric double-sided faceted crystal core embedded at the star heart."""
    bm = bmesh.new()
    sides = 12
    r_girdle = 0.076
    r_crown = 0.042
    z_girdle = 0.022
    z_crown = 0.098
    z_tip = 0.118

    girdle_f = []
    girdle_b = []
    crown_f = []
    crown_b = []
    for i in range(sides):
        a = (i / sides) * math.tau
        a_off = a + math.tau / (sides * 2)
        girdle_f.append(bm.verts.new(t2b(math.cos(a) * r_girdle, math.sin(a) * r_girdle, z_girdle)))
        girdle_b.append(bm.verts.new(t2b(math.cos(a) * r_girdle, math.sin(a) * r_girdle, -z_girdle)))
        crown_f.append(bm.verts.new(t2b(math.cos(a_off) * r_crown, math.sin(a_off) * r_crown, z_crown)))
        crown_b.append(bm.verts.new(t2b(math.cos(a_off) * r_crown, math.sin(a_off) * r_crown, -z_crown)))

    tip_f = bm.verts.new(t2b(0.0, 0.0, z_tip))
    tip_b = bm.verts.new(t2b(0.0, 0.0, -z_tip))

    for i in range(sides):
        j = (i + 1) % sides
        # Girdle band
        bm.faces.new((girdle_f[i], girdle_b[i], girdle_b[j], girdle_f[j]))
        # Front crown facets
        bm.faces.new((girdle_f[i], girdle_f[j], crown_f[i]))
        bm.faces.new((girdle_f[j], crown_f[j], crown_f[i]))
        bm.faces.new((crown_f[i], crown_f[j], tip_f))
        # Back crown facets
        bm.faces.new((girdle_b[j], girdle_b[i], crown_b[i]))
        bm.faces.new((girdle_b[j], crown_b[i], crown_b[j]))
        bm.faces.new((crown_b[j], crown_b[i], tip_b))

    def crystal_col(tx, ty, tz, nx, ny, nz):
        # Subtle warm amber-to-champagne jewel facet shading without flat white blowout.
        face_bias = 0.5 + 0.5 * clamp(ny * 0.4 + nx * 0.25 + abs(nz) * 0.35, -1.0, 1.0)
        r = 0.96 + 0.04 * face_bias
        g = 0.78 + 0.15 * face_bias
        b = 0.46 + 0.26 * face_bias
        return r, g, b

    return finalize_and_export_bm(
        bm,
        name="star-crystal",
        material="crystal",
        flat=True,
        uv_fn=lambda x, y, z: (x * 4.0 + 0.5, y * 4.0 + 0.5),
        col_fn=crystal_col,
    )


def build_star_coil():
    """Graceful tapered helical spring mount + decorative collar connecting tree apex to bottom ray."""
    bm = bmesh.new()

    # Spiral climbs from local y = -0.44 (tucked inside TREE.topY tuft at -0.30) to y = -0.22.
    y0, y1 = -0.44, -0.22
    turns = 4.25
    steps = 88
    pts = []
    radii = []
    for i in range(steps + 1):
        t = i / steps
        ang = t * turns * math.tau
        # Elegant bell taper narrowing smoothly up to the star base.
        r_helix = 0.080 * math.pow(1.0 - t, 0.72) + 0.021
        y = y0 + t * (y1 - y0)
        pts.append(Vector((math.cos(ang) * r_helix, y, math.sin(ang) * r_helix)))
        radii.append(0.0112 - 0.0024 * t)
    add_swept_tube(bm, pts, radii, radial_segs=7, closed=False, cap_ends=True)

    # Flared ornamental ferrule cup seamlessly cradling the elongated lower ray.
    ferrule_rings = []
    profile_y_r = [
        (-0.245, 0.026),
        (-0.220, 0.036),
        (-0.192, 0.044),
        (-0.172, 0.032),
        (-0.165, 0.019),
    ]
    fsegs = 12
    for py, pr in profile_y_r:
        ring = []
        for s in range(fsegs):
            a = (s / fsegs) * math.tau
            petal = 1.0 + (0.09 * math.cos(a * 4.0) if py > -0.19 else 0.0)
            ring.append(bm.verts.new(t2b(math.cos(a) * pr * petal, py, math.sin(a) * pr * petal)))
        ferrule_rings.append(ring)
    for i in range(len(ferrule_rings) - 1):
        r0, r1 = ferrule_rings[i], ferrule_rings[i + 1]
        for s in range(fsegs):
            sn = (s + 1) % fsegs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    bm.faces.new(list(reversed(ferrule_rings[0])))
    bm.faces.new(ferrule_rings[-1])

    # Delicate collar bead ring at the neck of the ferrule.
    collar_pts = [Vector((math.cos(i / 20 * math.tau) * 0.039, -0.220, math.sin(i / 20 * math.tau) * 0.039)) for i in range(20)]
    add_swept_tube(bm, collar_pts, 0.0068, radial_segs=6, closed=True)

    return finalize_and_export_bm(
        bm,
        name="star-coil",
        material="coil",
        flat=False,
        uv_fn=lambda x, y, z: (math.atan2(z, x) / math.tau + 0.5, (y + 0.45) * 3.0),
    )


# ---------------------------------------------------------------------------
# Asset 2: Sculpted Realistic Snow for Log Cabin
# ---------------------------------------------------------------------------

# Exact cabin local-space dimensions matching apps/web/src/scene/legacy/scene/cabin.js
CAB_W = 3.9
CAB_D = 3.1
CAB_WALL_H = 2.2
CAB_RIDGE_Y = CAB_WALL_H + 1.42        # 3.62
CAB_EAVE_Y = CAB_WALL_H + 0.18         # 2.38
CAB_EAVE_Z = CAB_D / 2.0 + 0.58        # 2.13
CAB_ROOF_HALF_X = (CAB_W + 0.9) * 0.5  # 2.40
CAB_SLOPE_DY = CAB_RIDGE_Y - CAB_EAVE_Y
CAB_ROOF_ANGLE = math.atan2(CAB_SLOPE_DY, CAB_EAVE_Z)
CAB_SLAB_TOP_OFFSET = 0.055 / math.cos(CAB_ROOF_ANGLE)  # ~0.0637

CHIM_X = 1.15
CHIM_Z = -0.38
CHIM_Y_TOP = CAB_RIDGE_Y - 0.22 + 1.35 * 0.5  # 4.075
CHIM_HALF = 0.24

PORCH_CY = 2.18
PORCH_CZ = CAB_D / 2.0 + 0.40          # 1.95
PORCH_ROT_X = 0.2
PORCH_HALF_X = 1.9 * 0.5               # 0.95
PORCH_HALF_Z = 0.92 * 0.5              # 0.46
PORCH_THICK = 0.085


def roof_slab_top_y(z):
    az = abs(z)
    base = CAB_RIDGE_Y - (az / CAB_EAVE_Z) * CAB_SLOPE_DY
    return base + CAB_SLAB_TOP_OFFSET


def roof_eave_extension(x, side):
    """Organic scalloped snow cornice overhang along the X edge."""
    seed = 71 if side > 0 else 137
    w1 = math.sin(x * 1.45 + (0.4 if side > 0 else 1.8)) * 0.048
    w2 = math.sin(x * 3.15 + (1.2 if side > 0 else -0.5)) * 0.026
    w3 = (fbm2(x * 1.1, side * 3.7, octaves=2, seed=seed) - 0.5) * 0.085
    # Taper slightly at extreme gable ends so snow hugs the roof cleanly.
    end_taper = 1.0 - 0.35 * smoothstep(2.05, 2.48, abs(x))
    return (0.145 + w1 + w2 + w3) * end_taper


def roof_eave_droop(x, side):
    """Downward curling lip droop of the overhanging snow cornice."""
    seed = 211 if side > 0 else 283
    w = 0.5 + 0.5 * math.sin(x * 2.05 + (0.3 if side > 0 else 2.2))
    n = fbm2(x * 1.5, side * 2.1, octaves=2, seed=seed)
    end_taper = 1.0 - 0.45 * smoothstep(2.05, 2.48, abs(x))
    return (0.065 + 0.068 * w + 0.055 * n) * end_taper


def build_main_roof_snow():
    """Closed sculpted thick snow blanket with drifts, rounded ridge pillow, scalloped eaves & chimney bank."""
    bm = bmesh.new()
    top_n = 20  # 21 paired stations from back eave (s=-1) through ridge (s=0) to front eave (s=+1)

    def sample_top_point(x, s, edge_thin=1.0, edge_drape=0.0):
        """s in [-1, 1]: -1 back eave, 0 ridge, +1 front eave."""
        side = 1.0 if s >= 0 else -1.0
        az = abs(s)
        ext = roof_eave_extension(x, side)
        z_max = CAB_EAVE_Z + ext
        z = s * z_max

        # Underlying roof plane height.
        y_base = roof_slab_top_y(min(abs(z), CAB_EAVE_Z + 0.06))

        # Soft sculpted ridge pillow (restrained so chimney + open ring peek clearly above).
        ridge_pillow = 0.165 * math.exp(-(az / 0.24) ** 2)
        # Body snow thickness + gentle multi-scale wind-blown drifts.
        body = 0.130 + 0.055 * (1.0 - az)
        drift1 = (fbm2(x * 0.72 + 1.4, z * 0.68 - 0.8, octaves=3, seed=41) - 0.5) * 0.118
        drift2 = math.sin(x * 1.35 + z * 0.9) * 0.020
        # Slight upward puff just behind the cornice before curling downward.
        lip_puff = 0.036 * math.exp(-((az - 0.88) / 0.11) ** 2)

        # Chimney bank: snow gathers uphill (-X, -Z) and slightly softens right against warm stone.
        dx = x - CHIM_X
        dz = z - CHIM_Z
        cdist = math.sqrt(dx * dx + dz * dz)
        chim_bank = 0.105 * math.exp(-((cdist - 0.34) / 0.24) ** 2) * (0.65 + 0.35 * clamp(-dx / 0.5 + 0.5, 0.0, 1.0))
        # Melt dip right at the front-warm stone edge.
        melt_dip = -0.038 * math.exp(-((dx - 0.0) ** 2 + (dz - 0.28) ** 2) / 0.08)

        # End gable gentle roll-off so side edges read lush and smoothly rounded over the bargeboards.
        ex = clamp(abs(x) / 2.46, 0.0, 1.0)
        end_roll = 1.0 - 0.45 * smoothstep(0.76, 1.0, ex)
        min_thick = 0.055 if edge_thin >= 0.99 else 0.018
        thickness = (body + ridge_pillow + drift1 + drift2 + lip_puff + chim_bank + melt_dip) * end_roll * edge_thin
        thickness = max(min_thick, thickness)

        # Droop softly over the front/back eave edge past the wooden roof slab.
        droop = 0.0
        if az > 0.85:
            dt = smoothstep(0.85, 1.0, az)
            droop = roof_eave_droop(x, side) * dt * dt

        y = y_base + thickness - droop - edge_drape
        return x, y, z, thickness, az

    # Build X slices: dense interior across the wooden roof slab [-2.40, +2.40] plus two
    # rounded gable bevel shoulders per side wrapping softly over the wooden bargeboards (x = ±2.4275).
    nx_main = 44
    x_specs = [
        (-2.458, 0.30, 0.026, 0.44, 0.028),
        (-2.435, 0.64, 0.014, 0.72, 0.034),
    ]
    for ix in range(nx_main + 1):
        u = ix / nx_main
        x = -CAB_ROOF_HALF_X + u * (2.0 * CAB_ROOF_HALF_X)
        x_specs.append((x, 1.0, 0.0, 1.0, 0.030))
    x_specs.extend([
        (2.435, 0.64, 0.014, 0.72, 0.034),
        (2.458, 0.30, 0.026, 0.44, 0.028),
    ])

    # Build a closed inverted-V cross-sectional profile at each X slice:
    #   [0 .. top_n]             : top surface T[0..top_n] (back s=-1 -> ridge s=0 -> front s=+1)
    #   [top_n + 1]              : front cornice nose midpoint F_mid
    #   [top_n + 2 .. 2*top_n+2] : paired underside B[top_n..0] (front -> ridge -> back)
    #   [2*top_n + 3]            : back cornice nose midpoint K_mid
    rings = []
    front_eave_meta = []
    for x, edge_thin, edge_drape, lip_scale, under_inset in x_specs:
        end_k = smoothstep(0.86, 1.0, clamp(abs(x) / 2.46, 0.0, 1.0))

        ring = []
        # 1) Top surface from back (-1) to front (+1) across top_n + 1 points.
        top_pts = []
        for j in range(top_n + 1):
            s = -1.0 + 2.0 * (j / top_n)
            px, py, pz, th, az = sample_top_point(x, s, edge_thin=edge_thin, edge_drape=edge_drape)
            top_pts.append((px, py, pz, s, th))
            ring.append(bm.verts.new(t2b(px, py, pz)))

        # 2) Front rolled cornice lip down and tucking back under the slab edge.
        fpx, fpy, fpz, _, _ = top_pts[-1]
        lip_low_y = fpy - (0.105 + 0.045 * (1.0 - end_k)) * lip_scale
        lip_mid_y = 0.5 * (fpy + lip_low_y)
        lip_mid_z = fpz + 0.048 * (1.0 - end_k * 0.6) * lip_scale
        ring.append(bm.verts.new(t2b(x, lip_mid_y, lip_mid_z)))
        ring.append(bm.verts.new(t2b(x, lip_low_y, fpz - 0.025 * lip_scale)))
        # Save low front cornice point for icicle anchoring (exclude extreme gable bevels).
        if abs(x) < 2.24:
            front_eave_meta.append([round(x, 4), round(lip_low_y + 0.015, 4), round(fpz - 0.015, 4)])

        # 3) Paired underside B[top_n-1 .. 1] hugging snugly inside the wooden roof slab
        #    (strictly matching s stations so the inverted-V cross-section stays thick and non-self-intersecting).
        min_gap = 0.026 if edge_thin >= 0.99 else 0.020
        for j in range(top_n - 1, 0, -1):
            s = -1.0 + 2.0 * (j / top_n)
            z_bot = s * (CAB_EAVE_Z + 0.03)
            y_slab = roof_slab_top_y(min(abs(z_bot), CAB_EAVE_Z + 0.06))
            y_bot = y_slab - (under_inset * (0.78 + 0.34 * abs(s)))
            y_bot = min(y_bot, top_pts[j][1] - min_gap)
            ring.append(bm.verts.new(t2b(x, y_bot, z_bot)))

        # 4) Back rolled cornice lip B[0] and K_mid closing up to T[0].
        bpx, bpy_, bpz, _, _ = top_pts[0]
        blip_low_y = bpy_ - (0.105 + 0.045 * (1.0 - end_k)) * lip_scale
        blip_mid_y = 0.5 * (bpy_ + blip_low_y)
        blip_mid_z = bpz - 0.048 * (1.0 - end_k * 0.6) * lip_scale
        ring.append(bm.verts.new(t2b(x, blip_low_y, bpz + 0.025 * lip_scale)))
        ring.append(bm.verts.new(t2b(x, blip_mid_y, blip_mid_z)))
        rings.append(ring)

    rlen = len(rings[0])
    for ix in range(len(rings) - 1):
        r0, r1 = rings[ix], rings[ix + 1]
        for j in range(rlen):
            jn = (j + 1) % rlen
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

    # Rounded paired-spine inverted-V gable end caps (zero concave centroid fan, zero cavity fill).
    # Each top station T[k] pairs cleanly with underside station B[k] across a curved midline spine C[k].
    idx_f_mid = top_n + 1
    idx_k_mid = 2 * top_n + 3
    for side_idx, x_end in ((0, -2.468), (-1, 2.468)):
        ring = rings[side_idx]
        t_verts = [ring[k] for k in range(top_n + 1)]
        b_verts = [ring[2 * top_n + 2 - k] for k in range(top_n + 1)]
        f_mid = ring[idx_f_mid]
        k_mid = ring[idx_k_mid]

        spine = []
        for k in range(top_n + 1):
            t_co = b2t(t_verts[k].co)
            b_co = b2t(b_verts[k].co)
            cy = 0.45 * t_co[1] + 0.55 * b_co[1]
            cz = 0.5 * (t_co[2] + b_co[2])
            spine.append(bm.verts.new(t2b(x_end, cy, cz)))

        def add_cap_face(verts):
            bm.faces.new(tuple(reversed(verts)) if side_idx == 0 else verts)

        for k in range(top_n):
            add_cap_face((t_verts[k + 1], t_verts[k], spine[k], spine[k + 1]))
            add_cap_face((b_verts[k], b_verts[k + 1], spine[k + 1], spine[k]))

        # Close front cornice nose (k = top_n) and back cornice nose (k = 0).
        add_cap_face((f_mid, t_verts[top_n], spine[top_n]))
        add_cap_face((b_verts[top_n], f_mid, spine[top_n]))
        add_cap_face((k_mid, b_verts[0], spine[0]))
        add_cap_face((t_verts[0], k_mid, spine[0]))

    non_manifold = [e for e in bm.edges if not e.is_manifold]
    if non_manifold:
        raise RuntimeError(f"main-roof-snow has {len(non_manifold)} non-manifold edges")

    def snow_ao(tx, ty, tz, nx_, ny_, nz_):
        # Cool blue-slate shadow under overhangs, valleys & near chimney base.
        up_k = clamp(ny_ * 0.55 + 0.45, 0.0, 1.0)
        under_k = smoothstep(-0.1, 0.55, nz_ * 0.0 + ny_)
        dx = tx - CHIM_X
        dz = tz - CHIM_Z
        chim_ao = 1.0 - 0.24 * math.exp(-(dx * dx + dz * dz) / 0.19)
        drift_ao = 0.90 + 0.10 * fbm2(tx * 1.15, tz * 1.15, octaves=2, seed=93)
        shade = clamp((0.68 + 0.32 * up_k) * (0.78 + 0.22 * under_k) * chim_ao * drift_ao, 0.58, 1.0)
        # Subtle cool tint in shadowed crevices, warm cream-white on lit crests.
        r = shade * (0.90 + 0.10 * shade)
        g = shade * (0.93 + 0.07 * shade)
        b = clamp(shade * 1.06 + 0.05 * (1.0 - shade), 0.0, 1.0)
        return r, g, b

    part = finalize_and_export_bm(
        bm,
        name="main-roof-snow",
        material="roofSnow",
        flat=False,
        uv_fn=lambda x, y, z: ((x + 2.5) * 0.55, (z + 2.4) * 0.55),
        col_fn=snow_ao,
    )
    return part, front_eave_meta


def build_porch_snow():
    """Organic domed snow pillow hugging the sloped porch roof (rotX = +0.2 around PORCH center)."""
    bm = bmesh.new()
    nx, nz = 24, 12
    c_r = math.cos(PORCH_ROT_X)
    s_r = math.sin(PORCH_ROT_X)

    def to_cabin(lx, ly, lz):
        # Apply Three.js rotX(+0.2) then translate to (0, PORCH_CY, PORCH_CZ).
        y = ly * c_r - lz * s_r + PORCH_CY
        z = ly * s_r + lz * c_r + PORCH_CZ
        return lx, y, z

    def porch_top_h(u, v):
        # u in [-1, 1] across X, v in [-1, 1] back (-1) to front (+1).
        dome = math.sqrt(max(0.0, 1.0 - (u * 0.92) ** 2))
        front_round = math.sqrt(max(0.0, 1.0 - ((max(0.0, v - 0.15)) / 0.92) ** 2))
        back_taper = smoothstep(-1.05, -0.45, v)
        bump = (fbm2(u * 2.4 + 3.0, v * 1.9 + 1.0, octaves=2, seed=313) - 0.5) * 0.036
        h = (0.042 + 0.118 * dome * (0.68 + 0.32 * back_taper) * (0.55 + 0.45 * front_round)) + bump
        return max(0.030, h)

    rings = []
    porch_eave_meta = []
    for ix in range(nx + 1):
        u = -1.0 + 2.0 * (ix / nx)
        lx = u * (PORCH_HALF_X + 0.045)
        edge_round = smoothstep(0.80, 1.0, abs(u))
        ring = []

        # Top surface from back (-1) to front (+1)
        top_n = nz
        front_ext = 0.055 + 0.025 * math.sin(lx * 3.8 + 0.5)
        for j in range(top_n + 1):
            v = -1.0 + 2.0 * (j / top_n)
            lz = v * (PORCH_HALF_Z + (front_ext if v > 0 else 0.02))
            th = porch_top_h(u, v) * (1.0 - 0.50 * edge_round)
            droop = (0.038 + 0.022 * (0.5 + 0.5 * math.sin(lx * 4.1))) * smoothstep(0.72, 1.0, v) ** 2 * (1.0 - 0.4 * edge_round)
            ly = PORCH_THICK * 0.5 + th - droop - 0.006 * edge_round
            ring.append(bm.verts.new(t2b(*to_cabin(lx, ly, lz))))

        # Rounded front lip curving under the porch slab.
        f_lz = PORCH_HALF_Z + front_ext
        f_droop = (0.038 + 0.022 * (0.5 + 0.5 * math.sin(lx * 4.1))) * (1.0 - 0.4 * edge_round)
        lip_low = PORCH_THICK * 0.5 - f_droop - 0.026
        ring.append(bm.verts.new(t2b(*to_cabin(lx, lip_low + 0.015, f_lz + 0.024))))
        ring.append(bm.verts.new(t2b(*to_cabin(lx, lip_low, f_lz - 0.02))))
        if abs(lx) < PORCH_HALF_X - 0.04:
            porch_eave_meta.append([round(p, 4) for p in to_cabin(lx, lip_low + 0.008, f_lz - 0.01)])

        # Flat underside tucked snugly inside the wooden porch roof.
        under_y = PORCH_THICK * 0.5 - 0.018 - 0.008 * edge_round
        ring.append(bm.verts.new(t2b(*to_cabin(lx, under_y, 0.0))))
        ring.append(bm.verts.new(t2b(*to_cabin(lx, under_y, -PORCH_HALF_Z))))
        rings.append(ring)

    rlen = len(rings[0])
    for ix in range(nx):
        r0, r1 = rings[ix], rings[ix + 1]
        for j in range(rlen):
            jn = (j + 1) % rlen
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

    for side_idx, lx_end in ((0, -(PORCH_HALF_X + 0.060)), (-1, PORCH_HALF_X + 0.060)):
        ring = rings[side_idx]
        avg_y = sum(b2t(v.co)[1] for v in ring) / len(ring)
        avg_z = sum(b2t(v.co)[2] for v in ring) / len(ring)
        center = bm.verts.new(t2b(lx_end, avg_y, avg_z))
        for j in range(rlen):
            jn = (j + 1) % rlen
            if side_idx == 0:
                bm.faces.new((ring[jn], ring[j], center))
            else:
                bm.faces.new((ring[j], ring[jn], center))

    non_manifold = [e for e in bm.edges if not e.is_manifold]
    if non_manifold:
        raise RuntimeError(f"porch-snow has {len(non_manifold)} non-manifold edges")

    def porch_ao(tx, ty, tz, nx_, ny_, nz_):
        up_k = clamp(ny_ * 0.5 + 0.5, 0.0, 1.0)
        shade = clamp(0.74 + 0.26 * up_k, 0.65, 1.0)
        return shade * 0.92, shade * 0.95, clamp(shade * 1.05 + 0.04 * (1.0 - shade), 0.0, 1.0)

    part = finalize_and_export_bm(
        bm,
        name="porch-snow",
        material="snow",
        flat=False,
        uv_fn=lambda x, y, z: ((x + 1.1) * 0.7, (z - 1.4) * 0.7),
        col_fn=porch_ao,
    )
    return part, porch_eave_meta


def build_chimney_snow():
    """Fluffy rounded snow ring framing the chimney top with an open central flue."""
    bm = bmesh.new()
    segs_u = 32   # around square-rounded chimney perimeter
    segs_v = 12   # around tube cross-section

    rings = []
    for i in range(segs_u):
        a = (i / segs_u) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        # Superellipse (n=4) hugging the square 0.48m stone chimney top nicely!
        p = 0.25  # 1/4 power -> rounded square
        sx = math.copysign(abs(ca) ** 0.55, ca)
        sz = math.copysign(abs(sa) ** 0.55, sa)
        # Center radius of the snow ring around the rim: leaves inner hole ~0.24m wide.
        r_mid = 0.248 + 0.016 * math.sin(a * 4.0 + 0.6)
        cx = CHIM_X + sx * r_mid
        cz = CHIM_Z + sz * r_mid
        # Radial outward direction on XZ plane.
        rl = math.sqrt(sx * sx + sz * sz) or 1.0
        ox, oz = sx / rl, sz / rl

        # Soft pillow lobes around the 4 corners & natural puffiness.
        puff = 0.095 + 0.022 * (fbm2(cx * 4.5, cz * 4.5, octaves=2, seed=409) - 0.5)
        puff += 0.018 * (ca * ca * sa * sa) * 4.0  # slightly plumper at corners
        droop_outer = 0.032 + 0.018 * math.sin(a * 5.0 + 1.1)

        ring = []
        for j in range(segs_v):
            b = (j / segs_v) * math.tau
            cb, sb = math.cos(b), math.sin(b)
            # Slightly flattened wide donut profile draping over the outside edge.
            rad_off = cb * (puff * 1.12)
            y_off = sb * (puff * 0.88)
            if cb > 0.25:
                y_off -= droop_outer * ((cb - 0.25) / 0.75) ** 2
            px = cx + ox * rad_off
            pz = cz + oz * rad_off
            py = CHIM_Y_TOP + 0.055 + y_off
            ring.append(bm.verts.new(t2b(px, py, pz)))
        rings.append(ring)

    for i in range(segs_u):
        r0, r1 = rings[i], rings[(i + 1) % segs_u]
        for j in range(segs_v):
            jn = (j + 1) % segs_v
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

    def chim_ao(tx, ty, tz, nx_, ny_, nz_):
        dx = tx - CHIM_X
        dz = tz - CHIM_Z
        dist = math.sqrt(dx * dx + dz * dz)
        # Inner flue edge gets warm-soot/cool-shade darkening so opening reads clearly.
        inner_k = smoothstep(0.11, 0.24, dist)
        up_k = clamp(ny_ * 0.5 + 0.5, 0.0, 1.0)
        shade = clamp((0.68 + 0.32 * up_k) * (0.58 + 0.42 * inner_k), 0.45, 1.0)
        return shade * 0.90, shade * 0.93, clamp(shade * 1.05 + 0.03 * (1.0 - shade), 0.0, 1.0)

    return finalize_and_export_bm(
        bm,
        name="chimney-snow",
        material="snow",
        flat=False,
        uv_fn=lambda x, y, z: ((x - CHIM_X + 0.4) * 1.6, (z - CHIM_Z + 0.4) * 1.6),
        col_fn=chim_ao,
    )


def _add_sill_pillow(bm, cx, cy, cz, span_x, span_z, height, seed=0):
    """Add a rounded organic snow cushion resting on a window sill."""
    nx = 12
    nv = 8
    along_x = span_x >= span_z
    half_len = (span_x if along_x else span_z) * 0.5
    half_dep = (span_z if along_x else span_x) * 0.5

    rings = []
    for i in range(nx + 1):
        u = -1.0 + 2.0 * (i / nx)
        s_len = u * half_len
        taper = math.sqrt(max(0.0, 1.0 - (u * 0.96) ** 2))
        ring = []
        for j in range(nv):
            ang = (j / nv) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            dep = ca * half_dep * (0.68 + 0.32 * taper)
            if sa >= 0:
                puff = (fbm2(u * 2.2 + seed, ca * 1.7, octaves=2, seed=500 + seed) - 0.5) * 0.025
                y_off = sa * height * (0.42 + 0.58 * taper) + puff
            else:
                y_off = sa * 0.026 * (0.55 + 0.45 * taper)
            # Subtle forward lip droop on outward face (+Z for front windows, +X for side window).
            if ca > 0.2:
                y_off -= 0.020 * ((ca - 0.2) / 0.8) * taper
            if along_x:
                px, pz = cx + s_len, cz + dep
            else:
                px, pz = cx + dep, cz + s_len
            ring.append(bm.verts.new(t2b(px, cy + 0.015 + y_off, pz)))
        rings.append(ring)

    for i in range(nx):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(nv):
            jn = (j + 1) % nv
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

    for side_idx in (0, -1):
        ring = rings[side_idx]
        avg = Vector((0, 0, 0))
        for v in ring:
            avg += v.co
        avg /= len(ring)
        c = bm.verts.new(avg)
        for j in range(nv):
            jn = (j + 1) % nv
            if side_idx == 0:
                bm.faces.new((ring[jn], ring[j], c))
            else:
                bm.faces.new((ring[j], ring[jn], c))


def build_sill_snow():
    """Combined organic snow cushions for the two front windows and right side window."""
    bm = bmesh.new()
    # Front-left & front-right windows: center (x=±1.15, y=0.90, z=1.745), size (1.00, 0.20)
    _add_sill_pillow(bm, -1.15, 0.91, CAB_D * 0.5 + 0.195, 1.04, 0.23, 0.095, seed=1)
    _add_sill_pillow(bm, 1.15, 0.91, CAB_D * 0.5 + 0.195, 1.04, 0.23, 0.092, seed=2)
    # Right side window: center (x=2.145, y=0.95, z=-0.25), size (0.20, 0.92)
    _add_sill_pillow(bm, CAB_W * 0.5 + 0.195, 0.96, -0.25, 0.23, 0.96, 0.090, seed=3)

    def sill_ao(tx, ty, tz, nx_, ny_, nz_):
        up_k = clamp(ny_ * 0.5 + 0.5, 0.0, 1.0)
        shade = clamp(0.76 + 0.24 * up_k, 0.68, 1.0)
        return shade * 0.92, shade * 0.95, clamp(shade * 1.05 + 0.04 * (1.0 - shade), 0.0, 1.0)

    return finalize_and_export_bm(
        bm,
        name="sill-snow",
        material="snow",
        flat=False,
        uv_fn=lambda x, y, z: (x * 0.9 + 0.5, z * 0.9 + 0.5),
        col_fn=sill_ao,
    )


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def _interp_curve(points, x_target):
    """Linearly interpolate a [x, y, z] curve sorted by x."""
    if not points:
        return None
    if x_target <= points[0][0]:
        return points[0][:]
    if x_target >= points[-1][0]:
        return points[-1][:]
    for i in range(len(points) - 1):
        a, b = points[i], points[i + 1]
        if a[0] <= x_target <= b[0]:
            span = b[0] - a[0]
            t = (x_target - a[0]) / span if span > 1e-6 else 0.0
            return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
    return points[-1][:]


def _add_organic_icicle(bm, root_x, root_y, root_z, length, root_r, seed):
    """Add one slender, slightly bent, rippled, non-circular organic icicle."""
    rings_n = 6 if length >= 0.16 else 4
    radial_n = 6

    # Deterministic per-icicle shape traits
    def rn(k):
        return _hash2(seed * 7 + k, seed * 13 + 3, 919)

    bend_x = (rn(1) - 0.5) * (0.016 + length * 0.025)
    bend_z = (rn(2) - 0.5) * (0.010 + length * 0.018)
    ecc_x = 0.84 + rn(3) * 0.34
    ecc_z = 0.84 + rn(4) * 0.34
    twist = rn(5) * math.tau
    ripple_freq = 2.4 + rn(6) * 2.8
    ripple_ph = rn(7) * math.tau
    flute_ph = rn(8) * math.tau
    # Embed root cleanly UNDER the snow cornice lip (zero protrusion onto snow face).
    y_top = root_y + 0.010

    rings = []
    for ri in range(rings_n):
        t = ri / rings_n
        # Subtle natural neck swell tucked beneath the snow overhang.
        flare = 0.22 * math.exp(-t * 8.0)
        # Smooth organic taper with subtle mid-shaft swell.
        taper = math.pow(max(0.0, 1.0 - t), 0.90)
        # Frozen drip beads / horizontal ripples.
        ripple = 1.0 + 0.19 * math.sin(t * math.tau * ripple_freq + ripple_ph) * (1.0 - t * 0.35)
        r_cur = root_r * (taper * ripple + flare)
        r_cur = max(0.0020, r_cur)

        # Gentle natural curve (vertical gravity bias near tip).
        cx = root_x + bend_x * (t * t * 0.8 + t * 0.2)
        cz = root_z + bend_z * math.sin(t * math.pi * 0.72)
        cy = y_top - t * (length + 0.012)

        ring = []
        for s in range(radial_n):
            a = (s / radial_n) * math.tau + twist + t * 0.35
            flute = 1.0 + 0.14 * math.sin(a * 3.0 + flute_ph)
            px = cx + math.cos(a) * r_cur * ecc_x * flute
            pz = cz + math.sin(a) * r_cur * ecc_z * flute
            ring.append(bm.verts.new(t2b(px, cy, pz)))
        rings.append(ring)

    # Sharp delicate frozen drip tip.
    tip_x = root_x + bend_x
    tip_z = root_z + bend_z * 0.65
    tip_y = y_top - (length + 0.018)
    tip_v = bm.verts.new(t2b(tip_x, tip_y, tip_z))

    for ri in range(rings_n - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for s in range(radial_n):
            sn = (s + 1) % radial_n
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    last = rings[-1]
    for s in range(radial_n):
        sn = (s + 1) % radial_n
        bm.faces.new((last[s], last[sn], tip_v))
    # Cap top hidden inside snow cornice.
    bm.faces.new(list(reversed(rings[0])))


def _add_frozen_webbing(bm, curve_pts, x0, x1, segs, seed, z_inset=0.048):
    """Add a delicate scalloped frozen ice curtain tucked cleanly beneath the snow lip."""
    top_f, top_b, bot_f, bot_b = [], [], [], []
    half_t = 0.0038
    for i in range(segs + 1):
        u = i / segs
        x = x0 + (x1 - x0) * u
        p = _interp_curve(curve_pts, x)
        if p is None:
            continue
        end_fade = math.sin(u * math.pi)
        scallop = 0.008 + (0.014 + 0.018 * fbm2(x * 5.2, seed * 1.7, octaves=2, seed=seed)) * end_fade
        y_top = p[1] + 0.006
        y_bot = p[1] - scallop
        z = p[2] - z_inset + 0.003 * math.sin(x * 7.0 + seed)
        top_f.append(bm.verts.new(t2b(x, y_top, z + half_t)))
        top_b.append(bm.verts.new(t2b(x, y_top, z - half_t)))
        bot_f.append(bm.verts.new(t2b(x, y_bot, z + half_t * 0.45)))
        bot_b.append(bm.verts.new(t2b(x, y_bot, z - half_t * 0.45)))

    for i in range(len(top_f) - 1):
        bm.faces.new((top_f[i], top_f[i + 1], bot_f[i + 1], bot_f[i]))
        bm.faces.new((top_b[i + 1], top_b[i], bot_b[i], bot_b[i + 1]))
        bm.faces.new((bot_f[i], bot_f[i + 1], bot_b[i + 1], bot_b[i]))
        bm.faces.new((top_b[i], top_b[i + 1], top_f[i + 1], top_f[i]))


def build_cabin_icicles(front_eave, porch_eave):
    """Sculpted organic irregular icicle clusters along main flanking eaves and porch front eave."""
    bm = bmesh.new()

    # Keep a lookup list of anchor curves so vertex color encodes exact frost root blend.
    anchor_ranges = []

    def spawn_cluster_zone(curve, x_min, x_max, count, len_min, len_max, rad_min, rad_max, seed_base, web_segs=10, z_inset=0.048):
        # Record zone for root frost AO.
        anchor_ranges.append((x_min, x_max, curve))
        # Subtle webbed frozen curtain bridging adjacent roots seamlessly beneath the snow lip.
        _add_frozen_webbing(bm, curve, x_min, x_max, web_segs, seed_base, z_inset=z_inset)

        # Irregular natural clumping: cluster centers + varied flanking tiny drops.
        xs = []
        for i in range(count):
            t_base = (i + 0.5) / count
            jitter = (_hash2(i * 11, seed_base, 733) - 0.5) * (0.92 / count)
            x = clamp(x_min + (x_max - x_min) * (t_base + jitter), x_min + 0.02, x_max - 0.02)
            xs.append(x)
        xs.sort()

        for idx, x in enumerate(xs):
            p = _interp_curve(curve, x)
            if p is None:
                continue
            h1 = _hash2(idx * 5 + 1, seed_base, 811)
            h2 = _hash2(idx * 5 + 2, seed_base, 823)
            # Natural melt envelope: clusters of long slender spears mixed with tiny drip beads.
            u_zone = (x - x_min) / max(1e-4, x_max - x_min)
            env = 0.42 + 0.58 * (0.5 + 0.5 * math.sin(u_zone * math.tau * 2.1 + seed_base * 0.7))
            # Occasional short "baby" bead or extra-long hero spear for authentic asymmetry.
            if h1 < 0.28:
                length = len_min + h2 * (len_max - len_min) * 0.26
            elif h1 > 0.78:
                length = len_min + (len_max - len_min) * (0.76 + 0.24 * h2)
            else:
                length = len_min + (len_max - len_min) * (0.28 + 0.58 * env * (0.55 + 0.45 * h2))
            root_r = rad_min + (rad_max - rad_min) * clamp((length - len_min) / max(1e-4, len_max - len_min), 0.0, 1.0)
            root_r *= (0.86 + 0.28 * h2)
            # Keep slender proportions (never thick toothy cones).
            root_r = clamp(root_r, 0.0085, 0.021)
            z_off = -z_inset + (_hash2(idx * 5 + 3, seed_base, 857) - 0.5) * 0.016
            _add_organic_icicle(bm, x, p[1], p[2] + z_off, length, root_r, seed_base * 100 + idx)

    # Main roof left & right flanking eaves (strictly outside porch overhang |x| >= 1.07).
    spawn_cluster_zone(front_eave, -2.18, -1.08, count=14, len_min=0.055, len_max=0.39, rad_min=0.009, rad_max=0.020, seed_base=11, web_segs=10, z_inset=0.052)
    spawn_cluster_zone(front_eave, 1.08, 2.18, count=14, len_min=0.055, len_max=0.41, rad_min=0.009, rad_max=0.020, seed_base=23, web_segs=10, z_inset=0.052)
    # Porch front eave: delicate shorter organic fringe framing the glowing red door & lantern.
    spawn_cluster_zone(porch_eave, -0.87, 0.87, count=17, len_min=0.045, len_max=0.27, rad_min=0.0085, rad_max=0.017, seed_base=37, web_segs=14, z_inset=0.036)

    def ice_data(tx, ty, tz, nx_, ny_, nz_):
        # Encode (rootFrost, edgeThinness, warmProximity) into vertex color for the GLSL ice shader.
        best_dy = 1.0
        for x0, x1, curve in anchor_ranges:
            if x0 - 0.08 <= tx <= x1 + 0.08:
                p = _interp_curve(curve, clamp(tx, x0, x1))
                if p is not None and abs(tz - p[2]) < 0.25:
                    dy = max(0.0, p[1] + 0.030 - ty)
                    if dy < best_dy:
                        best_dy = dy
        # 1.0 right at snow root -> 0.0 down the crystal shaft
        root_frost = 1.0 - smoothstep(0.0, 0.085, best_dy)
        # Subtle warmth factor where icicles hang near glowing amber windows / porch lantern
        d_win_l = math.sqrt((tx + 1.15) ** 2 + (ty - 1.75) ** 2 + (tz - 1.9) ** 2)
        d_win_r = math.sqrt((tx - 1.15) ** 2 + (ty - 1.75) ** 2 + (tz - 1.9) ** 2)
        d_lamp = math.sqrt((tx - 0.55) ** 2 + (ty - 1.96) ** 2 + (tz - 2.25) ** 2)
        warm = clamp(
            math.exp(-d_win_l * d_win_l / 1.4) * 0.65 +
            math.exp(-d_win_r * d_win_r / 1.4) * 0.65 +
            math.exp(-d_lamp * d_lamp / 0.85) * 0.9,
            0.0, 1.0,
        )
        # Encode subtle per-icicle crystal seed shimmer in B channel
        shimmer = clamp(0.45 + 0.55 * fbm2(tx * 4.1, ty * 6.3, octaves=2, seed=941), 0.0, 1.0)
        return root_frost, warm, shimmer

    return finalize_and_export_bm(
        bm,
        name="cabin-icicles",
        material="ice",
        flat=False,
        uv_fn=lambda x, y, z: ((x + 2.5) * 0.4, (y - 1.8) * 1.2),
        col_fn=ice_data,
        r_prec=4,
    )


def _vec_min_max(values, stride):
    lo = [float("inf")] * stride
    hi = [float("-inf")] * stride
    for i in range(0, len(values), stride):
        for c in range(stride):
            v = values[i + c]
            if v < lo[c]:
                lo[c] = v
            if v > hi[c]:
                hi[c] = v
    return lo, hi


def pack_glb(groups):
    """Pack Three.js-space parts into a standards-compliant glTF 2.0 binary (GLB).

    Writes POSITION/NORMAL/TEXCOORD_0/COLOR_0 as raw IEEE-754 float32 (keeping
    COLOR_0 strictly linear with zero sRGB gamma conversion) and indices as
    UNSIGNED_SHORT (or UNSIGNED_INT if vertex count exceeds 65535).
    """
    FLOAT = 5126
    UNSIGNED_SHORT = 5123
    UNSIGNED_INT = 5125
    ARRAY_BUFFER = 34962
    ELEMENT_ARRAY_BUFFER = 34963

    bin_buf = bytearray()
    buffer_views = []
    accessors = []
    materials = []
    mat_index_map = {}
    meshes = []
    nodes = []

    def add_bv(raw_bytes, target):
        rem = len(bin_buf) % 4
        if rem:
            bin_buf.extend(b"\x00" * (4 - rem))
        offset = len(bin_buf)
        bin_buf.extend(raw_bytes)
        bv = {
            "buffer": 0,
            "byteOffset": offset,
            "byteLength": len(raw_bytes),
            "target": target,
        }
        idx = len(buffer_views)
        buffer_views.append(bv)
        return idx

    def add_accessor(raw_bytes, target, comp_type, count, acc_type, min_vals=None, max_vals=None):
        bv_idx = add_bv(raw_bytes, target)
        acc = {
            "bufferView": bv_idx,
            "componentType": comp_type,
            "count": count,
            "type": acc_type,
        }
        if min_vals is not None and max_vals is not None:
            acc["min"] = min_vals
            acc["max"] = max_vals
        idx = len(accessors)
        accessors.append(acc)
        return idx

    def get_material_index(mat_name):
        if mat_name not in mat_index_map:
            mat_index_map[mat_name] = len(materials)
            materials.append({
                "name": mat_name,
                "pbrMetallicRoughness": {
                    "metallicFactor": 0.0,
                    "roughnessFactor": 1.0,
                },
            })
        return mat_index_map[mat_name]

    root_nodes = []
    for group_name, parts in groups:
        child_indices = []
        for part in parts:
            pos = part["pos"]
            norm = part["norm"]
            uv = part["uv"]
            col = part.get("col")
            indices = part["idx"]

            vert_count = len(pos) // 3
            if len(pos) != vert_count * 3 or len(norm) != vert_count * 3 or len(uv) != vert_count * 2:
                raise ValueError(f"{part['name']}: inconsistent attribute lengths")
            if col is not None and len(col) != vert_count * 3:
                raise ValueError(f"{part['name']}: inconsistent COLOR_0 length")
            if len(indices) % 3 != 0:
                raise ValueError(f"{part['name']}: triangle index count not divisible by 3")

            pos_min, pos_max = _vec_min_max(pos, 3)
            attrs = {
                "POSITION": add_accessor(
                    struct.pack(f"<{len(pos)}f", *pos),
                    ARRAY_BUFFER, FLOAT, vert_count, "VEC3", pos_min, pos_max,
                ),
                "NORMAL": add_accessor(
                    struct.pack(f"<{len(norm)}f", *norm),
                    ARRAY_BUFFER, FLOAT, vert_count, "VEC3",
                ),
                "TEXCOORD_0": add_accessor(
                    struct.pack(f"<{len(uv)}f", *uv),
                    ARRAY_BUFFER, FLOAT, vert_count, "VEC2",
                ),
            }
            if col is not None:
                col_min, col_max = _vec_min_max(col, 3)
                attrs["COLOR_0"] = add_accessor(
                    struct.pack(f"<{len(col)}f", *col),
                    ARRAY_BUFFER, FLOAT, vert_count, "VEC3", col_min, col_max,
                )

            max_idx = max(indices) if indices else 0
            if vert_count > 65535 or max_idx > 65535:
                idx_bytes = struct.pack(f"<{len(indices)}I", *indices)
                idx_type = UNSIGNED_INT
            else:
                idx_bytes = struct.pack(f"<{len(indices)}H", *indices)
                idx_type = UNSIGNED_SHORT

            idx_acc = add_accessor(
                idx_bytes, ELEMENT_ARRAY_BUFFER, idx_type, len(indices), "SCALAR",
            )
            mat_idx = get_material_index(part["material"])

            mesh_idx = len(meshes)
            meshes.append({
                "name": part["name"],
                "primitives": [{
                    "attributes": attrs,
                    "indices": idx_acc,
                    "material": mat_idx,
                    "mode": 4,
                }],
            })

            node_idx = len(nodes)
            nodes.append({
                "name": part["name"],
                "mesh": mesh_idx,
                "extras": {"material": part["material"]},
            })
            child_indices.append(node_idx)

        group_idx = len(nodes)
        nodes.append({
            "name": group_name,
            "children": child_indices,
        })
        root_nodes.append(group_idx)

    rem = len(bin_buf) % 4
    if rem:
        bin_buf.extend(b"\x00" * (4 - rem))

    gltf = {
        "asset": {
            "version": "2.0",
            "generator": "build_t7_assets.py (Blender 5.2)",
        },
        "scene": 0,
        "scenes": [{"name": "T7Sculpted", "nodes": root_nodes}],
        "nodes": nodes,
        "materials": materials,
        "meshes": meshes,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }

    json_bytes = bytearray(json.dumps(gltf, separators=(",", ":"), ensure_ascii=True).encode("utf-8"))
    jrem = len(json_bytes) % 4
    if jrem:
        json_bytes.extend(b" " * (4 - jrem))

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    json_hdr = struct.pack("<II", len(json_bytes), 0x4E4F534A)
    bin_hdr = struct.pack("<II", len(bin_buf), 0x004E4942)
    return header + json_hdr + bytes(json_bytes) + bin_hdr + bytes(bin_buf)


def main():
    clear_scene()

    star_body = build_star_body()
    star_filigree = build_star_filigree()
    star_crystal = build_star_crystal()
    star_coil = build_star_coil()

    roof_snow, front_eave = build_main_roof_snow()
    porch_snow, porch_eave = build_porch_snow()
    chimney_snow = build_chimney_snow()
    sill_snow = build_sill_snow()
    cabin_icicles = build_cabin_icicles(front_eave, porch_eave)

    groups = [
        ("topperStar", [star_body, star_filigree, star_crystal, star_coil]),
        ("cabinSnow", [roof_snow, porch_snow, chimney_snow, sill_snow, cabin_icicles]),
    ]

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    glb = pack_glb(groups)
    with open(OUT_PATH, "wb") as f:
        f.write(glb)

    print("=== T7 Sculpted GLB Built (uncompressed) ===")
    print(f"Output: {OUT_PATH}")
    print(f"Raw:    {len(glb) / 1024:.2f} KB ({len(glb)} bytes)")
    for group_name, parts in groups:
        print(f"  Group: {group_name}")
        for p in parts:
            verts = len(p["pos"]) // 3
            tris = len(p["idx"]) // 3
            col = p.get("col")
            if col is not None:
                cmin = min(col)
                cmax = max(col)
                col_info = f"COLOR_0=[{cmin:.3f},{cmax:.3f}]"
            else:
                col_info = "COLOR_0=none"
            print(f"    - {p['name']:<16} mat={p['material']:<10} verts={verts:<5} tris={tris:<5} {col_info}")


if __name__ == "__main__":
    main()
