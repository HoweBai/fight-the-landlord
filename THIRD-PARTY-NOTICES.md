# Third-Party Notices

This repository contains components that are not covered by the root
`LICENSE` (proprietary, all rights reserved). They remain under their own
terms, listed below.

## 1. DouZero-derived inference code — Apache-2.0

`douzero/` (in particular `douzero/src/`, and `douzero/server.py`) is derived
from **DouZero** by Kwai Inc.:

- Upstream: https://github.com/kwai/DouZero
- License: Apache License 2.0 (full text in [`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt))
- Copyright: Copyright 2021 Kwai Inc.

Modifications made in this repository: the original `douzero/env/` package was
flattened into a minimal inference-only package, and the service was rewritten
to run inference through ONNX Runtime instead of PyTorch.

Apache-2.0 requires that this notice, the copyright notice and the license
text be retained when the derived work is distributed.

## 2. ONNX model files — Apache-2.0

`douzero/models/**/*.onnx` (9 files) are pre-trained DouZero baseline weights in
ONNX form, obtained from the Hugging Face mirror
`palemoky/douzero-baselines`:

- Source: https://huggingface.co/palemoky/douzero-baselines
- License: Apache License 2.0 (declared by the mirror's model card:
  `license: apache-2.0`; full text in [`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt))
- Upstream: DouZero by Kwai Inc. & Texas A&M University
  (https://github.com/kwai/DouZero, Apache-2.0), paper arXiv:2106.06135

The ONNX conversion is provided by the mirror repository. These weights are not
covered by the root `LICENSE`.

## 3. Media assets — provenance to be verified

Audio files under `apps/client/src/static/audio/`,
`apps/client/src/pages/table/static/audio/`, and image assets under
`apps/client/src/static/ui/` were not created for this repository with a
recorded license. Their terms are unknown; they are not covered by the root
`LICENSE`.

麻将专用素材另记来源：

- `apps/client/src/pages/table/static/mahjong/{my,top,left,right}/*.png`（四个方向的万/筒/条
  1–9、风（东南西北）、箭（中发白）牌面与牌背）
  从 **幼麟棋牌** `babykylin/babykylin_scmj` 的 Cocos 图集 `Z_my` / `Z_bottom` / `Z_left` /
  `Z_right` / `mjEmpty` 中按 plist 坐标裁切得到（脚本
  `scripts/extract-mahjong-tiles.mjs`）；同名衍生仓库 `zhaozhifei/scmj`、
  `copperlib/majiang-cocos-creator` 的素材与本仓库所取文件逐字节一致。
- `apps/client/src/pages/table/static/audio/Mj_*.mp3`（碰/杠/胡/刮风/下雨/
  发牌/洗牌/理牌/倒计时/两首 BGM）同出该仓库的音频目录。
- `apps/client/src/pages/table/static/audio/Mj_voice_*.mp3`（万/筒/条 1–9 与「吃」
  共 28 条）从该仓库 `client/assets/resources/sounds/nv/` 复制并重命名：万←`11–19`、
  筒←`21–29`、条←`1–9`，以及 `chi.mp3`。

上述素材**未取得独立书面授权**，权属与再分发条款仍待核实，不适用根 `LICENSE`。

## 4. npm / PyPI dependencies

Third-party packages declared in `package.json`, `pnpm-lock.yaml`,
`douzero/pyproject.toml` and `douzero/uv.lock` remain under their respective
licenses. They are not vendored into this repository (except as required by
the lockfiles).

## 5. 玩家预置头像图 — Avataaars（经 DiceBear）

`apps/client/src/static/avatars/preset_01.png` … `preset_64.png`（64 张）由 DiceBear 9.x 的
`avataaars` 风格按固定 seed（`candc_01`…`candc_64`）生成后经通道量化压缩入库：

- 上游设计：Avataaars by Pablo Stanley（https://avataaars.com/，设计者 https://twitter.com/pablostanley）
- 生成器：DiceBear 9.4.3（https://www.dicebear.com/styles/avataaars，代码 MIT；许可全文见 https://github.com/dicebear/dicebear/blob/9.x/packages/%40dicebear/avataaars/LICENSE）
- 设计许可：Free for personal and commercial use（见 https://avataaars.com/ 与
  DiceBear 包内 LICENSE）；本项目对生成结果做了量化压缩与尺寸归一，不适用根 `LICENSE`。
