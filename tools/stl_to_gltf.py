"""Convert the original robot STL files into assembled glTF (GLB) scenes.

Standard library only. The original STL files in models-src/ are never
modified; this script only reads them.

Outputs (build/models-raw/):
  balance.glb   self-balancing robot: the three CAD decks stacked exactly as
                tools/build_twin.py (from gttealainctorw/self-balancing-robot-pid)
                stacks them, plus that script's catalogue-dimension stand-ins
                (wheels, TT motors, L298N, controller, MPU6050) tagged as
                source = "standin" so the viewer can show or hide them.
  perpetro.glb  PerPetro XIAO: the six CAD parts in their shared assembly
                frame. "Limb x4.stl" holds one limb (front-left); the other
                three instances are placed from the servo openings measured
                in BodyLower (see docs/3D-PIPELINE.md). Those three are
                instances of the same mesh, not new geometry.

Conventions
  * glTF is metres, +Y up. Robot frames are millimetres, x forward, y left,
    z up. Mapping: gltf = (x, z, -y) * 0.001 (right-handed preserved).
  * Normals are computed with a 30 degree crease angle so flat CAD faces stay
    flat and fillets stay smooth. Geometry is not decimated.
"""
import importlib.util
import json
import math
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "models-src")
OUT = os.path.join(ROOT, "build", "models-raw")
CREASE = math.cos(math.radians(30.0))
MM = 0.001


# ---------------------------------------------------------------- STL reading
def read_stl(path):
    data = open(path, "rb").read()
    n = struct.unpack_from("<I", data, 80)[0]
    if 84 + 50 * n != len(data):
        raise SystemExit(f"{path}: not a binary STL")
    verts, tris = [], []
    for i in range(n):
        f = struct.unpack_from("<12f", data, 84 + 50 * i)
        base = len(verts)
        verts += [tuple(f[3:6]), tuple(f[6:9]), tuple(f[9:12])]
        tris.append((base, base + 1, base + 2))
    return verts, tris


# ---------------------------------------------------------------- mesh prep
def weld(verts, tris, q=1e-4):
    index, out, remap = {}, [], []
    for p in verts:
        k = (round(p[0] / q), round(p[1] / q), round(p[2] / q))
        if k not in index:
            index[k] = len(out)
            out.append(p)
        remap.append(index[k])
    t2 = []
    for a, b, c in tris:
        a, b, c = remap[a], remap[b], remap[c]
        if a != b and b != c and a != c:
            t2.append((a, b, c))
    return out, t2


def crease_normals(verts, tris):
    """Split vertices where adjacent faces differ by more than the crease angle."""
    fn, fa = [], []
    for a, b, c in tris:
        pa, pb, pc = verts[a], verts[b], verts[c]
        u = [pb[i] - pa[i] for i in range(3)]
        v = [pc[i] - pa[i] for i in range(3)]
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        length = math.sqrt(sum(x * x for x in n)) or 1e-12
        fa.append(length)
        fn.append([x / length for x in n])
    incident = [[] for _ in verts]
    for fi, t in enumerate(tris):
        for vi in t:
            incident[vi].append(fi)
    out_pos, out_nrm, out_idx, cache = [], [], [], {}
    for fi, t in enumerate(tris):
        n0 = fn[fi]
        for vi in t:
            acc = [0.0, 0.0, 0.0]
            group = []
            for fj in incident[vi]:
                nj = fn[fj]
                if n0[0] * nj[0] + n0[1] * nj[1] + n0[2] * nj[2] >= CREASE:
                    w = fa[fj]
                    acc = [acc[i] + nj[i] * w for i in range(3)]
                    group.append(fj)
            length = math.sqrt(sum(x * x for x in acc)) or 1e-12
            nrm = tuple(round(x / length, 4) for x in acc)
            key = (vi, nrm)
            if key not in cache:
                cache[key] = len(out_pos)
                out_pos.append(verts[vi])
                out_nrm.append(nrm)
            out_idx.append(cache[key])
    return out_pos, out_nrm, out_idx


def to_gltf_space(p):
    x, y, z = p
    return (x * MM, z * MM, -y * MM)


def nrm_to_gltf(n):
    return (n[0], n[2], -n[1])


# ---------------------------------------------------------------- GLB writer
class GLB:
    def __init__(self, name):
        self.name = name
        self.bin = bytearray()
        self.json = {"asset": {"version": "2.0", "generator": "alain-lab stl_to_gltf.py"},
                     "scene": 0, "scenes": [{"name": name, "nodes": []}], "nodes": [],
                     "meshes": [], "materials": [], "accessors": [], "bufferViews": [],
                     "buffers": [{"byteLength": 0}]}
        self.mat_index = {}

    def _view(self, payload, target):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin)
        self.bin += payload
        self.json["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(payload), "target": target})
        return len(self.json["bufferViews"]) - 1

    def _accessor(self, view, ctype, count, atype, mn=None, mx=None):
        acc = {"bufferView": view, "componentType": ctype, "count": count, "type": atype}
        if mn is not None:
            acc["min"], acc["max"] = mn, mx
        self.json["accessors"].append(acc)
        return len(self.json["accessors"]) - 1

    def material(self, name, rgb, roughness, metalness=0.0):
        """rgb is sRGB (as picked from photos / build_twin.py); glTF wants linear."""
        key = (name, tuple(rgb), roughness, metalness)
        if key not in self.mat_index:
            lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
            self.json["materials"].append({"name": name, "pbrMetallicRoughness": {
                "baseColorFactor": [round(lin[0], 5), round(lin[1], 5), round(lin[2], 5), 1.0],
                "metallicFactor": metalness, "roughnessFactor": roughness}})
            self.mat_index[key] = len(self.json["materials"]) - 1
        return self.mat_index[key]

    def mesh(self, name, pos, nrm, idx, material):
        pos = [to_gltf_space(p) for p in pos]
        nrm = [nrm_to_gltf(n) for n in nrm]
        pv = self._view(struct.pack("<%df" % (len(pos) * 3), *[c for p in pos for c in p]), 34962)
        mn = [min(p[i] for p in pos) for i in range(3)]
        mx = [max(p[i] for p in pos) for i in range(3)]
        pa = self._accessor(pv, 5126, len(pos), "VEC3", mn, mx)
        nv = self._view(struct.pack("<%df" % (len(nrm) * 3), *[c for n in nrm for c in n]), 34962)
        na = self._accessor(nv, 5126, len(nrm), "VEC3")
        if len(pos) < 65536:
            iv = self._view(struct.pack("<%dH" % len(idx), *idx), 34963)
            ia = self._accessor(iv, 5123, len(idx), "SCALAR")
        else:
            iv = self._view(struct.pack("<%dI" % len(idx), *idx), 34963)
            ia = self._accessor(iv, 5125, len(idx), "SCALAR")
        self.json["meshes"].append({"name": name, "primitives": [
            {"attributes": {"POSITION": pa, "NORMAL": na}, "indices": ia, "material": material}]})
        return len(self.json["meshes"]) - 1

    def node(self, name, mesh=None, translation=None, scale=None, extras=None, children=None, parent=None):
        nd = {"name": name}
        if mesh is not None:
            nd["mesh"] = mesh
        if translation:
            nd["translation"] = list(translation)
        if scale:
            nd["scale"] = list(scale)
        if extras:
            nd["extras"] = extras
        if children:
            nd["children"] = children
        self.json["nodes"].append(nd)
        i = len(self.json["nodes"]) - 1
        if parent is None:
            self.json["scenes"][0]["nodes"].append(i)
        else:
            self.json["nodes"][parent].setdefault("children", []).append(i)
        return i

    def write(self, path, extras=None):
        if extras:
            self.json["scenes"][0]["extras"] = extras
        while len(self.bin) % 4:
            self.bin.append(0)
        self.json["buffers"][0]["byteLength"] = len(self.bin)
        js = json.dumps(self.json, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        with open(path, "wb") as fh:
            fh.write(struct.pack("<III", 0x46546C67, 2, total))
            fh.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
            fh.write(struct.pack("<II", len(self.bin), 0x004E4942) + self.bin)
        return total


def prep(verts, tris):
    v, t = weld(verts, tris)
    return crease_normals(v, t), len(t)


# ---------------------------------------------------------------- balance robot
def build_balance():
    spec = importlib.util.spec_from_file_location("build_twin", os.path.join(ROOT, "tools", "vendor", "build_twin.py"))
    bt = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bt)
    bt.CAD = os.path.join(SRC, "balance")          # read the preserved originals
    bt.build_decks()
    bt.build_screws()
    for side in (1, -1):
        bt.build_motor(side)
        bt.build_wheel(side)
    bt.build_driver()
    bt.build_controller()
    bt.build_imu()

    g = GLB("balance")
    root = g.node("BalanceRobot", extras={"frame": "x forward, y up, z right (m)"})
    wheel_nodes = {}
    for side, node_id in ((1, bt.NODE_WHEEL_L), (-1, bt.NODE_WHEEL_R)):
        t = to_gltf_space((0.0, side * bt.TRACK_HALF, bt.WHEEL_R))
        wheel_nodes[node_id] = g.node("wheel-L" if side > 0 else "wheel-R", translation=t, parent=root,
                                      extras={"role": "wheelL" if side > 0 else "wheelR", "source": "standin", "spin": True})
    groups = {}
    stats = {"cad_triangles": 0, "standin_triangles": 0}
    for p in bt.PARTS:
        is_deck = p["name"] in ("base-deck", "mid-deck", "upper-deck")
        source = "cad" if is_deck else "standin"
        (pos, nrm, idx), ntri = prep(p["mesh"].v, p["mesh"].t)
        stats[source + "_triangles"] += ntri
        rough = max(0.18, min(0.92, 1.0 - p["spec"] * 0.9))
        metal = 0.85 if p["spec"] >= 0.7 else 0.0
        mat = g.material(p["name"], p["color"], round(rough, 3), metal)
        mesh = g.mesh(p["name"], pos, nrm, idx, mat)
        parent = wheel_nodes.get(p["node"], root)
        key = (p["name"], p["role"], p["node"])
        groups[key] = groups.get(key, 0) + 1
        g.node(p["name"], mesh=mesh, parent=parent,
               extras={"source": source, "role": p["role"] or ("deck" if is_deck else "hardware"),
                       "triangles": ntri})
    anchors = {
        "imu": [6.0, 0.0, bt.TOP_Z + 3.0 + bt.LIFT + 1.0],
        "motorL": [0.0, bt.MOTOR_Y, bt.WHEEL_R + 40.0], "motorR": [0.0, -bt.MOTOR_Y, bt.WHEEL_R + 40.0],
        "wheelL": [0.0, bt.TRACK_HALF + 13.0, bt.WHEEL_R], "wheelR": [0.0, -bt.TRACK_HALF - 13.0, bt.WHEEL_R],
        "driver": [-9.5, 0.0, 6.0 + bt.LIFT + 26.0], "mcu": [0.0, 0.0, bt.MID_Z + 6.0 + bt.LIFT + 12.0],
        "axle": [0.0, 0.0, bt.WHEEL_R], "top": [0.0, 0.0, bt.TOP_Z + 3.0 + bt.LIFT],
    }
    extras = {
        "anchors": {k: to_gltf_space(v) for k, v in anchors.items()},
        "dims_mm": {"wheel_diameter": 2 * bt.WHEEL_R, "track": 2 * bt.TRACK_HALF, "deck": [150, 100],
                     "height": bt.TOP_Z + 3.0 + bt.LIFT, "deck_z": [0.0, bt.MID_Z, bt.TOP_Z]},
        "stats": stats,
        "source": "CAD decks: models-src/balance/*.stl (unmodified). Stand-ins: tools/vendor/build_twin.py.",
    }
    size = g.write(os.path.join(OUT, "balance.glb"), extras)
    return size, stats


# ---------------------------------------------------------------- PerPetro XIAO
PERPETRO_PARTS = [
    # file, role, colour (from the README photo of the printed robot), roughness
    ("BodyTop.stl", "shell-top", (0.93, 0.93, 0.92), 0.55),
    ("BodyLower.stl", "shell-lower", (0.78, 0.07, 0.11), 0.5),
    ("BodyPlate.stl", "plate", (0.93, 0.93, 0.92), 0.55),   # white per report Table II
    ("EarL.stl", "ear", (0.78, 0.07, 0.11), 0.48),
    ("EarR.stl", "ear", (0.78, 0.07, 0.11), 0.48),
]
LIMB_FILE = "Limb x4.stl"
BODY_MID_Y = (-30.769 + 27.831) / 2      # BodyLower mid-plane (mm)
REAR_DX = -45.19                         # rear servo axis relative to the front one (mm), see docs/3D-PIPELINE.md


def build_perpetro():
    g = GLB("perpetro")
    root = g.node("PerPetroXIAO", extras={"frame": "x forward, y up, z right (m)"})
    stats = {"cad_triangles": 0}
    for fname, role, rgb, rough in PERPETRO_PARTS:
        v, t = read_stl(os.path.join(SRC, "perpetro", fname))
        (pos, nrm, idx), ntri = prep(v, t)
        stats["cad_triangles"] += ntri
        mat = g.material(role, rgb, rough)
        mesh = g.mesh(fname[:-4], pos, nrm, idx, mat)
        g.node(fname[:-4], mesh=mesh, parent=root, extras={"source": "cad", "role": role, "file": fname, "triangles": ntri})
    v, t = read_stl(os.path.join(SRC, "perpetro", LIMB_FILE))
    (pos, nrm, idx), ntri = prep(v, t)
    stats["cad_triangles"] += ntri
    stats["limb_instances"] = 4
    mat = g.material("limb", (0.93, 0.93, 0.92), 0.55)
    limb_mesh = g.mesh("Limb", pos, nrm, idx, mat)
    # instance placement: (name, dx along robot x, mirror across the body mid-plane)
    for name, dx, mirror in (("Limb-FL", 0.0, False), ("Limb-RL", REAR_DX, False),
                             ("Limb-FR", 0.0, True), ("Limb-RR", REAR_DX, True)):
        if mirror:
            # mirror y about BODY_MID_Y: y' = 2*mid - y  ->  gltf z' = -y' = -2*mid + y = -(2*mid) - z
            translation = (dx * MM, 0.0, -2 * BODY_MID_Y * MM)
            scale = (1.0, 1.0, -1.0)
        else:
            translation = (dx * MM, 0.0, 0.0)
            scale = None
        g.node(name, mesh=limb_mesh, parent=root, translation=translation, scale=scale,
               extras={"source": "cad", "role": "limb", "file": LIMB_FILE,
                       "placement": "original" if name == "Limb-FL" else "derived instance"})
    # servo axes (front-left from the limb pivot; others derived the same way)
    pivot = (39.90, 44.531, 17.56)       # limb pivot hole, concentric with the BodyLower slot arc
    anchors = {}
    for key, dx, mirror in (("servoFL", 0.0, False), ("servoRL", REAR_DX, False),
                            ("servoFR", 0.0, True), ("servoRR", REAR_DX, True)):
        y = 2 * BODY_MID_Y - pivot[1] if mirror else pivot[1]
        anchors[key] = to_gltf_space((pivot[0] + dx, y, pivot[2]))
    anchors["earL"] = to_gltf_space((42.8, 30.8, 55.0))
    anchors["earR"] = to_gltf_space((42.8, -34.2, 55.0))
    anchors["top"] = to_gltf_space((17.5, BODY_MID_Y, 51.654))
    anchors["plate"] = to_gltf_space((17.8, BODY_MID_Y, 27.654))
    extras = {"anchors": anchors, "stats": stats,
              "dims_mm": {"body": [93.0, 62.6], "height_with_ears": 63.243 + 19.446, "ground_z": -19.446},
              "source": "models-src/perpetro/*.stl (unmodified)."}
    size = g.write(os.path.join(OUT, "perpetro.glb"), extras)
    return size, stats


def main():
    os.makedirs(OUT, exist_ok=True)
    report = {}
    for name, fn in (("balance", build_balance), ("perpetro", build_perpetro)):
        size, stats = fn()
        report[name] = {"raw_glb_bytes": size, **stats}
        print(f"{name}.glb: {size} bytes, {stats}")
    with open(os.path.join(OUT, "report.json"), "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2)


if __name__ == "__main__":
    main()
