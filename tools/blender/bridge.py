"""艦橋。3 層構造で、羅針艦橋の下に操舵室がある（資料）。寸法と計器の並びは推定。"""
import math

from kit import R, T, box, ladder, lathe, pipe, railing, slab, torus, tube, wall_run
from mathutils import Vector

BASE = 5.2
FW = 7.5  # 操舵室の床
FB = 9.8  # 羅針艦橋の床
ROOF = 12.1
CEIL_W, CEIL_B = FB - 0.14, ROOF - 0.12

PLAN_B = [(-1.3, -28.6), (1.3, -28.6), (2.35, -27.9), (2.9, -26.6), (2.9, -23.2), (-2.9, -23.2), (-2.9, -26.6), (-2.35, -27.9)]
PLAN_W = [(-1.3, -28.35), (1.3, -28.35), (2.3, -27.75), (2.8, -26.6), (2.8, -23.2), (-2.8, -23.2), (-2.8, -26.6), (-2.3, -27.75)]
SIGNAL = [(-2.9, -23.2), (2.9, -23.2), (3.7, -22.6), (3.7, -20.7), (2.2, -18.9), (-2.2, -18.9), (-3.7, -20.7), (-3.7, -22.6)]
HATCH = [(1.95, -24.15), (2.75, -24.15), (2.75, -23.32), (1.95, -23.32)]

LAYOUT = {"dials": [], "stations": {}, "floors": [], "ladders": [], "rails": [], "obstacles": [], "parts": {}}


def inset(poly, d):
    """凸多角形を d だけ内側へ寄せる"""
    n, lines, out = len(poly), [], []
    cx, cz = sum(p[0] for p in poly) / n, sum(p[1] for p in poly) / n
    for i in range(n):
        (ax, az), (bx, bz) = poly[i], poly[(i + 1) % n]
        ln = math.hypot(bx - ax, bz - az)
        nx, nz = -(bz - az) / ln, (bx - ax) / ln
        if (cx - ax) * nx + (cz - az) * nz < 0:
            nx, nz = -nx, -nz
        lines.append((ax + nx * d, az + nz * d, bx - ax, bz - az))
    for i in range(n):
        ax, az, dx, dz = lines[i - 1]
        bx, bz, ex, ez = lines[i]
        det = dx * ez - dz * ex
        t = ((bx - ax) * ez - (bz - az) * ex) / det
        out.append((ax + dx * t, az + dz * t))
    return out


def walls(ext, inn, plan, y0, y1, ceil, windows, ext_mat="gray"):
    """外皮と内壁を別の面で作る。windows[i] = [(中心の割合, 幅, 下, 上)]（床からの高さ）"""
    pi = inset(plan, 0.07)
    n = len(plan)
    for i in range(n):
        for z, mat, poly, th, top in ((ext, ext_mat, inset(plan, 0.02), 0.04, y1), (inn, "int_paint", pi, 0.05, ceil)):
            a, b = poly[i], poly[(i + 1) % n]
            ln = math.hypot(b[0] - a[0], b[1] - a[1])
            ops = [(c * ln - w / 2, w, y0 + lo, y0 + hi) for c, w, lo, hi in windows.get(i, [])]
            wall_run(z, mat, a, b, y0, top, th, ops)


def dial(kind, pos, size, yaw=0.0, pitch=0.0):
    """計器の文字盤の位置だけ記録し、絵と針は実行時に描く。正面は艦尾向き（+z）、pitch で上向き"""
    LAYOUT["dials"].append({"kind": kind, "pos": [round(p, 4) for p in pos], "size": size, "yaw": yaw, "pitch": pitch})


def instrument(z, kind, pos, size, yaw=0.0, pitch=0.0, depth=0.12):
    m = T(*pos) @ R("Y", yaw) @ R("X", -pitch)
    r = size / 2
    lathe(z, "black_paint", (0, 0, 0), [(0, -depth), (r + 0.015, -depth), (r + 0.025, -0.01), (r + 0.025, 0.012), (r, 0.014), (r, 0.0)], n=28, m=m, axis="z")
    dial(kind, m @ Vector((0, 0, 0.003)), size, yaw, pitch)


def voice_pipe(z, x, zp, y_top, y_from, lean=(0, 0.12)):
    pipe(z, "brass", [(x, y_from, zp), (x, y_top - 0.12, zp)], 0.028, n=10)
    m = T(x, y_top - 0.12, zp) @ R("X", 38 if lean[1] > 0 else -38)
    lathe(z, "brass", (0, 0, 0), [(0.028, 0), (0.03, 0.05), (0.042, 0.1), (0.07, 0.14), (0.072, 0.145), (0.045, 0.11), (0.0, 0.08)], n=16, m=m)


def binocular_post(z, x, zp, y):
    lathe(z, "gray", (x, y, zp), [(0.2, 0), (0.2, 0.03), (0.07, 0.08), (0.055, 1.12), (0.1, 1.16), (0.1, 1.2), (0, 1.2)], n=16)


def binocular_head(z):
    """12cm 双眼望遠鏡の筒。原点は旋回軸、正面は -z"""
    for s in (-1, 1):
        tube(z, "black_paint", (s * 0.095, 0, 0.12), (s * 0.095, 0.02, -0.38), 0.055, 0.082, n=16)
        tube(z, "glass_dark", (s * 0.095, 0.02, -0.38), (s * 0.095, 0.02, -0.383), 0.07, n=16)
        tube(z, "black_paint", (s * 0.045, 0.05, 0.1), (s * 0.04, 0.13, 0.27), 0.026, 0.02, n=10)
        pipe(z, "black_paint", [(s * 0.15, -0.05, 0.0), (s * 0.26, -0.1, 0.18)], 0.014, n=6)
    box(z, "black_paint", (0, -0.03, -0.05), (0.2, 0.12, 0.2))


def telephone(z, x, y, zp, yaw):
    m = T(x, y, zp) @ R("Y", yaw)
    box(z, "gray", (0, 0, 0.05), (0.2, 0.3, 0.1), m)
    pipe(z, "black_paint", [(-0.13, -0.09, 0.09), (-0.13, 0.09, 0.09)], 0.022, n=8, m=m)
    for q in (-0.1, 0.1):
        tube(z, "black_paint", (-0.13, q, 0.07), (-0.13, q, 0.13), 0.035, n=10, m=m)


def cable_runs(z, y, x0, x1, zs, r=0.014):
    for i, q in enumerate(zs):
        pipe(z, "int_paint", [(x0, y - 0.02, q), (x1, y - 0.02, q)], r, n=5)


def compass_bridge(z, ext):
    f = FB
    poly = inset(PLAN_B, 0.045)
    slab(z, "linoleum_int", "int_paint", poly, FB - 0.05, FB, holes=[HATCH], mat_bottom="int_paint")
    slab(z, "int_paint", "int_paint", poly, CEIL_B, CEIL_B + 0.02)
    # 天井の梁
    for q in [-28.0, -27.3, -26.6, -25.9, -25.2, -24.5, -23.8]:
        w = 2.78 if q > -26.7 else 2.78 - (-26.7 - q) * 0.62
        box(z, "int_paint", (0, CEIL_B - 0.05, q), (w * 2, 0.1, 0.03))
        box(z, "int_paint", (0, CEIL_B - 0.1, q), (w * 2, 0.012, 0.08))
    cable_runs(z, CEIL_B - 0.12, -2.7, 2.7, [-24.9, -24.86, -24.82])
    # 窓下の棚
    ip = inset(PLAN_B, 0.1)
    jp = inset(PLAN_B, 0.34)
    for i in (7, 0, 1):
        a, b, c, d = ip[i], ip[(i + 1) % 8], jp[(i + 1) % 8], jp[i]
        slab(z, "wood", "wood", [a, b, c, d], f + 0.97, f + 1.0)
    # 羅針儀（磁気）
    lathe(z, "wood_dark", (0, f, -27.0), [(0.27, 0), (0.27, 0.06), (0.17, 0.12), (0.15, 0.85), (0.2, 0.98), (0.2, 1.02)], n=20)
    lathe(z, "brass", (0, f + 1.02, -27.0), [(0.2, 0), (0.205, 0.05), (0.19, 0.1), (0.165, 0.11), (0.16, 0.085)], n=28)
    for s in (-1, 1):
        lathe(z, "black_paint", (s * 0.3, f + 0.86, -27.0), [(0, -0.09), (0.06, -0.066), (0.09, 0), (0.06, 0.066), (0, 0.09)], n=14)
        box(z, "brass", (s * 0.2, f + 0.86, -27.0), (0.12, 0.03, 0.05))
    dial("compass", (0, f + 1.108, -27.0), 0.32, 0, 90)
    LAYOUT["obstacles"] += [{"y": FB, "x": 0, "z": -27.0, "r": 0.3}]
    # 前面上部の計器列
    y = f + 2.02
    for kind, x, s in (("clock", -1.02, 0.2), ("rpm_port", -0.66, 0.24), ("rudder", -0.27, 0.28), ("gyro", 0.14, 0.32), ("rpm_stbd", 0.55, 0.24), ("log", 0.92, 0.24)):
        instrument(z, kind, (x, y - 0.03, -28.33), s, 0, -22)
    instrument(z, "clino", (0, f + 0.72, -28.42), 0.3, 0, 12, depth=0.05)
    # 伝声管
    for x in (-0.72, -0.54, 0.62):
        voice_pipe(z, x, -28.2, f + 1.2, f)
    LAYOUT["parts"]["voicepipe_bridge"] = [-0.54, f + 1.2, -28.1]
    voice_pipe(z, 2.7, -25.4, f + 1.25, f)
    for s in (-1, 1):
        binocular_post(z, s * 2.12, -26.85, f)
        LAYOUT["parts"].setdefault("binoculars", []).append({"pos": [s * 2.12, round(f + 1.36, 3), -26.85], "yaw": round(math.radians(-s * 28), 4)})
        LAYOUT["obstacles"].append({"y": FB, "x": s * 2.12, "z": -26.85, "r": 0.22})
    telephone(z, -2.78, f + 1.0 - 0.18, -25.5, 90)
    telephone(z, 2.78, f + 1.0 - 0.18, -24.75, -90)
    # 海図台
    box(z, "wood", (-2.12, f + 0.93, -23.85), (1.3, 0.05, 0.95))
    box(z, "wood_dark", (-2.12, f + 0.8, -23.85), (1.22, 0.2, 0.88))
    for x in (-2.68, -1.56):
        for q in (-24.25, -23.45):
            box(z, "wood_dark", (x, f + 0.36, q), (0.06, 0.72, 0.06))
    box(z, "paper", (-2.12, f + 0.958, -23.85), (1.0, 0.004, 0.7))
    box(z, "brass", (-1.95, f + 0.967, -23.95), (0.5, 0.012, 0.035), R("Y", 0))
    pipe(z, "brass", [(-2.7, f + 0.95, -23.4), (-2.7, f + 1.35, -23.4), (-2.45, f + 1.42, -23.6)], 0.012, n=6)
    lathe(z, "black_paint", (-2.42, f + 1.33, -23.62), [(0.07, 0), (0.05, 0.07), (0.015, 0.1)], n=12)
    LAYOUT["obstacles"].append({"y": FB, "x": -2.12, "z": -23.85, "r": 0.75})
    # 昇降口の縁
    x0, x1, z0, z1 = HATCH[0][0], HATCH[1][0], HATCH[0][1], HATCH[2][1]
    for c, s in (((x0 - 0.02, f + 0.04, (z0 + z1) / 2), (0.04, 0.09, z1 - z0 + 0.08)), (((x0 + x1) / 2, f + 0.04, z0 - 0.02), (x1 - x0, 0.09, 0.04))):
        box(z, "brass", c, s)
    pipe(z, "int_paint", [(x0 - 0.04, f, z0 - 0.04), (x0 - 0.04, f + 0.95, z0 - 0.04), (x0 - 0.04, f + 0.95, z1), (x0 - 0.04, f, z1)], 0.02, n=8)
    LAYOUT["rails"].append([[x0 - 0.04, f + 0.95, z0 - 0.04], [x0 - 0.04, f + 0.95, z1]])
    # 床のすのこ
    for k in range(9):
        box(z, "wood", (0, f + 0.022, -26.52 + k * 0.095), (1.5, 0.022, 0.06))
    for x in (-0.65, 0, 0.65):
        box(z, "wood_dark", (x, f + 0.006, -26.14), (0.05, 0.012, 0.86))
    lamp(z, 0, CEIL_B - 0.1, -25.6)
    LAYOUT["stations"]["captain"] = {"pos": [0.42, FB, -26.25], "yaw": 0}
    # 見張員は右舷の望遠鏡の後ろに立つ
    LAYOUT["stations"]["lookout"] = {"pos": [1.9, FB, -26.45], "yaw": round(math.radians(-28), 4)}
    LAYOUT["floors"].append({"name": "羅針艦橋", "y": FB, "poly": inset(PLAN_B, 0.4), "holes": [[(1.75, -24.35), (2.95, -24.35), (2.95, -23.1), (1.75, -23.1)]]})
    LAYOUT["floors"].append({"name": "信号所", "y": FB, "poly": inset(SIGNAL, 0.35), "holes": [], "outdoor": True})
    LAYOUT["floors"].append({"name": "出入口", "y": FB, "poly": [(-1.05, -23.7), (-0.25, -23.7), (-0.25, -22.7), (-1.05, -22.7)], "holes": []})


def lamp(z, x, y, q):
    lathe(z, "brass", (x, y, q), [(0.0, 0.05), (0.07, 0.05), (0.075, 0.0)], n=14)
    lathe(z, "lamp", (x, y - 0.075, q), [(0.0, 0.0), (0.04, 0.012), (0.058, 0.045), (0.06, 0.08)], n=14)
    LAYOUT.setdefault("lamps", []).append([x, y - 0.05, q])


def wheelhouse(z):
    f = FW
    poly = inset(PLAN_W, 0.045)
    slab(z, "linoleum_int", "int_paint", poly, FW - 0.05, FW, mat_bottom="int_paint")
    slab(z, "int_paint", "int_paint", poly, CEIL_W, CEIL_W + 0.02, holes=[HATCH])
    for q in [-27.7, -27.0, -26.3, -25.6, -24.9, -24.3]:
        w = 2.68 if q > -26.7 else 2.62 - (-26.7 - q) * 0.6
        box(z, "int_paint", (0, CEIL_W - 0.05, q), (w * 2, 0.1, 0.03))
        box(z, "int_paint", (0, CEIL_W - 0.1, q), (w * 2, 0.012, 0.08))
    cable_runs(z, CEIL_W - 0.12, -2.6, 1.8, [-25.2, -25.16, -25.12, -25.08])
    # 操舵装置の台。舵輪は別部品
    box(z, "gray", (0, f + 0.52, -27.15), (0.42, 1.04, 0.36))
    box(z, "gray", (0, f + 0.05, -27.15), (0.56, 0.1, 0.5))
    tube(z, "brass", (0, f + 0.98, -26.97), (0, f + 0.98, -26.93), 0.09, n=18)
    box(z, "gray", (0, f + 1.2, -27.24), (0.26, 0.4, 0.2))
    LAYOUT["parts"]["wheel"] = {"pos": [0, f + 0.98, -26.8], "r": 0.36}
    instrument(z, "gyro", (0, f + 1.49, -27.18), 0.3, 0, 24, depth=0.14)
    instrument(z, "rudder", (0, f + 1.94, -28.1), 0.32, 0, -12)
    instrument(z, "clock", (-0.55, f + 1.94, -28.1), 0.2, 0, -12)
    instrument(z, "rpm_port", (0.5, f + 1.94, -28.1), 0.22, 0, -12)
    instrument(z, "rpm_stbd", (0.8, f + 1.94, -28.1), 0.22, 0, -12)
    instrument(z, "clino", (0, f + 0.82, -26.955), 0.2, 0, 0, depth=0.02)
    # 速力通信器。左右 2 つの文字盤。把手は別部品
    tx, tz = 1.3, -27.1
    m = T(tx, f, tz)
    box(z, "gray", (0, 0.42, 0), (0.62, 0.84, 0.3), m)
    box(z, "gray", (0, 0.04, 0), (0.78, 0.08, 0.44), m)
    LAYOUT["parts"]["telegraph"] = []
    for s in (-1, 1):
        p = m @ Vector((s * 0.27, 1.05, 0.05))
        q = T(*p) @ R("X", -32)
        lathe(z, "brass", (0, 0, 0), [(0, -0.14), (0.2, -0.13), (0.245, -0.03), (0.25, 0.006), (0.235, 0.008), (0.235, 0.0)], n=36, m=q, axis="z")
        dial("telegraph_port" if s < 0 else "telegraph_stbd", q @ Vector((0, 0, 0.004)), 0.47, 0, 32)
        LAYOUT["parts"]["telegraph"].append({"pos": [round(k, 4) for k in q @ Vector((0, 0, 0.012))], "pitch": 32})
    voice_pipe(z, -0.5, -27.35, f + 1.42, CEIL_W)
    pipe(z, "brass", [(-0.5, f + 1.3, -27.35), (-0.5, CEIL_W, -27.35)], 0.028, n=10)
    LAYOUT["parts"]["voicepipe_wheelhouse"] = [-0.5, f + 1.45, -27.25]
    voice_pipe(z, 1.95, -27.2, f + 1.3, f)
    telephone(z, -2.7, f + 1.2, -25.9, 90)
    # 記録机と物入れ
    box(z, "wood", (-2.3, f + 0.88, -24.1), (0.8, 0.04, 1.4))
    box(z, "wood_dark", (-2.33, f + 0.43, -24.1), (0.7, 0.86, 1.34))
    box(z, "paper", (-2.25, f + 0.905, -24.2), (0.36, 0.01, 0.5))
    box(z, "gray", (-0.9, f + 0.6, -23.42), (1.0, 1.2, 0.3))
    box(z, "gray_door", (0.55, f + 0.98, -23.29), (0.72, 1.76, 0.05))
    for q in (0.5, 1.5):
        tube(z, "black_paint", (0.25, f + q, -23.33), (0.36, f + q, -23.33), 0.02, n=8)
    ladder(z, "gray", 2.35, -23.42, FW, FB + 0.95, normal=(0, -1))
    LAYOUT["ladders"].append({"x": 2.35, "z": -23.42, "y0": FW, "y1": FB + 0.95, "w": 0.42,
                              "bottom": [2.2, FW, -24.0], "top": [1.55, FB, -24.6],
                              "up": "羅針艦橋へ上がる", "down": "操舵室へ下りる"})
    lamp(z, 0, CEIL_W - 0.1, -25.6)
    LAYOUT["stations"]["helmsman"] = {"pos": [0, FW, -26.22], "yaw": 0}
    LAYOUT["stations"]["telegraph"] = {"pos": [1.3, FW, -26.42], "yaw": 0}
    for x, q, r in ((0, -27.12, 0.32), (tx, tz, 0.42), (-2.33, -24.1, 0.7), (-0.9, -23.42, 0.5)):
        LAYOUT["obstacles"].append({"y": FW, "x": x, "z": q, "r": r})
    LAYOUT["floors"].append({"name": "操舵室", "y": FW, "poly": inset(PLAN_W, 0.4), "holes": []})


def exterior(z, thin):
    slab(z, "gray", "gray", inset(PLAN_W, -0.02)[:4] + [(2.82, -20.2), (-2.82, -20.2)] + inset(PLAN_W, -0.02)[6:], BASE - 0.05, FW - 0.06)
    # 操舵室の後ろの甲板室
    box(z, "gray", (0, (FW + FB) / 2 - 0.05, -21.7), (4.6, FB - FW - 0.02, 2.95))
    # 羅針艦橋の床から外へ張り出す縁
    slab(z, "steel_deck", "gray", SIGNAL, FB - 0.1, FB - 0.02)
    slab(z, "gray", "gray", inset(PLAN_B, -0.06), FB - 0.1, FB - 0.05, holes=[HATCH])
    slab(z, "gray", "gray", inset(PLAN_B, -0.16), ROOF - 0.05, ROOF)
    # 信号所のブルワーク
    for a, b in zip(SIGNAL[1:], SIGNAL[2:] + SIGNAL[:1]):
        if (a, b) == (SIGNAL[0], SIGNAL[1]):
            continue
        wall_run(z, "gray", a, b, FB - 0.1, FB + 1.05, 0.03)
        pipe(z, "gray", [(a[0], FB + 1.06, a[1]), (b[0], FB + 1.06, b[1])], 0.03, n=8)
    for a, b in zip(inset(SIGNAL, 0.02)[1:7], inset(SIGNAL, 0.02)[2:8]):
        LAYOUT["rails"].append([[a[0], FB + 1.06, a[1]], [b[0], FB + 1.06, b[1]]])
    for s in (-1, 1):
        # 信号灯
        lathe(z, "gray", (s * 3.0, FB, -21.6), [(0.16, 0), (0.06, 0.06), (0.05, 1.15)], n=12)
        tube(z, "gray", (s * 2.85, FB + 1.38, -21.6), (s * 3.2, FB + 1.38, -21.6), 0.19, 0.21, n=18)
        tube(z, "glass_dark", (s * 3.2, FB + 1.38, -21.6), (s * 3.205, FB + 1.38, -21.6), 0.19, n=18)
        LAYOUT["obstacles"].append({"y": FB, "x": s * 3.0, "z": -21.6, "r": 0.3})
        box(z, "gray", (s * 1.4, FB + 0.45, -19.35), (1.0, 0.9, 0.4))
        # 操舵室の側面の舷窓
        ladder(thin, "gray", s * 2.95, -20.6, BASE, FB, normal=(s, 0))
    LAYOUT["obstacles"].append({"y": FB, "x": 0, "z": -19.6, "r": 0.4})
    # 艦橋頂部: 方位盤と 3m 測距儀
    lathe(z, "gray", (0, ROOF, -25.6), [(1.35, 0), (1.3, 0.35)], n=24)
    lathe(z, "gray", (0, ROOF + 0.35, -25.6), [(1.15, 0), (1.15, 1.2), (0.95, 1.45), (0, 1.5)], n=24)
    tube(z, "gray", (-1.75, ROOF + 1.05, -25.35), (1.75, ROOF + 1.05, -25.35), 0.17, n=14)
    for s in (-1, 1):
        box(z, "gray", (s * 1.72, ROOF + 1.05, -25.4), (0.3, 0.42, 0.42))
        box(z, "glass_dark", (s * 1.72, ROOF + 1.05, -25.62), (0.16, 0.2, 0.02))
    box(z, "glass_dark", (0, ROOF + 1.0, -26.74), (0.7, 0.25, 0.05))
    railing(thin, "gray", [(p[0], ROOF, p[1]) for p in inset(PLAN_B, 0.05)] + [(-1.25, ROOF, -28.55)], h=0.8, step=1.2, rails=2)


def build(ext, inn, thin):
    W = (1.12, 1.92)
    win_b = {
        0: [(c, 0.78, *W) for c in (0.175, 0.5, 0.825)],
        1: [(0.5, 0.95, *W)], 7: [(0.5, 0.95, *W)],
        2: [(0.5, 1.1, *W)], 6: [(0.5, 1.1, *W)],
        3: [(c, 0.9, *W) for c in (0.18, 0.5, 0.82)], 5: [(c, 0.9, *W) for c in (0.18, 0.5, 0.82)],
        # 後壁。出入口は中央の少し左舷寄り
        4: [((2.9 + 0.65) / 5.8, 0.8, 0.02, 1.9), (0.3, 0.7, *W)],
    }
    walls(ext, inn, PLAN_B, FB - 0.05, ROOF - 0.05, CEIL_B, win_b)
    V = (1.2, 1.72)
    win_w = {
        0: [(c, 0.62, *V) for c in (0.19, 0.5, 0.81)], 1: [(0.5, 0.6, *V)], 7: [(0.5, 0.6, *V)],
        2: [(0.5, 0.6, *V)], 6: [(0.5, 0.6, *V)], 3: [(0.3, 0.45, *V)], 5: [(0.7, 0.45, *V)],
    }
    walls(ext, inn, PLAN_W, FW - 0.05, FB - 0.1, CEIL_W, win_w)
    compass_bridge(inn, ext)
    wheelhouse(inn)
    exterior(ext, thin)


def wheel(z):
    """舵輪。原点は軸、軸は z 向き"""
    r = 0.36
    torus(z, "wood_varnish", (0, 0, 0), (0, 0, 1), r, 0.021, n=48, k=10)
    torus(z, "brass", (0, 0, 0.0), (0, 0, 1), r - 0.026, 0.009, n=48, k=6)
    tube(z, "brass", (0, 0, -0.13), (0, 0, 0.045), 0.055, n=18)
    lathe(z, "brass", (0, 0, 0.045), [(0.055, 0), (0.04, 0.015), (0, 0.02)], n=18, axis="z")
    for i in range(8):
        a = math.pi / 4 * i
        d = Vector((math.sin(a), math.cos(a), 0))
        tube(z, "wood_varnish", d * 0.05, d * (r - 0.02), 0.017, 0.013, n=8)
        tube(z, "wood_varnish", d * (r + 0.02), d * (r + 0.115), 0.013, 0.018, n=8)
    # 舵中央の目印（真鍮の巻き輪）
    tube(z, "brass", Vector((0, r + 0.03, 0)), Vector((0, r + 0.075, 0)), 0.02, n=10)


def lever(z):
    """速力通信器の把手。原点は回転軸、0 度で真上を指す"""
    box(z, "brass", (0, 0.1, 0.012), (0.022, 0.2, 0.01))
    lathe(z, "brass", (0, 0, 0), [(0.03, 0), (0.03, 0.022), (0, 0.026)], n=18, axis="z")
    tube(z, "wood_varnish", (0, 0.185, 0.015), (0, 0.185, 0.105), 0.016, 0.02, n=12)
    z.add([(-0.022, 0.2, 0.012), (0.022, 0.2, 0.012), (0, 0.222, 0.012)], [(0, 1, 2)], "brass")
