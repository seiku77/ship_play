"""缶室（第1缶室）と機関室。寸法と配置は推定（docs/SOURCES.md）。座標は他と同じ。"""
import math

import bridge
import hull
from kit import box, ladder, lathe, pipe, railing, slab, torus, tube

BF = -2.0  # 缶室の床
EF = -2.2  # 機関室の床
CEIL = 2.45
L = bridge.LAYOUT


def _rect(x0, x1, z0, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


def _shell(z, x, z0, z1, y0):
    """床・天井・4 面の壁。面はすべて部屋の内側を向く"""
    slab(z, "steel_deck", "gray", _rect(-x, x, z0, z1), y0 - 0.06, y0)
    slab(z, "int_paint", "int_paint", _rect(-x, x, z0, z1), CEIL, CEIL + 0.05)
    h = CEIL - y0
    for s in (-1, 1):
        box(z, "int_paint", (s * (x + 0.04), y0 + h / 2, (z0 + z1) / 2), (0.08, h, z1 - z0))
        # 肋骨
        q = z0 + 0.6
        while q < z1 - 0.3:
            box(z, "int_paint", (s * (x - 0.05), y0 + h / 2, q), (0.1, h, 0.07))
            q += 1.2
        # 電線と細い管
        for k, r in ((0.28, 0.022), (0.38, 0.016), (0.46, 0.016)):
            pipe(z, "gray", [(s * (x - 0.13), CEIL - k, z0 + 0.1), (s * (x - 0.13), CEIL - k, z1 - 0.1)], r, n=5)
    for q in (z0 - 0.04, z1 + 0.04):
        box(z, "int_paint", (0, y0 + h / 2, q), (x * 2, h, 0.08))
    q = z0 + 0.9
    while q < z1 - 0.3:
        box(z, "int_paint", (0, CEIL - 0.08, q), (x * 2, 0.16, 0.08))
        q += 1.2


def _lamp(z, x, y, q):
    lathe(z, "brass", (x, y, q), [(0.0, 0.05), (0.09, 0.05), (0.095, 0.0)], n=14)
    lathe(z, "lamp", (x, y - 0.09, q), [(0.0, 0.0), (0.05, 0.015), (0.07, 0.055), (0.072, 0.095)], n=14)
    for i in range(4):
        a = math.pi / 2 * i + 0.4
        tube(z, "black_paint", (x + math.cos(a) * 0.09, y, q + math.sin(a) * 0.09), (x, y - 0.14, q), 0.005, n=4)
    L["lamps"].append([x, y - 0.06, q])


def _dial(z, kind, x, y, q, size):
    bridge.instrument(z, kind, (x, y, q), size, depth=0.08)


def _room_ladder(z, ext, thin, x, zp, floor_y, bottom, top, name):
    deck = hull.main_y(zp)
    ladder(z, "gray", x, zp, floor_y, CEIL, w=0.5, normal=(0, 1))
    # 昇降口。甲板側は縁材と開いた蓋
    box(z, "black", (x, CEIL - 0.004, zp + 0.35), (0.8, 0.005, 0.8))
    for c, s in (((x - 0.42, deck + 0.12, zp + 0.1), (0.05, 0.26, 0.9)), ((x + 0.42, deck + 0.12, zp + 0.1), (0.05, 0.26, 0.9)),
                 ((x, deck + 0.12, zp - 0.37), (0.89, 0.26, 0.05)), ((x, deck + 0.12, zp + 0.57), (0.89, 0.26, 0.05))):
        box(ext, "gray", c, s)
    box(ext, "black", (x, deck + 0.012, zp + 0.1), (0.8, 0.01, 0.9))
    box(ext, "gray", (x, deck + 0.68, zp - 0.45), (0.89, 0.9, 0.06))
    for s in (-1, 1):
        pipe(thin, "gray", [(x + s * 0.25, deck, zp + 0.1), (x + s * 0.25, deck + 0.95, zp + 0.1), (x + s * 0.25, deck + 0.95, zp - 0.3)], 0.022, n=6)
    L["ladders"].append({
        "x": x, "z": zp, "y0": floor_y, "y1": round(deck + 0.95, 3), "w": 0.5,
        "bottom": bottom, "top": [top[0], round(hull.main_y(top[1]), 3), top[1]], "up": "上甲板へ上がる", "down": f"{name}へ下りる",
    })


def boiler_room(z, ext, thin):
    f, x, z0, z1 = BF, 3.8, -12.0, -3.2
    _shell(z, x, z0, z1, f)
    front = -8.6
    # 缶の本体。前面の板の奥に火炉、上に汽水ドラム
    box(z, "gray_door", (0, f + 1.3, front - 1.2), (4.6, 2.6, 2.4))
    tube(z, "canvas", (-2.3, f + 3.25, front - 0.9), (2.3, f + 3.25, front - 0.9), 0.72, n=28)
    for s in (-1, 1):
        tube(z, "canvas", (s * 1.9, f + 0.45, front - 2.1), (s * 1.9, f + 0.45, front - 0.3), 0.45, n=18)
        for y in (0.3, 2.5):
            box(z, "black_paint", (s * 2.3, f + y, front - 0.02), (0.1, 0.5, 0.1))
    box(z, "black_paint", (0, f + 2.62, front - 0.02), (4.7, 0.08, 0.1))
    box(z, "black_paint", (0, f + 0.08, front + 0.05), (4.7, 0.16, 0.12))
    for k in range(24):
        for y in (0.3, 2.48):
            tube(z, "brass", (-2.16 + k * 0.188, f + y, front), (-2.16 + k * 0.188, f + y, front + 0.02), 0.014, n=6)
    # 重油噴燃器 8 本（2 段 4 列）。コックと覗き窓の火は実行時に描く
    L["parts"]["burners"] = []
    for row, y in enumerate((1.45, 0.85)):
        for i in range(4):
            bx = -1.05 + i * 0.7
            tube(z, "black_paint", (bx, f + y, front - 0.01), (bx, f + y, front + 0.05), 0.2, n=24)
            torus(z, "brass", (bx, f + y, front + 0.055), (0, 0, 1), 0.17, 0.014, n=28, k=6)
            tube(z, "gray", (bx + 0.19, f + y - 0.22, front + 0.07), (bx + 0.05, f + y - 0.05, front + 0.07), 0.025, n=8)
            L["parts"]["burners"].append([round(bx, 3), round(f + y, 3), front + 0.06])
    # 給油の管
    for y in (0.55, 1.15):
        pipe(z, "brass", [(-1.6, f + y, front + 0.07), (1.6, f + y, front + 0.07)], 0.028, n=10)
    pipe(z, "brass", [(-1.6, f, front + 0.07), (-1.6, f + 1.15, front + 0.07)], 0.028, n=10)
    # 計器
    box(z, "black_paint", (0, f + 2.15, front + 0.01), (2.1, 0.62, 0.03))
    _dial(z, "steam", 0, f + 2.15, front + 0.14, 0.46)
    _dial(z, "fan", 0.66, f + 2.15, front + 0.14, 0.34)
    _dial(z, "oil", -0.66, f + 2.15, front + 0.14, 0.34)
    # 水面計
    for s in (-1, 1):
        cx = -1.95 + s * 0.11
        tube(z, "glass_dark", (cx, f + 1.55, front + 0.08), (cx, f + 2.3, front + 0.08), 0.022, n=10)
        tube(z, "white", (cx, f + 1.55, front + 0.1), (cx, f + 1.95, front + 0.1), 0.012, n=8)
        for y in (1.53, 2.32):
            tube(z, "brass", (cx, f + y, front), (cx, f + y, front + 0.11), 0.035, n=10)
    # 送風機の調整ハンドルの台
    box(z, "gray", (1.85, f + 0.55, front + 0.12), (0.34, 1.1, 0.2))
    tube(z, "brass", (1.85, f + 1.1, front + 0.2), (1.85, f + 1.1, front + 0.3), 0.04, n=12)
    L["parts"]["fan"] = {"pos": [1.85, round(f + 1.1, 3), front + 0.34], "r": 0.24}
    # 送風機と風路
    for s in (-1, 1):
        lathe(z, "gray", (s * 2.9, f + 3.3, -6.6), [(0, -0.05), (0.55, 0.0), (0.55, 0.45), (0.3, 0.6), (0.3, 1.15)], n=22)
        tube(z, "gray", (s * 2.9, f + 3.45, -6.6), (s * 2.9, f + 3.45, front - 0.2), 0.3, n=16)
    # 蒸気管（保温材巻き）と給水ポンプ
    pipe(z, "canvas", [(1.4, f + 3.9, front - 0.6), (1.4, f + 4.15, -7.6), (2.6, f + 4.15, -6.0), (2.6, f + 4.15, z1)], 0.17, n=14)
    pipe(z, "canvas", [(-1.4, f + 3.9, front - 0.6), (-1.4, f + 3.95, -8.0), (-3.3, f + 3.95, -8.0), (-3.3, f + 0.9, -8.0)], 0.12, n=12)
    for q in (-6.9, -5.8):
        box(z, "gray", (-3.3, f + 0.3, q), (0.6, 0.6, 0.8))
        tube(z, "gray", (-3.3, f + 0.6, q), (-3.3, f + 1.5, q), 0.2, n=16)
        tube(z, "brass", (-3.3, f + 1.5, q), (-3.3, f + 1.62, q), 0.14, n=16)
        pipe(z, "brass", [(-3.3, f + 1.35, q), (-3.66, f + 1.35, q), (-3.66, f + 2.6, q)], 0.04, n=8)
    # 床の格子と手すり
    for k in range(18):
        box(z, "black_paint", (0, f + 0.004, -8.3 + k * 0.11), (3.6, 0.008, 0.02))
    _lamp(z, -1.3, CEIL - 0.22, -6.6)
    _lamp(z, 1.7, CEIL - 0.22, -6.2)
    _room_ladder(z, ext, thin, 3.2, -4.2, f, [2.6, f, -4.6], (4.4, -4.2), "缶室")
    L["stations"]["boiler"] = {"pos": [0.35, f, -7.75], "yaw": 0}
    L["floors"].append({"name": "缶室", "y": f, "poly": _rect(-3.5, 3.5, front + 0.45, z1 - 0.25), "holes": [
        _rect(1.6, 2.1, front, front + 0.75), _rect(-3.8, -2.85, -7.45, -5.25),
    ]})


def engine_room(z, ext, thin):
    f, x, z0, z1 = EF, 3.8, 13.0, 25.6
    _shell(z, x, z0, z1, f)
    for s in (-1, 1):
        cx = s * 1.75
        # 低圧・高圧・中圧タービンと減速装置
        tube(z, "canvas", (cx, f + 1.25, 15.0), (cx, f + 1.25, 17.3), 0.92, n=28)
        for q in (15.0, 15.75, 16.5, 17.3):
            tube(z, "gray", (cx, f + 1.25, q - 0.05), (cx, f + 1.25, q + 0.05), 0.99, n=28)
        tube(z, "gray", (cx + s * 0.55, f + 2.55, 14.2), (cx + s * 0.55, f + 2.55, 16.4), 0.38, n=20)
        tube(z, "gray", (cx - s * 0.55, f + 2.45, 14.4), (cx - s * 0.55, f + 2.45, 16.0), 0.32, n=20)
        box(z, "gray", (cx, f + 0.3, 16.1), (1.5, 0.6, 2.6))
        tube(z, "gray", (cx, f + 1.1, 13.4), (cx, f + 1.1, 15.0), 1.12, n=32)
        for k in range(16):
            a = k * math.pi / 8
            tube(z, "black_paint", (cx + math.cos(a) * 1.0, f + 1.1 + math.sin(a) * 1.0, 13.4), (cx + math.cos(a) * 1.0, f + 1.1 + math.sin(a) * 1.0, 13.34), 0.03, n=6)
        # 主蒸気管
        pipe(z, "canvas", [(s * 0.5, f + 3.9, z0), (s * 0.5, f + 3.9, 14.6), (cx - s * 0.55, f + 3.4, 15.0), (cx - s * 0.55, f + 2.7, 15.2)], 0.17, n=14)
        pipe(z, "canvas", [(cx + s * 0.55, f + 2.85, 16.0), (cx + s * 0.55, f + 3.3, 17.4), (s * 3.45, f + 3.3, 17.6), (s * 3.45, f + 0.2, 17.6)], 0.13, n=12)
        # 推進軸。後ろの隔壁へ抜ける
        tube(z, "gray", (cx, f + 0.45, 21.2), (cx, f + 0.45, z1), 0.21, n=20)
        for q in (21.6, 23.2, 25.0):
            box(z, "black_paint", (cx, f + 0.22, q), (0.62, 0.44, 0.3))
        # 復水器
        tube(z, "gray", (s * 3.3, f + 0.55, 18.4), (s * 3.3, f + 0.55, 22.4), 0.42, n=20)
        for q in (18.4, 22.4):
            tube(z, "brass", (s * 3.3, f + 0.55, q - 0.03), (s * 3.3, f + 0.55, q + 0.03), 0.45, n=20)
    # 操縦台。弁のハンドルと応答器の把手は実行時に描く
    q = 19.2
    box(z, "gray", (0, f + 1.0, q), (2.9, 2.0, 0.28))
    box(z, "black_paint", (0, f + 1.8, q + 0.15), (2.8, 0.55, 0.02))
    box(z, "black_paint", (0, f + 0.06, q + 0.1), (3.0, 0.12, 0.5))
    front = q + 0.14
    L["parts"]["valves"] = []
    for s, side in ((-1, "port"), (1, "stbd")):
        for bx, r, kind, y in ((0.42, 0.26, "ahead", 1.05), (1.12, 0.17, "astern", 1.0)):
            tube(z, "brass", (s * bx, f + y, front), (s * bx, f + y, front + 0.14), 0.035, n=12)
            L["parts"]["valves"].append({"pos": [s * bx, round(f + y, 3), round(front + 0.17, 3)], "r": r, "id": f"{side}_{kind}"})
        _dial(z, f"rpm_{side}", s * 0.36, f + 1.8, front + 0.1, 0.36)
    L["parts"]["responders"] = []
    for s, side in ((-1, "port"), (1, "stbd")):
        p = (s * 1.04, f + 1.8, front + 0.06)
        lathe(z, "brass", p, [(0, -0.08), (0.2, -0.07), (0.235, -0.02), (0.24, 0.006), (0.226, 0.008), (0.226, 0.0)], n=36, axis="z")
        bridge.dial(f"order_{side}", (p[0], p[1], p[2] + 0.004), 0.45)
        L["parts"]["responders"].append({"pos": [round(p[0], 3), round(p[1], 3), round(p[2] + 0.012, 3)], "pitch": 0})
    _dial(z, "steam", 0, f + 2.25, front + 0.08, 0.3)
    _dial(z, "clock", -0.62, f + 2.25, front + 0.08, 0.2)
    _dial(z, "clino", 0.62, f + 2.25, front + 0.08, 0.2)
    # 伝声管
    pipe(z, "brass", [(1.55, f, q + 0.1), (1.55, f + 1.45, q + 0.1)], 0.028, n=10)
    lathe(z, "brass", (1.55, f + 1.45, q + 0.1), [(0.028, 0), (0.045, 0.06), (0.072, 0.1), (0.045, 0.09), (0, 0.06)], n=16)
    # タービンを囲う手すり
    for s in (-1, 1):
        railing(z, "brass", [(s * 0.62, f, 17.65), (s * 2.95, f, 17.65)], h=1.0, step=0.8, rails=2, r=0.02)
        railing(z, "brass", [(s * 0.62, f, 13.3), (s * 0.62, f, 17.65)], h=1.0, step=1.1, rails=2, r=0.02)
    # 後ろの隔壁の配電盤
    box(z, "gray", (0, f + 1.25, z1 - 0.18), (2.0, 2.1, 0.3))
    for i in range(3):
        for j in range(2):
            cx = -0.62 + i * 0.62
            box(z, "black_paint", (cx, f + 0.75 + j * 0.85, z1 - 0.34), (0.5, 0.65, 0.02))
            tube(z, "brass", (cx - 0.1, f + 0.65 + j * 0.85, z1 - 0.34), (cx - 0.1, f + 0.65 + j * 0.85, z1 - 0.42), 0.035, n=10)
            box(z, "brass", (cx + 0.1, f + 0.8 + j * 0.85, z1 - 0.37), (0.05, 0.2, 0.05))
    # 給水・潤滑油のポンプ
    for pz in (22.9, 24.2):
        box(z, "gray", (-3.3, f + 0.25, pz), (0.7, 0.5, 0.9))
        tube(z, "gray", (-3.3, f + 0.5, pz), (-3.3, f + 1.35, pz), 0.24, n=18)
        tube(z, "brass", (-3.3, f + 1.35, pz), (-3.3, f + 1.48, pz), 0.17, n=18)
        torus(z, "black_paint", (-2.98, f + 1.0, pz), (1, 0, 0), 0.13, 0.016, n=20, k=6)
        pipe(z, "brass", [(-3.3, f + 1.2, pz), (-3.66, f + 1.2, pz), (-3.66, f + 2.8, pz)], 0.045, n=8)
    _lamp(z, 0, CEIL - 0.22, 20.0)
    _lamp(z, 0, CEIL - 0.22, 15.5)
    _room_ladder(z, ext, thin, 3.0, 24.4, f, [2.4, f, 23.9], (4.2, 24.4), "機関室")
    L["stations"]["engine"] = {"pos": [0, f, 20.2], "yaw": 0}
    L["floors"].append({"name": "機関室", "y": f, "poly": _rect(-3.55, 3.55, 13.3, z1 - 0.55), "holes": [
        _rect(-2.95, -0.62, 13.0, 17.65), _rect(0.62, 2.95, 13.0, 17.65),  # タービン
        _rect(-1.55, 1.55, 18.95, q + 0.45),  # 操縦台
        _rect(-3.8, -2.8, 18.1, 22.7), _rect(2.8, 3.8, 18.1, 22.7),  # 復水器
        _rect(-2.05, -1.45, 21.1, z1), _rect(1.45, 2.05, 21.1, z1),  # 推進軸
        _rect(-3.8, -2.85, 22.35, 24.75),  # ポンプ
        _rect(3.2, 3.8, 17.4, 17.85), _rect(-3.8, -3.2, 17.4, 17.85),
    ]})


def build(boiler, engine, ext, thin):
    L.setdefault("lamps", [])
    boiler_room(boiler, ext, thin)
    engine_room(engine, ext, thin)
