# 麻将牌桌微乐风座位卡 + 玩家信息卡 + 麻将战绩接口 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把麻将牌桌改造成微乐风（方形圆角头像 + 金币、单字角标、木框桌沿、手牌放大 108→120），点座位头像弹出玩家信息卡（头像/昵称/金币/关系/本局状态/麻将战绩），并新增 `GET /api/players/:userId/mahjong-stats` 只读统计接口。

**Architecture:** 纯客户端展示层改动（`MahjongSeatChip` / `MahjongSeatInfoCard` / `MahjongBoard` / `mahjong-layout-v21` / store / rest）+ 一条只读 HTTP 聚合接口（api-gateway → user-service 查 `game_record_players_mahjong`）。Board 保持哑组件（只收 props、只 emit）；取数与缓存在 store，由 `table.vue` 接线。无 DB 迁移、无新依赖、无新素材。

**Tech Stack:** Vue 3 + uni-app（H5 / mp-weixin / App）、Pinia、Vitest + @vue/test-utils（jsdom）、NestJS（api-gateway / user-service）、TypeScript。

**Spec:** `docs/superpowers/specs/2027-01-01-mahjong-table-weile-seat-and-player-info-design.md`（执行前先读；本文与 spec 冲突时以 spec 为准，但 D4/D5 已按计划阶段几何复核更新）

## Global Constraints

- 只做麻将：`apps/client/src/components/table/mahjong/*`、`mahjong-layout-v21.ts`、`stores/game.ts`、`net/rest.ts`、`pages/table/table.vue`、`styles/uni.scss`、`packages/api-gateway`、`packages/user-service` 与相关测试/文档。DDZ / PDK 牌桌不动。
- 不做真 3D / WebGL / 透视；不引入新 npm 依赖；不新增图片 / 音频素材（素材预算不变）；无 DB 迁移。
- 样式纪律：色值只用 `uni.scss` 令牌（禁止裸 hex / 裸 rgb）；禁止裸 `1px`（一律 `$ftl-hairline`）；尺寸用设计像素 + `calc(<n>px * var(--mj-u, 1) * var(--mj-hs, 1))`；禁 `rpx/em/rem/vw/vh`；`line-height` 无单位。
- 牌桌区（`apps/client/src/components/**` + `apps/client/src/pages/table/**`）禁止 `setTimeout` / `setInterval`；本片默认不加动画（若加须遵守 `animations.scss` 纪律 + `prefers-reduced-motion`）。
- `MahjongBoard` 只能收 props / 只 emit，不得 import store 或发网络请求（类型 import 允许）。
- 协议红线：任何出站 / 展示不得带 `isRobot`，不得让机器人与零局真人在 UI 上可区分（信息卡不显示 ID；所有座位统一拉统计，`seat-N` 返回 0 局）。
- 玩家信息卡：不显示玩家 ID 行；战绩口径 = 全量麻将对局 + 净胜（`score_change > 0 AND NOT burn 含该座`）；胜率 = `wins/games` 四舍五入整数百分比。
- 每次提交信息结尾附：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 验证命令：单测 `pnpm -C apps/client exec vitest run test/<file>.test.ts`；客户端全量 `pnpm -C apps/client test` + `pnpm -C apps/client run lint`；服务端 `pnpm -C packages/user-service test`、`pnpm -C packages/api-gateway test`。

## Review Focus

1. **机器人与零局新玩家不可区分**：`seat-N` / 查无此人 ⇒ `{games:0,wins:0,maxFan:null}`；信息卡同显示「0 / — / —」且无「重试」死按钮（Task 4/5/7/11/12）。
2. **在途请求乱序 / 换房**：`reset()` 或新请求之后旧响应返回，不得写回 `playerStats`（Task 7 的 seq 测试）。
3. **请求永不 settle / 失败后重开卡片**：`loading` 状态重开必须重发（不死卡「…」）；`error` 重试按钮只在有真实 `id` 时出现（Task 7/11/12）。
4. **极端金额与 0 局**：99999999 → `1.00亿`、`-0` → `0`、`games=0` 不出现 `NaN%`（Task 1/2/11）。
5. **结算揭示瞬间信息卡仍开着**：`settlementRevealed` watcher 同步关闭；揭示后不可新开（Task 12）。
6. **新几何在 844×390 / 1800×1100 / 2 人场**：测试侧用返回 rects 独立重算重叠与越界（不只信 `l.checks`）（Task 8）。

---

## File Structure

- 新增 `apps/client/src/game/amount-format.ts` — 金币紧凑金额纯函数。
- 新增 `apps/client/src/game/seat-stats.ts` — 战绩类型 + 展示格式化纯函数。
- 新增 `apps/client/src/game/mahjong-info-anchor.ts` — 信息卡锚点纯函数 + 卡尺寸常量。
- 新增 `apps/client/src/components/table/mahjong/MahjongSeatInfoCard.vue` — 信息卡哑组件。
- 重写 `apps/client/src/components/table/mahjong/MahjongSeatChip.vue` — 头像 + 金币条。
- 修改 `apps/client/src/components/table/mahjong/MahjongBoard.vue` — 角标 / 桌沿 / 座位点击 / 信息卡 / 新 props & emit。
- 修改 `apps/client/src/game/mahjong-layout-v21.ts` — token / 座位 / 角标 / hubCy / sideBackTop。
- 修改 `apps/client/src/uni.scss` — `$ftl-color-mj-wood*`（不删旧 mj 花色/角标令牌）。
- 修改 `apps/client/src/stores/game.ts` — `seatIds` / `playerStats` / seq / `fetchPlayerStats` / `reset()` 清理。
- 修改 `apps/client/src/net/rest.ts` — `fetchPlayerMahjongStats`。
- 修改 `apps/client/src/pages/table/table.vue` — 传 `seatIds`/`seatStats`、监听 `seat-info`。
- 修改 `packages/user-service/src/records/records.service.ts`、`records.controller.ts` 无需改（新 controller）→ 新增 `records/player-stats.controller.ts`；`app.module.ts` 注册。
- 修改 `packages/api-gateway/src/gateway/gateway.controller.ts` — 新路由 + `isPlayerStatsUserId`。
- 文档：`docs/client-protocol.md`。

---

### Task 1: 紧凑金额纯函数

**Files:**
- Create: `apps/client/src/game/amount-format.ts`
- Test: `apps/client/test/amount-format.test.ts`

**Interfaces:**
- Produces: `formatCompactAmount(value: number): string`

- [ ] **Step 1: Write the failing test** `apps/client/test/amount-format.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { formatCompactAmount } from '../src/game/amount-format';

describe('formatCompactAmount', () => {
  it.each([
    [0, '0'],
    [-0, '0'],
    [999, '999'],
    [9999, '9,999'],
    [10000, '1.00万'],
    [12345, '1.23万'],
    [999499, '99.95万'],
    [999999, '100万'],
    [1234567, '123万'],
    [9999500, '1000万'],
    [123456789, '1.23亿'],
    [99995000, '1.00亿'],
    [99999999, '1.00亿'],
    [-12345, '-1.23万'],
  ])('%s → %s', (input, expected) => {
    expect(formatCompactAmount(input)).toBe(expected);
  });
  it('非有限数 → 「—」', () => {
    expect(formatCompactAmount(Number.NaN)).toBe('—');
    expect(formatCompactAmount(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm -C apps/client exec vitest run test/amount-format.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: Implement** `apps/client/src/game/amount-format.ts`

```ts
/**
 * 座位卡金币条用的紧凑金额格式（纯展示，不改数据）：
 * - `< 10000`：千分位原样；
 * - `1万 ≤ a < 100万`：「万」两位小数；
 * - `100万 ≤ a < 1亿`：「万」取整（避免 5 位以上数字溢出 64 宽金币条）；
 * - `≥ 1亿`：「亿」两位小数；
 * - 进位：取整/四舍五入达到 10000 万 ⇒ `1.00亿`；
 * - 非有限数 →「—」；`-0` 规整为 `0`。
 */
export function formatCompactAmount(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const n = Math.round(value);
  if (n === 0) return '0';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a < 10000) return `${sign}${a.toLocaleString('en-US')}`;
  if (a < 1e8) {
    const manExact = a / 10000;
    if (manExact < 100) {
      const two = manExact.toFixed(2);
      if (Number(two) >= 100) return `${sign}${Math.round(manExact)}万`;
      return `${sign}${two}万`;
    }
    const rounded = Math.round(manExact);
    if (rounded >= 10000) return `${sign}${(a / 1e8).toFixed(2)}亿`;
    return `${sign}${rounded}万`;
  }
  return `${sign}${(a / 1e8).toFixed(2)}亿`;
}
```

- [ ] **Step 4: Run test to verify it passes** — 期望全 PASS。
- [ ] **Step 5: Commit**

```bash
git add apps/client/src/game/amount-format.ts apps/client/test/amount-format.test.ts
git commit -m "feat(client): 座位金币条紧凑金额格式化纯函数

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: 战绩类型与展示格式化

**Files:**
- Create: `apps/client/src/game/seat-stats.ts`
- Test: `apps/client/test/seat-stats.test.ts`

**Interfaces:**
- Produces:
  - `interface PlayerMahjongStats { games: number; wins: number; maxFan: number | null }`
  - `type SeatStatsState = { status: 'loading' } | ({ status: 'ok' } & PlayerMahjongStats) | { status: 'error' }`
  - `formatWinRate(games: number, wins: number): string`
  - `formatStatsGames(games: number): string`
  - `formatMaxFan(maxFan: number | null): string`

- [ ] **Step 1: Write the failing test** `apps/client/test/seat-stats.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { formatMaxFan, formatStatsGames, formatWinRate } from '../src/game/seat-stats';

describe('seat-stats 展示格式化', () => {
  it('formatWinRate', () => {
    expect(formatWinRate(0, 0)).toBe('—');
    expect(formatWinRate(3, 0)).toBe('0%');
    expect(formatWinRate(3, 1)).toBe('33%');
    expect(formatWinRate(3, 2)).toBe('67%');
    expect(formatWinRate(4, 3)).toBe('75%');
    expect(formatWinRate(Number.NaN, 1)).toBe('—');
  });
  it('formatStatsGames', () => {
    expect(formatStatsGames(0)).toBe('0');
    expect(formatStatsGames(1234)).toBe('1,234');
    expect(formatStatsGames(-1)).toBe('—');
    expect(formatStatsGames(Number.NaN)).toBe('—');
  });
  it('formatMaxFan', () => {
    expect(formatMaxFan(null)).toBe('—');
    expect(formatMaxFan(0)).toBe('0');
    expect(formatMaxFan(6)).toBe('6');
    expect(formatMaxFan(Number.NaN)).toBe('—');
  });
});
```

- [ ] **Step 2: Run to see FAIL**

Run: `pnpm -C apps/client exec vitest run test/seat-stats.test.ts`

- [ ] **Step 3: Implement** `apps/client/src/game/seat-stats.ts`

```ts
/** 服务端 `GET /api/players/:userId/mahjong-stats` 的 data 形状（三字段白名单）。 */
export interface PlayerMahjongStats {
  games: number;
  wins: number;
  maxFan: number | null;
}
/** 信息卡战绩区 UI 状态。 */
export type SeatStatsState =
  | { status: 'loading' }
  | ({ status: 'ok' } & PlayerMahjongStats)
  | { status: 'error' };

export function formatWinRate(games: number, wins: number): string {
  if (!Number.isFinite(games) || !Number.isFinite(wins) || games <= 0) return '—';
  return `${Math.round((wins / games) * 100)}%`;
}
export function formatStatsGames(games: number): string {
  if (!Number.isFinite(games) || games < 0) return '—';
  return Math.round(games).toLocaleString('en-US');
}
export function formatMaxFan(maxFan: number | null): string {
  if (maxFan === null || !Number.isFinite(maxFan)) return '—';
  return String(maxFan);
}
```

- [ ] **Step 4: Run test → PASS。**
- [ ] **Step 5: Commit**（`feat(client): 麻将战绩类型与展示格式化纯函数` + attribution）

---

### Task 3: 信息卡锚点纯函数

**Files:**
- Create: `apps/client/src/game/mahjong-info-anchor.ts`
- Test: `apps/client/test/mahjong-info-anchor.test.ts`

**Interfaces:**
- Consumes: `Rect`（`./mahjong-layout-v21`，只做类型 import）
- Produces:
  - `SEAT_INFO_CARD_W = 360`、`SEAT_INFO_CARD_H = 288`（设计像素）
  - `type SeatInfoSide = 'top' | 'left' | 'right' | 'self'`
  - `mahjongSeatInfoAnchor(plate: Rect, side: SeatInfoSide, cardW: number, cardH: number, canvasW: number, canvasH: number): Rect`

- [ ] **Step 1: Write the failing test** `apps/client/test/mahjong-info-anchor.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { mahjongSeatInfoAnchor, type SeatInfoSide } from '../src/game/mahjong-info-anchor';

const plate = (left: number, top: number) => ({ left, top, width: 64, height: 90 });

describe('mahjongSeatInfoAnchor', () => {
  it('四方向默认锚点（gap 8）：left 右侧展开 / right 左侧展开 / top 下方右对齐 / self 上方', () => {
    const W = 1334, H = 750, cw = 360, ch = 288;
    expect(mahjongSeatInfoAnchor(plate(12, 290), 'left', cw, ch, W, H)).toEqual({ left: 84, top: 290, width: cw, height: ch });
    expect(mahjongSeatInfoAnchor(plate(1258, 290), 'right', cw, ch, W, H)).toEqual({ left: 890, top: 290, width: cw, height: ch });
    expect(mahjongSeatInfoAnchor(plate(1258, 84), 'top', cw, ch, W, H)).toEqual({ left: 962, top: 182, width: cw, height: ch });
    expect(mahjongSeatInfoAnchor(plate(12, 502), 'self', cw, ch, W, H)).toEqual({ left: 12, top: 206, width: cw, height: ch });
  });
  it('越界夹到画布内（margin 8）', () => {
    const W = 1334, H = 750, cw = 360, ch = 288;
    // self 上方越顶 → top 夹到 8
    expect(mahjongSeatInfoAnchor(plate(12, 100), 'self', cw, ch, W, H).top).toBe(8);
    // left 右侧展开越右 → left 夹到 W-8-cw
    expect(mahjongSeatInfoAnchor(plate(1200, 290), 'left', cw, ch, W, H).left).toBe(W - 8 - cw);
    // top 下方右对齐越右 → left 夹到 W-8-cw
    expect(mahjongSeatInfoAnchor(plate(1258, 84), 'top', cw, ch, W, H).left).toBe(962);
    // 画布比卡还小 → 取 margin
    expect(mahjongSeatInfoAnchor(plate(10, 10), 'left', cw, ch, 300, 200).left).toBe(8);
  });
});
```

- [ ] **Step 2: Run → FAIL。**

- [ ] **Step 3: Implement** `apps/client/src/game/mahjong-info-anchor.ts`

```ts
import type { Rect } from './mahjong-layout-v21';

export const SEAT_INFO_CARD_W = 360;
export const SEAT_INFO_CARD_H = 288;
export type SeatInfoSide = 'top' | 'left' | 'right' | 'self';

const GAP = 8;
const MARGIN = 8;
const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** 信息卡贴座位牌外侧展开并夹在画布内（坐标空间 = layout 输出 px）。 */
export function mahjongSeatInfoAnchor(
  plate: Rect, side: SeatInfoSide, cardW: number, cardH: number, canvasW: number, canvasH: number,
): Rect {
  let left: number;
  let top: number;
  if (side === 'left') { left = plate.left + plate.width + GAP; top = plate.top; }
  else if (side === 'right') { left = plate.left - GAP - cardW; top = plate.top; }
  else if (side === 'top') { left = plate.left + plate.width - cardW; top = plate.top + plate.height + GAP; }
  else { left = plate.left; top = plate.top - GAP - cardH; }
  return {
    left: clamp(left, MARGIN, canvasW - MARGIN - cardW),
    top: clamp(top, MARGIN, canvasH - MARGIN - cardH),
    width: cardW,
    height: cardH,
  };
}
```

- [ ] **Step 4: Run test → PASS。**
- [ ] **Step 5: Commit**（`feat(client): 玩家信息卡锚点纯函数` + attribution）

---

### Task 4: user-service 麻将战绩聚合查询与路由

**Files:**
- Modify: `packages/user-service/src/records/records.service.ts`（新增 `getPlayerMahjongStats` + 更新文件头「只本人」注释为「行数据只本人；聚合统计（无原始行）可查他人」）
- Create: `packages/user-service/src/records/player-stats.controller.ts`
- Modify: `packages/user-service/src/app.module.ts`（import + `controllers` 注册 `PlayerStatsController`）
- Test: `packages/user-service/test/player-stats.service.test.ts`、`packages/user-service/test/player-stats.controller.test.ts`

**Interfaces:**
- Consumes: `RecordsService` 的 `dataSource.query(sql, params)`（TypeORM `DataSource`，既有注入方式）
- Produces:
  - `RecordsService.getPlayerMahjongStats(userId: string): Promise<{ games: number; wins: number; maxFan: number | null }>`
  - `PlayerStatsController`（`@Controller('players')`，`@Get(':userId/mahjong-stats')`）

- [ ] **Step 1: Write the failing service test** `packages/user-service/test/player-stats.service.test.ts`

Mock 形态仿 `packages/user-service/test/records.mahjong.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { RecordsService } from '../src/records/records.service';

function make(aggRows: unknown[], historyRows: unknown[]) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const dataSource = {
    query: (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('MAX(p.fan)')) return Promise.resolve(aggRows);
      if (sql.includes('hu_history')) return Promise.resolve(historyRows);
      return Promise.reject(new Error(`未识别 SQL：${sql}`));
    },
  };
  return { service: new RecordsService(dataSource as never), calls };
}

describe('RecordsService.getPlayerMahjongStats', () => {
  it('全量对局 + 净胜聚合，数值字符串归一（Number）', async () => {
    const { service, calls } = make([{ games: '12', wins: '7', maxFanCol: '4' }], []);
    await expect(service.getPlayerMahjongStats('u-1')).resolves.toEqual({ games: 12, wins: 7, maxFan: 4 });
    expect(calls[0]!.params).toEqual(['u-1']);
    expect(calls[0]!.sql).toContain('p.score_change > 0');
    expect(calls[0]!.sql).toContain('JSON_CONTAINS(r.burn');
    expect(calls[0]!.sql).not.toContain('is_robot');
    expect(calls[0]!.sql).not.toContain("mode IN");
  });
  it('最高番取 hu_history 多条胡的最大（JSON 字符串/数组皆可），与 fan 列取大', async () => {
    const hist = [
      { hu_history: JSON.stringify([{ fan: 2 }, { fan: 6 }]) },
      { hu_history: [{ fan: 3 }] },
    ];
    const { service } = make([{ games: 5, wins: 2, maxFanCol: 4 }], hist);
    await expect(service.getPlayerMahjongStats('u-1')).resolves.toEqual({ games: 5, wins: 2, maxFan: 6 });
  });
  it('无记录 / 查无此人（如 seat-1）⇒ {0,0,null}', async () => {
    const { service } = make([{ games: '0', wins: '0', maxFanCol: null }], []);
    await expect(service.getPlayerMahjongStats('seat-1')).resolves.toEqual({ games: 0, wins: 0, maxFan: null });
    const none = make([], []);
    await expect(none.service.getPlayerMahjongStats('u-x')).resolves.toEqual({ games: 0, wins: 0, maxFan: null });
  });
  it('hu_history 坏 JSON / 非数组 / fan 非数值：忽略，不抛错', async () => {
    const hist = [{ hu_history: 'not-json' }, { hu_history: '{"fan":9}' }, { hu_history: [{ fan: 'x' }, { fan: 0 }] }];
    const { service } = make([{ games: 1, wins: 0, maxFanCol: 1 }], hist);
    await expect(service.getPlayerMahjongStats('u-1')).resolves.toEqual({ games: 1, wins: 0, maxFan: 1 });
  });
});
```

- [ ] **Step 2: Run → FAIL**（`getPlayerMahjongStats` 不存在）。

Run: `pnpm -C packages/user-service exec vitest run test/player-stats.service.test.ts`

- [ ] **Step 3: Implement** in `records.service.ts`

```ts
/** 玩家麻将战绩聚合（只计数，无原始行 / PII）：全量对局 + 净胜（score_change>0 且非 burn 花猪座）。 */
async getPlayerMahjongStats(userId: string): Promise<{ games: number; wins: number; maxFan: number | null }> {
  const agg = (await this.dataSource.query(
    'SELECT COUNT(*) AS games, ' +
      'COALESCE(SUM(CASE WHEN p.score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT(\'seat\', p.seat)) THEN 1 ELSE 0 END), 0) AS wins, ' +
      'MAX(p.fan) AS maxFanCol ' +
      'FROM `game_record_players_mahjong` p JOIN `game_records_mahjong` r ON r.id = p.record_id ' +
      'WHERE p.user_id = ?',
    [userId],
  )) as Array<Record<string, unknown>>;
  const history = (await this.dataSource.query(
    'SELECT hu_history FROM `game_record_players_mahjong` WHERE user_id = ? AND hu_history IS NOT NULL',
    [userId],
  )) as Array<Record<string, unknown>>;
  const row = agg[0] ?? {};
  const games = Math.max(0, Number(row.games ?? 0) || 0);
  const wins = Math.max(0, Number(row.wins ?? 0) || 0);
  let maxFan: number | null = null;
  const bump = (v: unknown): void => {
    const n = typeof v === 'number' ? v : Number(v);
    if (v !== null && v !== undefined && v !== '' && Number.isFinite(n)) maxFan = maxFan === null ? n : Math.max(maxFan, n);
  };
  bump(row.maxFanCol);
  for (const h of history) {
    let parsed: unknown = h.hu_history;
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed); } catch { continue; }
    }
    if (!Array.isArray(parsed)) continue;
    for (const entry of parsed) if (entry && typeof entry === 'object') bump((entry as { fan?: unknown }).fan);
  }
  return { games, wins, maxFan };
}
```

同时把 `records.service.ts` 文件头关于「只本人」的注释补一句：聚合统计（仅计数、无原始行）可查他人。

- [ ] **Step 4: Run service test → PASS。**

- [ ] **Step 5: Write failing controller test** `packages/user-service/test/player-stats.controller.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PlayerStatsController } from '../src/records/player-stats.controller';

const svc = (over: Partial<{ getPlayerMahjongStats: (...a: unknown[]) => Promise<unknown> }> = {}) =>
  ({ getPlayerMahjongStats: async () => ({ games: 3, wins: 1, maxFan: 2 }), ...over }) as never;

describe('PlayerStatsController', () => {
  it('ok：返回统一信封 { code: 0, data }', async () => {
    const c = new PlayerStatsController(svc());
    await expect(c.mahjongStats('u-caller', 'u-1')).resolves.toEqual({
      code: 0, data: { games: 3, wins: 1, maxFan: 2 },
    });
  });
  it('缺 X-User-Id ⇒ 401', async () => {
    const c = new PlayerStatsController(svc());
    await expect(c.mahjongStats(undefined, 'u-1')).rejects.toMatchObject({ status: 401 });
  });
  it.each(['', 'a/b', 'a b', 'x'.repeat(65), 'a.b'])('非法 userId %j ⇒ 400', async (bad) => {
    const c = new PlayerStatsController(svc());
    await expect(c.mahjongStats('u-caller', bad)).rejects.toMatchObject({ status: 400 });
  });
  it('seat-1 合法（返回零统计，走服务）', async () => {
    const calls: string[] = [];
    const c = new PlayerStatsController(svc({ getPlayerMahjongStats: async (id: unknown) => { calls.push(String(id)); return { games: 0, wins: 0, maxFan: null }; } }));
    await expect(c.mahjongStats('u-caller', 'seat-1')).resolves.toEqual({ code: 0, data: { games: 0, wins: 0, maxFan: null } });
    expect(calls).toEqual(['seat-1']);
  });
  it('DB 异常 ⇒ toHttpException 既有口径 400/10001', async () => {
    const c = new PlayerStatsController(svc({ getPlayerMahjongStats: async () => { throw new Error('db down'); } }));
    await expect(c.mahjongStats('u-caller', 'u-1')).rejects.toMatchObject({ status: 400 });
  });
  it('app.module 已注册 PlayerStatsController', () => {
    const mod = readFileSync(fileURLToPath(new URL('../src/app.module.ts', import.meta.url)), 'utf8');
    expect(mod).toContain('PlayerStatsController');
  });
});
```

- [ ] **Step 6: Run → FAIL**；实现 `packages/user-service/src/records/player-stats.controller.ts`：

```ts
import { Controller, Get, Headers, Param } from '@nestjs/common';
import { ErrCode } from '@fight-the-landlord/protocol';
import { httpException, toHttpException } from '../http/errors';
import { RecordsService } from './records.service';

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** `GET /api/players/:userId/mahjong-stats`（user-service 面；身份由网关验签注入 X-User-Id）。 */
@Controller('players')
export class PlayerStatsController {
  constructor(private readonly recordsService: RecordsService) {}

  @Get(':userId/mahjong-stats')
  async mahjongStats(
    @Headers('x-user-id') callerId: string | undefined,
    @Param('userId') userId: string,
  ) {
    if (typeof callerId !== 'string' || callerId.length === 0) {
      throw httpException(ErrCode.UNAUTHENTICATED, 'X-User-Id header is required');
    }
    if (typeof userId !== 'string' || !SAFE_ID.test(userId)) {
      throw httpException(ErrCode.BAD_PARAM, 'userId 非法');
    }
    try {
      return { code: ErrCode.OK, data: await this.recordsService.getPlayerMahjongStats(userId) };
    } catch (err) {
      throw toHttpException(err);
    }
  }
}
```

在 `app.module.ts` import 并加入 `controllers` 数组（`RecordsController` 之后）。

- [ ] **Step 7: Run both tests → PASS；跑 `pnpm -C packages/user-service test` 确认无回归。**
- [ ] **Step 8: Commit**（`feat(user-service): 玩家麻将战绩聚合查询接口` + attribution）

---

### Task 5: api-gateway 路由 `GET /api/players/:userId/mahjong-stats`

**Files:**
- Modify: `packages/api-gateway/src/gateway/gateway.controller.ts`
- Test: `packages/api-gateway/test/gateway.controller.test.ts`（追加 describe）

**Interfaces:**
- Consumes: `badParam`（同文件既有）、`headersOf(req)`、`proxyGateway.forwardToUserSvc`
- Produces: `export function isPlayerStatsUserId(value: unknown): value is string`（`/^[A-Za-z0-9_-]{1,64}$/`）；路由 `playerMahjongStats`

- [ ] **Step 1: Write failing tests**（追加到 `gateway.controller.test.ts`，仿 `records/mine` describe 的 `make()` 写法）：

```ts
describe('GatewayController（玩家麻将战绩：players/:userId/mahjong-stats）', () => {
  const res = {} as never;
  const make = () => {
    const proxy = { forwardToUserSvc: vi.fn(async () => undefined) };
    return { controller: new GatewayController(proxy as unknown as ProxyGateway), proxy };
  };
  const req = (headers: Record<string, string> = {}) => ({ originalUrl: '/api/players/u-1/mahjong-stats', headers });

  it('转发 user-service（body=null；身份/追踪头随行）', async () => {
    const { controller, proxy } = make();
    await controller.playerMahjongStats('u-1', res, req({ 'x-user-id': 'u1', 'x-trace-id': 't1' }));
    expect(proxy.forwardToUserSvc).toHaveBeenCalledWith(
      'GET', '/api/players/u-1/mahjong-stats', null, res, { userId: 'u1', traceId: 't1' },
    );
  });
  it('seat-1 合法并透传（机器人掩码查询零统计）', async () => {
    const { controller, proxy } = make();
    await controller.playerMahjongStats('seat-1', res, req());
    expect(proxy.forwardToUserSvc).toHaveBeenCalledWith('GET', '/api/players/seat-1/mahjong-stats', null, res, {});
  });
  it.each(['', 'a/b', 'a b', 'a.b', 'x'.repeat(65)])('非法 userId %j ⇒ 400/10001 且不转发', async (bad) => {
    const { controller, proxy } = make();
    let err: any;
    try { await controller.playerMahjongStats(bad, res, req()); } catch (e) { err = e; }
    expect(err?.getStatus?.()).toBe(400);
    expect(err?.getResponse?.()).toMatchObject({ code: 10001 });
    expect(proxy.forwardToUserSvc).not.toHaveBeenCalled();
  });
  it('默认验签：不在公开白名单', () => {
    expect(isPublicPath('/api/players/u-1/mahjong-stats')).toBe(false);
  });
});
```

- [ ] **Step 2: Run → FAIL**

Run: `pnpm -C packages/api-gateway exec vitest run test/gateway.controller.test.ts`

- [ ] **Step 3: Implement** in `gateway.controller.ts`：
  - `isRoomCode` 附近新增导出：

```ts
export function isPlayerStatsUserId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}
```

  - `@Get('records/mine')` 附近新增：

```ts
  /** `GET /api/players/:userId/mahjong-stats`：玩家麻将战绩聚合（默认验签，仅聚合计数）。 */
  @Get('players/:userId/mahjong-stats')
  async playerMahjongStats(@Param('userId') userId: string, @Res() res: any, @Req() req: any) {
    if (!isPlayerStatsUserId(userId)) throw badParam('Invalid userId');
    return this.proxyGateway.forwardToUserSvc(
      'GET',
      `/api/players/${encodeURIComponent(userId)}/mahjong-stats`,
      null,
      res,
      headersOf(req),
    );
  }
```

  （确认 `Param` 已从 `@nestjs/common` import，既有 admin 路由已用。）

- [ ] **Step 4: Run test → PASS；跑 `pnpm -C packages/api-gateway test` 无回归**（注意 `no-route-outside-api` 等闸测试）。
- [ ] **Step 5: Commit**（`feat(gateway): 玩家麻将战绩查询路由` + attribution）

---

### Task 6: 客户端 REST `fetchPlayerMahjongStats`

**Files:**
- Modify: `apps/client/src/net/rest.ts`
- Test: `apps/client/test/rest-player-stats.test.ts`

**Interfaces:**
- Consumes: `authedGet`、`RestResponse`、`PlayerMahjongStats`（`../game/seat-stats`）
- Produces: `fetchPlayerMahjongStats(userId: string): Promise<RestResponse<PlayerMahjongStats>>`

- [ ] **Step 1: Write failing test** `apps/client/test/rest-player-stats.test.ts`

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('net/rest.fetchPlayerMahjongStats', () => {
  beforeEach(() => { vi.resetModules(); });
  it('GET /players/:id/mahjong-stats：带鉴权、路径编码、data 原样交回', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true, status: 200, text: async () => JSON.stringify({ code: 0, data: { games: 3, wins: 1, maxFan: 2 } }),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);
    const { clientConfig } = await import('../src/config');
    clientConfig.token = 'a1';
    const rest = await import('../src/net/rest');
    const res = await rest.fetchPlayerMahjongStats('u 1');
    expect(fetchMock.mock.calls[0]![0]).toContain(`/players/${encodeURIComponent('u 1')}/mahjong-stats`);
    expect((fetchMock.mock.calls[0]![1].headers as Record<string, string>).Authorization).toBe('Bearer a1');
    expect(res).toMatchObject({ code: 0, data: { games: 3, wins: 1, maxFan: 2 } });
  });
});
```

- [ ] **Step 2: Run → FAIL。**
- [ ] **Step 3: Implement** in `rest.ts`：

```ts
import type { PlayerMahjongStats } from '../game/seat-stats';

/** 玩家麻将战绩聚合（`GET /api/players/:userId/mahjong-stats`；默认验签 ⇒ authedGet）。 */
export function fetchPlayerMahjongStats(userId: string): Promise<RestResponse<PlayerMahjongStats>> {
  return authedGet<PlayerMahjongStats>(`/players/${encodeURIComponent(userId)}/mahjong-stats`);
}
```

- [ ] **Step 4: Run → PASS。**
- [ ] **Step 5: Commit**（`feat(client): 玩家麻将战绩 REST 封装` + attribution）

---

### Task 7: store `seatIds` / `playerStats` / `fetchPlayerStats`

**Files:**
- Modify: `apps/client/src/stores/game.ts`
- Test: `apps/client/test/player-stats-store.test.ts`

**Interfaces:**
- Consumes: `fetchPlayerMahjongStats`（`../net/rest`）、`SeatStatsState`（`../game/seat-stats`）
- Produces（store state/actions）:
  - state `seatIds: Record<number, string>`、`playerStats: Record<string, SeatStatsState>`、`playerStatsSeq: number`
  - getter `seatId: (s) => (seat: number) => s.seatIds[seat] ?? null`
  - action `fetchPlayerStats(seat: number): Promise<void>`
  - `applyRoomState` 重建 `seatIds`（非空字符串 `id` 才写；无 `id` 的本次名册不残留旧值）
  - `reset()` 清空 `seatIds` / `playerStats` 并 `playerStatsSeq += 1`

- [ ] **Step 1: Write failing test** `apps/client/test/player-stats-store.test.ts`

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

// vi.mock 会被提升到 import 之前 ⇒ 共享函数必须走 vi.hoisted（否则 TDZ ReferenceError）。
const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock('../src/net/rest', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/net/rest')>();
  return { ...actual, fetchPlayerMahjongStats: (...args: unknown[]) => fetchMock(...args) };
});

import { useGameStore } from '../src/stores/game';

describe('store：seatIds 与 playerStats', () => {
  beforeEach(() => { setActivePinia(createPinia()); fetchMock.mockReset(); });

  it('applyRoomState 权威重建 seatIds（缺 id 不残留），reset() 清空', () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-0', seat: 0 }, { seat: 1 }, { id: '', seat: 2 }] });
    expect(store.seatIds).toEqual({ 0: 'u-0' });
    expect(store.seatId(0)).toBe('u-0');
    expect(store.seatId(1)).toBeNull();
    store.applyRoomState({ players: [{ seat: 0 }] });
    expect(store.seatIds).toEqual({});
    store.applyRoomState({ players: [{ id: 'u-0', seat: 0 }] });
    store.reset();
    expect(store.seatIds).toEqual({});
    expect(store.playerStats).toEqual({});
  });

  it('fetchPlayerStats：seat-N 不特判、统一请求；成功缓存后不再请求', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'seat-1', seat: 1 }] });
    fetchMock.mockResolvedValue({ code: 0, data: { games: 0, wins: 0, maxFan: null } });
    await store.fetchPlayerStats(1);
    expect(fetchMock).toHaveBeenCalledWith('seat-1');
    expect(store.playerStats['seat-1']).toEqual({ status: 'ok', games: 0, wins: 0, maxFan: null });
    await store.fetchPlayerStats(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('无 id 不发请求；非 0 信封 / 抛错 ⇒ error；error 后重开可重试', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ seat: 1 }] });
    await store.fetchPlayerStats(1);
    expect(fetchMock).not.toHaveBeenCalled();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    fetchMock.mockResolvedValueOnce({ code: 500, message: 'x', data: null });
    await store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'error' });
    fetchMock.mockResolvedValueOnce({ code: 0, data: { games: 4, wins: 2, maxFan: 3 } });
    await store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'ok', games: 4, wins: 2, maxFan: 3 });
  });

  it('loading 中去重？—— 重开卡片重发并用 seq 作废旧响应', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    let resolveFirst!: (v: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    const first = store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'loading' });
    fetchMock.mockResolvedValueOnce({ code: 0, data: { games: 9, wins: 9, maxFan: 9 } });
    await store.fetchPlayerStats(1);
    resolveFirst({ code: 0, data: { games: 1, wins: 0, maxFan: null } });
    await first;
    expect(store.playerStats['u-1']).toEqual({ status: 'ok', games: 9, wins: 9, maxFan: 9 });
  });

  it('reset() 后在途响应丢弃（seq）', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    let resolve!: (v: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const p = store.fetchPlayerStats(1);
    store.reset();
    resolve({ code: 0, data: { games: 3, wins: 1, maxFan: 1 } });
    await p;
    expect(store.playerStats).toEqual({});
  });

  it('响应字段做数字归一（坏形状 ⇒ error）', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    fetchMock.mockResolvedValueOnce({ code: 0, data: { games: 'x', wins: 1, maxFan: 2 } });
    await store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'error' });
  });
});
```

（注：`setTimeout(…, 0)` 只在测试文件里用于 flush 微任务，不在牌桌区源码中。）

- [ ] **Step 2: Run → FAIL。**
- [ ] **Step 3: Implement** in `stores/game.ts`：
  - `import { fetchPlayerMahjongStats } from '../net/rest';`（如已有 type import 合并处理）；`import type { PlayerMahjongStats, SeatStatsState } from '../game/seat-stats';`
  - state 增加（`seatAvatars` 旁）：
    ```ts
    /** 名册 id（按座位；2027-01-01）：applyRoomState 每次按名册权威重建，reset() 清空。 */
    seatIds: {} as Record<number, string>,
    /** 玩家麻将战绩缓存（key = 名册 id）；随 reset() 作废。 */
    playerStats: {} as Record<string, SeatStatsState>,
    playerStatsSeq: 0,
    ```
  - getter（`seatNickname` 旁）：`seatId: (s) => (seat: number): string | null => s.seatIds[seat] ?? null,`
  - `applyRoomState`：与 `nextAvatars` 同点建 `nextIds`：
    ```ts
    const nextIds: Record<number, string> = {};
    for (const p of payload.players) {
      if (typeof p.id === 'string' && p.id.length > 0) nextIds[p.seat] = p.id;
      ...
    }
    this.seatIds = nextIds;
    ```
  - `reset()`：`this.seatIds = {}; this.playerStats = {}; this.playerStatsSeq += 1;`
  - action `fetchPlayerStats`：
    ```ts
    async fetchPlayerStats(seat: number): Promise<void> {
      const id = this.seatIds[seat];
      if (!id) return;
      const prev = this.playerStats[id];
      if (prev && prev.status === 'ok') return;
      const seq = ++this.playerStatsSeq;
      this.playerStats[id] = { status: 'loading' };
      try {
        const res = await fetchPlayerMahjongStats(id);
        if (seq !== this.playerStatsSeq) return;
        const d = res.code === 0 ? (res.data as Partial<PlayerMahjongStats> | undefined) : undefined;
        if (
          d && typeof d.games === 'number' && Number.isFinite(d.games) && d.games >= 0 &&
          typeof d.wins === 'number' && Number.isFinite(d.wins) && d.wins >= 0 &&
          (d.maxFan === null || (typeof d.maxFan === 'number' && Number.isFinite(d.maxFan)))
        ) {
          this.playerStats[id] = { status: 'ok', games: d.games, wins: d.wins, maxFan: d.maxFan };
        } else {
          this.playerStats[id] = { status: 'error' };
        }
      } catch {
        if (seq !== this.playerStatsSeq) return;
        this.playerStats[id] = { status: 'error' };
      }
    },
    ```
  - 注意：全局 seq 递增会让并发请求互相作废——需求上同时只会开一张卡，可接受；测试按单请求顺序编写。

- [ ] **Step 4: Run test → PASS；跑 `pnpm -C apps/client exec vitest run test/mahjong-store.test.ts test/game-store-session-reset.test.ts` 无回归。**
- [ ] **Step 5: Commit**（`feat(client): store 消费名册 id 并缓存玩家麻将战绩` + attribution）

---

### Task 8: 布局 v21 几何修订（座位 64×90 / 角标 / 手牌 120）

**Files:**
- Modify: `apps/client/src/game/mahjong-layout-v21.ts`
- Test: `apps/client/test/mahjong-layout-v21.test.ts`

**Interfaces:**
- Produces（未改类型签名；`TableLayoutV21` 字段不变）：新 token 与 base 值（见下）

Token 变更（`MAHJONG_TABLE_TOKENS_V21`）：
| token | 旧 | 新 |
|---|---|---|
| `handH` | 108 | **120** |
| `seatPlateW` | 116 | **64** |
| `seatPlateH` | 48 | **90** |
| `seatAvatarH` | — | **64**（新增） |
| `seatCoinH` | — | **26**（新增） |
| `sideBackGap` | 48 | **100** |
| `sideBackTop` | 128 | **120** |
| `sidePlateTop` | 290 | **330**（hud>1 时 `calloutTop.bottom = 184 + 102·hud` 不再压 `rightPlate.top = sidePlateTop + dy`：hud=1.4、dy≈0 需 `≥ 326.8`） |
| `badgeW` / `badgeH` | 36 / 18 | **22 / 22** |
| `statusBadgeW` | — | **42**（新增） |
| `sideBadgeW` | 20 | **22** |
| `riverW` / `riverH` | 37.168 / 56 | **不变** |
| `badgeOverhangRight` | 8 | 删除（不再使用；同步清理引用） |
| `badgeOutY` | 12 | 保留（self 座位牌与上浮手牌间距） |

`layoutFrame` 变更：
- `const hubCy = 340 + dy;`（原 `353 + dy`；`topRiverTop = hubCy - 223`、`ownRiverTop = hubCy + 109` 公式不变）。
- `seatW = T.seatPlateW * hudScale`、`seatH = T.seatPlateH * hudScale` 逻辑不变；`selfPlateTop = handTop - T.handLift - 4 - T.badgeOutY * hudScale - seatH` 不变。
- `leftPlate.top = T.sidePlateTop + dy`、`rightPlate.top = T.sidePlateTop + dy` 公式不变（token 改 330 即整体下移 40；callouts 随座位牌 rect 派生自动跟随）。
- `makeBadges(plate)` 改为落在头像盒内（按 hudScale 缩放）：

```ts
const avatarH = T.seatAvatarH * hudScale;
const makeBadges = (plate: Rect): CornerBadgeRectsV21 => ({
  lack: rect(plate.left + plate.width - badgeW, plate.top, badgeW, badgeH),
  status: rect(plate.left + plate.width - statusBadgeW, plate.top + avatarH - badgeH, statusBadgeW, badgeH),
  dealer: rect(plate.left, plate.top, sideBadgeW, badgeH),
  trustee: rect(plate.left, plate.top + avatarH - badgeH, sideBadgeW, badgeH),
});
```

- checks 更新：`if (!near(hubCy, 340 + dy)) checks.push('hubCy 未随中线弹性');`；其余 checks 公式保持（`332` 间距/`29` 间隙/`sideBackPitch 22`/`handTop` 派生检查自动适配）；不得为通过而给 `calloutTop×rightPlate` 或 `cornerBadge×calloutTop` 加豁免。
- 注释同步更新（v21 头部/常量注释写清新值）。

base 1334×750（u=1、hud=1）新期望值（写进测试）：
- `seatPlates`：top `{1258, 84, 64, 90}`；left `{12, 330, 64, 90}`；right `{1258, 330, 64, 90}`；self `{12, 502, 64, 90}`
- `cornerBadges`：top → lack `{1300, 84, 22, 22}` / status `{1280, 126, 42, 22}` / dealer `{1258, 84, 22, 22}` / trustee `{1258, 126, 22, 22}`；left → lack `{54, 330, 22, 22}` / status `{34, 372, 42, 22}` / dealer `{12, 330, 22, 22}` / trustee `{12, 372, 22, 22}`；right → lack `{1300, 330}` / status `{1280, 372}` / dealer `{1258, 330}` / trustee `{1258, 372}`；self → lack `{54, 502}` / status `{34, 544}` / dealer `{12, 502}` / trustee `{12, 544}`
- `callouts`：top `{1162, 190, 152, 96}`；left `{16, 218, 152, 96}`；right `{1162, 436, 152, 96}`；self `{427, 568, 480, 44}`
- `bannerAnchors`：top `{1238, 238}`；left `{92, 266}`；right `{1238, 484}`；self `{667, 590}`
- `hub.rect` `{587, 260, 160, 160}`；`topRiver.rect` `{472.16, 117, 389.68, 114}`；`ownRiver.rect.top = 449`；左河 `left=345, top=243.08, width=230, height=193.84`；`prompt` `{387, 441, 560, 122}`；`ting.bandTop = 568`；`hand.rect.top = 618, height = 120`；`leftBacks.left = 176`。

- [ ] **Step 1: 更新测试期望与新增独立不变量测试**
  1. 把 `mahjong-layout-v21.test.ts` 中旧几何数值（`116/48` 座位牌、`108` 手牌、`cornerBadges` 旧 rect、`callouts` 旧 x/y、`sidePlateTop 290`、`hubCy=353` 相关断言、旧 token 引用、`1334×750@1.4` 与 `1623×750@1.4` 锚点、`HUD_VIEWPORTS` 矩阵）改为上表新值 / 新公式。**不得**在测试里直接改 `checks` 实现来“让旧断言变绿”。
  2. **删除 `mahjong-layout-v21.test.ts` 末尾从 `MahjongSeatChip.vue` 源码推导「座位牌信息区安全边 vs 四角角标几何」的旧 describe（约 `:1364-1427`：`chipRule` / `.mj-chip__name` / `.mj-chip__score` / padding 等）**，替换为新几何不变量：
     - 座位盒（`seatPlates.*`）宽 `64*hud`、高 `90*hud`；头像盒 = 盒顶部 `64*hud` 高、`64*hud` 宽；金币条 = 剩余 `26*hud`；
     - 四角标全部落在头像盒内：`lack`/`dealer` 的 `top = plate.top`、`bottom = plate.top + 22*hud`；`status`/`trustee` 的 `top = plate.top + 42*hud`、`bottom = plate.top + 64*hud`；右列右缘 = `plate.left + plate.width`；左列宽 `22*hud` 与 `status` 左缘（`plate.right − 42*hud`）恰相切不重叠。
  3. 新增独立不变量 helper（测试侧自行计算，不复用实现内部 `checks`；含 `prompt` 关键不等式）：

```ts
import type { TableLayoutV21 } from '../src/game/mahjong-layout-v21';

const PLATE_KEY_OF = { top: 'topPlate', left: 'leftPlate', right: 'rightPlate', self: 'selfPlate' } as const;

function independentProblems(l: TableLayoutV21, W: number, H: number): string[] {
  const out: string[] = [];
  const solid = Object.entries(l.rects).filter(([k, r]) => k !== 'prompt' && r.width > 0 && r.height > 0);
  for (const [k, r] of solid) {
    if (r.left < -0.01 || r.top < -0.01 || right(r) > W + 0.01 || bottom(r) > H + 0.01) out.push(`${k} 越界`);
  }
  for (let i = 0; i < solid.length; i += 1) {
    for (let j = i + 1; j < solid.length; j += 1) {
      const [a, ra] = solid[i]!; const [b, rb] = solid[j]!;
      const skip = (a === 'calloutSelf' && b === 'ting') || (a === 'ting' && b === 'calloutSelf');
      if (!skip && hit(ra, rb)) out.push(`${a}×${b}`);
    }
  }
  // prompt 不参与通配豁免，单独钉住 4 条关键不等式（与 checks 同口径但独立计算）
  const prompt = l.rects.prompt!;
  const bandTop = l.ting.bandTop;
  if (bottom(prompt) > bandTop - 4 + 0.01) out.push('prompt 压听牌带');
  if (prompt.top < bottom(l.hub.rect) + 4 - 0.01) out.push('prompt 距中心盘不足 4');
  if (Math.abs(bottom(prompt) - bottom(l.rects.ownRiver!)) > 0.01) out.push('prompt 未贴自家河下沿');
  for (const k of ['leftRiver', 'rightRiver', 'hub', 'hand', 'topPlate', 'leftPlate', 'rightPlate', 'selfPlate', 'topBacks', 'topMeld', 'leftBacks', 'rightBacks', 'leftMelds', 'rightMelds', 'selfMeld', 'calloutTop', 'calloutLeft', 'calloutRight', 'calloutSelf']) {
    const r = l.rects[k];
    if (r && r.width > 0 && r.height > 0 && hit(prompt, r)) out.push(`prompt×${k}`);
  }
  for (const [side, pair] of Object.entries(l.cornerBadges)) {
    for (const [slot, badge] of Object.entries(pair)) {
      if (badge.left < -0.01 || badge.top < -0.01 || right(badge) > W + 0.01 || bottom(badge) > H + 0.01) out.push(`badge ${side}.${slot} 越界`);
      for (const [k, r] of solid) {
        if (k === PLATE_KEY_OF[side as keyof typeof PLATE_KEY_OF]) continue;
        if (hit(badge, r)) out.push(`badge ${side}.${slot}×${k}`);
      }
    }
  }
  return out;
}
```

  4. 新增用例：**必须用真实 hud**（`mahjongTableLayoutV21` 的 `hudScale` 取 `mahjongHudScale(layoutMetrics(W,H).scale)`，即 844×390 → 1.4、1280×720 → ≈1.042；**禁止 `mahjongHudScale(1)` 假绿**），并覆盖既有 `HUD_VIEWPORTS` 矩阵（含 1334×750@1.4、1623.08×750@1.4 与 16 视口）：

```ts
const REAL_VIEWPORTS: Array<[number, number]> = [
  [1334, 750], [1800, 1100], [844, 390], [1280, 720], [1280, 590], [800, 480], [900, 420], [1623.08, 750],
];
it.each(REAL_VIEWPORTS)('独立不变量：%i×%i（真实 hud）无重叠无越界（不只信 checks）', (W, H) => {
  const hud = mahjongHudScale(layoutMetrics(W, H).scale);
  const l = mahjongTableLayoutV21(W, H, richInput(), { hudScale: hud });
  expect(independentProblems(l, W, H)).toEqual([]);
  expect(l.checks).toEqual([]);
});
it('独立不变量：2 人场（left/right handCount = 1，贴近 Board 实际传参）', () => {
  const l = mahjongTableLayoutV21(1334, 750, twoPlayerInput());
  expect(independentProblems(l, 1334, 750)).toEqual([]);
  expect(l.checks).toEqual([]);
});
it('手牌放大 108 → 120；牌河尺寸不变', () => {
  expect(MAHJONG_TABLE_TOKENS_V21.handH).toBe(120);
  expect(MAHJONG_TABLE_TOKENS_V21.riverW).toBeCloseTo(37.168, 3);
  expect(MAHJONG_TABLE_TOKENS_V21.riverH).toBe(56);
});
```

（`richInput()` 用满状态：三家/自家各有副露 + 弃牌，含亮牌/听牌 count；`twoPlayerInput()` 的 left/right 显式传 `handCount: 1`（同 Board 对 `-1` 座的 `seatLoad` 输出），top/self 满状态。若极限状态与上表有冲突，按 D5 允许回调 `handH`（≥116）并在测试与注释同步记录。）

- [ ] **Step 2: 跑新测试 → FAIL**（旧实现数值不符；B1 会在 844×390 真实 hud 下报 `rightPlate×calloutTop`，加 `sidePlateTop: 330` 后消失）。

Run: `pnpm -C apps/client exec vitest run test/mahjong-layout-v21.test.ts`

- [ ] **Step 3: 实现 token / hubCy / makeBadges / checks 变更（见上）。**
- [ ] **Step 4: 跑测试 → PASS；再跑 `pnpm -C apps/client exec vitest run test/mahjong-board.test.ts test/mahjong-play-actions.test.ts test/mahjong-seat-chip.test.ts test/mahjong-skin.test.ts test/table-seat-geometry.test.ts test/seat-layout.test.ts`。此时 `mahjong-board.test.ts` 中**只更新几何硬编码锚点**（不改行为断言，行为/文案断言留给 Task 12）：`top: 580px` → `568px`；`width: 71.68px` → `79.65px`（`round2(120*75/113)`）；`seatW = 116*hud` → `64*hud`；角标公式 `m.width-12-(36*hud-8)` → `m.width-12-22*hud`；侧牌角标 top `290-12*hud` → `330`（lack/dealer）/ `330+42*hud`（status/trustee）；`.mj-play top 454` → `441`；`seatH = 48*hud` → `90*hud`；self 牌 top 公式 → `m.height - 146 - 102*hud`（= `m.height - 12 - 120 - 10 - 4 - 12*hud - 90*hud`，canvas 坐标按测试现有换算口径写）；hub cy 公式 `(m.height-44)/2+101` / `+109` → 按新 `hubCy = 340 + dy` 重写为 canvas 坐标 `H/2 - 35*u + …`（基准 1334×750 下 `340`）；self callout top `m.height-170` → `m.height-182`。其余文件若失败，先确认是否只是上述同类几何锚点。**
- [ ] **Step 5: Commit**（`feat(client): 麻将布局 v21 座位缩窄/手牌放大/角标内嵌头像盒` + attribution）

---

### Task 9: `uni.scss` 木框令牌与对比度/扫描闸

**Files:**
- Modify: `apps/client/src/uni.scss`（**不是** `src/styles/uni.scss`，该文件不存在；uni-app 把 `src/uni.scss` 前置进每个 scss 块）
- Test: `apps/client/test/mahjong-skin.test.ts`

**Interfaces:**
- Produces: `$ftl-color-mj-wood: #5a3d29;`、`$ftl-color-mj-wood-deep: #3e2a1c;`（与 `$ftl-gf-wood*` 同值）
- **不删除**旧的 `$ftl-color-mj-suit-*` / `mj-badge-*` / `mj-ting*` 令牌（`mahjong-skin.test.ts` 仍断言它们有定义；牌桌角标只是改用 gf 色块）

- [ ] **Step 1: 写失败测试**（追加到 `mahjong-skin.test.ts`，按该文件既有读 `uni.scss` 真值与对比度函数的写法）：
  - 断言 `src/uni.scss` 含 `$ftl-color-mj-wood` 与 `$ftl-color-mj-wood-deep`；
  - 用 `uni.scss` 真值计算并断言对比度 ≥ 4.5：`$ftl-gf-vermilion` / `$ftl-gf-jade` / `$ftl-gf-azure-deep` 对 `$ftl-gf-ivory`；`$ftl-gf-gold` 对 `$ftl-gf-ink-on-gold`（实测 4.64 / 4.83 / 6.38 / 4.70）；
  - 把既有「裸 hex / 1px 扫描」的射程数组扩展到 `src/components/table/mahjong/MahjongBoard.vue`（`MahjongSeatInfoCard.vue` 在 Task 11 末尾补加，避免中间态红灯）。
- [ ] **Step 2: Run → FAIL。** `pnpm -C apps/client exec vitest run test/mahjong-skin.test.ts`
- [ ] **Step 3: 在 `uni.scss` 的 `$ftl-color-mj-*` 区块加两个令牌。**
- [ ] **Step 4: Run → PASS。**
- [ ] **Step 5: Commit**（`feat(client): 麻将木框色令牌与对比度闸` + attribution）

---

### Task 10: `MahjongSeatChip.vue` 重写（方形圆角头像 + 金币条）

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`
- Test: `apps/client/test/mahjong-seat-chip.test.ts`

**Interfaces:**
- Props（保留既有 + 新增 `ariaLabel`）：`name: string; balance: number | null; isMe?: boolean; isOut?: boolean; activeLevel?: 'strong' | 'line' | 'weak' | null; winner?: boolean; side?: 'top' | 'left' | 'right' | 'self' | null; relationLabel?: string; avatar?: string; ariaLabel?: string`
- Emits: `(e: 'click'): void`
- 模板契约（新）：根 `.mj-chip` 带 `role="button"`、`tabindex="0"`、`:aria-label="ariaLabel || name"`、`@click.stop="emit('click')"`、`@keydown.enter.prevent.stop="emit('click')"`、`@keydown.space.prevent.stop="emit('click')"`；子节点只有 `.mj-chip__avatar-box`（含 `.mj-chip__avatar` 字符回落 + `.mj-chip__avatar-img` `<image>`）与条件 `.mj-chip__coin`（`v-if="balance !== null"`，含 `.mj-chip__coin-dot` + `.mj-chip__coin-value` = `formatCompactAmount(balance)`）。**不再渲染 `.mj-chip__info` / 昵称 / 分数节点**。

- [ ] **Step 1: 重写测试** `mahjong-seat-chip.test.ts`（替换旧期望；保留样式源码闸）：
  - 「只渲染头像 + 金币条」：有余额时 `.mj-chip__avatar-box` + `.mj-chip__coin` 存在；`.mj-chip__info` / `.mj-chip__name` / `.mj-chip__score` 不存在；无余额（`balance: null`）时 `.mj-chip__coin` 不存在。
  - 紧凑格式：`balance: 12345` → 文本 `1.23万`；`balance: 0` → `0`。
  - 头像：`avatar` 合法预设 → `<image>` 存在；`@error` 后隐藏并回落首字 `.mj-chip__avatar-char`；非法/空不渲染图。
  - 可点击与无障碍：`role="button"`、`tabindex="0"`、`aria-label` 来自 prop；`trigger('click')` emit `click` 一次；`keydown.enter` 也 emit。
  - 语义类：`mj-chip--me` / `--out` / `--active-strong` / `--active-line` / `--winner` / `--side-*` 仍随 props 输出。
  - 设计尺寸走 `--mj-u` 与 `--mj-hs`（源码断言：头像 64、金币条高 26、数字 13、圆点 11 的 calc 表达式；无 `1px`、无裸 hex、无 `animation`/`infinite`、无 `setTimeout/setInterval`）。
- [ ] **Step 2: Run → FAIL。** `pnpm -C apps/client exec vitest run test/mahjong-seat-chip.test.ts`
- [ ] **Step 3: 实现组件**：
  - 脚本：`defineProps` 如上（`avatarSrc` / `imgFailed` watch 既有逻辑保留）；`const coinText = computed(() => (props.balance === null ? '' : formatCompactAmount(props.balance)));`；`defineEmits<{ (e: 'click'): void }>()`。
  - 样式要点（全部 `calc(<n>px * var(--mj-u, 1) * var(--mj-hs, 1))`）：
    - `.mj-chip`：flex column、`width/height: 100%`、透明底、去默认 `border`、`align-items: center`；
    - `.mj-chip__avatar-box`：64×64、圆角 8、`border: $ftl-hairline solid rgba($ftl-color-mj-border, 0.9)`、`overflow: hidden`、`box-sizing: border-box`、背景 `rgba($ftl-color-mj-hub-core, 0.6)`；`::after` 内描边（主题色，同旧 avatar-box 逻辑）；
    - `.mj-chip__avatar` / `__avatar-img` / `__avatar-char`（字符 24px 粗体）；
    - `.mj-chip__coin`：64×26、flex 居中、`gap: 3px`、深色半透明底 `rgba($ftl-color-mj-lacquer, 0.86)`、圆角 8、`border: $ftl-hairline solid rgba($ftl-color-mj-border, 0.8)`；`.mj-chip__coin-dot` 11×11 圆形金色渐变（`$ftl-color-mj-gold-light` / `gold` / `gold-deep`）；`.mj-chip__coin-value` 13px、700、`$ftl-color-mj-gold-light`、`font-variant-numeric: tabular-nums`、`line-height: 1.1`、`white-space: nowrap`；
    - 主题/状态类移到 `.mj-chip__avatar-box`（`--me` 底/边、`--active-strong` 外发光、`--active-line` 金边、`--winner` 金边、`--out` 根 0.6 透明、四色 `--side-*` 边与内环）。
  - 用 `uni.scss` 令牌；无裸 hex / 1px。
- [ ] **Step 4: Run → PASS。**
- [ ] **Step 5: Commit**（`feat(client): 麻将座位卡改为方形圆角头像+金币条` + attribution）

---

### Task 11: `MahjongSeatInfoCard.vue` 新组件

**Files:**
- Create: `apps/client/src/components/table/mahjong/MahjongSeatInfoCard.vue`
- Test: `apps/client/test/mahjong-seat-info-card.test.ts`

**Interfaces:**
- Props：`name: string; avatar?: string; balance: number | null; relationLabel: string; statusTags: string[]; stats?: SeatStatsState; hasPlayerId: boolean`
- Emits：`(e: 'close'): void`、`(e: 'retry'): void`
- 根 `.mj-info`；内部锚点类：`.mj-info__avatar`、`.mj-info__name`、`.mj-info__coin`、`.mj-info__relation`、`.mj-info__tags` / `.mj-info__tag`、`.mj-info__stats`、`.mj-info__stat`、`.mj-info__retry`、`.mj-info__close`。

- [ ] **Step 1: Write failing test** `apps/client/test/mahjong-seat-info-card.test.ts`
  - 渲染昵称、头像图 / 首字回落；**无** `.mj-info__id` 节点，且文本不出现 `seat-` 掩码或 UUID 形状（`expect(w.text()).not.toMatch(/seat-\d|[0-9a-f]{8}-[0-9a-f]{4}-/)`；不要用宽泛的 `not.toContain('ID')`）；
  - 金币：`balance: 12600` → 含 `12,600`；`balance: null` → 无 `.mj-info__coin`；
  - 关系标签与 `statusTags` 全部渲染；
  - 战绩状态：
    - `stats: undefined, hasPlayerId: false` → 三格均 `—`，无重试按钮；
    - `stats: undefined, hasPlayerId: true` → 三格均 `…`；
    - `stats: { status: 'loading' }, hasPlayerId: true` → 三格均 `…`；
    - `stats: { status: 'ok', games: 12, wins: 5, maxFan: 4 }` → 三格依次 `12`、`42%`、`4`；
    - `stats: { status: 'ok', games: 0, wins: 0, maxFan: null }` → `0`、`—`、`—`（不含 `NaN`）；
    - `stats: { status: 'error' }, hasPlayerId: true` → 三格 `—` + `.mj-info__retry` 存在且点击 emit `retry`；
    - `stats: { status: 'error' }, hasPlayerId: false` → 无重试按钮；
  - `.mj-info__close` 点击 emit `close`；
  - 源码闸：无 `1px` / 裸 hex / `setTimeout` / `setInterval` / `animation`；尺寸走 `--mj-u`。
- [ ] **Step 2: Run → FAIL。**
- [ ] **Step 3: Implement**：
  - 模板：header（头像 64 + 昵称 + 关闭 `<button type="button" class="mj-info__close" aria-label="关闭" @click.stop="emit('close')">×</button>`）；金币行（`v-if="balance !== null"`：`{{ balance.toLocaleString('en-US') }}`）；关系标签；状态标签（`v-for`）；战绩三格（`对局数` / `胜率` / `最高番`，值按上表逻辑：ok → formatter；loading 或 (`stats === undefined && hasPlayerId`) → `…`；其余 `—`）；重试按钮 `v-if="stats?.status === 'error' && hasPlayerId"` `@click.stop="emit('retry')"` 文案「重试」。
  - 脚本：`defineProps` / `defineEmits` 如上；头像回落复用 `avatarPresetSrc` / `avatarCharOf` / `avatarToneOf`（同 `MahjongSeatChip`）。
  - 样式：`width: 100%; height: 100%; box-sizing: border-box;` 背景 `rgba($ftl-color-mj-lacquer, 0.96)`、边框 `$ftl-hairline solid $ftl-color-mj-gold`、圆角 14、内边距 12、`overflow: hidden`；所有尺寸 calc 乘 `--mj-u` 与 `--mj-hs`；文字用 `$ftl-color-mj-cream` / `$ftl-color-mj-sheen` / `$ftl-color-mj-gold-light`；统计数字 `font-variant-numeric: tabular-nums`；无动画。
  - 同时把 `MahjongSeatInfoCard.vue` 加入 `mahjong-skin.test.ts` 的裸 hex / 1px 扫描射程（Task 9 预留的数组）。
- [ ] **Step 4: Run → PASS。**
- [ ] **Step 5: Commit**（`feat(client): 麻将玩家信息卡组件` + attribution）

---

### Task 12: `MahjongBoard.vue` 集成（角标单字色块 / 木框桌沿 / 点击开卡 / 新 props & emit）

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- Test: `apps/client/test/mahjong-board.test.ts`（新增用例 + 更新旧锚点）

**Interfaces:**
- Consumes: `MahjongSeatInfoCard`、`mahjongSeatInfoAnchor` / `SEAT_INFO_CARD_W` / `SEAT_INFO_CARD_H`、`SeatStatsState`
- Props 新增：`seatIds?: Record<number, string>`；`seatStats?: Record<number, SeatStatsState>`
- Emits 新增：`(e: 'seat-info', seat: number): void`
- 行为契约：
  - `BadgeState` 增 `lackChar: string | null`（`lackSuit === null ? null : MAHJONG_SUIT_NAMES[lackSuit]`）；牌桌角标模板用 `lackChar`；`lackText` 保留给 aria / 信息卡。
  - 每个座位 chip 传 `:aria-label="seatCardAriaLabel(p.seat, p.side)"`，`@click="openSeatInfo(p.seat)"`。
  - `seatInfoName(seat)`：`seat === me ? (props.seatNames[seat] || '我') : (props.seatNames[seat] || \`玩家${seat}\`)`。
  - `seatCardAriaLabel(seat, side)`：`parts = [seatInfoName(seat)]`；`side !== 'self'` 时 push `relationLabelOf(side)`；`seatBalance(seat) !== null` 时 push `` `金币 ${seatBalance(seat)!.toLocaleString('en-US')}` ``；push `...seatStatusTags(seat)`；`parts.join('，')`。
  - `seatStatusTags(seat)`：依次 `庄`（`seat === dealerSeat.value`）、`缺${MAHJONG_SUIT_NAMES[v.lackSuit]}`（`v.lackSuit !== null`）、`托管中`（`v.trustee`）、`胡` / `胡×${v.huCount}`（`v.huCount > 0`）否则 `已报听`（`v.declaredTing`）否则 `听`（`v.ting`）、`已出局`（`v.isOut`）；`v = seatView(seat)`。
  - `openSeatInfo(seat)`：`if (props.settlementRevealed) return; rulesOpen.value = false; infoSeat.value = seat; emit('seat-info', seat);`
  - `closeSeatInfo()`：`infoSeat.value = null;`
  - 既有 `watch(() => props.settlementRevealed)` 与 `watch(() => props.view?.roomCode)` 两处回调同时 `infoSeat.value = null`。
  - `infoCard` computed：`infoSeat === null ? null : { seat, side: slotOf(seat), rect: mahjongSeatInfoAnchor(layout.value.seatPlates[slotOf(seat)], slotOf(seat), SEAT_INFO_CARD_W * layout.value.u, SEAT_INFO_CARD_H * layout.value.u, canvas.value.width, canvas.value.height) }`。
  - 模板（放在 `.mj` 根内、座位/角标之后）：`<view v-if="infoSeat !== null && infoCard" class="mj__info-mask" @click="closeSeatInfo" />` + `<MahjongSeatInfoCard v-if="infoSeat !== null && infoCard" class="mj-info-slot" :style="rectStyle(infoCard.rect)" ... />`（**全部属性必须带 `:` 动态绑定**：`:name` / `:avatar` / `:balance` / `:relation-label`（self → `'我'`，否则 `relationLabelOf(side)`）/ `:status-tags` / `:stats="seatStats?.[infoSeat]"` / `:has-player-id="Boolean(seatIds?.[infoSeat])"` / `@close="closeSeatInfo"` / `@retry="emit('seat-info', infoSeat)"`）。卡片样式由 `.mj-info-slot { z-index: 14; }` 提供；`.mj__info-mask { position: absolute; inset: 0; z-index: 13; background: transparent; }`。
  - `.mj__felt` 增加木框桌沿（纯 inset box-shadow，不新增元素）：`box-shadow: inset 0 0 0 calc(12px * var(--mj-u, 1)) $ftl-color-mj-wood, inset 0 0 calc(24px * var(--mj-u, 1)) rgba($ftl-color-mj-wood-deep, 0.45);`（`.mj__felt-line` 保留 inset 12 金线）。
  - `.mj__badge` 重写为色块：基础 flex 居中、圆角 6、`font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs, 1))`、700、`line-height: 1`、`overflow: hidden`、`white-space: nowrap`、`z-index: 3`、`pointer-events: none`；色类：`.mj__badge--wan { background: $ftl-gf-vermilion; color: $ftl-gf-ivory; }`、`--tiao { background: $ftl-gf-jade; color: $ftl-gf-ivory; }`、`--tong { background: $ftl-gf-azure-deep; color: $ftl-gf-ivory; }`、`--dealer { background: $ftl-gf-gold; color: $ftl-gf-ink-on-gold; }`、`--trustee { background: $ftl-gf-azure-deep; color: $ftl-gf-ivory; }`、`--hu { background: $ftl-gf-gold; color: $ftl-gf-ink-on-gold; }`、`--ting { background: $ftl-gf-jade; color: $ftl-gf-ivory; }`；`.mj__badge--status { font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1)); }`。
  - 角标模板文本：`{{ badgesBySeat[p.seat].lackChar }}`。

- [ ] **Step 1: 写失败测试（追加到 `mahjong-board.test.ts`）**：
  - 角标单字：`view({ lackSuits: [0, 1, 2, null] })`（默认 `mySeat=0` ⇒ self=0、right=1、top=2、left=3；`MAHJONG_SUIT_NAMES = ['万','筒','条']`、`SUIT_KINDS = ['wan','tong','tiao']`）→ `[data-badge="self-lack"]` 文本 `万` + `mj__badge--wan`；`[data-badge="right-lack"]` 文本 `筒` + `mj__badge--tong`；`[data-badge="top-lack"]` 文本 `条` + `mj__badge--tiao`；`[data-badge="left-lack"]` 不存在（`lackSuit=null`）。**勿写反 筒/条 的颜色**（筒 = azure-deep 蓝、条 = jade 绿）。
  - aria-label：top 座位 chip 的 `attributes('aria-label')` 包含 `乙`、`对家`、`金币 15,500`（`props()` 的 balances：index 2 = 15500）；自座位含 `我`。
  - **旧行为断言改写**（来自计划审查 H2）：`缺万`/`缺筒` 文本断言改为单字（`万`/`筒`）；`.mj-chip__name` / `.mj-chip__nameline` 的 `role="group"` / 关系 aria 断言改为读 `[data-plate]` 根的 `aria-label`（含关系标签）；`.mj-chip__score` 长度 0 的空断言改为断言无 `.mj-chip__info` / `.mj-chip__name` / `.mj-chip__score` 节点。
  - 点击 `[data-plate="top"]` → `.mj-info` 出现；`emitted('seat-info')` 为 `[[2]]`；`.mj__info-mask` 存在；点 mask → 卡片消失；重新打开后点 `.mj-info__close` → 消失。
  - 卡片内容：`props({ seatNames: {1:'甲',2:'乙',3:'丙'}, balances:[12600,4200,15500,8800] })` → 卡片含 `乙`、`对家`、`15,500`；`seatStats: { 2: { status: 'ok', games: 12, wins: 5, maxFan: 4 } }` → `12` / `42%` / `4`；`seatIds` 缺省 → 战绩区 `—` 且无重试；`seatIds: { 2: 'u-2' }` + `seatStats: { 2: { status: 'error' } }` → 有重试按钮，点击后再次 emit `seat-info`。
  - 结算关闭：打开卡片后 `setProps({ settlementRevealed: true })` → 卡片消失；`settlementRevealed: true` 时点击座位不打开、不 emit `seat-info`。
  - 角标与 `.mj__felt` / z-index 源码断言：样式含木框 `box-shadow` 与 `$ftl-color-mj-wood`；`.mj__info-mask` z-index 13、`.mj-info-slot` z-index 14；`.mj__felt` 仍 `inset: 0`。
- [ ] **Step 2: Run → FAIL。** `pnpm -C apps/client exec vitest run test/mahjong-board.test.ts`
- [ ] **Step 3: 实现**（见 Interfaces / 契约）。
- [ ] **Step 4: Run → PASS；再跑 `pnpm -C apps/client exec vitest run test/mahjong-ermj-client.test.ts test/mahjong-ermj-ui.test.ts test/mahjong-skin.test.ts test/source-boundary.test.ts test/animations.test.ts test/table-seat-geometry.test.ts`，只修锚点期望或本任务引入的问题。**
- [ ] **Step 5: Commit**（`feat(client): 麻将牌桌单字角标/木框桌沿/座位点头像开信息卡` + attribution）

---

### Task 13: `table.vue` 接线

**Files:**
- Modify: `apps/client/src/pages/table/table.vue`
- Test: `apps/client/test/table-mahjong-seat-info.test.ts`

**Interfaces:**
- Consumes: `store.seatIds`、`store.playerStats`、`store.fetchPlayerStats`、`SeatStatsState`
- Produces（页面内 computed / handler）：
  - `mahjongSeatStats = computed<Record<number, SeatStatsState>>`：遍历 `store.seatIds`，`store.playerStats[id]` 存在则写入 `[Number(seat)]`；
  - `onSeatInfo(seat: number) { void store.fetchPlayerStats(seat); }`
  - `<MahjongBoard>` 增加 `:seat-ids="store.seatIds"`、`:seat-stats="mahjongSeatStats"`、`@seat-info="onSeatInfo"`（只传给 `MahjongBoard`，不传给其他 Board）。

- [ ] **Step 1: 写失败测试** `table-mahjong-seat-info.test.ts`（仿 `mahjong-ermj-client.test.ts` 的 `setup`：`FakeSocket` + `startGameSession` + `useAuthStore().enterAsDevUser()` + `store.setRoom` + `store.applySnapshot(ermjView())` + `store.applyRoomState({ players: [{ id: 'u-0', seat: 0, nickname: '我' }, { id: 'u-opp', seat: 1, nickname: '甲', balance: 4200, avatar: '' }] })`；`vi.stubGlobal('fetch', …)` 返回 `{ code: 0, data: { games: 12, wins: 5, maxFan: 4 } }` 并记录 URL；设置 `clientConfig.token` 与 `saveSession` 使 `authedGet` 可走）：
  - 点 `.mj__plate[data-plate="top"]` → 请求 URL 含 `/players/u-opp/mahjong-stats`；`flushPromises()` 后 `.mj-info` 显示 `12`、`42%`、`4`；
  - 机器人掩码：`applyRoomState` 给对手 `id: 'seat-1'` → 请求 URL 含 `/players/seat-1/mahjong-stats`（不跳过、不特判），返回 `{ games: 0, wins: 0, maxFan: null }` 时显示 `0`、`—`、`—` 且无重试；
  - 缺 id（`players: [{ seat: 1, nickname: '甲' }]`）→ 点击不开请求，卡片战绩 `—` 无重试。
- [ ] **Step 2: Run → FAIL。** `pnpm -C apps/client exec vitest run test/table-mahjong-seat-info.test.ts`
- [ ] **Step 3: 实现**（见 Interfaces）。`import type { SeatStatsState } from '../../game/seat-stats';`。
- [ ] **Step 4: Run → PASS。**
- [ ] **Step 5: Commit**（`feat(client): 麻将牌桌接线玩家信息卡取数` + attribution）

---

### Task 14: 文档与全量验证

**Files:**
- Modify: `docs/client-protocol.md`（新增 `GET /api/players/:userId/mahjong-stats` 接口条目：需登录、路径参数 `[A-Za-z0-9_-]{1,64}`、响应 `{ code, data: { games, wins, maxFan } }`、口径全量对局+净胜、机器人与查无此人 `{0,0,null}`；更新牌桌「玩家N」回落 / 昵称展示相关描述）
- 可选：`apps/client/src/static/ASSETS.md` 不动（无新素材）。

- [ ] **Step 1: 更新 `docs/client-protocol.md`**（若该文档有牌桌展示昵称描述「牌桌展示回落『玩家N』」，改为「信息卡 / aria-label 显示昵称，牌桌座位只显示头像与金币」）。
- [ ] **Step 2: 全量验证**

Run:
```bash
pnpm -C packages/user-service test
pnpm -C packages/api-gateway test
pnpm -C apps/client test
pnpm -C apps/client run lint
```
Expected: 全部 PASS（记录用例数量；如遇既有环境失败按 docs/dev-process.md §8 如实记录）。再跑真浏览器走查（可用时）：`node scripts/browser-e2e.mjs` 截图麻将桌 1334×750 / 844×390 与信息卡开合。
- [ ] **Step 3: 自检清单**：工作区 `git status` 干净；每个任务一个提交；无新增素材 / 依赖；牌桌区无 `setTimeout/setInterval`；无裸 hex / `1px`。
- [ ] **Step 4: Commit 文档**（`docs(client-protocol): 玩家麻将战绩接口与牌桌座位展示说明` + attribution）

---

## 执行顺序说明

- Task 1–3 是纯函数，可任意顺序先做。
- 服务端（4 → 5）与客户端（6 → 7）可并行。
- Task 8（布局）完成后 Task 10–12 的组件改动才有正确几何可依；Task 9（令牌）需在 Task 12 之前。
- Task 13 依赖 Task 7 + 12。
- Task 14 最后。

---

## 计划审查记录

**2027-01-01 计划对抗审查**（独立子代理；对照真实代码并在 OS 临时目录副本上实跑 400 例 + HUD 矩阵 + 独立不变量 helper；未改仓库文件）：

| 发现 | 级别 | 处置 |
|---|---|---|
| B1 新座位 64×90 使 `calloutTop.bottom = 184 + 102·hud` 在 hud>1.039 时压 `rightPlate.top = 290 + dy`；现有 145 个 HUD 用例与真实 844×390（hud=1.4）牌桌必撞 | 阻断 | D5/Task 8：`sidePlateTop` 290 → **330**（hud=1.4、dy≈0 需 ≥326.8），同步更新基准值（left/right 牌 `top=330`、角标 `330/372`、calloutLeft `top=218`、calloutRight `top=436`、bannerAnchors left `(92,266)` / right `(1238,484)`）；禁止给 `calloutTop×rightPlate` / `cornerBadge×calloutTop` 加豁免 |
| B2 Task 8 新独立不变量用例用 `mahjongHudScale(1)=1` 假绿，恰好掩盖 B1 | 阻断 | Task 8 改用真实 `mahjongHudScale(layoutMetrics(W,H).scale)`，视口清单扩展为 `[1334,750] [1800,1100] [844,390] [1280,720] [1280,590] [800,480] [900,420] [1623.08,750]`，并要求跑既有 `HUD_VIEWPORTS` 矩阵 |
| H1 `mahjong-layout-v21.test.ts:1364-1427` 从 `MahjongSeatChip.vue` CSS 推导角标安全边的旧 describe 会随 T8/T10 失败 | 高 | Task 8 Step 1.2：删除该 describe，替换为新几何不变量（64h 头像盒 + 26h 金币条 = 90h；四角标落在头像盒内；左列 22h 与 status 左缘相切） |
| H2 `mahjong-board.test.ts` 含行为断言（`缺万` 文案、`.mj-chip__name`/`nameline` role/aria、`.mj-chip__score`）与多处硬编码几何值，原 Task 8 Step 4「只更新锚点」不成立 | 高 | Task 8 Step 4 列出几何锚点替换清单（`580→568`、`71.68→79.65`、`seatW 116h→64h`、角标公式、`454→441`、`seatH 48h→90h`、self top `m.height-146-102h`、hub cy、calloutSelf `m.height-182`）；Task 12 增补行为断言改写清单（单字、aria-label、无 info/name/score 节点） |
| H3 spec §5.1 Board 侧 `@click.stop="onSeatInfo(...)"` 在 Vue 3.5 组件事件上 `$event` 为 undefined 会 TypeError | 高 | spec D3/§5.1 已改：Board 监听无修饰符 `@click`；`.stop` 只在 chip 根原生监听 |
| H4 Task 12 角标单字测试映射写反（缺左家、把筒条颜色对调） | 高 | Task 12 改为断言 self=万/wan、right=筒/tong、top=条/tiao、left 不存在 |
| H5 `uni.scss` 路径写错为 `src/styles/uni.scss` | 高 | 全部改为 `apps/client/src/uni.scss`（spec §9、Task 9、File Structure） |
| M1 Task 12 模板 `stats="..."` / `has-player-id="..."` 漏 `:` | 中 | 已改为 `:stats` / `:has-player-id` 并注明全部动态绑定 |
| M2 spec §5.2 status 宽 52、§5.5 props `side`/`canRetry` 与 plan 不一致 | 中 | spec 已同步为 42、`hasPlayerId`（无 `side`/`canRetry`） |
| M3 旧 mj 花色/角标令牌被 skin 测试断言存在，不能删 | 中 | spec D4 与 Task 9 注明保留旧令牌不删 |
| M4 Task 4 controller 测试用 `__dirname` | 低 | 改为 `fileURLToPath(new URL('../src/app.module.ts', import.meta.url))` |
| M5 独立不变量 helper 豁免了 prompt | 低 | helper 增加 prompt 的 4 条关键不等式 + 与 19 个 rect 的独立相交检查 |
| M6 `hu_history` 第二条查询无上限读入 | 低 | 保留（仅 `hu_history IS NOT NULL` 行）；风险登记在本记录的备注与 spec §8 |
| M7 `playerStatsSeq` 全局单序号并发互相作废 | 低 | 当前同时只开一张卡，保留；Task 7 注释已注明 |
| M8 信息卡「无 ID」断言过宽 | 低 | 改为无 `.mj-info__id` 且文本不匹配 `/seat-\d|[0-9a-f]{8}-[0-9a-f]{4}-/` |
| M9 `formatCompactAmount` ≥100万 两位小数会溢出 64 宽金币条 | 低 | 规则改为 `100万 ≤ a < 1亿` 取整万（`1234567 → 123万`、`999999 → 100万`、`9999500 → 1000万`、`99999999 → 1.00亿`），测试同步；spec D2 已改 |
| M10 Task 12 文案残留 `5,500?` | 低 | 改为 `金币 15,500` |
| M11 2 人场输入 left/right 未显式给 `handCount: 1` | 低 | Task 8 注明与 Board 对 `-1` 座的 `seatLoad` 输出一致 |

备注（M6）：`getPlayerMahjongStats` 第二条查询把该玩家全部 `hu_history IS NOT NULL` 行读入应用层解析；正常账号可接受，重度账号变慢的风险已在 spec §8 登记（本次不加缓存/上限，后续若实测慢另立片）。
