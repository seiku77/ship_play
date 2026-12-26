"""号令と復唱の音声を合成し、1 つの音声ファイルと時刻表にまとめる。

使い方: python tools/voice/make_voice.py <nitech_jp_atr503_m001.htsvoice>
音声モデル: HTS Voice "NIT ATR503 M001"（CC BY 3.0, 名古屋工業大学・東京工業大学）
"""
import json
import os
import subprocess
import sys
import wave

import numpy as np
import pyopenjtalk
from pyopenjtalk import HTSEngine

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "voice")
# 号令は語尾を伸ばして掛ける
LINES = {
    "omokaji": "オモーカージ", "omokaji_ippai": "オモーカージ、イッパーイ", "omokaji_5": "オモーカージ、ゴド", "omokaji_15": "オモカジ、ジュウゴド",
    "torikaji": "トーリカージ", "torikaji_ippai": "トーリカージ、イッパーイ", "torikaji_5": "トーリカージ、ゴド", "torikaji_15": "トリカジ、ジュウゴド",
    "modose": "モドーセー", "yosoro": "ヨーソロー", "kaji_chuo": "カジチュウオー", "do": "ド",
    "d0": "マル", "d1": "ヒト", "d2": "フタ", "d3": "サン", "d4": "ヨン", "d5": "ゴ", "d6": "ロク", "d7": "ナナ", "d8": "ハチ", "d9": "キュウ",
    "spd_astern_full": "コウシン、イッパーイ", "spd_astern_std": "コウシン、ゲンソーク", "spd_astern_slow": "コウシン、ビソーク",
    "spd_stop": "テイシー", "spd_dead_slow": "ゼンシン、ビソーク", "spd_slow": "ゼンシン、ハンソーク", "spd_standard": "ゼンシン、ゲンソーク",
    "spd_strong": "ゼンシン、キョウソーク", "spd_battle1": "ダイイチ、センソーク", "spd_battle2": "ダイニ、センソーク",
    "spd_battle3": "ダイサン、センソーク", "spd_battle4": "ダイヨン、センソーク", "spd_battle5": "ダイゴ、センソーク",
    "spd_flank": "サイダイ、センソーク", "spd_full": "ゼンシン、イッパーイ",
    "rudder_wrong": "カジガ、チガウゾ", "speed_wrong": "ソクリョクガ、チガウゾ", "hai": "ハイ",
    "take_command": "ソウカンヲ、ヒキツグ", "you_have": "ソウカン、オカエシシマス",
    # 缶室と機関室
    "steam_low": "ジョウキアツガ、サガッテイルゾ", "smoke_black": "コクエンガ、デテイルゾ", "safety": "アンゼンベンガ、フイタ",
    "no_reply": "キカイシツ、オウトウハ、ドウシタ", "rpm_wrong": "カイテンガ、チガウゾ",
    # 砲雷撃
    "gun_r": "ミギホウセン", "gun_l": "ヒダリホウセン", "open_fire": "ウチカタハジメ", "cease_fire": "ウチカタヤメ",
    "torp_r": "ミギギョライセン", "torp_l": "ヒダリギョライセン", "te": "テー", "loaded": "ソウテンヨシ",
    "spot_far": "ダンチャク、トオ", "spot_near": "ダンチャク、チカ", "spot_right": "ダンチャク、ミギ", "spot_left": "ダンチャク、ヒダリ",
    "straddle": "キョウサ", "hit": "メイチュウ", "sunk": "ヒョウテキ、ゲキチン", "launch": "ハッシャハジメ",
    "torp_miss": "ギョライ、ハズレ", "reloaded": "ジハツソウテン、オワリ",
    # 見張りの報告
    "migi": "ミギ", "hidari": "ヒダリ", "shomen": "ショウメン",
    "see_buoy": "フヒョウ、ミユ", "see_boat": "ギョセン、ミユ", "see_wreck": "ヒョウリュウブツ、ミユ",
}
TENS = ["", "ジュウ", "ニジュウ", "サンジュウ", "ヨンジュウ", "ゴジュウ", "ロクジュウ", "ナナジュウ", "ハチジュウ", "キュウジュウ"]
for b in range(10, 181, 10):
    LINES[f"b{b}"] = ("ヒャク" if b >= 100 else "") + TENS[b % 100 // 10] + "ド"
for r, kana in zip(range(500, 4001, 500), ["ゴヒャク", "セン", "センゴヒャク", "ニセン", "ニセンゴヒャク", "サンゼン", "サンゼンゴヒャク", "ヨンセン"]):
    LINES[f"r{r}"] = "キョリ、" + kana


def main():
    eng = HTSEngine(sys.argv[1].encode())
    sr = eng.get_sampling_frequency()
    parts, table, pos = [], {}, 0
    gap = np.zeros(int(sr * 0.12))
    for key, text in LINES.items():
        eng.set_speed(1.25 if key[0] == "d" and key[1:].isdigit() else 1.02)
        eng.add_half_tone(1.0)
        x = np.asarray(eng.synthesize(pyopenjtalk.extract_fullcontext(text)), dtype=np.float64)
        on = np.flatnonzero(np.abs(x) > 250)
        x = x[max(0, on[0] - int(sr * 0.015)): on[-1] + int(sr * 0.05)]
        x = x / np.sqrt(np.mean(x ** 2)) * 3800
        x = np.tanh(x / 22000) * 22000  # 声を張った感じに軽くつぶす
        table[key] = [round(pos / sr, 4), round(len(x) / sr, 4)]
        parts += [x, gap]
        pos += len(x) + len(gap)
    pcm = np.clip(np.concatenate(parts), -32000, 32000).astype(np.int16)
    tmp = os.path.join(OUT, "voice.wav")
    with wave.open(tmp, "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(sr), w.writeframes(pcm.tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-ar", "32000", "-b:a", "64k", os.path.join(OUT, "voice.mp3")], check=True)
    os.remove(tmp)
    json.dump(table, open(os.path.join(OUT, "voice.json"), "w"), separators=(",", ":"))
    print(sr, "Hz", round(pos / sr, 1), "s", len(table), "clips")


main()
