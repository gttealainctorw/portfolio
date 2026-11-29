"""Inspect binary/ASCII STL files without third-party dependencies.

Reports triangle count, bounding box, size, signed volume, surface area,
unique vertex count, open edges (watertightness) and the header text.
Usage: python -I tools/inspect_stl.py file1.stl [file2.stl ...] [--json out.json]
"""
import json
import math
import struct
import sys


def read_stl(path):
    with open(path, "rb") as fh:
        data = fh.read()
    header = data[:80]
    if len(data) >= 84:
        count = struct.unpack_from("<I", data, 80)[0]
        if 84 + count * 50 == len(data):
            tris = []
            off = 84
            for _ in range(count):
                vals = struct.unpack_from("<12fH", data, off)
                tris.append((vals[3:6], vals[6:9], vals[9:12]))
                off += 50
            return header.decode("latin-1", "replace").strip("\x00 "), tris
    # ASCII fallback
    text = data.decode("latin-1", "replace")
    verts = []
    for line in text.splitlines():
        parts = line.strip().split()
        if parts[:1] == ["vertex"]:
            verts.append(tuple(float(p) for p in parts[1:4]))
    tris = [tuple(verts[i:i + 3]) for i in range(0, len(verts) - 2, 3)]
    return text.splitlines()[0][:80], tris


def analyse(path):
    header, tris = read_stl(path)
    mn = [math.inf] * 3
    mx = [-math.inf] * 3
    vol = 0.0
    area = 0.0
    key = {}
    edges = {}
    q = 1e-4
    for a, b, c in tris:
        for v in (a, b, c):
            for i in range(3):
                mn[i] = min(mn[i], v[i])
                mx[i] = max(mx[i], v[i])
        vol += (a[0] * (b[1] * c[2] - b[2] * c[1])
                - a[1] * (b[0] * c[2] - b[2] * c[0])
                + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0
        ab = [b[i] - a[i] for i in range(3)]
        ac = [c[i] - a[i] for i in range(3)]
        cr = (ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0])
        area += 0.5 * math.sqrt(sum(x * x for x in cr))
        ids = []
        for v in (a, b, c):
            k = tuple(round(x / q) for x in v)
            ids.append(key.setdefault(k, len(key)))
        for i in range(3):
            e = tuple(sorted((ids[i], ids[(i + 1) % 3])))
            edges[e] = edges.get(e, 0) + 1
    open_edges = sum(1 for n in edges.values() if n == 1)
    nonmanifold = sum(1 for n in edges.values() if n > 2)
    size = [mx[i] - mn[i] for i in range(3)]
    return {
        "file": path.replace("\\", "/").split("/")[-1],
        "header": header,
        "triangles": len(tris),
        "unique_vertices": len(key),
        "bbox_min": [round(x, 3) for x in mn],
        "bbox_max": [round(x, 3) for x in mx],
        "size": [round(x, 3) for x in size],
        "center": [round((mn[i] + mx[i]) / 2, 3) for i in range(3)],
        "volume": round(vol, 2),
        "area": round(area, 2),
        "open_edges": open_edges,
        "nonmanifold_edges": nonmanifold,
    }


def main(argv):
    out = None
    if "--json" in argv:
        i = argv.index("--json")
        out = argv[i + 1]
        argv = argv[:i] + argv[i + 2:]
    results = [analyse(p) for p in argv]
    for r in results:
        print(f"{r['file']}: {r['triangles']} tris, {r['unique_vertices']} verts, size {r['size']}, "
              f"min {r['bbox_min']}, max {r['bbox_max']}, vol {r['volume']}, open {r['open_edges']}, "
              f"nonmanifold {r['nonmanifold_edges']} | {r['header'][:40]!r}")
    if out:
        with open(out, "w", encoding="utf-8") as fh:
            json.dump(results, fh, indent=2)


if __name__ == "__main__":
    main(sys.argv[1:])
