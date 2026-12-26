"""乗組員。身長 1.63m 前後、第一種軍装（紺）の簡略な人形。原点は足元、正面は艦首（-z）。"""
import math

from kit import R, T, box, lathe, tube
from mathutils import Vector


def _limb(z, mat, pts, radii, n=10):
    """関節を球でつないだ手足"""
    for i in range(len(pts) - 1):
        tube(z, mat, pts[i], pts[i + 1], radii[i], radii[i + 1], n=n, caps=False)
    for p, r in zip(pts, radii):
        ball(z, mat, p, (r, r, r), n)


def ball(z, mat, c, s, n=12, m=None):
    prof = [(math.sin(math.pi * i / 8), -math.cos(math.pi * i / 8)) for i in range(9)]
    base = T(*c)
    for_m = m @ base if m is not None else base
    v = [(r * s[0], h * s[1]) for r, h in prof]
    lathe(z, mat, (0, 0, 0), v, n=n, sz=s[2] / s[0], m=for_m)


def loft(z, mat, rings, n=16):
    """(y, 半幅, 半奥行, zのずれ) の楕円を積み重ねる"""
    v = []
    for y, a, b, dz in rings:
        for i in range(n):
            t = 2 * math.pi * i / n
            c, s = math.cos(t), math.sin(t)
            # 角を少し張らせて胴らしくする
            k = (abs(c) ** 2.5 + abs(s) ** 2.5) ** (-1 / 2.5)
            v.append((c * a * k, y, s * b * k + dz))
    f = [(k * n + i, (k + 1) * n + i, (k + 1) * n + (i + 1) % n, k * n + (i + 1) % n) for k in range(len(rings) - 1) for i in range(n)]
    f += [tuple(range(n)), tuple(reversed(range((len(rings) - 1) * n, len(rings) * n)))]
    z.add(v, f, mat, smooth=True)


def head(z, officer, yaw=0):
    m = T(0, 1.5, -0.01) @ R("Y", yaw)
    tube(z, "skin", (0, 1.36, 0), (0, 1.46, -0.005), 0.055, 0.052, n=12, caps=False)
    ball(z, "skin", (0, 0.035, 0), (0.074, 0.105, 0.092), 16, m)
    ball(z, "skin", (0, -0.03, -0.028), (0.052, 0.06, 0.06), 14, m)  # 顎
    tube(z, "skin", (0, 0.045, -0.088), (0, 0.008, -0.108), 0.008, 0.014, n=8, m=m)  # 鼻
    for s in (-1, 1):
        ball(z, "skin", (s * 0.076, 0.02, 0.005), (0.012, 0.03, 0.02), 8, m)
        ball(z, "eye", (s * 0.029, 0.037, -0.083), (0.0115, 0.0065, 0.006), 8, m)
        box(z, "hair", (s * 0.03, 0.056, -0.0885), (0.03, 0.006, 0.006), m)
    box(z, "lip", (0, -0.03, -0.0875), (0.034, 0.006, 0.006), m)
    # 短い髪
    lathe(z, "hair", (0, 0.045, 0.012), [(0.0765, -0.05), (0.0785, 0.0), (0.076, 0.045)], n=16, sz=1.17, m=m)
    if officer:
        lathe(z, "navy", (0, 0.085, 0.0), [(0.081, 0), (0.081, 0.035), (0.125, 0.062), (0.12, 0.08), (0, 0.088)], n=20, sz=1.12, m=m)
        lathe(z, "black_paint", (0, 0.082, 0.0), [(0.0825, 0), (0.0825, 0.028)], n=20, sz=1.12, m=m)
        ball(z, "brass", (0, 0.108, -0.1), (0.014, 0.017, 0.006), 8, m)
        z.add([(-0.07, 0.085, -0.06), (0.07, 0.085, -0.06), (0.055, 0.07, -0.125), (0, 0.066, -0.142), (-0.055, 0.07, -0.125)], [(0, 1, 2, 3, 4), (4, 3, 2, 1, 0)], "black_paint", m=m)
    else:
        # 水兵帽
        lathe(z, "navy", (0, 0.083, 0.0), [(0.081, 0), (0.083, 0.032), (0.118, 0.05), (0.112, 0.066), (0, 0.072)], n=20, sz=1.12, m=m)
        lathe(z, "black_paint", (0, 0.086, 0.0), [(0.0845, 0), (0.0845, 0.026)], n=20, sz=1.12, m=m)
        for s in (-0.012, 0.014):
            box(z, "black_paint", (s, 0.03, 0.098), (0.02, 0.12, 0.004), m)


def person(z, officer, hands, yaw=0, lean=0.0):
    """hands は左右の手首の位置"""
    loft(z, "navy", [(0.78, 0.155, 0.105, 0.01), (0.9, 0.165, 0.11, 0.01), (1.02, 0.15, 0.1, 0.0), (1.18, 0.175, 0.112, -0.005 - lean),
                     (1.3, 0.185, 0.105, -0.005 - lean), (1.36, 0.13, 0.08, 0 - lean), (1.4, 0.065, 0.06, 0)])
    for s in (-1, 1):
        _limb(z, "navy", [(s * 0.085, 0.82, 0.01), (s * 0.1, 0.45, -0.01), (s * 0.115, 0.08, 0.02)], [0.095, 0.072, 0.068])
        box(z, "black_paint", (s * 0.12, 0.045, -0.035), (0.085, 0.09, 0.25))
        ball(z, "black_paint", (s * 0.12, 0.045, -0.15), (0.043, 0.045, 0.05), 10)
        sh = Vector((s * 0.2, 1.315, -lean))
        w = Vector(hands[0 if s < 0 else 1])
        d = w - sh
        ln = min(d.length, 0.53)
        # 肘は外側・下へ逃がす
        a = 0.275
        mid = sh + d * 0.5
        h = math.sqrt(max(0.0, a * a - (d.length / 2) ** 2))
        side = Vector((s * 0.55, -0.8, 0.25))
        side -= d.normalized() * side.dot(d.normalized())
        el = mid + side.normalized() * h
        _limb(z, "navy", [sh, el, w], [0.062, 0.05, 0.04])
        f = (w - el).normalized()
        tube(z, "skin", w, w + f * 0.03, 0.028, 0.03, n=8, caps=False)
        ball(z, "skin", w + f * 0.075, (0.036, 0.045, 0.045), 10)
        assert ln > 0
    if officer:
        for k in range(5):
            ball(z, "brass", (0.0, 1.32 - k * 0.09, -0.112 - lean * 0.8), (0.009, 0.009, 0.005), 8)
        loft(z, "navy", [(1.385, 0.064, 0.064, -0.003), (1.43, 0.06, 0.06, -0.003)])
    else:
        # 水兵服の襟
        z.add([(-0.15, 1.375, 0.05), (0.15, 1.375, 0.05), (0.16, 1.2, 0.118), (-0.16, 1.2, 0.118)], [(0, 1, 2, 3), (3, 2, 1, 0)], "collar")
        z.add([(-0.1, 1.39, 0.02), (-0.13, 1.37, 0.05), (-0.09, 1.34, -0.1), (0, 1.22, -0.122)], [(0, 1, 2, 3), (3, 2, 1, 0)], "collar")
        z.add([(0.1, 1.39, 0.02), (0.13, 1.37, 0.05), (0.09, 1.34, -0.1), (0, 1.22, -0.122)], [(0, 1, 2, 3), (3, 2, 1, 0)], "collar")
    head(z, officer, yaw)


def captain(z):
    person(z, True, [(-0.24, 0.8, -0.04), (0.24, 0.8, -0.04)], yaw=8)
    # 首から下げた双眼鏡
    for s in (-1, 1):
        tube(z, "black_paint", (s * 0.035, 1.2, -0.15), (s * 0.04, 1.09, -0.165), 0.02, 0.028, n=10)
        tube(z, "black_paint", (s * 0.035, 1.2, -0.145), (s * 0.07, 1.4, -0.03), 0.004, n=4, caps=False)


def helmsman(z):
    # 舵輪（軸の高さ 0.98m、半径 0.36m、0.58m 前方）の左右に手を置く
    person(z, False, [(-0.31, 1.03, -0.43), (0.31, 1.03, -0.43)], lean=0.02)


def telegraph(z):
    person(z, False, [(-0.22, 1.08, -0.42), (0.24, 0.82, -0.05)], yaw=-6)


def lookout(z):
    # 望遠鏡（高さ 1.36m、0.45m 前方）の把手に手を置き、少しかがんで覗く
    person(z, False, [(-0.25, 1.25, -0.27), (0.25, 1.25, -0.27)], lean=0.04)


def boiler(z):
    person(z, False, [(-0.2, 1.05, -0.4), (0.22, 0.85, -0.1)], yaw=4, lean=0.03)


def engine(z):
    person(z, False, [(-0.3, 1.05, -0.45), (0.3, 1.05, -0.45)], lean=0.02)


def gunner(z):
    person(z, False, [(-0.27, 1.0, -0.62), (0.27, 1.0, -0.62)], lean=0.05)


def loader(z):
    person(z, False, [(-0.2, 1.0, -0.35), (0.2, 1.0, -0.35)], lean=0.03)


def torpedo(z):
    person(z, False, [(-0.12, 0.88, -0.42), (0.24, 0.98, -0.4)], lean=0.02)
