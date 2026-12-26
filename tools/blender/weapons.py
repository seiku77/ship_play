"""主砲と魚雷発射管の可動部品、1番砲塔の内部、魚雷の発射指揮台。寸法は推定。"""
import math

import bridge
import hull
from kit import R, T, box, lathe, pipe, slab, torus, tube
from mathutils import Vector

L = bridge.LAYOUT
TRUNNION = (0.0, 1.42, -1.6)  # 砲身の俯仰軸（砲塔の原点から）


def _prism(n):
    f = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]
    return [q[::-1] for q in f]


def turret_house(z):
    """12.7cm 連装砲 C 型の砲室。原点は旋回軸の甲板上、正面は -z"""
    lathe(z, "gray", (0, -0.6, 0), [(1.75, 0), (1.75, 0.75)], n=28)
    w, h = 1.95, 2.35
    prof = [(-2.0, 0.12), (-2.15, 0.95), (-1.05, h), (1.9, h), (2.35, 1.9), (2.35, 0.12)]
    v = [(s * (w if p[1] < 1.6 else w - 0.18), p[1], p[0]) for s in (-1, 1) for p in prof]
    z.add(v, _prism(len(prof)), "gray")
    for s in (-1, 1):
        box(z, "gray", (s * 1.25, h + 0.08, 0.3), (0.5, 0.2, 0.7))
        box(z, "gray", (s * 1.98, 1.25, 0.9), (0.06, 1.4, 0.75))  # 扉
        for k in range(6):
            tube(z, "gray", (s * 2.03, 0.35 + k * 0.32, 1.75), (s * 2.03, 0.35 + k * 0.32, 2.1), 0.013, n=4)


def turret_barrels(z):
    """砲身 2 本。原点は俯仰軸"""
    for s in (-1, 1):
        x = s * 0.62
        lathe(z, "canvas", (0, 0, 0), [(0.36, 0), (0.33, 0.3), (0.2, 0.62)], n=12, m=T(x, 0, -0.02) @ R("X", 180) @ R("X", 5), axis="z")
        a, d = Vector((x, 0, 0)), Vector((0, 0, -1))
        tube(z, "gray", a, a + d * 2.6, 0.17, 0.135, n=14)
        tube(z, "gray", a + d * 2.6, a + d * 5.7, 0.135, 0.1, n=14)
        tube(z, "black", a + d * 5.69, a + d * 5.705, 0.064, n=12)


def tube_mount(z):
    """九二式 61cm 4 連装発射管。原点は旋回軸の台上、射出方向は -z"""
    lathe(z, "gray", (0, 0, 0), [(1.7, 0), (1.7, 0.35), (1.3, 0.42)], n=28)
    for i in range(4):
        cx = (i - 1.5) * 0.76
        tube(z, "gray", (cx, 0.85, -4.6), (cx, 0.85, 4.0), 0.345, n=16)
        tube(z, "black", (cx, 0.85, -4.62), (cx, 0.85, -4.6), 0.31, n=16)
        for k in (-3.6, -2.2, 2.6, 3.6):
            tube(z, "gray", (cx, 0.85, k), (cx, 0.85, k + 0.1), 0.38, n=16)
    prof = [(-1.7, 0.45), (-1.7, 1.7), (-1.0, 2.35), (1.5, 2.35), (1.9, 1.9), (1.9, 0.45)]
    v = [(s * 1.68, p[1], p[0]) for s in (-1, 1) for p in prof]
    z.add(v, _prism(len(prof)), "gray")


def placements():
    """砲塔と発射管の据付位置と、止めているときの向き"""
    md, fc = hull.main_y, hull.fc_y
    r = lambda v: round(v, 3)
    L["parts"]["turrets"] = [
        {"pos": [0, r(fc(-38.5) + 0.1), -38.5], "yaw": 0},
        {"pos": [0, r(md(33) + 2.45), 34.2], "yaw": round(math.pi, 4)},
        {"pos": [0, r(md(43.8) + 0.1), 43.8], "yaw": round(math.pi, 4)},
    ]
    L["parts"]["mounts"] = [
        {"pos": [0, r(md(-8) + 0.85), -1.9], "yaw": 0},
        {"pos": [0, r(md(19) + 0.3), 19.2], "yaw": round(math.pi, 4)},
    ]


def turret_room(z):
    """1番砲塔の内部。据付位置にそのまま置く（砲塔が回っても内部は動かさない）"""
    base = L["parts"]["turrets"][0]["pos"]
    f, cz = base[1] + 0.1, base[2]
    top = f + 2.2
    x, z0, z1 = 1.95, cz - 2.1, cz + 2.3
    rect = [(-x, z0), (x, z0), (x, z1), (-x, z1)]
    slab(z, "steel_deck", "gray", rect, f - 0.06, f)
    slab(z, "int_paint", "int_paint", rect, top, top + 0.05)
    for s in (-1, 1):
        box(z, "int_paint", (s * (x + 0.04), f + 1.1, (z0 + z1) / 2), (0.08, 2.2, z1 - z0))
        for q in (z0 + 0.8, cz - 0.2, cz + 1.3):
            box(z, "int_paint", (s * (x - 0.04), f + 1.1, q), (0.08, 2.2, 0.06))
        pipe(z, "gray", [(s * (x - 0.1), top - 0.12, z0 + 0.1), (s * (x - 0.1), top - 0.12, z1 - 0.1)], 0.025, n=6)
    for q in (z0 - 0.04, z1 + 0.04):
        box(z, "int_paint", (0, f + 1.1, q), (x * 2, 2.2, 0.08))
    for q in (z0 + 0.9, cz, cz + 1.4):
        box(z, "int_paint", (0, top - 0.05, q), (x * 2, 0.1, 0.08))
    # 右舷側の扉
    box(z, "gray_door", (x - 0.02, f + 0.95, cz + 1.0), (0.05, 1.7, 0.8))
    tube(z, "black_paint", (x - 0.08, f + 0.9, cz + 0.7), (x - 0.08, f + 1.1, cz + 0.7), 0.02, n=8)
    # 砲架。尾栓と装填台は動くので実行時に描く
    for s in (-1, 1):
        gx = s * 0.55
        for q in (-0.19, 0.19):
            box(z, "gray", (gx + q, f + 0.72, z0 + 0.55), (0.07, 0.95, 1.0))
        box(z, "gray", (gx, f + 0.2, z0 + 0.6), (0.5, 0.4, 1.1))
        tube(z, "gray", (gx, f + 1.3, z0), (gx, f + 1.3, z0 + 0.85), 0.2, 0.17, n=20)
        tube(z, "black_paint", (gx - 0.24, f + 1.3, z0 + 0.55), (gx + 0.24, f + 1.3, z0 + 0.55), 0.07, n=12)
    # 照準手の計器板
    box(z, "black_paint", (-1.38, f + 1.4, z0 + 0.05), (0.98, 0.42, 0.04))
    for kind, dx in (("train", -0.24), ("elev", 0.24)):
        bridge.instrument(z, kind, (-1.38 + dx, f + 1.4, z0 + 0.2), 0.34, depth=0.12)
    for dx in (-0.27, 0.27):
        tube(z, "brass", (-1.38 + dx, f + 0.95, z0), (-1.38 + dx, f + 0.95, z0 + 0.28), 0.03, n=10)
    box(z, "gray", (-1.38, f + 1.75, z0 + 0.12), (0.22, 0.12, 0.24))
    # 揚弾筒と装薬の格納箱
    zz = cz + 1.75
    tube(z, "gray", (0, f, zz + 0.25), (0, top, zz + 0.25), 0.22, n=18)
    box(z, "gray", (0, f + 0.78, zz), (0.42, 0.08, 0.34))
    box(z, "black_paint", (0, f + 1.05, zz + 0.04), (0.24, 0.44, 0.03))
    # 砲の後ろの受け台。右に弾丸、左に装薬
    for s in (-1, 1):
        box(z, "gray", (s * 0.62, f + 0.42, z0 + 1.5), (0.3, 0.84, 0.24))
        box(z, "black_paint", (s * 0.62, f + 0.85, z0 + 1.5), (0.34, 0.03, 0.28))
    # 灯り
    lathe(z, "brass", (0, top - 0.1, cz + 0.3), [(0.0, 0.05), (0.08, 0.05), (0.085, 0.0)], n=14)
    lathe(z, "lamp", (0, top - 0.19, cz + 0.3), [(0.0, 0.0), (0.045, 0.012), (0.062, 0.05), (0.064, 0.09)], n=14)
    L["lamps"].append([0, round(top - 0.16, 3), cz + 0.3])

    rr = lambda v: round(v, 3)
    L["parts"]["gunroom"] = {
        "floor": rr(f), "front": rr(z0), "breech": [[-0.55, rr(f + 1.3), rr(z0 + 1.0)], [0.55, rr(f + 1.3), rr(z0 + 1.0)]],
        "train": {"pos": [-1.65, rr(f + 0.95), rr(z0 + 0.32)], "r": 0.17},
        "elev": {"pos": [-1.11, rr(f + 0.95), rr(z0 + 0.32)], "r": 0.17},
        "trigger": [-1.38, rr(f + 1.12), rr(z0 + 0.36)],
        "sight": [-1.38, rr(f + 1.84), rr(z0 + 0.3)],
        "shell": [0.62, rr(f + 0.95), rr(z0 + 1.5)], "charge": [-0.62, rr(f + 0.95), rr(z0 + 1.5)],
    }
    L["stations"]["gunner"] = {"pos": [-1.38, rr(f), rr(z0 + 0.88)], "yaw": 0}
    L["stations"]["loader"] = {"pos": [0, rr(f), rr(z0 + 1.7)], "yaw": 0}
    L["floors"].append({"name": "1番砲塔", "y": rr(f), "room": "turret", "poly": [(-1.7, z0 + 0.6), (1.7, z0 + 0.6), (1.7, z1 - 0.3), (-1.7, z1 - 0.3)], "holes": [
        [(-0.95, z0), (0.95, z0), (0.95, z0 + 1.35), (-0.95, z0 + 1.35)],  # 砲架
        [(-0.3, zz - 0.25), (0.3, zz - 0.25), (0.3, z1), (-0.3, z1)],  # 揚弾筒
        *[[(s * 0.45, z0 + 1.35), (s * 0.82, z0 + 1.35), (s * 0.82, z0 + 1.65), (s * 0.45, z0 + 1.65)] for s in (-1, 1)],
    ]})
    # 甲板との出入り。梯子ではなく扉
    y = hull.fc_y(cz + 1.0)
    L["ladders"].append({
        "x": 2.0, "z": cz + 1.0, "y0": rr(y), "y1": rr(y + 2.0), "w": 0.8, "door": True,
        "bottom": [2.8, rr(hull.fc_y(cz + 1.2)), cz + 1.2], "top": [1.3, rr(f), cz + 1.1], "up": "1番砲塔に入る", "down": "甲板へ出る",
    })


def torpedo_stand(z):
    """1番発射管の後ろに置く発射指揮台。ハンドルと発射梃は実行時に描く"""
    y = hull.main_y(4.4)
    x, q = 2.75, 3.9
    box(z, "gray", (x, y + 0.55, q), (0.55, 1.1, 0.25))
    box(z, "gray", (x, y + 0.04, q), (0.75, 0.08, 0.45))
    box(z, "black_paint", (x, y + 1.3, q), (0.6, 0.42, 0.1))
    bridge.instrument(z, "torpedo", (x, y + 1.3, q + 0.17), 0.36, depth=0.1)
    tube(z, "brass", (x - 0.12, y + 0.85, q + 0.1), (x - 0.12, y + 0.85, q + 0.24), 0.03, n=10)
    rr = lambda v: round(v, 3)
    L["parts"]["torpedo_stand"] = {"wheel": {"pos": [rr(x - 0.12), rr(y + 0.85), rr(q + 0.27)], "r": 0.17}, "lever": [rr(x + 0.22), rr(y + 0.95), rr(q + 0.16)]}
    L["stations"]["torpedo"] = {"pos": [2.7, rr(hull.main_y(4.6)), 4.65], "yaw": 0}
