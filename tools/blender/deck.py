"""露天甲板の歩ける範囲と梯子。形状は exterior.py / hull.py に合わせる。"""
import bridge
import hull

INSET = 0.35  # 舷側の手すりから離す距離


def _rect(x0, x1, z0, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


def _both(x0, x1, z0, z1):
    """左右対称の 2 枚"""
    return [_rect(x0, x1, z0, z1), _rect(-x1, -x0, z0, z1)]


def _floor(name, z0, z1, y_fn, holes, n):
    zs = [z0 + (z1 - z0) * i / n for i in range(n + 1)]
    side = [(round(max(0.15, hull.edge(z, y_fn) - INSET), 3), round(z, 3)) for z in zs]
    poly = side + [(-x, z) for x, z in reversed(side)]
    curve = [[round(z, 3), round(y_fn(z), 3)] for z in zs]
    bridge.LAYOUT["floors"].append({"name": name, "y": curve[len(curve) // 2][1], "curve": curve, "poly": poly, "holes": holes, "outdoor": True})


def _ladder(x, z, y0, y1, bottom, top, up, down):
    bridge.LAYOUT["ladders"].append({
        "x": x, "z": z, "y0": round(y0, 3), "y1": round(y1, 3), "w": 0.42,
        "bottom": [round(v, 3) for v in bottom], "top": [round(v, 3) for v in top], "up": up, "down": down,
    })


def build():
    fc, md = hull.fc_y, hull.main_y
    _floor("船首楼甲板", -57.6, -14.2, fc, [
        _rect(-2.1, 2.1, -41.0, -35.9),  # 1番砲塔
        _rect(-1.0, 1.0, -45.6, -41.0),  # 砲身の下
        [(0, -45.0), (2.0, -43.1), (2.0, -42.6), (0, -44.4), (-2.0, -42.6), (-2.0, -43.1)],  # 波除板
        _rect(-3.0, 3.0, -28.7, -20.0),  # 艦橋の下部
        _rect(-0.35, 0.35, -19.95, -19.25),  # 前檣
        *_both(1.4, 2.0, -17.3, -16.7),
        *_both(0.4, 1.0, -50.35, -49.65),  # 揚錨機
    ], 30)
    _floor("上甲板", -13.8, 57.6, md, [
        _rect(-3.95, 3.95, -14.1, -5.0),  # 1番煙突と予備魚雷
        _rect(-2.4, 2.4, -6.5, 2.2),  # 1番発射管
        *_both(3.4, 6.0, 0.4, 8.0),  # 短艇
        *_both(3.4, 6.0, 9.8, 17.0),
        _rect(-1.85, 1.85, 5.4, 11.0),  # 2番煙突
        *_both(2.9, 3.3, 3.3, 3.7), *_both(2.9, 3.3, 5.2, 5.6),  # 機銃台の支柱
        _rect(-1.15, 1.15, 12.4, 14.6),  # 探照灯台
        _rect(-2.0, 2.0, 15.2, 23.9),  # 2番発射管
        _rect(-2.4, 2.4, 25.4, 38.8),  # 後部上構
        *_both(3.45, 4.4, 26.2, 33.8),  # 物入れ
        _rect(-2.1, 2.1, 41.3, 46.2),  # 3番砲塔
        _rect(-1.0, 1.0, 46.2, 50.3),  # 砲身の下と爆雷投射機
        *_both(2.5, 6.0, 51.9, 55.9),  # 爆雷投下台
    ], 48)

    # 船首楼と上甲板をつなぐ梯子
    for s, side in ((1, "右舷"), (-1, "左舷")):
        _ladder(s * 3.6, -13.85, md(-14), fc(-14) + 0.95,
                (s * 4.45, md(-13.5), -13.5), (s * 3.6, fc(-14.7), -14.7), "船首楼甲板へ上がる", "上甲板へ下りる")
        # 信号所と船首楼甲板をつなぐ梯子
        _ladder(s * 2.95, -20.6, fc(-20.6), bridge.FB + 0.95,
                (s * 3.6, fc(-20.6), -20.6), (s * 2.6, bridge.FB, -20.6), "信号所へ上がる", "甲板へ下りる")
