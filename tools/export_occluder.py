"""Export the geometry-only depth occluder GLB used by the exterior overlays.

The viewer draws this mesh right after the Gaussian splats with colorWrite off (see
createExteriorOccluder in src/atmosphere.js). Splats write no depth, so without it the
animated pool water, the lantern cores and the fireflies would float in front of everything.
The GLB holds one mesh built from two parts:

A. Solid architecture: garage, lamia, veranda walls/vaults/roofs with open arches, trulli
   walls/cones/roofs, retaining walls, solarium terrace, pool basin/deck, nearby muretti and
   terrain, decimated object by object. What stands in the pool, or right in front of it or of
   a lit window (loungers, lanterns, pergola, veranda table, curtains...), keeps its exact shape:
   the light of the underwater lamps and of the rooms ends right at its edges.
B. Vegetation and garden furniture within VEG_RADIUS of the pool (olives, pines, shrubs,
   bougainvillea, parasols, loungers, planters...): every render-visible instance is sampled
   on its surface into a voxel grid and the dense voxels become a closed, decimated hull. The
   grid is finer around the pool, where the edge of a canopy crosses the lit water.
   Canopies come out solid: behind the leaves the splats already show the (still) pool, while
   water drawn over the foliage would read as a cyan halo. The voxels around lanterns, lamps
   and pendants stay empty so their night glow, drawn just in front of them, is never swallowed
   by the pots next to them.

Everything is written in the Three.js Y-up frame of the splats (x = bx + 4, y = bz, z = 11 - by).
Peppe's square window, missing in the master, is cut out of the north wall in memory: the lit
panes of createLitWindows are clipped by this mesh too.
The master .blend is only read: visibility changes stay in memory and nothing is saved.

Usage (from "Trulli - Riferimenti per ripartire", about 4 minutes on the Mac):
  /Applications/Blender.app/Contents/MacOS/Blender -b \
    v10.5_interni/Villa_Trulli_Cycles_v10.5_Interni.blend \
    -P gaussian_splatting/viewer/tools/export_occluder.py -- \
    gaussian_splatting/viewer/public/models/exterior_occluder.glb
"""
import math
from pathlib import Path
import sys
import time

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from planimetria import vano_peppe
from progetto_pietra import gira_sdraio

OUT = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
OUT.parent.mkdir(parents=True, exist_ok=True)
T0 = time.time()

# ---------------------------------------------------------------------------
# Part A: solid architecture
# ---------------------------------------------------------------------------
SOLID_COLLECTIONS = {
    "Building_Garage",
    "Building_Lamia_South",
    "Building_Veranda_Ingresso",
    "Trulli_Structure_Walls",
    "Trulli_Cones_Roofs",
    "Trulli_Cones",
    "Trulli_Openings",
    "Trulli_Stairs_Details",
    "Architecture_Stone_Details_V9",
}

EXTRA_OBJECTS = {
    "Bagnasciuga_Terrace_Architecture",
    "Site_Pool_Retaining_Wall_And_Steps",
    "Pool_Solarium_Travertine_Deck",
    "Pool_Travertine_Coping",
    "Pool_Sunken_Basin",
    "Site_Villa_Chianche_Courtyards",
    "Site_Terrain_Apulian_Earth",
    "Site_Perimeter_Muretti_Secco",
}

# Seen against the pool or against a lit window: exact shapes, never part of the voxel hull.
EXACT_SHAPES = (
    "Pool_Bagnasciuga_Lounger_", "Pool_Bagnasciuga_WaterTable",
    "Solarium_Puglian_Cane_Pergola", "Solarium_Daybed_Pergola_", "Solarium_SunLounger_",
    "Solarium_BasaltTable_", "Bagnasciuga_Outdoor_Shower", "Bagnasciuga_CeramicVase_",
    "Bagnasciuga_Bollard_", "Paletto schermato del sentiero", "Lantern_", "Lanterna ",
    "Finiture in ottone · Lanterna",
    "Garden_LimestoneBench_SouthPool_Lantern", "Garden_LimestoneBench_EastOlive_Lantern",
    "Sconce_", "Veranda1_RattanPendant_", "Veranda1_Outdoor_Dining_Set",
    "Veranda1_AlFresco_TableSetting", "V1_Curtain_",
)

# Skip thin trims, lamps, glass panes, doors/curtains that should not create hard occluders.
# The plants named here are not lost: part B picks them up as vegetation.
SKIP_KEYWORDS = (
    "scupper", "glass", "vetro", "window", "glazing", "pane",
    "curtain", "tenda", "bougainvillea", "geranium", "lemon", "olive",
    "lantern", "lamp", "light", "led", "pendant", "wire", "cable",
    "handle", "hinge", "knob", "ring", "rod", "rail", "shutter",
)

# Keep garage vehicle door closed (matches exterior 3DGS render!). The valley roof deck between
# the trulli cones only matches "led" by accident (sadd-led-eck).
FORCE_KEEP = {
    "OP_W01_Garage_Vehicle_Door",
    "Garage_to_Veranda1_Door",
    "Site_Terrain_Apulian_Earth",
    "Site_Perimeter_Muretti_Secco",
    "Trulli_Roof_ValleySaddleDeck",
}

# Slight outward crop in Blender XY around villa + pool + immediate garden slopes
CROP_BX = (-30.0, 26.0)
CROP_BY = (-32.0, 46.0)

PEPPE_WALL = vano_peppe().name
# The outdoor kitchen took the place of the daybeds: they are gone from the splats too.
for ob in bpy.data.objects:
    if ob.name.startswith(("Veranda1_Lounge_", "Veranda1_SW_JuteRug_And_Styling")):
        ob.hide_render = True
gira_sdraio()
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
verts_chunks = []
faces_chunks = []
v_offset = 0


def should_include(obj):
    if obj.type != "MESH" or obj.hide_render:
        return False
    if obj.name in FORCE_KEEP:
        return True
    if obj.name in EXTRA_OBJECTS:
        return True
    if obj.name.startswith(EXACT_SHAPES):
        return "cucitura" not in obj.name
    col_names = {c.name for c in obj.users_collection}
    if not (col_names & SOLID_COLLECTIONS):
        return False
    nl = obj.name.lower()
    if any(k in nl for k in SKIP_KEYWORDS):
        return False
    return True


def append_chunk(xyz, tris):
    global v_offset
    verts_chunks.append(xyz)
    faces_chunks.append(tris + v_offset)
    v_offset += len(xyz)


def append_mesh(source):
    ev = source.evaluated_get(deps)
    mesh = bpy.data.meshes.new_from_object(ev, depsgraph=deps)
    if not mesh.polygons:
        bpy.data.meshes.remove(mesh)
        return
    mesh.transform(ev.matrix_world)

    is_wide_site = source.name in ("Site_Terrain_Apulian_Earth", "Site_Perimeter_Muretti_Secco")

    # Crop wide terrain/muretti strictly to the villa + pool neighborhood before exporting
    if is_wide_site:
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(mesh)
        to_del = []
        for f in bm.faces:
            c = f.calc_center_median()
            if not (CROP_BX[0] <= c.x <= CROP_BX[1] and CROP_BY[0] <= c.y <= CROP_BY[1]):
                to_del.append(f)
        if to_del:
            bmesh.ops.delete(bm, geom=to_del, context="FACES")
        bm.to_mesh(mesh)
        bm.free()
        if not mesh.polygons:
            bpy.data.meshes.remove(mesh)
            return

    # Aggressively decimate dense masonry/shingle meshes while preserving solid silhouette
    if len(mesh.polygons) > 120 and source.name != PEPPE_WALL:
        if source.name == "Site_Terrain_Apulian_Earth":
            target = 1200
        elif source.name == "Site_Perimeter_Muretti_Secco":
            target = 600
        elif source.name.startswith(EXACT_SHAPES):
            target = 3000 if source.name.startswith("Pool_") else 800
        elif "pool" in source.name.lower() or "retaining" in source.name.lower():
            target = 250
        elif "chiancarelle" in source.name.lower() or "cone" in source.name.lower():
            target = 220
        else:
            target = 140
        if len(mesh.polygons) > target:
            proxy = bpy.data.objects.new("occ-tmp", mesh)
            bpy.context.scene.collection.objects.link(proxy)
            mod = proxy.modifiers.new("Dec", "DECIMATE")
            mod.ratio = max(0.01, min(0.85, target / len(mesh.polygons)))
            bpy.context.view_layer.objects.active = proxy
            bpy.ops.object.modifier_apply(modifier=mod.name)
            mesh = proxy.data
            bpy.data.objects.remove(proxy, do_unlink=True)

    mesh.calc_loop_triangles()
    if not mesh.loop_triangles:
        bpy.data.meshes.remove(mesh)
        return

    xyz = np.empty((len(mesh.vertices), 3), dtype=np.float32)
    mesh.vertices.foreach_get("co", xyz.ravel())
    tris = np.empty((len(mesh.loop_triangles), 3), dtype=np.int32)
    mesh.loop_triangles.foreach_get("vertices", tris.ravel())

    # Remove unused vertices after cropping/decimation
    used, inv = np.unique(tris.ravel(), return_inverse=True)
    xyz = xyz[used]
    tris = inv.reshape(-1, 3)

    # Shift to Three.js origin (Blender X+4, Y-11, Z; glTF export_yup maps to X+4, Z, 11-Y)
    xyz += np.array([4.0, -11.0, 0.0], dtype=np.float32)

    append_chunk(xyz, tris)
    bpy.data.meshes.remove(mesh)


sources = [o for o in bpy.context.scene.objects if should_include(o)]
solid_names = {o.name for o in sources}
print(f"[OCCLUDER] Collecting {len(sources)} solid meshes...", flush=True)
for o in sources:
    append_mesh(o)
solid_tris = sum(len(f) for f in faces_chunks)
print(f"[OCCLUDER] Architecture: {v_offset:,} verts, {solid_tris:,} tris ({time.time() - T0:.0f}s)", flush=True)

# ---------------------------------------------------------------------------
# Part B: vegetation & garden furniture voxel proxy
# ---------------------------------------------------------------------------
VEG_KEYWORDS = (
    "flora", "olive", "olea", "uliv", "chioma", "rametti", "macchia", "lavanda", "salvia",
    "rosmarino", "stipa", "timo", "elicriso", "agave", "almond", "mandorl", "lemon", "limon",
    "pine", "pino", "pineta", "cipress", "cypress", "tree", "albero", "alberi", "shrub",
    "arbust", "bougainvillea", "geranium", "graminac", "aromi", "aiuol", "spalliera", "siepe",
    "hedge", "fogli", "fili", "breccia",
)
# Interiors, lights, glass, water and cables never hide the pool.
EXCLUDE_KEYWORDS = (
    "interior", "interni", "lighting", "v10.5 · ", "finiture interne", "decor_interior",
    "volume ottico", "water", "acqua", "tessitura delle aperture", "glass", "vetro",
    "lamp", "lantern", "lanterna", "light", "luce", "led", "wire", "cable", "cavi",
    "pendant", "applique", "faretto", "apparecchi", "contesto agricolo", "camera",
)
# The viewer draws a glow in front of these fixtures at night: the voxels around them stay empty,
# or the hull of the jars, lemon pots and tables next to them, up to a voxel too wide, would
# swallow it.
FIXTURE_KEYWORDS = ("lantern", "lanterna", "lamp", "pendant", "sconce", "bollard", "paletto")
FIXTURE_MAX_SIZE = 1.5  # m, leaves string lights and long fittings alone
POOL_X, POOL_Z = 0.135, 24.475  # Three.js
WATER_Y = -2.348
VEG_RADIUS = 75.0  # m around the pool
VOXEL = 0.3  # m
NEAR_RADIUS = 17.0  # m around the pool, where the hull is finer
NEAR_VOXEL = 0.1  # m
VEG_Y_RANGE = (-8.0, 24.0)
VEG_MIN_HEIGHT = 1.0  # lower plants (lavender, grasses) are left out
TERRACE_HERBS = "Solarium_PlanterHerb_"  # except these: from the terrace they stand out on the pool
PROP_MIN_HEIGHT = 0.35
VEG_DENSITY = 0.02  # m² of leaf area in a voxel to call it opaque (furniture: any surface)
VEG_TARGET_TRIS = 80_000
NEAR_TARGET_TRIS = 90_000

# Blender world -> Three.js
BLENDER_TO_THREE = np.array([[1, 0, 0, 4.0], [0, 0, 1, 0.0], [0, -1, 0, 11.0], [0, 0, 0, 1.0]])


def mirror_render_visibility():
    """Show in the viewport depsgraph exactly what the render (and so the splats) shows."""
    scene, view_layer = bpy.context.scene, bpy.context.view_layer
    render_cols = set()

    def walk(col, lc, visible):
        vis = visible and not col.hide_render and not (lc.exclude if lc else False)
        if vis:
            render_cols.add(col.name)
        col.hide_viewport = not vis
        if lc:
            lc.hide_viewport = False
        for child in col.children:
            walk(child, lc.children.get(child.name) if lc else None, vis)

    walk(scene.collection, view_layer.layer_collection, True)
    for ob in scene.objects:
        ob.hide_viewport = ob.hide_render
        try:
            ob.hide_set(False)
        except RuntimeError:
            pass
    view_layer.update()
    return render_cols


def collect_candidates(veg_deps, render_cols):
    scene = bpy.context.scene
    cands = {}  # source object name -> {"veg": bool, "mats": [Three.js matrices]}
    fixtures = []  # (min, max) Three.js bounds of compact light fixtures
    for inst in veg_deps.object_instances:
        ob = inst.object
        if ob.type != "MESH":
            continue
        src = ob.original
        own = inst.parent.original if (inst.is_instance and inst.parent) else src
        if own.name in EXTRA_OBJECTS or src.name in EXTRA_OBJECTS:
            continue  # scattered on the terrain and terraces of part A
        if own.hide_render or not (
            any(c.name in render_cols for c in own.users_collection) or own.name in scene.collection.objects
        ):
            continue
        M = BLENDER_TO_THREE @ np.array(inst.matrix_world)
        bb = np.array([list(v) + [1.0] for v in ob.bound_box]) @ M.T
        mn, mx = bb[:, :3].min(0), bb[:, :3].max(0)
        if any(k in f"{own.name} {src.name}".lower() for k in FIXTURE_KEYWORDS):
            if (mx - mn).max() <= FIXTURE_MAX_SIZE:
                fixtures.append((mn, mx))
            continue
        if own.name.startswith(EXACT_SHAPES) or (not inst.is_instance and src.name in solid_names):
            continue  # already in part A
        own_cols = {c.name for c in own.users_collection}
        label = " ".join([own.name, src.name, *own_cols, *(c.name for c in src.users_collection)]).lower()
        if any(k in label for k in EXCLUDE_KEYWORDS):
            continue
        herb = own.name.startswith(TERRACE_HERBS)
        veg = herb or any(k in label for k in VEG_KEYWORDS)
        if own_cols & SOLID_COLLECTIONS and not veg:
            continue  # trims, windows and scuppers part A leaves out on purpose
        if max(mx[0] - mn[0], mx[2] - mn[2]) > 40 or mx[1] < WATER_Y + 0.05:
            continue
        if mx[1] - mn[1] < (VEG_MIN_HEIGHT if veg else PROP_MIN_HEIGHT) and not herb:
            continue
        distance = math.hypot((mn[0] + mx[0]) / 2 - POOL_X, (mn[2] + mx[2]) / 2 - POOL_Z)
        if distance > VEG_RADIUS:
            continue
        near = distance < NEAR_RADIUS and max(mx[0] - mn[0], mx[2] - mn[2]) < 14
        entry = cands.setdefault((src.name, near), {"veg": veg, "mats": []})
        entry["veg"] = entry["veg"] or veg
        entry["mats"].append(M)
    return cands, fixtures


def surface_samples(veg_deps, ob_name, scale_max, voxel, rng):
    """Area-weighted random points on the evaluated mesh, dense enough for the voxel size."""
    ev = bpy.data.objects[ob_name].evaluated_get(veg_deps)
    mesh = ev.to_mesh()
    try:
        mesh.calc_loop_triangles()
        nv, nt = len(mesh.vertices), len(mesh.loop_triangles)
        if nt == 0:
            return None, None
        co = np.empty(nv * 3, np.float32)
        mesh.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3).astype(np.float64)
        tri = np.empty(nt * 3, np.int32)
        mesh.loop_triangles.foreach_get("vertices", tri)
        tri = tri.reshape(-1, 3)
    finally:
        ev.to_mesh_clear()
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)
    emax = np.maximum(np.maximum(np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1)), np.linalg.norm(a - c, axis=1))
    s = voxel / max(scale_max, 1e-6)
    k = np.maximum(np.ceil(area / (s * s * 0.25)), np.ceil(emax / (s * 0.7)))
    k = np.clip(k, 1, 4000).astype(np.int64)
    idx = np.repeat(np.arange(nt), k)
    s1 = np.sqrt(rng.random(idx.size))
    r2 = rng.random(idx.size)
    u, v, w = 1 - s1, s1 * (1 - r2), s1 * r2
    pts = a[idx] * u[:, None] + b[idx] * v[:, None] + c[idx] * w[:, None]
    wts = (area[idx] / k[idx]) * (scale_max ** 2)
    return pts, wts


def dilate(g):
    d = g.copy()
    d[1:] |= g[:-1]; d[:-1] |= g[1:]
    d[:, 1:] |= g[:, :-1]; d[:, :-1] |= g[:, 1:]
    d[:, :, 1:] |= g[:, :, :-1]; d[:, :, :-1] |= g[:, :, 1:]
    return d


def erode(g):
    e = g.copy()
    e[1:] &= g[:-1]; e[:-1] &= g[1:]
    e[:, 1:] &= g[:, :-1]; e[:, :-1] &= g[:, 1:]
    e[:, :, 1:] &= g[:, :, :-1]; e[:, :, :-1] &= g[:, :, 1:]
    return e


def build_vegetation_proxies():
    """The coarse hull of the garden and the finer one around the pool."""
    render_cols = mirror_render_visibility()
    veg_deps = bpy.context.evaluated_depsgraph_get()
    cands, fixtures = collect_candidates(veg_deps, render_cols)
    for near, voxel, radius, tall, target in ((False, VOXEL, VEG_RADIUS, VEG_Y_RANGE, VEG_TARGET_TRIS),
                                              (True, NEAR_VOXEL, NEAR_RADIUS + 7, (-6.0, 9.0), NEAR_TARGET_TRIS)):
        chosen = {name: entry for (name, close), entry in cands.items() if close == near}
        placements = sum(len(e["mats"]) for e in chosen.values())
        print(f"[OCCLUDER] Vegetation & furniture, {voxel} m: {len(chosen)} meshes, {placements} placements, "
              f"{len(fixtures)} light fixtures kept clear", flush=True)
        yield build_hull(veg_deps, chosen, fixtures, voxel, radius, tall, target)


def build_hull(veg_deps, cands, fixtures, voxel, radius, tall, target):
    nx = nz = int(math.ceil(2 * radius / voxel))
    ny = int(math.ceil((tall[1] - tall[0]) / voxel))
    origin = np.array([POOL_X - radius, tall[0], POOL_Z - radius])
    acc_veg = np.zeros(nx * ny * nz, np.float32)
    acc_prop = np.zeros(nx * ny * nz, np.float32)
    rng = np.random.default_rng(1234)
    for name, entry in cands.items():
        scale_max = max(np.linalg.norm(M[:3, :3], axis=0).max() for M in entry["mats"])
        pts, wts = surface_samples(veg_deps, name, scale_max, voxel, rng)
        if pts is None:
            continue
        acc = acc_veg if entry["veg"] else acc_prop
        for M in entry["mats"]:
            ijk = np.floor((pts @ M[:3, :3].T + M[:3, 3] - origin) / voxel).astype(np.int64)
            ok = np.all((ijk >= 0) & (ijk < (nx, ny, nz)), axis=1)
            if not ok.any():
                continue
            lin = (ijk[ok, 0] * ny + ijk[ok, 1]) * nz + ijk[ok, 2]
            uq, inv = np.unique(lin, return_inverse=True)
            acc[uq] += np.bincount(inv, weights=wts[ok]).astype(np.float32)

    # The same leaf area per cubic metre counts as opaque whatever the size of the voxel.
    occ = ((acc_veg >= VEG_DENSITY * (voxel / VOXEL) ** 3) | (acc_prop > 0)).reshape(nx, ny, nz)
    closed = occ
    closing = 1 if voxel == VOXEL else 2
    for _ in range(closing):
        closed = dilate(closed)
    for _ in range(closing):
        closed = erode(closed)
    occ = closed | occ  # fill pinholes inside canopies
    for mn, mx in fixtures:
        lo = np.clip(np.floor((mn - origin) / voxel).astype(int) - 1, 0, (nx, ny, nz))
        hi = np.clip(np.ceil((mx - origin) / voxel).astype(int) + 1, 0, (nx, ny, nz))
        occ[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]] = False
    print(f"[OCCLUDER] Voxels: {occ.sum():,} of {voxel} m ({time.time() - T0:.0f}s)", flush=True)

    # Closed blocky hull: one quad on every face between a full and an empty voxel
    padded = np.pad(occ, 1)
    quads = []
    for axis in range(3):
        a = np.moveaxis(padded, axis, 0)
        p, q, r = np.nonzero(a[1:] != a[:-1])
        quad = np.stack([
            np.stack([p, q - 1, r - 1], 1), np.stack([p, q, r - 1], 1),
            np.stack([p, q, r], 1), np.stack([p, q - 1, r], 1),
        ], 1)
        quads.append(quad[:, :, np.argsort([axis, *[i for i in range(3) if i != axis]])])
    corners = np.concatenate(quads, 0).reshape(-1, 3).astype(np.int64)
    key = (corners[:, 0] * (ny + 2) + corners[:, 1]) * (nz + 2) + corners[:, 2]
    uk, inv = np.unique(key, return_inverse=True)
    grid = np.stack([uk // ((nz + 2) * (ny + 2)), (uk // (nz + 2)) % (ny + 2), uk % (nz + 2)], 1)
    three = grid * voxel + origin
    co = np.stack([three[:, 0], -three[:, 2], three[:, 1]], 1).astype(np.float32)  # export frame
    quad = inv.reshape(-1, 4)
    faces = np.concatenate([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]], 0).astype(np.int32)

    mesh = bpy.data.meshes.new("occ-vegetation")
    mesh.vertices.add(len(co))
    mesh.vertices.foreach_set("co", co.ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set("vertex_index", faces.ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set("loop_start", np.arange(len(faces), dtype=np.int32) * 3)
    mesh.update()
    proxy = bpy.data.objects.new("occ-vegetation", mesh)
    bpy.context.scene.collection.objects.link(proxy)
    if len(faces) > target:
        mod = proxy.modifiers.new("Dec", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = target / len(faces)
        bpy.context.view_layer.objects.active = proxy
        bpy.ops.object.modifier_apply(modifier=mod.name)
    mesh = proxy.data
    mesh.calc_loop_triangles()
    xyz = np.empty((len(mesh.vertices), 3), dtype=np.float32)
    mesh.vertices.foreach_get("co", xyz.ravel())
    tris = np.empty((len(mesh.loop_triangles), 3), dtype=np.int32)
    mesh.loop_triangles.foreach_get("vertices", tris.ravel())
    bpy.data.objects.remove(proxy, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    print(f"[OCCLUDER] Vegetation hull: {len(faces):,} -> {len(tris):,} tris ({time.time() - T0:.0f}s)", flush=True)
    return xyz, tris


for hull in build_vegetation_proxies():
    append_chunk(*hull)

# ---------------------------------------------------------------------------
# Merge & export
# ---------------------------------------------------------------------------
all_v = np.concatenate(verts_chunks, axis=0)
all_f = np.concatenate(faces_chunks, axis=0)
edges = np.linalg.norm(all_v[all_f] - all_v[np.roll(all_f, 1, axis=1)], axis=2).max(1)
print(f"[OCCLUDER] Merged geometry: {len(all_v):,} verts, {len(all_f):,} tris, longest edge {edges.max():.1f} m", flush=True)

occ_mesh = bpy.data.meshes.new("ExteriorOccluder")
occ_mesh.vertices.add(len(all_v))
occ_mesh.vertices.foreach_set("co", all_v.ravel())
occ_mesh.loops.add(all_f.size)
occ_mesh.loops.foreach_set("vertex_index", all_f.ravel())
occ_mesh.polygons.add(len(all_f))
occ_mesh.polygons.foreach_set("loop_start", np.arange(len(all_f), dtype=np.int32) * 3)
occ_mesh.update()

# Keep the true architectural volume: the viewer draws it after the splats, depth only.
occ_obj = bpy.data.objects.new("ExteriorOccluder", occ_mesh)
bpy.context.scene.collection.objects.link(occ_obj)
bpy.ops.object.select_all(action="DESELECT")
occ_obj.select_set(True)

# Draco's edgebreaker splits non-manifold vertices, so the decoded mesh can have more vertices
# than the source. Below 65,536 source vertices the exporter declares 16-bit indices, which the
# split mesh overflows in some decoders: fall back to the sequential encoder (no splitting).
draco_level = 8 if len(all_v) > 65535 else 0
bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    use_selection=True,
    export_materials="NONE",
    export_yup=True,
    export_normals=False,
    export_texcoords=False,
    export_lights=False,
    export_cameras=False,
    export_animations=False,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=draco_level,
    export_draco_position_quantization=14,
)
print(f"[OCCLUDER] Wrote {OUT} ({OUT.stat().st_size / 1024:.1f} KB, {time.time() - T0:.0f}s)", flush=True)
