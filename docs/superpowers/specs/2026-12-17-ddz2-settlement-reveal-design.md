# 二人斗地主终局亮牌与结算查看优化 spec

> 日期：2026-12-17。范围：仅客户端（`apps/client`），无协议/服务端改动。用户裁决：参考欢乐斗地主，
> 2 人局亮牌展示延长到 3 秒可跳过，结算弹窗支持临时收起查看牌桌。

## 决策

| # | 决策 |
|---|---|
| D1 | 结算延迟常量拆两档：`SETTLEMENT_REVEAL_DELAY_MS=2000`（默认，3 人/跑得快/麻将不变）、`SETTLEMENT_REVEAL_TWO_PLAYER_DELAY_MS=3000`；`useSettlementReveal` 依据 `store.view`（`gameType==='doudizhu' && playerCount===2`）选择；测试覆写函数同时设置两档。 |
| D2 | `useSettlementReveal` 返回 `revealNow()`：立即揭示并清定时器。2 人 ended 且 `settlementArrived && !settlementRevealed` 时，DdzBoard 动作行显示「即将结算」+「立即结算」按钮（emit `skip-reveal`），壳调用 `revealNow`；3 人不变。 |
| D3 | `Settlement` 新增 `showInspect?: boolean`（默认 false）与 `inspect` 事件；2 人局传 true，按钮文案「查看牌桌」。壳维护 `settlementMinimized`：为 true 时隐藏 scrim 与结算面板，显示「返回结算」浮动按钮；`settlement` 置空/`settlementRevealed=false` 时复位。查看期间手牌仍不可交互（`interactive=false`）。 |
| D4 | （已完成 `f3373a5`）2 人底牌面板/废牌层 z-index 0，低于 `.table__scrim`(1) 与 `.table__settlement`(2)，不覆盖结算页。 |

## 风险与边界
- 金币列冻结窗口仍按 settlement 首次到达时刻计算（`receivedAt` 不变），跳过/延长不改变 5s 语义。
- 查看牌桌期间不改变任何视图/结算状态；不新增计时器；样式只走 `$ftl-*` 令牌。
- 3 人/跑得快/麻将的 2000ms 与结算页（无查看牌桌按钮）保持零变化。

## 测试判据
- `settlement-reveal.test.ts`：2 人默认 3000ms；测试覆写同时作用于两档；`revealNow` 立即揭示并清定时器；2p 集成延迟/点击「立即结算」立即出结算；「查看牌桌」隐藏结算与 scrim、显示「返回结算」、点击恢复。
- `table-settlement-ui.test.ts`：`showInspect` 默认无按钮；为 true 时有「查看牌桌」并 emit `inspect`。
- `ddz2-board.test.ts`：2 人 ended + settlementArrived + 未揭示时显示「即将结算/立即结算」，点击 emit `skip-reveal`；3 人无此按钮。

## 审查记录
（待独立对抗审查后补充）
