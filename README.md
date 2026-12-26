# ship_play

1940年竣工時の駆逐艦「雪風」に実物大で乗り、号令と乗組員への憑依で動かす VR（Quest 3 / 3S のブラウザ、WebXR）。

- 仕様と段階: [docs/SPEC.md](docs/SPEC.md)
- 再現の根拠（確定・推定）: [docs/SOURCES.md](docs/SOURCES.md)

## 開発

```sh
npm ci
npm run dev     # http://localhost:5173 （PC の画面でも試せる）
npm test        # 運動・波・号令の計算
npm run build   # dist/ へ出力
```

main に入ると GitHub Pages へ配信する。初回だけ、リポジトリの Settings → Pages で Source を「GitHub Actions」にする。

## 操作

VR ではコントローラーと素手のどちらでも操作でき、持っているほうへ自動で切り替わる。

| | コントローラー | 素手 | PC |
|---|---|---|---|
| 号令パネル | A / B / X / Y で開閉、指してトリガー | 手のひらを顔に向け、指で押す | M |
| 舵輪・把手 | グリップかトリガーで握って回す | 握って回す | ドラッグ |
| 移動 | 左スティック、または床を指してトリガー | 床を指さしてつまみ、離す | WASD、床をクリック |
| 向きを変える | 右スティック（30度ずつ） | 体ごと向く | ドラッグ |
| 憑依 | 乗組員を指してトリガー | 乗組員を指さしてつまみ、離す | 乗組員をクリック |
| 上り下り | 梯子を握って引き寄せる、または梯子を指してトリガー | 握って引き寄せる、または梯子を指さしてつまむ | 梯子をクリック |
| 望遠鏡（見張り） | 後ろの把手を握って左右上下に動かす | 同じ | ドラッグ |
| 噴燃器のコック（缶員） | 握るたびに点火・消火 | 同じ | クリック |
| 弁と送風のハンドル、応答器 | 握って回す | 同じ | ドラッグ |
| 旋回と仰角の輪（砲手）、発射管の輪（魚雷員） | 握って回す。赤い針を中央へ | 同じ | ドラッグ |
| 引き金、装填レバー、発射梃 | 握る | 同じ | クリック |
| 弾丸と装薬（装弾手） | 握ったまま装填台へ運んで離す | 同じ | 真上から見下ろしてドラッグ |
| 1番砲塔の出入り | 右舷の扉を指してトリガー、または憑依 | 扉を指さしてつまむ | 扉をクリック |

## モデルと音声の作り直し

```sh
pip install bpy pyopenjtalk numpy
python tools/blender/build_ship.py          # --fast で粗く速く
python tools/voice/make_voice.py <nitech_jp_atr503_m001.htsvoice>
```

## 素材の権利

- 音声: HTS Voice "NIT ATR503 M001"（名古屋工業大学・東京工業大学、[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/deed.ja)）で合成し加工
- 手とコントローラーのモデル: [webxr-input-profiles](https://github.com/immersive-web/webxr-input-profiles)（MIT、Copyright (c) 2019 Amazon）
- 艦と乗組員のモデル、模様、効果音: このリポジトリのコードで生成
