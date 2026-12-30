# 跑得快规则（唯一规则来源）

> 本文是跑得快玩法的**玩家可读规则**，也是实现与测试的**唯一规则来源**。
> 代码口径（`docs/superpowers/specs/2026-10-23-multi-game-platform-paodekuai-design.md` §5）
> 与本文冲突时，**以本文为准**，并同步修正测试。

## 好友房自定义规则（2026-12-22）

好友房（`mode='practice'`）建房可通过 `pdkRules` 提交以下字段的稀疏覆盖（合并全局默认后冻结为房间快照，局中改后台配置不影响该房；未知键/越界拒绝）：

- 牌型：`bareTrioEnabled`、`trioWithPairEnabled`、`bareAirplaneEnabled`、`fourWithTwoEnabled`、`fourWithTwoPairKickerAllowed`、`airplaneWings`
- 计分：`bombMultiplierEnabled`、`guanMultiplierEnabled`、`springMultiplierEnabled`、`baobenEnabled`、`multiplierCap`（1..1024）

展示层（2026-12-23）：好友房列表项「规则」与牌桌「更多 → 规则」按 `RoomInfo.pdkRules` /
`PdkPlayerView.pdkRules` 快照展示上述可配置规则；默认等值保持静态通用说明，无快照/坏形状回落
全局配置或静态文案；`view` 存在时只读 `view`（等待发牌期间才使用进房回包房间快照）；客户端只做
字段展示，不本地计算倍数或胜负。

## 1. 用牌

- 使用一副扑克中的 **48 张**：54 张去掉大小王、黑桃 2、梅花 2、方块 2、黑桃 A。
- **保留红桃 2**，因此红桃花色完整（红桃 3、4、…、K、A、2 都在）。
- 花色：♠ 黑桃、♥ 红桃、♣ 梅花、♦ 方块。
- 牌值从小到大：3、4、5、6、7、8、9、10、J、Q、K、A、2。
  （2 是最大点数，但 2 **不参与**顺子、连对、飞机。）

## 2. 人数与发牌

| 人数 | 每人张数 | 发牌方式 | 扣牌 |
|---|---|---|---|
| 2 人 | 16 | 48 张洗牌后分成 3 份、每份 16 张；两位玩家各拿一份 | 第三份 16 张扣下，本局不使用 |
| 3 人 | 16 | 48 张洗牌后连续切 3 份 | 无 |
| 4 人 | 12 | 48 张洗牌后连续切 4 份 | 无 |

- 2 人局扣下的牌**不公开**，任何玩家（包括对手和客户端）都无法看到或推导。
- 客户端已开放 **2 / 3 / 4 人**牌桌（2 人场 2026-10-25 起、4 人场同日）；4 人由服务端引擎支持，
  是否开放由配置 `game.paodekuai.nonThreePlayerEnabled`（默认 `false`，只关 4 人）控制；
  2 人由 `game.paodekuai.twoPlayerEnabled`（默认 `false`）控制。

## 3. 谁先出牌

每局第一手：

1. 从 **红桃 3** 开始，按 **红桃 3 → 红桃 4 → 红桃 5 → … → 红桃 K → 红桃 A → 红桃 2**
   的顺序，找到第一张在玩家手中的红桃牌；
2. 持有该牌的玩家先出；
3. 先出玩家可以出**任意合法牌型**，不要求包含这张红桃牌。

2 人局如果上述红桃牌全部在扣下的那份牌里（极端情况），由系统随机指定一名玩家先出。

每局第一手之后：

- 由上一手最后出牌的玩家先出；
- 若其余玩家都选择不出（过牌），同样由该玩家重新先出。

## 4. 牌型

| 牌型 | 组成 | 比较用的点数 | `length` 单位 | 默认 |
|---|---|---|---|---|
| 单张 | 1 张 | 该牌点数 | — | 开 |
| 对子 | 2 张同点 | 点数 | — | 开 |
| 裸三张 | 3 张同点 | 点数 | — | 开（可配置关闭） |
| 三带一 | 3 张同点 + 1 张不同点单牌 | 三张的点数 | — | 开 |
| 三带二 | 3 张同点 + 1 个不同点对子 | 三张的点数 | — | 关（可配置开启） |
| 四带二 | 4 张同点 + 2 张带牌 | 四张的点数 | — | 开（可配置关闭） |
| 顺子 | ≥5 张连续单牌（3–A，不含 2） | 最大点数 | 张数 | 开 |
| 连对 | ≥2 个连续对子（3–A，不含 2） | 最大对子点数 | 对子数 | 开 |
| 裸飞机 | ≥2 个连续三张（3–A，不含 2） | 最大三张点数 | 三张数 | 关（可配置开启） |
| 飞机带翅膀 | 连续三张 + 同数量翅膀 | 最大三张点数 | 三张数 | 开 |
| 炸弹 | 恰 4 张同点 | 点数 | 4 | 开 |

要点：

- **AAA 不是炸弹**：三张 A 是裸三张（或三带一/三带二的主牌）。
- **KKKK 是最大炸弹**：黑桃 A 已被去掉，四张 A 不可能出现。
- 四张同点可以当炸弹出，也可以拆成四带二或拆开出；只有**裸四张**才算炸弹。
- 顺子、连对、飞机都不能包含 2；A 可以接在 K 后面作为最大（例如 10-J-Q-K-A）。
- 炸弹可以拆开使用（例如把四张 7 拆成三张 7 带一张，或用于顺子/连对）。

### 4.1 四带二的带牌

- 默认：两张带牌必须是**两个不同点数的单牌**。
- 配置 `game.paodekuai.fourWithTwoPairKickerAllowed`（默认 `false`）开启后，
  允许两张带牌是同一对子。

### 4.2 飞机翅膀

- 默认 `pairs`：恰好 n 个对子（n = 连续三张的数量），对子点数两两不同，
  且不能与三张的点数相同。
- `singles`：恰好 n 张单牌，点数两两不同，且不能与三张的点数相同。
- `both`：先按对子解析，失败再按单牌解析；比较时“带对”和“带单”是不同形状，互不相压。
- **不得拆第 4 个三张**：例如 `333444555666` 在裸飞机关闭、翅膀为单牌时**非法**，
  不能把第 4 个三张拆成三个单翅。

## 5. 比较

- 同牌型、同 `length` 才能比较（顺子比张数、连对比对子数、飞机比三张数）。
- 比较只看主牌点数，带牌不参与比较。
- 主牌点数大者压过小者；点数相同不能压。
- 炸弹可以压任何非炸弹；炸弹之间按点数比较；没有王炸。
- 飞机带单与飞机带对不能互相压过。

## 6. 过牌、胜负与保本

- 首出时必须出牌，不能过牌。
- 跟牌时可以选择过牌。
- 当其余所有玩家都过牌后，最后出牌的玩家重新首出。
- 任意玩家出完手中所有牌，本局立即结束，该玩家获胜；不再询问其他玩家。
- 输家的“剩余张数”= 结束时手中的牌数；赢家为 0。
- **保本**（默认开启）：输家只剩 1 张牌但未获胜时，本局支付 0；
  其余输家正常支付。

## 7. 计分

基础公式（所有输家分别计算）：

```text
倍数 = min(multiplierCap,
           2^炸弹数 × (关牌 ? 2 : 1) × (春天 ? 2 : 1))
单个输家支付 = 剩余张数 × 底分 × 倍数
赢家所得 = 所有输家支付之和
```

- **炸弹数**只统计打出的**裸四张炸弹**；四带二、AAA 不计入。
- **关牌**：至少一名输家一张牌都没出过（`playedCount = 0`）⇒ ×2；
  2 人局、4 人局都适用。
- **春天**：所有输家一张牌都没出过 ⇒ 再 ×2；**2 人局不适用**（只有一个输家）。
  春天成立时关牌必然也成立，因此默认按两项叠乘（×4）；如不希望叠乘，
  可关闭关牌或春天其中一个翻倍项。
- **保本**：符合保本条件的输家支付 0；若所有输家都保本，赢家所得为 0。
- 结算零和：赢家所得 = 输家支付之和。

### 7.1 配置项与默认值

| 配置键 | 默认值 | 说明 |
|---|---|---|
| `game.paodekuai.bareTrioEnabled` | `true` | 是否允许裸三张 |
| `game.paodekuai.trioWithPairEnabled` | `false` | 是否允许三带二 |
| `game.paodekuai.bareAirplaneEnabled` | `false` | 是否允许不带翅膀的飞机 |
| `game.paodekuai.fourWithTwoEnabled` | `true` | 是否允许四带二 |
| `game.paodekuai.fourWithTwoPairKickerAllowed` | `false` | 四带二是否允许对子带牌 |
| `game.paodekuai.airplaneWings` | `pairs` | 飞机翅膀：`pairs` / `singles` / `both` |
| `game.paodekuai.bombMultiplierEnabled` | `true` | 炸弹是否翻倍 |
| `game.paodekuai.guanMultiplierEnabled` | `true` | 关牌是否翻倍 |
| `game.paodekuai.springMultiplierEnabled` | `true` | 春天是否翻倍 |
| `game.paodekuai.multiplierCap` | `64` | 倍数上限（1–1024） |
| `game.paodekuai.baobenEnabled` | `true` | 剩 1 张的输家是否保本（付 0） |

玩法开关与档位：

| 配置键 | 默认值 | 说明 |
|---|---|---|
| `game.paodekuai.enabled` | `false` | 玩法总开关（默认暗上线） |
| `game.paodekuai.twoPlayerEnabled` | `false` | 是否开放 2 人场 |
| `game.paodekuai.nonThreePlayerEnabled` | `false` | 是否开放 4 人场（键名为历史命名） |
| `game.levels.paodekuai` | 休闲 15 / 标准 80 / 竞技 480 / 豪侠 1200 | 底分档位表（台费 = 各档 `entryFeePercent`，默认 0） |
| `game.paodekuai.freeRoomEnabled` | `true` | 跑得快免费场开关（保守灰度：先开免费场） |
| `game.paodekuai.goldRoomEnabled` | `false` | 跑得快金币场开关（保守灰度：先不碰真钱） |
| `game.paodekuai.friendRoomEnabled` | `false` | 跑得快好友房开关 |
| `game.paodekuai.freeBotFillEnabled` | `true` | 免费场缺人是否补机器人 |
| `game.paodekuai.goldBotFillEnabled` | `true` | 金币场缺人是否补机器人 |
| `game.paodekuai.rakePercent` | `0` | 金币场结算抽水（0–50%） |
| `game.paodekuai.entryMultiplier` | `10` | 金币场入场门槛倍率（入场需余额 ≥ 底分 × 本值） |
| `game.paodekuai.risk.winRateThreshold` | `0.8` | 胜率风控阈值回退键（对应人数键缺失时生效；与斗地主独立） |
| `game.paodekuai.risk.minGames` | `100` | 胜率风控最少局数回退键（对应人数键缺失时生效） |
| `game.paodekuai.risk.player2.winRateThreshold` | `0.8` | 2 人桶胜率阈值（2 人基准约 50%；样本按人数独立） |
| `game.paodekuai.risk.player2.minGames` | `100` | 2 人桶扫描最少局数（严格 `games >` 本值） |
| `game.paodekuai.risk.player3.winRateThreshold` | `0.8` | 3 人桶胜率阈值（3 人基准约 33%） |
| `game.paodekuai.risk.player3.minGames` | `100` | 3 人桶扫描最少局数 |
| `game.paodekuai.risk.player4.winRateThreshold` | `0.8` | 4 人桶胜率阈值（4 人基准约 25%） |
| `game.paodekuai.risk.player4.minGames` | `100` | 4 人桶扫描最少局数 |
| `game.paodekuai.risk.autoThrottleScore` | `50` | PDK 单玩法自动限流阈值：25=PDK 游戏域单命中（胜率或资金异常 C3 四信号）即限流；26–49 与 50 同效；其他玩法/设备走 50 线 |

> 2026-10-24 起跑得快的场次/好友房/补位/抽水/门槛与斗地主**平行独立**；
> 旧平台键（`room.*` / `currency.rakePercent` / `currency.entryMultiplier` 等）
> 只读保留，供回滚回填，不再由管理面写入。
>
> 2026-10-26 起跑得快风控样本按 2/3/4 人拆分，且**整局剔除含机器人座的记录**；
> 旧两键降为回退键。PDK 单玩法自动限流阈值 `autoThrottleScore` 默认 50（可调 25；统计口径为 PDK 游戏域命中：胜率或 C3 四信号）。
> 两个玩法同时命中只记一项胜率分（不叠加）；2/4 人胜率期望与 3 人不同，本实现不做归一化，
> 按人数调阈值即可。

## 8. 超时与托管

- 超时或托管时代打：
  - 首出：打出最小的单张；
  - 跟牌：打出能压过当前牌型的最小组合；若无法压过，则过牌。
- 规则机器人与超时/托管使用同一套自动出牌逻辑，保证行为一致。
- 机器人只能看到自己的手牌和公开信息，不能看到其他玩家手牌或 2 人局扣牌。

## 9. 音效与语音

- 音效与语音跟随客户端的音效开关（与斗地主同一开关）。
- 语音播报复用斗地主素材：单/对/三张点数、三带一/三带二、顺子/连对/飞机/四带二、炸弹、
  过牌、报单/报双、输赢；**不播**王/王炸/叫地主/抢地主（跑得快没有这些概念）。
- 4 人局第 4 座的过牌沿用同一句「不要」（素材只有 3 条座位变体）。
