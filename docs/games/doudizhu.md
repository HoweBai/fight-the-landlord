# 斗地主玩法规则规格

> 版本: v1.4
> 状态: 待实现
> 权威性: **本文是斗地主玩法的唯一规则来源。** `docs/design.md`（v4 主规格）只引用本文，不重复规则细节。任何规则争议以本文为准。
> 实现归属: `packages/shared/src/ddz/`（状态机）、`packages/shared/src/rule/`（牌型与比较）
>
> **修订记录**
> - v1.0（初版）：随 v4 主规格发布
> - v1.1：修正 5 处规则错误（§7 农民胜条件、§6.2 过牌前置、§1.4 编码边界、底牌并入、`ended` 状态），澄清 11 处缺口，§4.1 规则集由严格派改为**宽松派**
> - v1.2：修正 §6.3 不变式方向（与 §6.2 第 5 步互斥）、定义 `grabActions`（§3.1）、§3.2 终止条件改为按决策次数、补顺子类 `length` 单位、补各步 `version + 1`、§9 明确叫抢超时替谁决策、§9.1 补带牌选择与王炸分支、§3.4 随机地主须写 `landlordCandidate`、补 §11 三条新偏差
> - v1.4（2026-12-16 · 二人斗地主竞技版）：新增 §12 二人斗地主（竞技版 · 21 张让牌）独立规则；3 人规则不变
- v1.3（2026-09-30 · 片① 叫抢规则）：**起始座位改为随机**（新局 `createSession` 与每次流局重发 `resetBidding` 各摇一次）· 走满 3 次决策后若本轮 **≥2 人声称**，**首次声称者**获得一次**反抢**（决策数上界 4；反抢那一抢**同样 ×2**、任何路径都不越过 `BID_MULTIPLIER_CAP = 8` ⇒ 倍数上限仍 **8**。⚠️ 修复轮订正（2026-09-30）：此处原写「第 4 次因 cap 不再加分」—— 机制表述有误、结论不变）· §3.1 新增 `firstCaller` / `antiRobGranted` 两个计数器 · §3.2 伪码补反抢分支、判据改为 `grabActions >= (antiRobGranted ? 4 : 3)`。⚠️ **本条作废旧裁决 R104**（「流局后一律回到座位 0」）—— **随机座位是规格要求，不是 bug，不要「修」回去**。

---

## 1. 牌与排序

### 1.1 牌堆

共 **54** 张：

| 类别 | 点数 | 张数 |
|------|------|------|
| 数字牌 | 3、4、5、6、7、8、9、10、J、Q、K、A | 各 4 张（共 48） |
| 2 | 2 | 4 张 |
| 王 | 小王、大王 | 各 1 张 |

一副牌**不区分花色**用于合法性判定。花色仅用于界面展示。

### 1.2 点数大小（由小到大）

```
3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 2 < 小王 < 大王
```

### 1.3 牌值编码（**全系统唯一**）

> ⚠️ **2026-09-20 变更（R695）**：本节此前描述的是另一套**判定用编码**（其中「2」取值 15），
> 它与协议/存储用的 DouZero 编码（`2` = 17）并存。两者的混用正是 §9.1 那条
> 「同点数的 2 可以互相压过」缺陷的成因。**该编码已整体删除** —— 全系统只剩下面这一套。

```ts
enum Rank {          // 只保留符号；值即 DouZero 编码
  Rank3 = 3, Rank4 = 4, ..., RankA = 14,
  Rank2 = 17,        // ← 2 就是 17
  RankBlackJoker = 20,
  RankRedJoker = 30,
}
```

**注意**：`2` 在**所有层**都是 **17**。大小序 `3 < … < 14 < 17 < 20 < 30` 与 §1.2 同构
（顺子判定只发生在 3–14 区间，该区间新旧编码本就相同）。

### 1.4 牌的形状（强制）

一张牌 = **`{ r, s }`**（R696）：

| 字段 | 含义 |
|------|------|
| `r` | 牌值编码（§1.3）：`3–14` / `17`(=2) / `20`(小王) / `30`(大王) |
| `s` | 花色：`0`♠ `1`♥ `2`♣ `3`♦ `4`王（**两张王都是 `4`**；颜色差异读 `r`） |

规定：

1. `GameSession.hand`、`bottomCards`、`lastPlayedHand.cards`、以及所有 WS 载荷中的
   `cards`/`hand` 字段，**一律是 `Card[]`**；
2. **牌型判定直接读 `r`** —— 没有「还原」这一步，因为**不存在第二套编码**；
3. **任何位置都不得把牌值当成别的域的值使用**（例如把 `r` 当成分数、或自行编造一个编码）。

---

## 2. 发牌

1. 洗牌后依次发牌：**每人 17 张**（共 51 张），余下 **3 张为底牌**；
2. 底牌在叫抢阶段**不对任何玩家可见**（见 v4 主规格 §6.4）；
3. 地主确定后，底牌并入地主手牌（地主共 20 张），且**三家皆可见底牌内容**；
4. 发牌完成后状态由 `init` 进入 `bidding`，并为当前叫抢者挂回合计时器（时长按**行动者治理档**：正常 30s / 连续超时 10s / 托管中 2s，§9.2/§9.3）。

---

## 3. 叫抢地主

采用**一轮叫抢**制（每名玩家**至少**决策一次；触发反抢时首次声称者决策两次），是标准「叫地主 → 抢地主」流程的简化。

### 3.1 流程与计数器

- 每轮**起始座位随机**（`createSession` / `resetBidding` 各摇一次，见 `shared/ddz/game.ts` 的注入式
  `random`），按座位循环顺序，每人**至少**决策一次；若本轮有 ≥2 人声称，**首次声称者**额外获得
  **一次**反抢机会（本轮最后一次）。
- 每次决策为二选一：**抢** 或 **不抢**；
- 计数器定义（**五个都要维护**；后两个是 v1.3 新增）：

| 字段 | 递增时机 | 含义 |
|------|----------|------|
| `grabActions` | **每完成一次决策都 +1**（「抢」与「不抢」**都计入**） | **本轮已完成的决策次数**，用于判定轮次结束 |
| `bidPasses` | 仅「不抢」时 +1 | 本轮「不抢」的次数（**每轮起始清零**） |
| `landlordCandidate` | 仅「抢」时写入**当前决策者** | 最后一次「抢」的人；`-1` 表示本轮尚无 |
| `firstCaller` | 仅**第一次**「抢」时写入**当前决策者**（`firstCaller === -1`） | 本轮**第一条**「抢」的座位；`-1` 表示本轮尚无（**反抢权的唯一依据**） |
| `antiRobGranted` | 反抢**派发**那一刻置 `true` | 本轮反抢权**已派发**（一次性，只置真；收口判据据此取 3 或 4） |

- 每出现一次「抢」，`bidMultiplier` **×2**（初始 1，每轮起始重置为 1）；
- 每次「抢」都会**覆盖** `landlordCandidate`，因此——**最后一次「抢」的玩家成为地主**。

**倍数上限**：一轮最多 **4 次声称**（3 次 + 1 次反抢）；反抢那一抢**同样 ×2**（每次声称无条件 `min(m × 2, 8)`），
但**任何路径都不越过 8** ⇒ 上限仍为 8，`bidMultiplier ∈ {1, 2, 4, 8}`。⚠️ **不要**因决策数上界从 3 变 4 就把上限改成 16（§8.2 依赖此值域）。

> ⚠️ **修复轮订正（2026-09-30）**：本段此前写「第 4 次因 `BID_MULTIPLIER_CAP = 8` **不再加分**」——
> 该机制表述**错**（只对「前 3 拍已 3 次声称」成立；前 3 拍 2 次声称时反抢那一抢把 4 升到 8）。
> 依据：`packages/shared/src/ddz/bid.ts:70` 每次声称**无条件** `Math.min(m * 2, BID_MULTIPLIER_CAP)`。
> **结论（上限 8、值域 `{1,2,4,8}`、「不许改 16」）不变。**

> ⚠️ `grabActions` 的语义必须按上表理解。**若误读为「『抢』的次数」**，则常见局面（1 人抢 + 2 人不抢）下 `grabActions = 1 < 3` 且 `bidPasses = 2 < 3`，轮次**永不结束**；继续决策后 `bidPasses >= 3` 会触发「流局重发」，**把已经抢到的地主丢弃并重发**，`redealCount` 也随之错位。
> 参考实现：`packages/shared/src/ddz/bid.ts` 的 `handleBid()` 无条件 `grabActions++`（即按「决策次数」计），与本节一致。

**另有一个不参与判定的观测字段** `bidPhase.decisions`：每次决策按发生顺序追加
`{ seat, kind, grab }`，`kind` 是**决策发生那一刻**由 `landlordCandidate === -1 ? 'call' : 'rob'`
算出的措辞依据（协议 ⑦）。流局重发时清空。它**只用于展示**，任何判定都不得读它。

### 3.2 结束条件

```
每完成一次决策：grabActions++
if (!antiRobGranted && grabActions === 3 && landlordCandidate !== firstCaller):
    // ① 反抢派发（一次性）：≥2 人声称（candidate ≠ firstCaller）才成立
    antiRobGranted = true
    currentBidder = firstCaller               // 显式指定；不得用 (末位决策者 + 1) % 3
    return
if (grabActions >= (antiRobGranted ? 4 : 3)):   // ② 收口（对决策计数单调 ⇒ 必然终止）
    if (landlordCandidate !== -1):
        地主 = landlordCandidate，进入 playing
    else:                                    // 三家全部「不抢」
        redealCount++
        if (redealCount >= 3):
            // 【第 3 次不再重新发牌】
            地主 = 随机指定一名玩家，进入 playing
        else:
            重新洗牌发牌，重置叫抢状态（bidPasses / grabActions / bidMultiplier / firstCaller /
            antiRobGranted 归位、decisions 清空），起始座位重新摇（回到本节第 1 步）
```

**要点**：

1. **轮次结束的判据是 `grabActions >= (antiRobGranted ? 4 : 3)`**（**对决策计数单调** ⇒ 必然终止）。此后：
   - 若 `landlordCandidate !== -1`（本轮至少有一次「抢」）→ 该玩家为地主；
   - 否则三家全部「不抢」→ 流局。
   **八种 (抢/不抢) 组合的确定结果见片① 设计规格 `2026-09-30-bidding-rules-design.md` §3 的真值表。**
2. 「`redealCount` 达到 3」指的是**第 3 次流局时不再重新发牌**，直接随机指定地主。即实际重新发牌**至多 2 次**。
3. `redealCount` 初值为 0，**跨轮累计**；`bidPasses`/`grabActions`/`bidMultiplier`/`firstCaller`/`antiRobGranted`（与 `decisions`）**每轮起始清零/归位**。
4. **随机指定地主时 `bidMultiplier` 保持 1**（流局已重置），不因流局次数翻倍。

### 3.3 流局后的要求

流局**必须重新洗牌发牌**（手牌与底牌全部改变），而不是沿用原手牌重开叫抢。

### 3.4 进入出牌阶段

地主确定时，**在同一状态转移内**完成：

1. `state` 置为 `playing`；
2. **`landlord.hand = sort([...landlord.hand, ...bottomCards])`** —— 地主手牌必须为 **20 张**（编码见 §1.4）；
3. **`bidPhase.landlordCandidate = landlordIdx`** —— **随机指定地主的路径同样必须写入**。这是「谁是地主」的**唯一来源**，客户端与机器人都只能从这里判断（另见 v4 主规格 §4.2 的 `PlayerView.landlordSeat`）；
4. 将玩家的 `isLandlord` 置位（仅地主为 `true`）；
5. `bottomCards` 字段**保留不清空**，供可见性裁剪（主规格 §6.4）使用；
6. `currentPlayer` 置为地主座位；
7. **`lastPlayedHand` 置为 `null`、`lastPlayerIdx` 置为 `-1`** —— 地主首出不受跟牌约束；
8. `version + 1`（主规格 §3.2 规定每次状态转移 +1；§6.5 的 `baseVersion` CAS 依赖它）；
9. 按**下一行动者**（地主）的治理档重挂回合计时器（§9.2/§9.3）。

---

## 4. 牌型定义

共 **14** 种合法牌型。`keyRank` 为比较用的关键点数；顺子类取**最小**点数。

| 牌型 | 组成 | 张数 | keyRank | `length` 单位 |
|------|------|------|---------|---------------|
| 单张 | 任意 1 张 | 1 | 该张点数 | 0 |
| 对子 | 同点数 ×2 | 2 | 该点数 | 0 |
| 三张 | 同点数 ×3 | 3 | 该点数 | 0 |
| 三带一 | 三张 + 1 张单牌 | 4 | 三张的点数 | 0 |
| 三带二 | 三张 + 1 个对子 | 5 | 三张的点数 | 0 |
| 顺子 | ≥5 张**连续**单张 | ≥5 | 最小点数 | **张数** |
| 连对 | ≥3 组**连续**对子 | ≥6 且为偶数 | 最小点数 | **对子组数** |
| 飞机 | ≥2 组**连续**三张 | ≥6 且为 3 的倍数 | 最小点数 | **三张组数** |
| 飞机带单 | 飞机主体 + `n` 张翅膀（每个非主体点数最多 2 张，可含对子） | 三张组数 ×4 | 最小三张点数 | **三张组数** |
| 飞机带对 | 飞机主体 + `n` 个**互不同点数**的对子 | 三张组数 ×5 | 最小三张点数 | **三张组数** |
| 四带二 | 四张 + 2 张单牌，或四张 + 1 个对子 | 6 | 四张的点数 | 0 |
| 四带两对 | 四张 + 2 个对子 | 8 | 四张的点数 | 0 |
| 炸弹 | 同点数 ×4 | 4 | 该点数 | 0 |
| 王炸 | 小王 + 大王 | 2 | 不参与比较（见 §5） | 0 |

### 4.1 `length` 的单位（强制）

顺子类的 `length` **单位不统一**，必须按上表最后一列取值，**比较时单位必须一致**：

- **顺子 → 张数**（如 `34567` 的 `length = 5`）
- **连对 → 对子组数**（如 `334455` 的 `length = 3`，**不是 6**）
- **飞机 / 飞机带单 / 飞机带对 → 三张组数**（如 `333444` 的 `length = 2`）
- 其余牌型 → `0`

> ⚠️ 两种实现若对连对选了不同单位（`6 张` vs `3 对`），比较会**静默出错且测试看不出来**。参考实现：`rule.ts:127`（顺子取张数）、`:131`（连对取组数）、`:116/119/122`（飞机取组数）。

### 4.2 连续性与带牌约束

**主体约束**：顺子、连对、飞机主体，**一律不得包含 `2`、小王、大王**。即点数必须落在 `3…A` 区间内且连续。

**带牌（翅膀）约束**——本规格采用**宽松派**规则集：**除顺子类主体外，一切带牌均允许包含 `2` 与王。**

| 带牌类型 | 约束 |
|----------|------|
| 三带一 / 三带二 的带牌 | 允许为 `2` 或王 |
| 四带二 / 四带两对 的带牌 | 允许为 `2` 或王 |
| 飞机带单 的翅膀 | 允许为 `2` 或王；`n` 张翅膀中，每个非主体点数最多 2 张（对子可当两张单牌）；不得出 4 张同点 |
| 飞机带对 的翅膀 | 允许为 `2` 或王；须为 `n` 个**互不同点数**的对子（不得用三张/炸弹充数） |

规则要点：

1. **只有顺子类主体排除 `2` 与王；带牌一律不排除** —— 本规格取此规则集，全表统一、无例外；
2. 翅膀**不得与飞机主体同点数**（同点数会使该点数计数变为 4，牌型不再成立）；
3. 用王炸（小王 + 大王）充当飞机带单的两张翅膀**合法**，此时该牌组的牌型是「飞机带单」**而非「王炸」，不计入 `bombCount`**；
4. 翅膀张数不足或结构不符为非法牌型，返回 `13006`；**4 三张特判**（恰 4 个三张、其中 3 个连续时，剩下那组三张当翅膀）合法，比较点数取**主体起点**；
5. **带牌结构校验同样约束机器人服务产出的动作**（见 §11 末行）。game-service 拒绝机器人动作时，必须按 v4 主规格 §9.3 回退规则引擎，**不得直接 pass**。

> **变更记录**：v1.0 曾采用严格派（飞机翅膀禁止 `2` 与王）；v1.1 起改为**宽松派**，与三带/四带保持统一。
> **v1.2（2026-10-17）**：对齐 DouZero 生成器 —— 飞机带单允许对子/混合翅膀，并支持 4 三张特判；`3333+4444` 的四带两对与检测器怪癖仍**不支持**。
>
> `[已实现]` 当前实现与本节一致：`rule.ts` 用 `a.ones.length + 2 * a.pairs.length === planeLen`（带单）与 `a.pairs.length === planeLen`（带对）校验翅膀**结构**，不限制点数；4 三张特判在 4 个三张、12 张牌时按连续 3 组主体解析。实测：`333444 + 2 + J` 合法、`333444 + 小王 + 大王` 合法（王炸作翅膀，不计入炸弹数）、`333444 + 22 + 66` 合法、`333444 + 55` **合法**（对子当两张单翼）、`333444 + 22` 非法、`333444 + 3 + 5`（翅膀与主体同点数）非法、`333444555 + 777` 合法（4 三张特判）、`3333 + 4444` 非法。

### 4.3 非法牌型

不满足上表任一组合的牌组为**非法**，服务端必须拒绝该次出牌，返回错误码 `13006`。

### 4.4 好友房牌型规则（`ddzHandRules`，2026-12-22）

好友房创建时（仅 `mode='practice'` + `gameType='doudizhu'`，3 人/2 人共用）可提交稀疏覆盖
`ddzHandRules`（独立于计分规则 `ddzRules`；字段名不得叫 `rules`）。服务端合并默认并冻结
房间快照，默认值恒等于本节 §4 标准规则，旧房/无快照路径逐字不变：

| 字段 | 默认 | 含义 |
|---|---|---|
| `trioWithSingleEnabled` | `true` | 三带一 |
| `trioWithPairEnabled` | `true` | 三带二 |
| `airplaneWithWingsEnabled` | `true` | 飞机带单/带对（含 4 三张特判）；裸飞机不受影响 |
| `fourWithTwoEnabled` | `true` | 6 张四带二总开关 |
| `fourWithTwoPairKickerAllowed` | `true` | 四带二的两张带牌可同点成对（仅 `fourWithTwoEnabled=true` 时生效） |
| `fourWithTwoPairsEnabled` | `true` | 8 张四带两对 |
| `straightMinLength` | `5` | 顺子最少张数（整数 3..12） |
| `pairStraightMinLength` | `3` | 连对最少对子组数（整数 2..12） |

- 被关闭的牌型解析为非法（`13006`）；牌型比较仍按 §5 不变（同牌型、同 `length` 才能互压）。
- 炸弹/王炸/单张/对子/三张/裸飞机始终合法；顺子/连对主体仍不含 2 与王；带牌宽松约束不变。
- 客户端提示/本地合法性/牌型播报读取对局视图 `ddzHandRules` 快照并调用 protocol 规则函数，
  不写死规则常量；旧视图缺字段回落标准规则。

---

## 5. 牌型比较

设 `new` 为待出牌组，`last` 为当前待跟牌组（`lastPlayedHand`）：

```
1. last 为王炸                     → 不可压
2. new 为王炸                      → 可以压过一切
3. new 为炸弹 且 last 非炸弹        → 可以压过
4. new 与 last 牌型不同             → 不可压
5. new 与 last 为顺子类（顺子/连对/飞机/飞机带单/飞机带对）
   且 length 不同                   → 不可压
6. 其余情况                        → new.keyRank > last.keyRank 则可压
```

**要点**：

- 第 1 条必须先于第 2 条判断，二者互斥。
  **注**：当前实现（`rule.ts:171`）先判第 2 条，因此对输入 `(new=王炸, last=王炸)` 会返回 `true`，与本规格相反。**该输入在一副牌下不可达**（牌堆只有一个小王与一个大王），故为纯理论分歧，不构成实现缺陷。
- **炸弹之间**按点数比较（走第 6 条）；**王炸不可被压**。
- 王炸**不参与 `keyRank` 比较**；实现可置任意值（当前实现置 `RankRedJoker`）。
- **比较一律使用 `Card.r`**（§1.3 的唯一编码），不得引入任何第二套换算。
- 第 5 条的 `length` 必须来自 `lastPlayedHand.length` **持久化字段**，不得重新解析 `cards` 反推（见 §6.1 第 5 步），**且单位必须一致**（§4.1）。

### 5.1 首出

`lastPlayedHand === null` 时，任意合法牌型均可出。

---

## 6. 出牌与过牌轮转

### 6.1 出牌

1. 校验出牌者是当前回合玩家（`playerIdx === currentPlayer`），否则返回 `12003`；
2. 校验所出牌张**均在该玩家手牌中**（按点数逐个核销），否则返回 `13001`；
3. 校验牌型合法（§4）且可压过 `lastPlayedHand`（§5），**除首出（`lastPlayedHand === null`）外**；不合法返回 `13006`；
4. 从手牌移除所出牌张；
5. **记录 `lastPlayedHand = { cards, type: HandType, keyRank: Rank, length: number }`**，`lastPlayerIdx = playerIdx`；
   - `keyRank` 取所出牌的**点数**（`Card.r`；§1.3 的唯一编码，`2` = 17）
   - `length` 按 §4.1 的**单位规定**取值
   - 该结构属于**规则态**（跟牌目标 / 过牌合法性 / 不变式 1、3），**永不出站**（主规格 §6.4）

   > ⚠️ **出站面另有一个派生投影**：`PlayerView.recentActions`（窗口 2、旧→新、「不出」占一手），
   > 由 `actionLog` 投影而来（协议 ④），**只用于展示**。上面的两个字段仍是**规则态**、永不出站。

6. 若为炸弹或王炸，`bombCount` +1；
7. **若出牌者为地主，`landlordPlays` +1；否则 `farmerPlays` +1**（用于 §8.3 的春天判定）；
8. `consecutivePasses` 归零；
9. 回合移交下一位：`currentPlayer = (playerIdx + 1) % 3`；
10. **`version + 1`**（主规格 §3.2；§6.5 的 `baseVersion` CAS 依赖）；
11. 校验 §6.3 的全部不变式，然后按**下一行动者**的治理档重挂回合计时器（§9.2/§9.3）。

### 6.2 过牌

1. 校验是当前回合玩家，否则返回 `12003`；
2. **校验 `lastPlayedHand !== null`** —— 首出（无人出过牌）时**任何人都不能过牌**；
3. **校验该玩家不是 `lastPlayerIdx`** —— 最后出牌者不能过牌；
   - 第 2、3 条缺一不可：若只有第 3 条，开局 `lastPlayerIdx === -1` 会使约束对所有人失效。
   - （修好 §6.3 不变式后，第 3 条成为**冗余的防御性校验**——`lastPlayedHand !== null` 已蕴含 `currentPlayer !== lastPlayerIdx`。保留它是为了纵深防御，**但它不是唯一防线**。）
   - 违反返回 `13001`。
4. `consecutivePasses` +1；
5. 若 `consecutivePasses >= 2`（其余两家均过牌）：
   - `lastPlayedHand` 置为 `null`；
   - `currentPlayer` 回到 `lastPlayerIdx`（最后出牌者重新首出）；
   - `consecutivePasses` 归零；
6. 否则回合移交下一位；
7. **`version + 1`**（主规格 §3.2）；
8. 校验 §6.3 的全部不变式，然后按**下一行动者**的治理档重挂回合计时器（§9.2/§9.3）。

### 6.3 状态不变式

以下不变式在任何状态转移**之后**都必须成立，建议在服务端以断言保护：

1. **`lastPlayedHand !== null` 蕴含 `currentPlayer !== lastPlayerIdx`**
   （等价形式：`currentPlayer === lastPlayerIdx` 蕴含 `lastPlayedHand === null`）
2. `currentPlayer ∈ {0, 1, 2}` —— **任何路径都不得写出 `currentPlayer = -1`**
3. **`lastPlayedHand === null` 时，`consecutivePasses` 必须为 0**
4. `state === 'playing'` 时，若某玩家手牌为 0，则对局必须已结束（§7）

> **不变式 1 的方向必须照上式**。它在**每一墩结束时**的正确取值是：两家过牌后 `lastPlayedHand = null` 且 `currentPlayer === lastPlayerIdx`（§6.2 第 5 步）——这正是「`lastPlayedHand === null`」那一侧，**不违反**不变式。
> 反过来写成「`currentPlayer === lastPlayerIdx` 蕴含 `lastPlayedHand !== null`」则与 §6.2 第 5 步**直接互斥**，正常路径每墩都会违反。
> 不变式 1 同时是 §9.1 第 ④ 步「最后出牌者可以过牌」的形式化前提。

---

## 7. 胜负判定

| 结果 | 条件 |
|------|------|
| **地主胜** | 地主手牌为 0 |
| **农民胜** | **任一名**农民手牌为 0 |

- 农民是**团队**：任一农民出完牌即农民方获胜，**不要求两名农民都出完**。两名农民同时获胜、各自结算同一数值（§8.4）。
- 判定成立的**同一状态转移内**必须：
  1. 置 `state = 'ended'`、`finishedAt = now`；
  2. **停止一切回合推进，清除计时器**；
  3. **`version + 1`**；
  4. 触发结算（§8）；
  5. 此后该房间的任何出牌/过牌请求返回 `13005`。
- `ended` 状态下 `turnDeadlineAt` 不再更新（取值保留最后一回合的值即可）。

---

## 8. 结算与倍数

### 8.1 底分

`baseScore` **无代码缺省**：建房/匹配省略时取档位表的**数值最小档**（当前种子 = 15），取值由房间决定（主规格 §3.1 `Room.baseScore`）。

**接口要求**：`baseScore` 必须由 game-service 在开局时从 Room 写入 **`GameSession.baseScore`**，`settleGame()` 读该字段并写入 `SettlementResult`，**不得硬编码**。
（取值链路已闭环：§3.1 `Room.baseScore` → §4.2 `StartGameRequest.baseScore` → §3.2 `GameSession.baseScore` → `settle.ts`。）

### 8.2 倍数合成

```
倍数 = bidMultiplier × 2^bombCount × 春天倍数
```

- `bidMultiplier`：叫抢阶段每次「抢」×2，初始 1，**上限 8**（§3.1）；
- `bombCount`：本局打出的炸弹与王炸总数，**每个 ×2**；
- `春天倍数`：见 §8.3。

**炸弹与叫抢倍数之间必须是乘法关系。**

**总倍数不设上限**：一副牌最多 13 个炸弹，理论最大倍数 `8 × 2^13 × 4 = 262144`。若产品需要「总倍数封顶」变体，须在此显式规定。

### 8.3 春天

| 名称 | 条件 | 效果 |
|------|------|------|
| 春天 | 地主胜，且**两名农民均未出过任何牌**（`farmerPlays === 0`） | 倍数 ×2 |
| 反春天 | 农民胜，且**地主仅出过一手牌**（`landlordPlays === 1`） | 倍数 ×2 |

计数规则见 §6.1 第 7 步。

### 8.4 分数变动

| 结果 | 地主 | 每名农民 |
|------|------|----------|
| 地主胜 | `+ baseScore × 倍数 × 2` | `− baseScore × 倍数` |
| 农民胜 | `− baseScore × 倍数 × 2` | `+ baseScore × 倍数` |

- 地主的得失为**每名**农民的 **2 倍**（一打二）；两名农民各结算同一数值。
- **分数必须守恒**：地主变动 + 两名农民变动之和 = 0。

> 实现时注意区分「底分」（`baseScore`）与「单家得失」（`baseScore × 倍数`）—— `settle.ts:35` 的局部变量已按此命名为 `unitScore`（`unitScore = session.baseScore * multiplier`）。

### 8.5 结算结果结构

```ts
interface SettlementResult {
  roomCode: string;
  baseScore: number;            // 底分
  winner: 'landlord' | 'farmer';
  landlordSeat: number;         // 地主座位号（3 人局恒为单值；保留 seat 语义，不用数组下标）
  farmerSeats: number[];
  multiplier: number;           // §8.2 合成结果
  spring: 'none' | 'spring' | 'anti-spring';   // 春天是否生效，供客户端展示
  landlordScoreChange: number;
  farmerScoreChange: number;
}
```

**同一结构不得有多套形状**：主规格 §6.3 的 `game.settlement` 载荷、主规格 §4.4 的 pub/sub `game.ended` 载荷、本节的 `SettlementResult` **必须共用这一个定义**。

---

## 9. 超时行为

回合时限按**行动者座位**的治理档取值：正常 **30 000 ms**、连续超时（`timeoutCount > 0`）**10 000 ms**、
托管中（`trustee === true`）**2 000 ms**，由服务端（game-service）计时（§9.3）。机器人座位不参与治理，
恒按正常档 **30 000 ms**。

### 9.1 超时后的自动行为

| 阶段 | 超时后自动行为 | **替谁决策** |
|------|----------------|--------------|
| **叫抢** | 视为**不抢** | **`bidPhase.currentBidder`** |
| **出牌** | 见下方四步 | `currentPlayer` |

> ⚠️ **叫抢阶段的行动者不是 `currentPlayer`。** 叫抢期间 `currentPlayer` **从不被更新**（保持 `createSession` 置的 0，直到 `finalizeBidding` 才写入）。因此：
> **叫抢超时必须用 `bidPhase.currentBidder` 定位玩家；用 `currentPlayer` 会把非 0 号叫抢者的超时误当成 0 号的决策。**

**出牌阶段超时的可执行定义**：

```
若 lastPlayedHand !== null（跟牌）:
    ① 尝试同牌型、同 length 的【最小】可压牌
       带牌取手中点数最小的合法组合（三带一/三带二/四带二同理）
    ② 若 last 不是王炸：再尝试【最小】炸弹
    ③ 若 last 不是王炸：再尝试王炸
    ④ 均无 → 过牌（此时 lastPlayedHand !== null 且 lastPlayerIdx !== currentPlayer，过牌合法）
否则（lastPlayedHand === null，首出）:
    打出【手牌中点数最小的单张】
```

**为什么必须有 ④ 与「首出」分支**：最后出牌者不能过牌（§6.2），若首出超时也强行过牌，将因规则拒绝而使对局**卡死**。「点数最小的单张」永远合法，因此首出分支保证超时动作**一定可执行**。

- 超时动作与人类动作**走同一条校验链**，同样推进 `version`、同样重挂计时器、同样受 §6.3 不变式约束；
- 超时动作导致的胜负判定与正常出牌一致（§7）。

### 9.2 计时器要求

1. **开局发牌完成即挂**首个叫抢计时器（不得等到第一次操作之后）；
2. **每次回合转移后必须重挂**当前回合玩家的计时器（时长按**行动者治理档**，§9.3）——包括超时动作本身；
3. **重挂前必须先清除旧句柄**：同一房间在任一时刻**至多只有一个活动计时器**；
4. 对局结束（§7）必须**清除**计时器，且不再重挂；
5. `GameSession` 必须暴露 `turnDeadlineAt`（毫秒时间戳，= 回合开始时刻 + 行动者档位时长：正常 30000 / 连续超时 10000 / 托管 2000；机器人座位恒按正常档），供客户端显示倒计时与断线重连恢复。
   **`game.current_turn` 的 `timeoutMs` 应由服务端按 `max(0, turnDeadlineAt − 服务端 now)` 计算**，客户端倒计时以 `turnDeadlineAt` 为准。
6. **治理态变更不算回合转移**：非行动者开关托管、手动开启的托管关闭等**不重挂** timer、不重算 `turnDeadlineAt`；行动者回合中被置托管的收缩、**自动托管取消的 accel 重排**、重连清托管的按基线重排，见 §9.3 的例外语义。

### 9.3 挂机治理（超时加速与自动托管）

> 挂机治理片（2026-10-17）。**每个真人座位**一份治理态（`timeoutCount` 连续超时次数 / `trustee` 是否托管）；
> **机器人座位豁免**——不计数、不托管、`PlayerView.trustees` 对应位恒 `false`。数据面（`trustees` 三元组、
> `game.trustee` 消息与 `via` 判别位）见主规格 §4.2/§6.3。

```
normal(30s) ──超时──▶ accelerated(10s)〔timeoutCount=1〕──超时──▶ accelerated(10s)〔=2〕──超时──▶ trustee(2s)〔≥3〕
回合消耗型动作成功（bid / play / pass，手动）──▶ normal(30s)〔timeoutCount 清零〕
手动取消「自动托管」（count ≥ after）──▶ 解除 trustee + count 清零；行动者本轮重排到 accel(10s)
手动取消「手动开启的托管」/ 重连 / 回桌 ──▶ 解除 trustee〔timeoutCount 保留——封「刷 off / 刷新页面续命」旁路〕
显式弃局（在局 leave）──▶ trustee（0 门槛）
```

- **三档时长**（按**行动者座位**的治理态；叫抢与出牌两阶段同效，`turnDeadlineAt` 同源重算）：
  `trustee === true` ⇒ **2 000 ms**；否则 `timeoutCount > 0` ⇒ **10 000 ms**；否则 ⇒ **30 000 ms**。
- **3 次阈值**：超时且自动动作**成功** ⇒ `timeoutCount += 1`；`timeoutCount >= 3` ⇒ `trustee = true`
  （阈值用 `>=`；超时动作抛错的分支**不计数**）。
- **复位规则**：只有**手动**回合消耗型动作（`game.bid` / `game.play` / `game.pass`）**成功** ⇒
  `trustee = false` + `timeoutCount = 0`；超时链生成的自动动作**不复位**（否则 3 次阈值永远达不到）。
  另有 C4′：手动取消**自动托管**也会清零（见下方例外语义）。计数在**对局内**有效（房间一局制，无跨局）。
- **例外语义**（同一个 `{on:false}` 因来源不同而 timer 处理不同——`via: 'manual' | 'reconnect' | 'abandon'`）：
  - **手动开托管**（`via='manual'`，`on:true`）：若本人是当前行动者，重排且
    `turnDeadlineAt = now + max(0, min(旧剩余, 2 000))`（**只缩不延**，clamp 非负）；非行动者 ⇒ timer 与 deadline 均不动。
  - **手动关托管**（`via='manual'`，`on:false`）按阈值分两档：
    - **自动托管**（`timeoutCount >= after`）⇒ 解除 `trustee` + `timeoutCount = 0`；若本人是当前行动者，
      本轮 timer **重排到 accel 档（10 000 ms）**（旧短计时器被清除，不会抢先自动出牌）；
      非行动者 ⇒ timer 与 deadline 均不动，下一回合按 count=0 走 normal。
    - **手动开启的托管**（阈值未到）⇒ 只清 `trustee`、`timeoutCount` 保留；**本轮不重排、不重算**
      （仍按原短延时自动走一次——防续命）。
  - **重连 / 回桌**（`via='reconnect'`，两条入口：`game.reconnect` 与在局 `room.join`）⇒ 解除 trustee 且
    **不清** `timeoutCount`；仅当 trustee 实际 `true→false` **且本人恰是当前行动者** ⇒ 按 `timeoutCount` 基线
    重排一次并同批重算 deadline（`>0` ⇒ 10 000，否则 30 000）。非托管者的反复 `room.join` **不得**重置 timer。
  - **显式弃局**（在局 `room.leave`，`via='abandon'`）⇒ 立即置 `trustee = true`（0 门槛）；重连/回桌可拿回控制。
- 托管期间的自动动作 = **与超时链同一个决策函数**（§9.1 的四步），不另写第二套。
- 时长是三档**生产默认**；测试以 env 注入短值（`GAME_TURN_TIMEOUT_MS` / `GAME_TURN_TIMEOUT_ACCEL_MS` /
  `GAME_TRUSTEE_DELAY_MS` / `GAME_TRUSTEE_AFTER`），不进配置中心。

---

## 10. 牌的形状与编码

**全系统只有一套编码**（§1.3）：DouZero。`2` 在所有层都是 **17**。

> ⚠️ **2026-09-20 变更（R695）**：本节此前描述的是**两套编码之间的映射** ——
> `packages/protocol/src/codec.ts` 的 `toInternalRank()` / `toDouZero()`。
> 那两个函数**已删除**：没有第二套编码，也就没有映射可言。
> `Rank` 枚举只保留符号，其值即 DouZero 编码。

牌的形状（`{ r, s }`）见 §1.4。仓库内的 DouZero 服务使用同一套编码
（`douzero/src/game.py`、`server.py`）。

---

## 11. 实现现状对照

| 规则 | 状态 |
|------|------|
| 54 张牌堆、17×3 + 3 底牌 | `[已实现]` |
| 点数大小（DouZero 编码，§1.3 唯一） | `[已实现]` |
| 14 种牌型识别 | `[已实现]`（判定优先级正确：`3333` 判为炸弹而非三带一） |
| **好友房牌型规则（`ddzHandRules`）** | `[已实现]`（§4.4；protocol 规则感知 `parseHand`/autoplay、room/game 快照、robot 自检、客户端提示/表单统一走快照；默认等于标准规则） |
| 顺子/连对/飞机主体不含 2 与王 | `[已实现]`（`isContinuous` 已拦截主体） |
| **带牌/翅膀允许 2 与王，且翅膀结构已校验** | `[已实现]`（宽松派；`a.ones.length` / `a.pairs.length` 已校验翅膀结构） |
| 牌型比较 | `[已实现]`（决策顺序**等价**；唯一分歧输入 `(王炸, 王炸)` 在一副牌下不可达） |
| 出牌轮转、两家过牌后回到最后出牌者 | `[已实现]` |
| 春天计数递增（§6.1 第 7 步） | `[已实现]`（`shared/src/ddz/play.ts:97-98` 已统计） |
| 叫抢一轮（起始座位随机 + 一次反抢，决策数上界 4）、最后一次「抢」者为地主 | `[已实现]`（探针：a抢 b不抢 c抢 → 2 人声称 ⇒ 反抢帧派回 a；a 不抢（第 4 拍）⇒ 地主 c、倍数 4） |
| `redealCount` 达 3 时不再发牌 | `[已实现]`（`shared/src/ddz/bid.ts:47-52`：第 3 次流局不再重发、随机指定地主；`bid.test.ts:200-212`） |
| **春天 / 反春天** | `[已实现]`（`shared/src/ddz/settle.ts:27-28,63-64` 的 `resolveSpring()`；`settle.test.ts:72,78`） |
| **`turnDeadlineAt` 字段** | `[已实现]`（`shared/src/ddz/types.ts:67` **必填** + `protocol/src/views.ts:66` ⇒ 客户端可显示倒计时） |
| **牌值映射单一真源** | `[已实现]`（映射唯一实现在 `protocol/src/codec.ts`；`ddz/game.ts`/`ddz/play.ts` 均引用它；旧 `robot-service` 的 `getAllCards()` **已删除** —— C7/`a0ebda6`，全仓生产代码 0 命中） |
| **机器人服务产出的动作合法性** | `[已实现]`（DouZero 侧仍可能产出玩法/当前规则判非法的动作；`robot-service/src/robot/bot.player.ts` 已增加牌型/压牌自检：不在手 / 牌型非法 / 压不过 / 首出空 pass 均按 `douzero_invalid_cards` 回落规则引擎；`game-service/src/game/game.service.ts` 仍在**同一次转移内**权威校验并回退规则引擎重决策 —— §9.4 逐字「动作被规则拒绝 ⇒ 必须回退规则引擎重决策，不得直接 pass」⇒ **不再「白送回合」**） |

### 11.1 错误码映射

| 拒绝原因 | 错误码 |
|----------|--------|
| 非当前回合玩家操作（出牌/过牌） | `12003` |
| **非当前叫抢者决策**（`playerId !== bidPhase.currentBidder`） | `12003` |
| **`state !== 'bidding'` 时收到 `game.bid`** | `13001`（若采用主规格 `13009`「对局尚未开始」，需在此同步） |
| 牌型非法 / 压不过上一手 | `13006` |
| 首出过牌、最后出牌者过牌、牌不在手中 | `13001` |
| 对局已结束（`ended`）后操作 | `13005` |

错误码定义见主规格 §11.2。


---

## 12. 二人斗地主（竞技版 · 21 张让牌）

> 实现：`packages/shared/src/ddz2/`（纯规则）、`game-service/src/games/ddz2/`（runtime/视图）。
> 配置键：`game.doudizhu.twoPlayerEnabled`（严格 boolean，默认 false）。
> 对局视图：`Ddz2PlayerView`（`gameType:'doudizhu'`, `playerCount:2`）；对局记录独立两表 `game_records_ddz2p*`。

### 12.1 牌与发牌

- 54 张标准牌（不分花色）；每人 **21 张** + **3 张暗置地主牌** + **9 张废牌**（42+3+9=54）。
- 3 张地主牌在 init/叫抢阶段对双方不可见；地主确定后（`state === 'playing'` / `ended`）视图公开为 `bottomCards` 3 张（与三人版一致，2026-12-17 用户裁决）；9 张废牌全程不可见，`state === 'ended'` 后公开为 `deadCards` 9 张。
- 发牌手牌按 `compareCards` 排序；`initialHands` 保存 21×2 冻结快照，流局重发覆盖。

### 12.2 抢地主

- 随机起始座位；双方轮流选择「抢」或「不抢」（`bidPhase.kind = 'rob'`）。
- 「抢」：自己成为地主候选，`grabCount += 1`，`letCount = grabCount`，`bidMultiplier = 1 + grabCount`；`grabCount = 5` 立即结束，否则轮到对手。
- 「不抢」：若已有候选 ⇒ 候选人为地主并结束；若尚无候选且双方都已不抢 ⇒ 流局重发（重新洗牌、重摇起始座位，`landlordCandidate=-1, grabCount=0, letCount=0, bidMultiplier=1, decisions=[]`，`redealCount` 累计）；第 3 次流局随机指定地主（`letCount=0, bidMultiplier=1, decisions=[]`）。
- 超时/托管视为「不抢」。
- 确定地主时：3 张地主牌并入地主手牌排序为 **24 张**；进入 `playing`，地主先出，`lastPlayedHand=null`。

### 12.3 出牌与胜负

- 牌型与比较完全同 §4/§5（14 种牌型、炸弹、王炸、顺子类限制等），复用 `rule.ts`；好友房 `ddzHandRules` 牌型规则快照与 3 人共用同一份（默认标准规则）。
- 地主先出；轮流出牌；领出不能过牌；对手过牌即结束一墩（`lastPlayedHand=null`、`currentPlayer=lastPlayerIdx`），最后出牌者重新领出。
- **地主胜**：地主出完 24 张（手牌为空）。
- **农民胜**：农民剩余手牌数 ≤ `letCount`（即已出牌数 ≥ 21 − 让牌数）时立即获胜。
- 每次成功出牌后立即判定胜负；终局停止计时器。

### 12.4 结算

- `multiplier = bidMultiplier × 2^bombCount × springMultiplier`。
- `unitScore = baseScore × multiplier`；1v1 零和：地主胜 `landlord=+unitScore, farmer=-unitScore`；农民胜相反。
- 春天：地主胜且 `farmerPlays === 0`（×2）；反春：农民胜且 `landlordPlays === 1`（×2）。
- 结算复用九键 `DdzSettlementResult`（`farmerSeats` 长度 1，恰为非地主座）。

### 12.5 超时 / 托管 / 机器人 / 记牌器

- 叫抢超时 = 不抢；出牌超时 = 与 §9.1 相同四步（最小同型可压 → 最小炸弹 → 王炸 → 过牌；首出最小单张）；托管共用 `decideDdz2AutoAction`；超时/托管自动动作读取会话 `ddzHandRules` 快照，不产出被禁牌型。
- 2 人场**不补机器人**、**不开记牌器**（`capabilitiesFor('doudizhu', 2)`：`bots=false, cardCounter=false`）。
- 旧客户端入 2 人房：REST/WS `room.join` 须带 `playerCount:2`，否则 `12012` 不占座。
