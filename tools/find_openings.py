"""Find openings (holes/slots) through the side walls of a part: triangles whose
normal lies in the x-z plane (|ny| < 0.2) and whose vertices sit in the outer
wall band. Prints clusters of their (x, z) centres. Usage: find_openings.py part.stl"""
import math, struct, sys
data = open(sys.argv[1], 'rb').read()
n = struct.unpack_from('<I', data, 80)[0]
tris = []
for i in range(n):
    f = struct.unpack_from('<12f', data, 84 + 50 * i)
    tris.append((f[3:6], f[6:9], f[9:12]))
ys = [v[1] for t in tris for v in t]
ymin, ymax = min(ys), max(ys)
for side, wall in (('+y', ymax), ('-y', ymin)):
    pts = []
    for a, b, c in tris:
        u = [b[i]-a[i] for i in range(3)]; w = [c[i]-a[i] for i in range(3)]
        nn = [u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]]
        L = math.sqrt(sum(x*x for x in nn)) or 1
        if abs(nn[1]/L) < 0.2 and all(abs(v[1]-wall) < 3.5 for v in (a, b, c)):
            pts.append(((a[0]+b[0]+c[0])/3, (a[2]+b[2]+c[2])/3))
    # greedy clustering 6 mm
    clusters = []
    for p in pts:
        for cl in clusters:
            if abs(cl['x']-p[0]) < 8 and abs(cl['z']-p[1]) < 8:
                cl['pts'].append(p); cl['x'] = sum(q[0] for q in cl['pts'])/len(cl['pts']); cl['z'] = sum(q[1] for q in cl['pts'])/len(cl['pts']); break
        else:
            clusters.append({'x': p[0], 'z': p[1], 'pts': [p]})
    print(side, 'wall y=%.2f' % wall)
    for cl in sorted(clusters, key=lambda c: c['x']):
        xs = [q[0] for q in cl['pts']]; zs = [q[1] for q in cl['pts']]
        print('   n=%3d  x %.1f..%.1f  z %.1f..%.1f  centre (%.1f, %.1f)' % (len(cl['pts']), min(xs), max(xs), min(zs), max(zs), cl['x'], cl['z']))
