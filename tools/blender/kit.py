"""艦の部品を作るための最小限の道具。座標は Three.js と同じ（x=右舷, y=上, z=艦尾）。"""
import math
from collections import defaultdict

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon


class Zone:
    """同じ AO 画像を共有する部品の集まり。面を溜めて最後に 1 つのメッシュにする"""

    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.mats = []
        self.smooth = []

    def add(self, verts, faces, mat, smooth=False, m=None):
        base = len(self.verts)
        for v in verts:
            v = Vector(v)
            if m is not None:
                v = m @ v
            self.verts.append(v)
        for f in faces:
            self.faces.append(tuple(base + i for i in f))
            self.mats.append(mat)
            self.smooth.append(smooth)

    def build(self, origin=(0, 0, 0)):
        o = Vector(origin)
        me = bpy.data.meshes.new(self.name)
        # Blender は z が上。書き出し時に y が上へ戻る
        me.from_pydata([(v.x - o.x, -(v.z - o.z), v.y - o.y) for v in self.verts], [], self.faces)
        names = sorted(set(self.mats))
        for n in names:
            me.materials.append(bpy.data.materials.get(n) or bpy.data.materials.new(n))
        idx = {n: i for i, n in enumerate(names)}
        me.polygons.foreach_set("material_index", [idx[m] for m in self.mats])
        me.polygons.foreach_set("use_smooth", self.smooth)
        me.validate()
        uv = me.uv_layers.new(name="UVMap")
        # 箱投影。1 = 1m なので模様の大きさが実寸でそろう
        for p in me.polygons:
            n = p.normal
            a = max(range(3), key=lambda i: abs(n[i]))
            for li in p.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co
                w = (c.x + o.x, c.y - o.z, c.z + o.y)
                uv.data[li].uv = (w[1], w[2]) if a == 0 else (w[0], w[2]) if a == 1 else (w[0], w[1])
        ob = bpy.data.objects.new(self.name, me)
        ob.location = (o.x, -o.z, o.y)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def T(x, y, z):
    return Matrix.Translation((x, y, z))


def R(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


BOX_F = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]


def box(z, mat, c, s, m=None):
    """中心 c、寸法 s の箱"""
    x, y, w = c
    a, b, d = (k / 2 for k in s)
    v = [(x - a, y - b, w - d), (x - a, y + b, w - d), (x + a, y + b, w - d), (x + a, y - b, w - d),
         (x - a, y - b, w + d), (x - a, y + b, w + d), (x + a, y + b, w + d), (x + a, y - b, w + d)]
    z.add(v, BOX_F, mat, m=m)


def frustum(z, mat, bottom, top, m=None):
    """下面と上面の (x0,x1,z0,z1,y) を結ぶ四角錐台"""
    def ring(r):
        x0, x1, z0, z1, y = r
        return [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
    v = ring(bottom) + ring(top)
    z.add(v, [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], mat, m=m)


def _basis(a, b):
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    ref = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
    u = d.cross(ref).normalized()
    return a, b, u, d.cross(u).normalized()


def tube(z, mat, a, b, r, r2=None, n=8, caps=True, sx=1.0, sz=1.0, m=None):
    """a から b への円柱・円錐。sx, sz で楕円にできる（鉛直の柱向け）"""
    r2 = r if r2 is None else r2
    a, b, u, w = _basis(a, b)
    v = []
    for p, rad in ((a, r), (b, r2)):
        for i in range(n):
            t = 2 * math.pi * i / n
            q = u * math.cos(t) * rad + w * math.sin(t) * rad
            v.append(p + Vector((q.x * sx, q.y, q.z * sz)))
    f = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    z.add(v, f, mat, smooth=n > 6, m=m)
    if caps:
        z.add(v[:n], [tuple(reversed(range(n)))], mat, m=m)
        z.add(v[n:], [tuple(range(n))], mat, m=m)


def pipe(z, mat, pts, r, n=6, m=None):
    for a, b in zip(pts, pts[1:]):
        tube(z, mat, a, b, r, n=n, caps=False, m=m)


def torus(z, mat, c, normal, rad, r, n=32, k=8, m=None):
    c = Vector(c)
    _, _, u, w = _basis((0, 0, 0), normal)
    d = Vector(normal).normalized()
    v = []
    for i in range(n):
        t = 2 * math.pi * i / n
        o = u * math.cos(t) + w * math.sin(t)
        for j in range(k):
            s = 2 * math.pi * j / k
            v.append(c + o * (rad + r * math.cos(s)) + d * (r * math.sin(s)))
    f = [(i * k + j, ((i + 1) % n) * k + j, ((i + 1) % n) * k + (j + 1) % k, i * k + (j + 1) % k)
         for i in range(n) for j in range(k)]
    z.add(v, f, mat, smooth=True, m=m)


def lathe(z, mat, c, prof, n=16, sx=1.0, sz=1.0, m=None, axis="y"):
    """(半径, 高さ) の輪郭を軸まわりに回した形"""
    v = []
    for r, h in prof:
        for i in range(n):
            t = 2 * math.pi * i / n
            a, b = r * math.cos(t) * sx, r * math.sin(t) * sz
            v.append((c[0] + a, c[1] + h, c[2] + b) if axis == "y" else (c[0] + a, c[1] + b, c[2] + h))
    f = []
    for k in range(len(prof) - 1):
        for i in range(n):
            j = (i + 1) % n
            f.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i)[::(-1 if axis == "y" else 1)])
    z.add(v, f, mat, smooth=True, m=m)


def slab(z, mat_top, mat_side, poly, y0, y1, holes=(), mat_bottom=None):
    """平面図 poly（(x,z) の列）を y0 から y1 へ押し出した板。穴も開けられる"""
    loops = [list(poly)] + [list(h) for h in holes]
    flat = [p for lp in loops for p in lp]
    tris = tessellate_polygon([[Vector((p[0], p[1], 0)) for p in lp] for lp in loops])
    top = []
    for t in tris:
        a, b, c = (flat[i] for i in t)
        ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0
        top.append(tuple(t) if not ccw else (t[0], t[2], t[1]))
    z.add([(p[0], y1, p[1]) for p in flat], top, mat_top)
    z.add([(p[0], y0, p[1]) for p in flat], [f[::-1] for f in top], mat_bottom or mat_side)
    for lp in loops:
        n = len(lp)
        v = [(p[0], y0, p[1]) for p in lp] + [(p[0], y1, p[1]) for p in lp]
        # 外周は外向き、穴は内向きの面にする。点の並びの向きは問わない
        area = sum(lp[i][0] * lp[(i + 1) % n][1] - lp[(i + 1) % n][0] * lp[i][1] for i in range(n))
        flip = (area > 0) == (lp is loops[0])
        q = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        z.add(v, [f[::-1] for f in q] if flip else q, mat_side)


def wall_run(z, mat, a, b, y0, y1, th, openings=()):
    """(x,z) の a から b への壁。openings は (始点からの距離, 幅, 下端, 上端)"""
    ax, az = a
    bx, bz = b
    ln = math.hypot(bx - ax, bz - az)
    ang = math.atan2(-(bz - az), bx - ax)
    m = T(ax, 0, az) @ Matrix.Rotation(ang, 4, "Y")

    def piece(s0, s1, h0, h1):
        if s1 - s0 > 1e-4 and h1 - h0 > 1e-4:
            box(z, mat, ((s0 + s1) / 2, (h0 + h1) / 2, 0), (s1 - s0, h1 - h0, th), m)
    pos = 0
    for s, w, lo, hi in sorted(openings):
        piece(pos, s, y0, y1)
        piece(s, s + w, y0, lo)
        piece(s, s + w, hi, y1)
        pos = s + w
    piece(pos, ln, y0, y1)
    return m, ln


def ladder(z, mat, x, zpos, y0, y1, w=0.42, normal=(0, 1)):
    """normal は梯子の手前（登る人がいる側）の向き"""
    nx, nz = normal
    tx, tz = nz, -nx
    for s in (-1, 1):
        p = (x + tx * s * w / 2, zpos + tz * s * w / 2)
        tube(z, mat, (p[0], y0, p[1]), (p[0], y1, p[1]), 0.022, n=6)
    n = int((y1 - y0) / 0.3)
    for i in range(1, n + 1):
        y = y0 + i * 0.3
        if y < y1 - 0.02:
            tube(z, mat, (x - tx * w / 2, y, zpos - tz * w / 2), (x + tx * w / 2, y, zpos + tz * w / 2), 0.014, n=6)


def railing(z, mat, pts, h=1.0, step=1.5, rails=3, r=0.014):
    for a, b in zip(pts, pts[1:]):
        a, b = Vector(a), Vector(b)
        n = max(1, round((b - a).length / step))
        for i in range(n + 1):
            p = a.lerp(b, i / n)
            tube(z, mat, p, p + Vector((0, h, 0)), r, n=4, caps=False)
        for k in range(1, rails + 1):
            up = Vector((0, h * k / rails, 0))
            tube(z, mat, a + up, b + up, r * 0.6, n=3, caps=False)
