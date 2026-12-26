"""艦橋より外側の構造物。前後位置は写真などの一般的な配置に基づく推定（docs/SOURCES.md）。"""
import math

import hull
from kit import R, T, box, frustum, ladder, lathe, pipe, railing, slab, torus, tube
from mathutils import Vector


def _prism(n):
    """左右対称の側面形（各 n 点）を結ぶ面"""
    f = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]
    return [q[::-1] for q in f]


def turret(z, thin, x, y, zp, facing):
    """12.7cm 連装砲 C 型。facing=-1 で艦首向き"""
    m = T(x, y, zp) @ (R("Y", 0) if facing < 0 else R("Y", 180))
    lathe(z, "gray", (0, -0.6, 0), [(1.75, 0), (1.75, 0.75)], n=28, m=m)
    # 砲室。前面は寝かせ、後方は角を落とす
    w, h = 1.95, 2.35
    prof = [(-2.0, 0.12), (-2.15, 0.95), (-1.05, h), (1.9, h), (2.35, 1.9), (2.35, 0.12)]
    v = [(s * (w if p[1] < 1.6 else w - 0.18), p[1], p[0]) for s in (-1, 1) for p in prof]
    n = len(prof)
    z.add(v, _prism(n), "gray", m=m)
    for s in (-1, 1):
        # 砲身と防水布
        lathe(z, "canvas", (0, 0, 0), [(0.36, 0), (0.33, 0.3), (0.2, 0.62)], n=12,
              m=m @ T(s * 0.62, 1.42, -1.62) @ R("X", 180) @ R("X", 5) , axis="z")
        a = Vector((s * 0.62, 1.42, -1.6))
        d = Vector((0, 0.03, -1)).normalized()
        tube(z, "gray", a, a + d * 2.6, 0.17, 0.135, n=14, m=m)
        tube(z, "gray", a + d * 2.6, a + d * 5.7, 0.135, 0.1, n=14, m=m)
        tube(z, "black", a + d * 5.69, a + d * 5.705, 0.064, n=12, m=m)
        box(z, "gray", (s * 1.25, h + 0.08, 0.3), (0.5, 0.2, 0.7), m)
        box(z, "gray", (s * 1.98, 1.25, 0.9), (0.06, 1.4, 0.75), m)
        for k in range(6):
            tube(thin, "gray", (s * 1.98 + s * 0.05, 0.35 + k * 0.32, 1.75), (s * 1.98 + s * 0.05, 0.35 + k * 0.32, 2.1), 0.013, n=4, m=m)


def torpedo_tubes(z, x, y, zp, facing):
    """九二式 61cm 4 連装発射管"""
    m = T(x, y, zp) @ (R("Y", 0) if facing < 0 else R("Y", 180))
    lathe(z, "gray", (0, 0, 0), [(1.7, 0), (1.7, 0.35), (1.3, 0.42)], n=28, m=m)
    for i in range(4):
        cx = (i - 1.5) * 0.76
        tube(z, "gray", (cx, 0.85, -4.6), (cx, 0.85, 4.0), 0.345, n=16, m=m)
        tube(z, "black", (cx, 0.85, -4.62), (cx, 0.85, -4.6), 0.31, n=16, m=m)
        for k in (-3.6, -2.2, 2.6, 3.6):
            tube(z, "gray", (cx, 0.85, k), (cx, 0.85, k + 0.1), 0.38, n=16, m=m)
    prof = [(-1.7, 0.45), (-1.7, 1.7), (-1.0, 2.35), (1.5, 2.35), (1.9, 1.9), (1.9, 0.45)]
    n = len(prof)
    v = [(s * 1.68, p[1], p[0]) for s in (-1, 1) for p in prof]
    z.add(v, _prism(n), "gray", m=m)


def funnel(z, thin, zp, y0, y1, rx, rz, rake, n=28):
    d = (y1 - y0) * rake
    prof = [(0, 1.0), (0.93, 1.0), (0.93, 1.05), (0.96, 1.05), (0.96, 1.0), (1.0, 1.0)]
    v = []
    for t, s in prof:
        for i in range(n):
            a = 2 * math.pi * i / n
            v.append((math.cos(a) * rx * s, y0 + (y1 - y0) * t + math.sin(a) * rz * 0.05 * t, zp + d * t + math.sin(a) * rz * s))
    f = [(k * n + i, (k + 1) * n + i, (k + 1) * n + (i + 1) % n, k * n + (i + 1) % n) for k in range(len(prof) - 1) for i in range(n)]
    z.add(v[: 4 * n], [q for q in f if max(q) < 4 * n], "gray", smooth=True)
    z.add(v[3 * n:], [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)] +
          [(n + i, 2 * n + i, 2 * n + (i + 1) % n, n + (i + 1) % n) for i in range(n)], "black", smooth=True)
    # 内側
    inner = [(math.cos(2 * math.pi * i / n) * rx * 0.95, y, zp + d * t + math.sin(2 * math.pi * i / n) * rz * 0.95)
             for t, y in ((1.0, y1), (0.7, y0 + (y1 - y0) * 0.7)) for i in range(n)]
    z.add(inner, [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)] + [tuple(range(n, 2 * n))], "black")
    for i in range(-2, 3):
        tube(thin, "black", (i * rx * 0.38, y1 + 0.02, zp + d - rz * 0.8), (i * rx * 0.38, y1 + 0.02, zp + d + rz * 0.8), 0.03, n=4)
    # 蒸気捨管
    for s in (-1, 1):
        pipe(z, "gray", [(s * rx * 0.55, y0, zp - rz * 0.95), (s * rx * 0.55, y1 + 0.35, zp + d - rz * 0.98)], 0.11, n=8)
        pipe(z, "gray", [(s * rx * 0.3, y0, zp + rz * 1.02), (s * rx * 0.3, y1 - 0.5, zp + d + rz * 1.02)], 0.09, n=8)


def tripod(z, thin, zp, y0, y1, spread, back):
    tube(z, "gray", (0, y0, zp), (0, y1, zp + 0.3), 0.17, 0.1, n=10)
    for s in (-1, 1):
        tube(z, "gray", (s * spread, y0, zp + back), (0, y0 + (y1 - y0) * 0.62, zp + 0.18), 0.13, 0.09, n=8)


def boat(z, x, y, zp, ln, w, mat="gray", canvas=True):
    v, n, k = [], 14, 8
    for i in range(n + 1):
        t = i / n
        b = w / 2 * (1 - abs(2 * t - 1) ** 2.6) ** 0.8 + 0.02
        for j in range(k + 1):
            a = math.pi * j / k
            v.append((x + math.cos(a) * b, y + 0.85 - math.sin(a) ** 0.8 * 0.85, zp + (t - 0.5) * ln))
    f = [(i * (k + 1) + j, i * (k + 1) + j + 1, (i + 1) * (k + 1) + j + 1, (i + 1) * (k + 1) + j) for i in range(n) for j in range(k)]
    z.add(v, f, mat, smooth=True)
    top = []
    for i in range(n + 1):
        t = i / n
        b = w / 2 * (1 - abs(2 * t - 1) ** 2.6) ** 0.8 + 0.03
        top += [(x - b, y + 0.86, zp + (t - 0.5) * ln), (x, y + 1.12, zp + (t - 0.5) * ln), (x + b, y + 0.86, zp + (t - 0.5) * ln)]
    f = [(3 * i + j, 3 * i + 3 + j, 3 * i + 4 + j, 3 * i + 1 + j) for i in range(n) for j in range(2)]
    z.add(top, f, "canvas" if canvas else "wood", smooth=True)


def davit(z, x, y, zp, s):
    pts = [(x - s * 0.5, y, zp), (x - s * 0.5, y + 2.0, zp), (x - s * 0.3, y + 2.6, zp), (x + s * 0.25, y + 2.75, zp)]
    pipe(z, "gray", pts, 0.07, n=8)


def build(z, thin, decals):
    hull.build(z)
    fc, md = hull.fc_y, hull.main_y

    # --- 艦首 ---
    for s in (-1, 1):
        # 波除板
        a, b = (0, -44.6), (s * 3.55, -42.3)
        y = fc(-43.5)
        z.add([(a[0], y, a[1]), (b[0], y - 0.05, b[1]), (b[0], y + 0.75, b[1] - 0.25), (a[0], y + 0.95, a[1] - 0.35)],
              [(0, 1, 2, 3), (3, 2, 1, 0)], "gray")
        # 錨鎖
        for k in range(34):
            zz = -56.0 + k * 0.17
            box(z, "black", (s * (0.55 + 0.004 * k), fc(zz) + 0.05, zz), (0.12, 0.08, 0.13) if k % 2 else (0.05, 0.13, 0.15))
        lathe(z, "gray", (s * 0.7, fc(-50), -50.0), [(0.34, 0), (0.24, 0.12), (0.2, 0.4), (0.33, 0.52), (0.33, 0.62), (0, 0.64)], n=16)
        # 錨
        ez = -53.6
        x = s * (hull.edge(ez, fc) - 0.12)
        box(z, "black", (x, 5.0, ez), (0.16, 1.25, 0.2), R("X", 0))
        box(z, "black", (x, 4.45, ez), (0.24, 0.25, 1.1))
        for bz in (-55.5, -47.5, -33, -18.0):
            for q in (-0.25, 0.25):
                tube(z, "gray", (s * (hull.edge(bz, fc) - 0.45), fc(bz), bz + q), (s * (hull.edge(bz, fc) - 0.45), fc(bz) + 0.4, bz + q), 0.1, n=10)
    tube(z, "gray", (0, fc(-58.4), -58.4), (0, fc(-58.4) + 2.6, -58.5), 0.045, n=6)

    turret(z, thin, 0, fc(-38.5) + 0.1, -38.5, -1)

    # --- 1 番煙突まわり（上甲板の上構） ---
    y = md(-8)
    box(z, "gray", (0, y + 1.0, -9.6), (4.4, 2.0, 8.4))
    funnel(z, thin, -10.6, y + 1.9, 13.6, 1.55, 2.35, 0.13)
    for s in (-1, 1):
        # 次発装填装置の格納箱（1 番煙突の左右）
        box(z, "gray", (s * 3.15, y + 1.05, -9.5), (1.55, 1.5, 9.0))
        lathe(z, "gray", (s * 1.6, y + 2.0, -5.8), [(0.28, 0), (0.28, 0.9), (0.5, 1.15), (0.5, 1.4), (0, 1.5)], n=14)
    slab(z, "steel_deck", "gray", [(-2.4, -5.4), (2.4, -5.4), (2.4, 1.0), (-2.4, 1.0)], y, y + 0.85)
    torpedo_tubes(z, 0, y + 0.85, -1.9, -1)

    # --- 2 番煙突と機銃台 ---
    y = md(5)
    box(z, "gray", (0, y + 1.0, 8.2), (3.6, 2.0, 5.6))
    funnel(z, thin, 8.6, y + 1.9, 12.6, 1.15, 1.7, 0.13)
    slab(z, "steel_deck", "gray", [(-3.4, 3.2), (3.4, 3.2), (3.4, 5.7), (-3.4, 5.7)], y + 2.55, y + 2.65)
    for s in (-1, 1):
        for q in (3.5, 5.4):
            tube(z, "gray", (s * 3.1, y, q), (s * 3.1, y + 2.55, q), 0.07, n=8)
        c = (s * 2.1, y + 2.65, 4.45)
        lathe(z, "gray", c, [(0.42, 0), (0.3, 0.2), (0.24, 0.75), (0, 0.8)], n=14)
        for q in (-0.13, 0.13):
            tube(z, "gray", (c[0] + q, c[1] + 0.95, c[2] + 0.5), (c[0] + q, c[1] + 1.25, c[2] - 1.0), 0.045, 0.028, n=8)
            box(z, "black", (c[0] + q, c[1] + 1.22, c[2] + 0.1), (0.07, 0.3, 0.2))
        railing(thin, "gray", [(s * 1.0, y + 2.65, 3.25), (s * 3.35, y + 2.65, 3.25), (s * 3.35, y + 2.65, 5.65), (s * 1.0, y + 2.65, 5.65)], step=1.2)

    # --- 探照灯台 ---
    y = md(13)
    for s in (-1, 1):
        for q in (12.6, 14.4):
            tube(z, "gray", (s * 1.0, y, q), (s * 0.8, y + 3.6, q), 0.08, n=8)
    slab(z, "steel_deck", "gray", [(-1.35, 12.2), (1.35, 12.2), (1.35, 14.9), (-1.35, 14.9)], y + 3.6, y + 3.7)
    lathe(z, "gray", (0, y + 3.7, 13.5), [(0.35, 0), (0.3, 0.5)], n=14)
    tube(z, "gray", (0, y + 4.75, 13.95), (0, y + 4.75, 13.05), 0.55, 0.6, n=20)
    tube(z, "glass_dark", (0, y + 4.75, 13.05), (0, y + 4.75, 13.03), 0.55, n=20)
    railing(thin, "gray", [(-1.3, y + 3.7, 12.25), (1.3, y + 3.7, 12.25), (1.3, y + 3.7, 14.85), (-1.3, y + 3.7, 14.85), (-1.3, y + 3.7, 12.25)], step=1.2)

    # --- 2 番発射管 ---
    y = md(19)
    slab(z, "steel_deck", "gray", [(-2.0, 17.0), (2.0, 17.0), (2.0, 21.2), (-2.0, 21.2)], y, y + 0.3)
    torpedo_tubes(z, 0, y + 0.3, 19.2, 1)

    # --- 後部上構と 2・3 番砲塔 ---
    y = md(33)
    slab(z, "steel_deck", "gray", [(-1.9, 25.5), (1.9, 25.5), (2.35, 27), (2.35, 36.2), (1.5, 38.6), (-1.5, 38.6), (-2.35, 36.2), (-2.35, 27)], y, y + 2.35)
    turret(z, thin, 0, y + 2.45, 34.2, 1)
    turret(z, thin, 0, md(43.8) + 0.1, 43.8, 1)
    box(z, "gray", (0, y + 3.2, 29.2), (2.6, 1.75, 2.6))
    for s in (-1, 1):
        for q in (27.6, 30, 32.4):
            tube(z, "glass_dark", (s * 2.34, y + 1.55, q), (s * 2.36, y + 1.55, q), 0.16, n=14)
        box(z, "gray_door", (s * 2.36, y + 1.05, 28.8), (0.05, 1.75, 0.75))
        box(z, "gray", (s * 3.9, y + 0.5, 30.0), (0.9, 0.95, 7.5))
    tripod(z, thin, 26.6, y + 2.3, 19.0, 1.1, 1.5)
    tube(z, "gray", (-2.0, 15.6, 26.8), (2.0, 15.6, 26.8), 0.05, n=6)

    # --- 前檣 ---
    yb = 9.8
    tripod(z, thin, -19.6, 5.2, 24.0, 1.7, 2.6)
    tube(z, "gray", (-3.6, 19.4, -19.4), (3.6, 19.4, -19.4), 0.06, n=6)
    tube(z, "gray", (-2.2, 21.8, -19.35), (2.2, 21.8, -19.35), 0.045, n=6)
    slab(z, "steel_deck", "gray", [(-0.8, -20.4), (0.8, -20.4), (0.8, -18.8), (-0.8, -18.8)], 17.0, 17.08)
    railing(thin, "gray", [(-0.75, 17.08, -20.35), (0.75, 17.08, -20.35), (0.75, 17.08, -18.85), (-0.75, 17.08, -18.85), (-0.75, 17.08, -20.35)], h=0.9, step=0.8)
    # 空中線と信号索
    for s in (-1, 1):
        pipe(thin, "black", [(s * 2.1, 21.8, -19.35), (s * 1.9, 15.6, 26.8)], 0.012, n=3)
        for q in (1.4, 2.2, 3.0):
            pipe(thin, "black", [(s * q, 19.4, -19.4), (s * (2.0 + 0.3 * q), yb + 0.5, -20.0)], 0.007, n=3)

    # --- 短艇 ---
    y = md(0)
    for s in (-1, 1):
        ln = 7.5
        boat(z, s * 4.3, y + 1.0, 4.2, ln, 1.9)
        davit(z, s * 4.4, y, 1.7, s)
        davit(z, s * 4.4, y, 6.7, s)
        boat(z, s * 4.2, y + 1.0, 13.4, 7.0, 1.75)
        davit(z, s * 4.3, y, 11.2, s)
        davit(z, s * 4.3, y, 15.6, s)

    # --- 艦尾: 爆雷投射機と投下台 ---
    y = md(50)
    lathe(z, "gray", (0, y, 49.6), [(0.45, 0), (0.3, 0.3), (0.25, 0.7)], n=14)
    for s in (-1, 1):
        tube(z, "gray", (s * 0.15, y + 0.6, 49.6), (s * 0.8, y + 1.25, 49.6), 0.09, n=10)
        tube(z, "black", (s * 0.8, y + 1.4, 49.25), (s * 0.8, y + 1.4, 49.95), 0.22, n=14)
        for k in range(3):
            zz = 52.4 + k * 1.5
            x = s * (hull.edge(zz, md) - 0.6)
            box(z, "gray", (x, md(zz) + 0.2, zz), (0.7, 0.35, 0.85))
            tube(z, "black", (x, md(zz) + 0.58, zz - 0.38), (x, md(zz) + 0.58, zz + 0.38), 0.225, n=14)
    tube(z, "gray", (0, md(58), 58.3), (0, md(58) + 2.8, 58.9), 0.04, n=6)

    # --- 手すり ---
    for s in (-1, 1):
        pts = [(s * p[0], p[1], p[2]) for p in hull.deck_edge_points(-57.5, -14.2, fc, 22)]
        railing(thin, "gray", pts, step=1.6)
        pts = [(s * p[0], p[1], p[2]) for p in hull.deck_edge_points(-13.8, 57.5, md, 36)]
        railing(thin, "gray", pts, step=1.8)
        # 舷窓。船首楼と上甲板下の居住区
        for q in list(range(-50, -14, 3)):
            ycl = (md(q) + fc(q)) / 2 + 0.15
            x = _hull_x(q, ycl)
            tube(z, "glass_dark", (s * (x - 0.02), ycl, q), (s * (x + 0.015), ycl, q), 0.15, n=14)
        for q in list(range(-46, -20, 3)) + list(range(29, 50, 3)):
            x = _hull_x(q, 1.75)
            tube(z, "glass_dark", (s * (x - 0.02), 1.75, q), (s * (x + 0.015), 1.75, q), 0.15, n=14)
    # 上甲板へ降りる梯子
    for s in (-1, 1):
        ladder(thin, "gray", s * 3.6, -13.85, md(-14), fc(-14) + 0.1, normal=(0, 1))
    for s, tag in ((1, "stbd"), (-1, "port")):
        decal(decals, f"decal_name_{tag}", s, -4.2, 4.2, 0.55, 2.15)
        decal(decals, f"decal_num_{tag}", s, -51.6, -49.0, 3.0, 5.0)
    torus(z, "white", (0, y + 1.5, 38.72), (0, 0, 1), 0.3, 0.06, n=24)


def decal(z, mat, s, z0, z1, y0, y1, n=10):
    """外板に沿って貼る文字の下地。文字は実行時に描く"""
    v = []
    for j in range(3):
        y = y0 + (y1 - y0) * j / 2
        for i in range(n + 1):
            q = z0 + (z1 - z0) * i / n
            v.append((s * (_hull_x(q, y) + 0.012), y, q))
    w = n + 1
    f = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(2) for i in range(n)]
    z.add(v, [q[::-1] for q in f] if s > 0 else f, mat, smooth=True)


def _hull_x(zp, y):
    s, e = hull.stem_z(y), hull.stern_z(y)
    return hull.half_breadth(y, (zp - s) / (e - s), hull._top(zp))


__all__ = ["build", "frustum"]
