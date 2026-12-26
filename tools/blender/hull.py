"""船体の外板と甲板。主要寸法は要目表、断面の形は特型の中央断面図を参考にした推定。"""
import math

DRAFT = 3.755
MAIN_Y = 6.46 - DRAFT  # 上甲板の舷側での高さ（深さ 6.46m から）
BREAK_Z = -14.0  # 船首楼の後端
BOW_Z, STERN_Z = -59.25, 59.25


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def main_y(z):
    """上甲板の舷弧。前後へわずかに上がる"""
    f = max(0, -z / 59.25)
    a = max(0, (z - 25) / 34)
    return MAIN_Y + 1.7 * f ** 2.0 + 0.25 * a * a


def fc_y(z):
    """船首楼甲板の高さ"""
    f = max(0, (-z - 14) / 45.25)
    return 5.1 + 1.95 * f ** 1.8


def stem_z(y):
    """艦首の前縁。水線付近で丸く入り、上へ向かって強く前に張り出す"""
    if y < 0:
        t = -y / DRAFT
        return -57.45 + 0.6 * t + 8.5 * max(0, t - 0.55) ** 2 / 0.2
    t = y / 7.05
    return -57.45 - 1.8 * t ** 1.5


def stern_z(y):
    if y < 0:
        t = -y / DRAFT
        return 58.75 - 3.0 * t - 24 * smooth((t - 0.12) / 0.88)
    return 58.75 + 0.5 * min(1, y / 2.5)


def half_wl(u):
    """水線の半幅（最大 5.4m）。u は前端 0、後端 1"""
    if u < 0.52:
        t = u / 0.52
        return 5.4 * math.sin(math.pi / 2 * t ** 1.05) ** 1.18
    t = (u - 0.52) / 0.48
    body = 1 - 0.5 * t ** 2.3
    return 5.4 * body * math.sqrt(max(0, 1 - max(0, (t - 0.9) / 0.1) ** 2.2))


def half_deck(u):
    if u < 0.52:
        t = u / 0.52
        return 5.4 * (1 - (1 - t) ** 2.05) ** 0.86
    t = (u - 0.52) / 0.48
    body = 1 - 0.42 * t ** 2.4
    return 5.4 * body * math.sqrt(max(0, 1 - max(0, (t - 0.9) / 0.1) ** 2.2))


def half_breadth(y, u, top):
    if y >= 0:
        t = (y / top) ** 1.5 if u < 0.35 else y / top
        return half_wl(u) + (half_deck(u) - half_wl(u)) * t
    h = 1 + y / DRAFT  # 船底 0、水線 1
    mid = math.sin(math.pi * min(1, max(0, u))) ** 0.7
    p = 1.35 + 2.3 * mid
    base = max(0.0, 1 - (1 - h) ** p) ** (1 / (1.3 + 1.1 * mid))
    return half_wl(u) * base


N_U = 88


def stations():
    """前後の端ほど細かい刻み"""
    return [i / N_U - 0.09 * math.sin(2 * math.pi * i / N_U) for i in range(N_U + 1)]


def build(zone):
    us = stations()
    below = [-DRAFT, -3.6, -3.35, -3.0, -2.5, -1.9, -1.2, -0.55, 0.0]
    above = [0, 0.25, 0.5, 0.75, 1.0]
    for side in (1, -1):
        grid = []
        for y in below:
            row = []
            for u in us:
                z = stem_z(y) + (stern_z(y) - stem_z(y)) * u
                row.append((side * half_breadth(y, u, 1), y, z))
            grid.append(row)
        _skin(zone, "hull_red", grid, side)
        grid = []
        for f in above:
            row = []
            for u in us:
                z = -58 + 117 * u
                for _ in range(4):
                    y = main_y(z) * f
                    z = stem_z(y) + (stern_z(y) - stem_z(y)) * u
                y = main_y(z) * f
                row.append((side * half_breadth(y, u, _top(z)), y, z))
            grid.append(row)
        _skin(zone, "hull", grid, side)
        # 船首楼の外板
        grid = []
        ks = [i / 44 for i in range(45)]
        for f in (0, 0.33, 0.66, 1.0):
            row = []
            for k in ks:
                z = BOW_Z + (BREAK_Z - BOW_Z) * k
                for _ in range(3):
                    y = main_y(z) + (fc_y(z) - main_y(z)) * f
                    z = stem_z(y) + (BREAK_Z - stem_z(y)) * k
                u = (z - stem_z(y)) / (stern_z(y) - stem_z(y))
                row.append((side * half_breadth(y, u, _top(z)), y, z))
            grid.append(row)
        _skin(zone, "hull", grid, side)

    # 甲板。舷側線を細かく取り、左右を結ぶ
    _deck(zone, "steel_deck", BOW_Z + 0.05, -46.0, fc_y, 20)
    _deck(zone, "linoleum", -46.0, BREAK_Z, fc_y, 20)
    _deck(zone, "linoleum", BREAK_Z, 47.5, main_y, 40)
    _deck(zone, "steel_deck", 47.5, STERN_Z - 0.02, main_y, 24)
    # 船首楼後端の壁
    e = edge(BREAK_Z, fc_y)
    em = edge(BREAK_Z, main_y)
    zone.add([(-em, main_y(BREAK_Z), BREAK_Z), (em, main_y(BREAK_Z), BREAK_Z), (e, fc_y(BREAK_Z), BREAK_Z), (-e, fc_y(BREAK_Z), BREAK_Z)],
             [(0, 1, 2, 3)], "gray")


def _top(z):
    # 船首楼がある範囲は、船首楼甲板まで連続してフレアが付く
    k = smooth((BREAK_Z + 6 - z) / 12)
    return main_y(z) + (fc_y(z) - main_y(z)) * k


def edge(z, y_fn):
    y = y_fn(z)
    s, e = stem_z(y), stern_z(y)
    u = max(0, min(1, (z - s) / (e - s)))
    return half_breadth(y, u, _top(z))


def _skin(zone, mat, grid, side):
    n = len(grid[0])
    v = [p for row in grid for p in row]
    f = []
    for r in range(len(grid) - 1):
        for i in range(n - 1):
            q = (r * n + i, r * n + i + 1, (r + 1) * n + i + 1, (r + 1) * n + i)
            f.append(q[::-1] if side > 0 else q)
    zone.add(v, f, mat, smooth=True)


def _deck(zone, mat, z0, z1, y_fn, n):
    v = []
    for i in range(n + 1):
        t = i / n
        # 端が丸い艦首・艦尾は端ほど細かく刻む
        if z0 < -58:
            t = t ** 1.8
        if z1 > 58:
            t = 1 - (1 - t) ** 2.2
        z = z0 + (z1 - z0) * t
        w = edge(z, y_fn)
        v += [(-w, y_fn(z), z), (w, y_fn(z), z)]
    zone.add(v, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)], mat)


def deck_edge_points(z0, z1, y_fn, n, inset=0.12):
    out = []
    for i in range(n + 1):
        z = z0 + (z1 - z0) * i / n
        out.append((edge(z, y_fn) - inset, y_fn(z), z))
    return out

