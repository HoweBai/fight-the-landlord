# 四川麻将两变体完整平行配置 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让血战到底（xzdd）与血流成河（xlch）各自拥有完整、独立的配置（开关/场次/补位/倍率/抽水/SBR/规则番表/档位），并保持旧客户端按血战镜像工作。

**Architecture:** 配置键从 115 键扩到 125 键：保留 `game.mahjong.enabled` 域总闸，每变体 11 键（`game.mahjong.<v>.*` + `game.levels.mahjong.<v>`），删除 12 个旧共用键。config-service 新迁移把旧值复制到两套并删旧键；room-service 的配置读取全部按 variant 参数化，变体开关在六个入口执法；`/api/config` 用对称 `variants` 并保留顶层血战镜像；后台「四川麻将」组头总闸 + 两个变体子节点。

**Tech Stack:** TypeScript、NestJS、Vue 3/uni-app、TypeORM/MySQL、Redis、Vitest、conformance driver、admin 静态页（vanilla JS）。

## Global Constraints

- 分支 `dev`；每个任务一个 commit；commit 末尾：
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 不推 master、不打 `v*` tag、不部署生产。
- 新键总数 **125**；旧 12 键必须缺席；`/api/config` 顶层仍 **23 键**。
- 迁移时间戳 **`1799000000000`**（全仓唯一）；xlch 迁移后 `enabled=false`（暗上线）。
- 麻将配置读取一律显式带 `variant`；非麻将路径行为逐字不变。
- TDD：每个任务先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。
- 受影响包验证命令：`pnpm -C packages/<pkg> test`、`run lint`、`run build`；
  client 另有 `pnpm -C apps/client run build:h5`；admin 用 `pnpm verify:admin` 与
  `pnpm verify:admin-mahjong-rules`。
- 全量：`pnpm exec turbo run test lint --force --concurrency=1`。
- 本机无 Docker：真栈 conformance 通过 GitHub Actions 定向/权威轮执行。

---

## Phase A：键面 + protocol + config-service

### Task A1: protocol 键面 125 与解析

**Files:**
- Modify: `packages/protocol/src/config.ts`（CONFIG_KEYS / GAME_BOOLEAN_KEYS / GAME_RAKE_KEYS /
  GAME_ENTRY_MULTIPLIER_KEYS / parseConfigValue 的 levels/rules 分支）
- Test: `packages/protocol/src/config.test.ts`

**Interfaces:**
- Produces: `CONFIG_KEYS` 恰 125；所有新键可被 `parseConfigValue(key, value)` 解析；
  `game.levels.mahjong.xzdd|xlch` 走 `parseBaseScoreLevels`；
  `game.mahjong.xzdd|xlch.rules` 走 `parseMahjongRules`。
- Consumes: 无。

- [ ] **Step 1: 写失败测试**

在 `packages/protocol/src/config.test.ts` 增加：

```ts
const MAHJONG_VARIANT_KEYS = [
  'game.mahjong.xzdd.enabled',
  'game.mahjong.xzdd.freeRoomEnabled',
  'game.mahjong.xzdd.goldRoomEnabled',
  'game.mahjong.xzdd.friendRoomEnabled',
  'game.mahjong.xzdd.freeBotFillEnabled',
  'game.mahjong.xzdd.goldBotFillEnabled',
  'game.mahjong.xzdd.entryMultiplier',
  'game.mahjong.xzdd.rakePercent',
  'game.mahjong.xzdd.sbrGoldEnabled',
  'game.mahjong.xzdd.rules',
  'game.levels.mahjong.xzdd',
  'game.mahjong.xlch.enabled',
  'game.mahjong.xlch.freeRoomEnabled',
  'game.mahjong.xlch.goldRoomEnabled',
  'game.mahjong.xlch.friendRoomEnabled',
  'game.mahjong.xlch.freeBotFillEnabled',
  'game.mahjong.xlch.goldBotFillEnabled',
  'game.mahjong.xlch.entryMultiplier',
  'game.mahjong.xlch.rakePercent',
  'game.mahjong.xlch.sbrGoldEnabled',
  'game.mahjong.xlch.rules',
  'game.levels.mahjong.xlch',
] as const;

it('麻将两变体完整平行：CONFIG_KEYS 恰 125，新 22 键在场、旧 12 键缺席', () => {
  expect(CONFIG_KEYS).toHaveLength(125);
  for (const key of MAHJONG_VARIANT_KEYS) expect(CONFIG_KEYS).toContain(key);
  for (const key of [
    'game.mahjong.freeRoomEnabled',
    'game.mahjong.goldRoomEnabled',
    'game.mahjong.friendRoomEnabled',
    'game.mahjong.freeBotFillEnabled',
    'game.mahjong.goldBotFillEnabled',
    'game.mahjong.entryMultiplier',
    'game.mahjong.rakePercent',
    'game.mahjong.sbrGoldEnabled',
    'game.mahjong.rules',
    'game.mahjong.xlchEnabled',
    'game.mahjong.xlchEntryMultiplier',
    'game.levels.mahjong',
  ]) {
    expect(CONFIG_KEYS).not.toContain(key);
  }
});

it('新键解析：布尔/倍率/抽水/档位/规则', () => {
  expect(parseConfigValue('game.mahjong.xzdd.enabled', true)).toBe(true);
  expect(() => parseConfigValue('game.mahjong.xzdd.enabled', 'true')).toThrow(/boolean/);
  expect(parseConfigValue('game.mahjong.xlch.entryMultiplier', 10)).toBe(10);
  expect(parseConfigValue('game.mahjong.xzdd.rakePercent', 10)).toBe(10);
  expect(
    parseConfigValue('game.levels.mahjong.xzdd', [
      { name: '休闲场', baseScore: 15, entryFeePercent: 0 },
    ]),
  ).toEqual([{ name: '休闲场', baseScore: 15, entryFeePercent: 0 }]);
  expect(() => parseConfigValue('game.mahjong.xlch.rules', {})).toThrow();
});
```

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/protocol exec vitest run src/config.test.ts
```

Expected: FAIL（`CONFIG_KEYS` 长度 115、新键不存在）。

- [ ] **Step 3: 实现**

`packages/protocol/src/config.ts`：

1. `CONFIG_KEYS`：
   - 删除 12 个旧键（§4.2），加入 `MAHJONG_VARIANT_KEYS` 的 22 键；
   - 保留 `game.mahjong.enabled`；`game.levels.mahjong` 替换为 `.xzdd`/`.xlch`。
2. `GAME_BOOLEAN_KEYS`：
   - 删除旧 mahjong 场次/补位/SBR/xlchEnabled 布尔键；
   - 加入 `game.mahjong.enabled` 与每变体 7 个布尔键（enabled/free/gold/friend/freeBot/goldBot/sbr），共 15 个麻将布尔键。
3. `GAME_RAKE_KEYS`：删除旧 `game.mahjong.rakePercent`，加 `game.mahjong.xzdd.rakePercent`、`.xlch.rakePercent`。
4. `GAME_ENTRY_MULTIPLIER_KEYS`：删除旧 `game.mahjong.entryMultiplier`/`xlchEntryMultiplier`，加两变体 `entryMultiplier`。
5. `parseConfigValue`：
   - `if (key === 'game.levels.mahjong.xzdd' || key === 'game.levels.mahjong.xlch') return parseBaseScoreLevels(value);`
   - `if (key === 'game.mahjong.xzdd.rules' || key === 'game.mahjong.xlch.rules') return parseMahjongRules(value);`
   - 删除旧 `game.levels.mahjong` / `game.mahjong.rules` 分支。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C packages/protocol exec vitest run src/config.test.ts
pnpm -C packages/protocol run lint
```

Expected: PASS、tsc 0。

- [ ] **Step 5: 提交**

```bash
git add packages/protocol/src/config.ts packages/protocol/src/config.test.ts
git commit -m "feat(protocol): 麻将两变体完整平行配置键面"
```

### Task A2: config-service 迁移 `1799000000000`

**Files:**
- Create: `packages/config-service/src/migrations/1799000000000-MahjongVariantConfigSplit.ts`
- Test: `packages/config-service/test/migration.test.ts`

**Interfaces:**
- Produces: 迁移 `MahjongVariantConfigSplit1799000000000`；up 把旧 12 键复制到两套 22 键并删旧键；
  down 从 `xzdd.*` 回填旧共用键、从 `xlch.*` 回填两个旧 xlch 键并删 22 新键。
- Consumes: `normalizeDbJson`/`insertIgnore` 模式（照 `1796600000000-SplitGameConfig.ts`）。

- [ ] **Step 1: 写失败测试**

在 `packages/config-service/test/migration.test.ts` 增加（沿用该文件现有的 query 记录器形态，
不引入新 helper）：

```ts
const OLD_KEYS = [
  'game.mahjong.freeRoomEnabled', 'game.mahjong.goldRoomEnabled',
  'game.mahjong.friendRoomEnabled', 'game.mahjong.freeBotFillEnabled',
  'game.mahjong.goldBotFillEnabled', 'game.mahjong.entryMultiplier',
  'game.mahjong.rakePercent', 'game.mahjong.sbrGoldEnabled',
  'game.mahjong.rules', 'game.mahjong.xlchEnabled',
  'game.mahjong.xlchEntryMultiplier', 'game.levels.mahjong',
] as const;

it('MahjongVariantConfigSplit up：旧值复制两套、xlch 强制 false、删旧键、version=globalMax', async () => {
  const statements: Array<{ sql: string; params?: unknown[] }> = [];
  const oldRows = [
    { key: 'game.mahjong.freeRoomEnabled', value: true, version: 7 },
    { key: 'game.mahjong.entryMultiplier', value: 25, version: 7 },
    { key: 'game.mahjong.rakePercent', value: 5, version: 7 },
    { key: 'game.mahjong.sbrGoldEnabled', value: true, version: 7 },
    { key: 'game.mahjong.xlchEnabled', value: true, version: 7 },
    { key: 'game.mahjong.xlchEntryMultiplier', value: 40, version: 7 },
    { key: 'game.mahjong.rules', value: JSON.stringify({ preset: 'chengdu' }), version: 7 },
    { key: 'game.levels.mahjong', value: JSON.stringify([{ name: 'A', baseScore: 9, entryFeePercent: 0 }]), version: 7 },
  ];
  const runner = {
    query: async (sql: string, params?: unknown[]) => {
      statements.push({ sql, params });
      if (sql.includes('SELECT MAX(`version`)')) return [{ maxVersion: 7 }];
      if (sql.includes('SELECT `key`')) return oldRows;
      return undefined;
    },
  } as unknown as QueryRunner;
  await new MahjongVariantConfigSplit1799000000000().up(runner);

  const insert = statements.find((s) => s.sql.includes('INSERT IGNORE'))!;
  const values = new Map<string, unknown>();
  for (let i = 0; i < insert.params!.length; i += 4) {
    values.set(String(insert.params![i]), insert.params![i + 1]);
  }
  expect(values.get('game.mahjong.xzdd.enabled')).toBe(JSON.stringify(true));
  expect(values.get('game.mahjong.xlch.enabled')).toBe(JSON.stringify(false)); // 强制暗上线
  expect(values.get('game.mahjong.xzdd.entryMultiplier')).toBe(JSON.stringify(25));
  expect(values.get('game.mahjong.xlch.entryMultiplier')).toBe(JSON.stringify(40));
  expect(values.get('game.mahjong.xzdd.rakePercent')).toBe(JSON.stringify(5));
  expect(values.get('game.mahjong.xlch.rakePercent')).toBe(JSON.stringify(5));
  expect(String(values.get('game.levels.mahjong.xlch'))).toContain('baseScore');
  expect(values.size).toBe(22);
  expect(Number(insert.params![2])).toBe(7); // version = 迁移前 globalMax

  const del = statements.find((s) => s.sql.includes('DELETE FROM `platform_config`'))!;
  expect(new Set(del.params)).toEqual(new Set(OLD_KEYS));
});

it('MahjongVariantConfigSplit down：从两变体回填旧键并删 22 新键', async () => {
  const statements: Array<{ sql: string; params?: unknown[] }> = [];
  const newRows = [
    { key: 'game.mahjong.xzdd.freeRoomEnabled', value: false, version: 8 },
    { key: 'game.mahjong.xzdd.entryMultiplier', value: 30, version: 8 },
    { key: 'game.mahjong.xzdd.rakePercent', value: 5, version: 8 },
    { key: 'game.mahjong.xzdd.sbrGoldEnabled', value: true, version: 8 },
    { key: 'game.mahjong.xzdd.rules', value: JSON.stringify({ preset: 'chengdu' }), version: 8 },
    { key: 'game.mahjong.xlch.enabled', value: false, version: 8 },
    { key: 'game.mahjong.xlch.entryMultiplier', value: 10, version: 8 },
  ];
  const runner = {
    query: async (sql: string, params?: unknown[]) => {
      statements.push({ sql, params });
      if (sql.includes('SELECT `key`')) return newRows;
      return undefined;
    },
  } as unknown as QueryRunner;
  await new MahjongVariantConfigSplit1799000000000().down(runner);

  const upsert = statements.find((s) => s.sql.includes('ON DUPLICATE KEY UPDATE'))!;
  expect(upsert).toBeDefined();
  const values = new Map<string, unknown>();
  for (let i = 0; i < upsert.params!.length; i += 4) {
    values.set(String(upsert.params![i]), upsert.params![i + 1]);
  }
  expect(values.get('game.mahjong.entryMultiplier')).toBe(JSON.stringify(30));
  expect(values.get('game.mahjong.xlchEnabled')).toBe(JSON.stringify(false));
  expect(values.get('game.mahjong.xlchEntryMultiplier')).toBe(JSON.stringify(10));
  expect(values.size).toBe(12);

  const del = statements.find((s) => s.sql.includes('DELETE FROM `platform_config`'))!;
  expect(del.params).toHaveLength(22);
});
```

> 真实实现按 4 条 up 查询（SELECT 旧键 → SELECT MAX → 一条多值 INSERT IGNORE 22 键 →
> DELETE 12 旧键）与 3 条 down 查询（SELECT 新键 → 一条 INSERT ... ON DUPLICATE KEY UPDATE
> 回填 12 旧键 → DELETE 22 新键）。上表按每键 4 参数（key/value/version/updated_by）断言；
> 不得写成逐键 22 条 INSERT（版本/审计一致性难保证）。

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/config-service exec vitest run test/migration.test.ts
```

Expected: FAIL（迁移类不存在）。

- [ ] **Step 3: 实现迁移**

Create `packages/config-service/src/migrations/1799000000000-MahjongVariantConfigSplit.ts`：
照 `SplitGameConfig` 的 `normalizeDbJson`、`globalMax` 写法；查询形状固定为：

**up（4 条）**
1. `SELECT key, value, version FROM platform_config WHERE key IN (12 个旧键占位)`；
2. `SELECT MAX(version) AS maxVersion FROM platform_config`；
3. 一条多值 `INSERT IGNORE INTO platform_config (key,value,version,updated_at,updated_by)
   VALUES (?,?,?,NOW(3),?),(...22 组)`；
4. `DELETE FROM platform_config WHERE key IN (12 个旧键占位)`。

取值：
- xzdd 11 键：旧共用值/默认（enabled=true；free/gold/friend/bot=false；entry=10；
  rake=0；sbr=false；rules=成都默认；levels=默认档位）；
- xlch 11 键：旧共用值；`enabled=false`（强制暗上线）；`entryMultiplier =
  oldXlchMultiplier ?? oldSharedMultiplier ?? 10`；rules/levels 同旧共用值；
- 每个值先 `normalizeDbJson`，再 `JSON.stringify`；
- 新键 version 一律 `globalMax`（至少 1）。

**down（3 条）**
1. `SELECT key, value, version FROM platform_config WHERE key IN (22 个新键占位)`；
2. 一条 `INSERT INTO platform_config (...) VALUES (12 组旧键) ON DUPLICATE KEY UPDATE
   value=VALUES(value), version=VALUES(version), updated_at=NOW(3), updated_by=VALUES(updated_by)`：
   旧共用 10 键取 `xzdd.*`；`game.mahjong.xlchEnabled` 取 `xlch.enabled`；
   `game.mahjong.xlchEntryMultiplier` 取 `xlch.entryMultiplier`；version = globalMax+1；
3. `DELETE FROM platform_config WHERE key IN (22 个新键占位)`。

不 publish `config:changed`（启动迁移；发布重启缓存）。

- [ ] **Step 4: 跑绿 + 时间戳唯一断言**

```bash
pnpm -C packages/config-service exec vitest run test/migration.test.ts
pnpm -C packages/config-service test
pnpm -C packages/config-service run lint
```

Expected: PASS；全仓迁移时间戳唯一断言不红。

- [ ] **Step 5: 提交**

```bash
git add packages/config-service/src/migrations/1799000000000-MahjongVariantConfigSplit.ts packages/config-service/test/migration.test.ts
git commit -m "feat(config): 麻将两变体配置拆分迁移"
```

### Task A3: client-config 对称 variants + 顶层血战镜像

**Files:**
- Modify: `packages/config-service/src/config/client-config.controller.ts`
- Modify: `packages/protocol/src/config.ts`（`ClientGameVariantConfig` 字段）
- Test: `packages/config-service/test/client-config.test.ts`

**Interfaces:**
- Produces: `GET /api/config` 的 `games.mahjong`：
  - 顶层 `enabled = master && xzdd.enabled`、档位/场次/倍率/规则 = xzdd；
  - `variants = { xzdd: {...}, xlch: {...} }`，每变体含
    `enabled/entryMultiplier/baseScoreLevels/freeRoomEnabled/goldRoomEnabled/friendRoomEnabled/mahjongRules`；
  - `enabled` 已与总闸合成（`mahjongVariantPlayable`）。
- Consumes: Task A1 的键；`readLevels`/`readBoolean`/`parseConfigValue`。

- [ ] **Step 1: 写失败测试**

在 `client-config.test.ts` 的精确夹具里断言：

```ts
expect(cfg.games.mahjong.enabled).toBe(true);          // 总闸&&xzdd
expect(cfg.games.mahjong.baseScoreLevels).toEqual(xzddLevels);
expect(cfg.games.mahjong.variants?.xzdd).toMatchObject({
  enabled: true,
  entryMultiplier: 25,
  baseScoreLevels: xzddLevels,
  freeRoomEnabled: true,
  goldRoomEnabled: true,
  friendRoomEnabled: false,
});
expect(cfg.games.mahjong.variants?.xlch).toMatchObject({
  enabled: false,
  entryMultiplier: 40,
  baseScoreLevels: xlchLevels,
  freeRoomEnabled: false,
  goldRoomEnabled: false,
  friendRoomEnabled: false,
});
expect(Object.keys(cfg.games.mahjong.variants ?? {})).toEqual(['xzdd', 'xlch']);
// 顶层键集仍 23，不得出现内部键名
expect(Object.keys(cfg)).toHaveLength(23);
```

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/config-service exec vitest run test/client-config.test.ts
```

Expected: FAIL（variants 只有 xlch、字段不全）。

- [ ] **Step 3: 实现**

`client-config.controller.ts`：
- 读两变体的 11 键（`readBoolean/readInt/readLevels/readMahjongRules` 按变体键）；
- `mahjongVariantPlayable(v) = master && variant.enabled`；
- 顶层字段取 xzdd；`variants` 同时给 xzdd/xlch；
- 缺键/坏值：xzdd 缺字段回落顶层；xlch 缺键 `enabled=false`、倍率回落 xzdd→10；
- `/api/config` 顶层 23 键不变。
`packages/protocol/src/config.ts` 的 `ClientGameVariantConfig` 扩展为 §7.1 的字段（全部可选）。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C packages/config-service test
pnpm -C packages/config-service run lint
pnpm -C packages/protocol test
```

- [ ] **Step 5: 提交**

```bash
git add packages/config-service/src/config/client-config.controller.ts packages/protocol/src/config.ts packages/config-service/test/client-config.test.ts
git commit -m "feat(config): 麻将两变体客户端配置交付"
```

### Task A4: 精确夹具/种子/计数更新

**Files:**
- Modify: `packages/config-service/test/helpers/config-probe.ts`
- Modify: `packages/config-service/test/admin.controller.test.ts`
- Modify: `packages/config-service/test/config.rpc.test.ts`
- Modify: `packages/config-service/test/platform-config.service.test.ts`
- Modify: `packages/protocol/src/config.test.ts`
- Test: 上述文件

**Interfaces:**
- Consumes: A1/A2/A3。
- Produces: 所有精确清单以 125 键/两变体为准；旧键缺席。

- [ ] **Step 1: 写失败测试（逐文件）**

- `config-probe.ts` seed 列表：22 新键 + `game.mahjong.enabled`，旧 12 键删除；
- `admin.controller.test.ts`：115 → 125；
- `config.rpc.test.ts`：旧 xlch 两键改为 `game.mahjong.xzdd|xlch.*`；
- `platform-config.service.test.ts`：旧键清单替换；
- `config.test.ts`：布尔/倍率/抽水/关卡精确集更新。

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/config-service test
pnpm -C packages/protocol test
```

- [ ] **Step 3: 实现清单**

逐文件替换旧键/旧计数；seed 列表写死新 125（22 新键 + `game.mahjong.enabled` + 其余非麻将键）；
若现有 helper 已从 `CONFIG_KEYS` 生成则沿用生成，否则逐个列出，禁止保留旧 115/旧 12 键。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C packages/config-service test
pnpm -C packages/protocol test
pnpm -C packages/config-service run lint
```

- [ ] **Step 5: 提交**

```bash
git add packages/config-service/test packages/protocol/src/config.test.ts
git commit -m "test(config): 两变体精确夹具与计数"
```

---

## Phase B：room-service 服务端

### Task B1: config-cache 变体 getter + 测试替身

**Files:**
- Modify: `packages/room-service/src/config/config-cache.service.ts`
- Modify: `packages/room-service/test/helpers/config-cache.stub.ts`
- Test: `packages/room-service/test/config-cache.test.ts`（或既有同名测试）

**Interfaces:**
- Produces（完整签名）：
```ts
gameEnabled(gameType: GameType): boolean;
mahjongVariantEnabled(v: MahjongVariant): boolean;
mahjongVariantPlayable(v: MahjongVariant): boolean;
friendRoomEnabled(gameType: GameType, v?: MahjongVariant): boolean;
freeRoomEnabled(gameType: GameType, v?: MahjongVariant): boolean;
goldRoomEnabled(gameType: GameType, v?: MahjongVariant): boolean;
freeBotFillEnabled(gameType: GameType, v?: MahjongVariant): boolean;
goldBotFillEnabled(gameType: GameType, v?: MahjongVariant): boolean;
botFillEnabled(mode: 'random' | 'gold', gameType: GameType, v?: MahjongVariant): boolean;
entryMultiplier(gameType: GameType, v?: MahjongVariant): number;
rakePercent(gameType: GameType, v?: MahjongVariant): number;
mahjongSbrGoldEnabled(v: MahjongVariant): boolean;
mahjongRules(v: MahjongVariant): MahjongRulesConfig;
entryFeePercents(gameType: GameType, v?: MahjongVariant): ReadonlyArray<number>;
baseScoreLevels(gameType: GameType, v?: MahjongVariant): Promise<BaseScoreLevel[]>;
```
- 麻将缺键默认：xzdd true / xlch false；非法 false；xlch 倍率回落 xzdd→10；
  非麻将忽略 variant，读旧键。

- [ ] **Step 1: 写失败测试**

```ts
it('mahjongVariantEnabled：总闸/变体/缺键/非法', () => {
  setSnapshot({
    'game.mahjong.enabled': true,
    'game.mahjong.xzdd.enabled': true,
    'game.mahjong.xlch.enabled': false,
  });
  expect(cache.mahjongVariantEnabled('xzdd')).toBe(true);
  expect(cache.mahjongVariantEnabled('xlch')).toBe(false);
  expect(cache.mahjongVariantPlayable('xzdd')).toBe(true);
  setSnapshot({ 'game.mahjong.enabled': false, 'game.mahjong.xzdd.enabled': true });
  expect(cache.mahjongVariantEnabled('xzdd')).toBe(true);      // 只变体键
  expect(cache.mahjongVariantPlayable('xzdd')).toBe(false);   // 总闸合成
  setSnapshot({ 'game.mahjong.xzdd.enabled': 'yes' as never });
  expect(cache.mahjongVariantEnabled('xzdd')).toBe(false);    // 非法 false
});

it('场次/倍率/抽水/档位/规则按 variant 取，互不串', () => {
  setSnapshot({
    'game.mahjong.xzdd.freeRoomEnabled': true,
    'game.mahjong.xlch.freeRoomEnabled': false,
    'game.mahjong.xzdd.entryMultiplier': 25,
    'game.mahjong.xlch.entryMultiplier': 40,
    'game.mahjong.xzdd.rakePercent': 5,
    'game.mahjong.xlch.rakePercent': 10,
    'game.levels.mahjong.xzdd': [{ name: 'A', baseScore: 5, entryFeePercent: 0 }],
    'game.levels.mahjong.xlch': [{ name: 'B', baseScore: 15, entryFeePercent: 0 }],
  });
  expect(cache.freeRoomEnabled('mahjong', 'xzdd')).toBe(true);
  expect(cache.freeRoomEnabled('mahjong', 'xlch')).toBe(false);
  expect(cache.entryMultiplier('mahjong', 'xzdd')).toBe(25);
  expect(cache.entryMultiplier('mahjong', 'xlch')).toBe(40);
  expect(cache.rakePercent('mahjong', 'xzdd')).toBe(5);
  expect(cache.rakePercent('mahjong', 'xlch')).toBe(10);
  expect(cache.baseScoreLevelsSyncForTest('mahjong', 'xzdd')?.[0]?.baseScore).toBe(5);
  expect(cache.baseScoreLevelsSyncForTest('mahjong', 'xlch')?.[0]?.baseScore).toBe(15);
});
```

> `baseScoreLevelsSyncForTest` 仅用于测试读数；生产实现可保留私有 `readLevels`，
> 测试通过既有 `baseScoreLevels` async 方法断言。不要为测试新增生产 API；若使用
> 既有 async getter，直接 `await cache.baseScoreLevels(...)`。

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/room-service exec vitest run test/config-cache.test.ts
```

- [ ] **Step 3: 实现**

- `gameBool/gameInt` 增加 `variant?: MahjongVariant`：麻将读 `game.mahjong.<v>.<field>`；
  非麻将走旧键。
- `mahjongVariantEnabled`：缺键 xzdd true/xlch false；非法 false；
  `mahjongVariantPlayable = gameEnabled('mahjong') && mahjongVariantEnabled`。
- `entryMultiplier`：xlch 缺键回落 xzdd；xzdd 缺键 10。
- `rakePercent`/`mahjongSbrGoldEnabled`/`mahjongRules`/`entryFeePercents`/`baseScoreLevels` 按 variant。
- `config-cache.stub.ts` 同步新签名；删除 `mahjongXlchEnabled`/`mahjongXlchEntryMultiplier`。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C packages/room-service exec vitest run test/config-cache.test.ts
pnpm -C packages/room-service run lint
```

- [ ] **Step 5: 提交**

```bash
git add packages/room-service/src/config/config-cache.service.ts packages/room-service/test/helpers/config-cache.stub.ts packages/room-service/test/config-cache.test.ts
git commit -m "feat(room): 配置缓存按麻将变体读取"
```

### Task B2: 匹配与 processQueue 变体闸

**Files:**
- Modify: `packages/room-service/src/match/match.service.ts`
- Modify: `packages/room-service/src/gateway/message.router.ts`（handleMatch 部分）
- Test: `packages/room-service/test/match-xlch-gate.test.ts`、`match.service.test.ts`

**Interfaces:**
- Consumes: B1。
- Produces: xzdd 5 段队列归一 `variant ?? 'xzdd'`；总闸早退在前；变体关在 failExpired 之后跳过；
  `assertKnownBaseScore(gameType, baseScore, variant)`；`createGameRoom` 透传 variant；
  `botFillEnabled(mode, gameType, variant)`。

- [ ] **Step 1: 写失败测试**

```ts
it('xzdd 关：新匹配 12012；存量票先 12007；xlch 不受影响', async () => {
  setConfig({ 'game.mahjong.enabled': true, 'game.mahjong.xzdd.enabled': false,
              'game.mahjong.xlch.enabled': true });
  expect(await handleMatch({ variant: 'xzdd' })).toMatchObject({ code: 12012 });
  // 预置 xzdd 存量票 + 超过 30s 窗口 ⇒ failExpired ⇒ 12007
  // xlch 新匹配正常入队
});

it('两组档位不同：xzdd 底分 5 可入队、xlch 底分 5 被拒/反之', async () => {
  setConfig({ 'game.levels.mahjong.xzdd': [{ name: 'A', baseScore: 5 }],
              'game.levels.mahjong.xlch': [{ name: 'B', baseScore: 15 }] });
  expect(assertKnownBaseScore('mahjong', 5, 'xzdd')).toBe(true);
  expect(assertKnownBaseScore('mahjong', 5, 'xlch')).toBe(false);
});
```

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/room-service exec vitest run test/match-xlch-gate.test.ts test/match.service.test.ts
```

- [ ] **Step 3: 实现**

- `handleMatch`：xlch 旧 getter 改 `mahjongVariantEnabled(v)`；xzdd 也检查；
  已同维度 12009 顺序不变；总闸 `gameEnabled` 检查保持在前。
- `processQueue`：入口 `if (!gameEnabled) return;` 保持；随后 failExpired；
  跳过 `variantOf(queue) && !mahjongVariantEnabled(v)` 的桶；xzdd 5 段归一 xzdd。
- `assertKnownBaseScore`/`createGameRoom`/`botFillEnabled`/levels 全部带 variant。
- 存量票 12007 复用现有 failExpired。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C packages/room-service test
pnpm -C packages/room-service run lint
```

- [ ] **Step 5: 提交**

```bash
git add packages/room-service/src/match/match.service.ts packages/room-service/src/gateway/message.router.ts packages/room-service/test/match-xlch-gate.test.ts packages/room-service/test/match.service.test.ts
git commit -m "feat(match): 麻将两变体开关与档位执法"
```

### Task B3: 建房/入座/好友房列表按变体

**Files:**
- Modify: `packages/room-service/src/rooms/rooms.controller.ts`
- Modify: `packages/room-service/src/rooms/rooms.service.ts`
- Modify: `packages/room-service/src/gateway/message.router.ts`（room.join/practice 部分）
- Test: `packages/room-service/test/room-join-variant.test.ts`、`rooms.service.test.ts`、`rooms.controller.test.ts`

**Interfaces:**
- Consumes: B1。
- Produces: REST/WS create/join 用 `variant ?? 'xzdd'`；变体关 12012；
  `RoomsService.create()` 档位按 variant（默认档/非法底分/坏表）；
  好友房列表逐房谓词 `friendRoomEnabled(room.gameType, room.variant ?? 'xzdd')`；
  `entryFeePercents`/收费链 variant。

- [ ] **Step 1: 写失败测试**

```ts
it('xlch 好友房：xzdd 关、xlch 开 ⇒ 只返回 xlch 房；xzdd 房不出现', async () => {
  setConfig({ 'game.mahjong.xzdd.friendRoomEnabled': false,
              'game.mahjong.xlch.friendRoomEnabled': true });
  // 预置 xzdd/xlch 两房 meta
  expect(await listRooms()).toEqual([expect.objectContaining({ variant: 'xlch' })]);
});

it('REST 建 xlch 房用 xlch 档位：xlch 底分 15 通过、xzdd 不认', async () => {
  setConfig({ 'game.levels.mahjong.xzdd': [{ name: 'A', baseScore: 5 }],
              'game.levels.mahjong.xlch': [{ name: 'B', baseScore: 15 }] });
  await expect(create({ gameType: 'mahjong', variant: 'xlch', baseScore: 15 })).resolves.toBeTruthy();
  await expect(create({ gameType: 'mahjong', variant: 'xlch', baseScore: 5 })).rejects.toMatchObject({ code: 10001 });
});
```

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/room-service exec vitest run test/room-join-variant.test.ts test/rooms.service.test.ts
```

- [ ] **Step 3: 实现**

- `rooms.controller` 列表：逐房 `friendRoomEnabled(room.gameType, room.variant ?? 'xzdd')`；
  非麻将保持现状；REST 建房 variant 检查 12012。
- `rooms.service.create`：variant 归一；`baseScoreLevels(gameType, variant)`；
  `Math.min` 默认档与非法底分检查用该表；`entryFeePercents(gameType, variant)`。
- `rooms.service.join`/WS join：`room.variant ?? 'xzdd'` 的好友房开关与变体闸；
  先校验再占座。
- `message.router` practice 好友房开关带 variant。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C packages/room-service test
pnpm -C packages/room-service run lint
```

- [ ] **Step 5: 提交**

```bash
git add packages/room-service/src/rooms/rooms.controller.ts packages/room-service/src/rooms/rooms.service.ts packages/room-service/src/gateway/message.router.ts packages/room-service/test/room-join-variant.test.ts packages/room-service/test/rooms.service.test.ts
git commit -m "feat(rooms): 建房入座与好友房列表按变体"
```

### Task B4: 开局/结算/机器人按变体

**Files:**
- Modify: `packages/room-service/src/rooms/rooms.start.ts`
- Modify: `packages/room-service/src/currency/settle.service.ts`
- Modify: `packages/room-service/src/currency/robot-funding.ts`
- Test: `packages/room-service/test/rooms-start-mahjong.test.ts`、`packages/room-service/test/currency/*.test.ts`

**Interfaces:**
- Consumes: B1。
- Produces: `rooms.start` 变体关 fatal、rules/SBR/台费/档位名 variant；
  settle `rakePercent(gameType, variant)`；robot `computeTop` 用变体档位×倍率。

- [ ] **Step 1: 写失败测试**

```ts
it('xlch 开局用 xlch 规则快照与 SBR', async () => {
  setConfig({ 'game.mahjong.xlch.rules': xlchRules, 'game.mahjong.xlch.sbrGoldEnabled': true,
              'game.mahjong.xzdd.rules': xzddRules, 'game.mahjong.xzdd.sbrGoldEnabled': false });
  await startRoom({ variant: 'xlch' });
  expect(gameStartMock).toHaveBeenCalledWith(expect.objectContaining({
    variant: 'xlch', rules: expect.objectContaining(xlchRules),
  }));
});

it('结算 rake：xlch 10% 与 xzdd 5% 不同', async () => {
  setConfig({ 'game.mahjong.xzdd.rakePercent': 5, 'game.mahjong.xlch.rakePercent': 10 });
  expect(await settleForVariant('xzdd')).toMatchObject({ rakeTotal: 5 });
  expect(await settleForVariant('xlch')).toMatchObject({ rakeTotal: 10 });
});

it('机器人 top：xlch 档位最大×倍率', async () => {
  setConfig({ 'game.levels.mahjong.xlch': [{ baseScore: 15 }, { baseScore: 80 }],
              'game.mahjong.xlch.entryMultiplier': 10 });
  expect(computeTop('mahjong', 'xlch')).toBe(800);
});
```

- [ ] **Step 2: 跑红**

```bash
pnpm -C packages/room-service exec vitest run test/rooms-start-mahjong.test.ts test/currency
```

- [ ] **Step 3: 实现**

- `rooms.start`：`variant = room.variant ?? 'xzdd'`；变体关 fatal（总闸不新增 fatal）；
  `mahjongRules(variant)`、`mahjongSbrGoldEnabled(variant)`、`entryFeePercents(gameType, variant)`、
  `levelNameFor(gameType, variant)`、补位/倍率同 variant；`game.start({ variant, rules })`。
- `settle.service`：`rakePercent(gameType, variant)`（麻将变体归一 xzdd）。
- `robot-funding`：`baseScoreLevels(gameType, variant)`、`entryMultiplier(gameType, variant)`。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C packages/room-service test
pnpm -C packages/room-service run lint
pnpm -C packages/room-service run build
```

- [ ] **Step 5: 提交**

```bash
git add packages/room-service/src/rooms/rooms.start.ts packages/room-service/src/currency/settle.service.ts packages/room-service/src/currency/robot-funding.ts packages/room-service/test/rooms-start-mahjong.test.ts packages/room-service/test/currency
git commit -m "feat(room): 开局结算与机器人按变体"
```

### Task B5: game-service 变体规则快照回归锁

**Files:**
- Modify（仅当回归测试红；预期 rules 已透传则不动）：
  `packages/game-service/src/games/mahjong/{runtime,view,record}.ts`、
  `packages/game-service/src/game/game.service.ts`
- Test: `packages/game-service/test/mahjong-variant-rules.test.ts`（新建）

**Interfaces:**
- Consumes: B4 的 `game.start({ variant, rules })`。
- Produces: 会话 `session.variant/session.rules`、视图 `mahjongRules`、记录 rules 快照
  都取该变体规则；两变体不同番值不串。

- [ ] **Step 1: 写回归测试**

```ts
const xzddRules = { ...DEFAULT_MAHJONG_RULES, maxFan: 6 };
const xlchRules = { ...DEFAULT_MAHJONG_RULES, maxFan: 5 };

it('xlch 会话持有自己的 rules 快照，视图/记录不串 xzdd', async () => {
  await service.startGame({ roomCode: 'R-XLCH', variant: 'xlch', rules: xlchRules } as never);
  const session = await service.loadSessionForTest('R-XLCH'); // 或既有读取路径
  expect(session.variant).toBe('xlch');
  expect(session.rules.maxFan).toBe(5);
  const view = buildMahjongView(session, 0);
  expect(view.mahjongRules?.maxFan).toBe(5);
  const record = buildMahjongRecord(session, { /* 既有最小入参 */ } as never);
  expect(record.rules.maxFan).toBe(5);
});
```

> 如果现有 `startGame`/`loadSession`/`buildMahjongRecord` 的测试夹具不同，按同文件既有
> `game.service.test.ts`/`mahjong-record.test.ts` 的构造方式改写；不要引入新的测试专用生产 API。

- [ ] **Step 2: 跑测（预期 PASS；若红则补 rules 透传）**

```bash
pnpm -C packages/game-service exec vitest run test/mahjong-variant-rules.test.ts
```

- [ ] **Step 3: 若红，最小实现**

`game.start` 把 dto.variant/rules 透传到 `createMahjongSession`；view/record 取
`session.rules`（已有则不动）。

- [ ] **Step 4: 跑绿 + 全包**

```bash
pnpm -C packages/game-service test
pnpm -C packages/game-service run lint
```

- [ ] **Step 5: 提交**

```bash
git add packages/game-service/src packages/game-service/test/mahjong-variant-rules.test.ts
git commit -m "test(game): 两变体规则快照回归锁"
```

---

## Phase C：客户端

### Task C1: store/composable 变体解析

**Files:**
- Modify: `apps/client/src/stores/game.ts`
- Modify: `apps/client/src/composables/useClientConfig.ts`
- Test: `apps/client/src/stores/game*.test.ts`、`apps/client/src/composables/*.test.ts`

**Interfaces:**
- Consumes: Task A3 的 `/api/config` 形状。
- Produces:
```ts
variantEnabled(v: MahjongVariant): boolean;
variantPlayable(v: MahjongVariant): boolean;
activeVariantConfig(): ClientGameVariantConfig | null;
activeLevels(): BaseScoreLevel[];
activeFreeRoomEnabled(): boolean;
activeGoldRoomEnabled(): boolean;
activeFriendRoomEnabled(): boolean;
activeEntryMultiplier(): number | null;
activeHasSessions(): boolean;
goldThreshold(): number | null;
repairActiveVariant(): void;
mahjongRulesByVariant(): Partial<Record<MahjongVariant, MahjongRulesClientView>>;
refreshMahjongRules(v: MahjongVariant): Promise<void>;
```
- 非麻将走 `games[activeMode]`；xzdd 缺字段回落顶层；xlch 缺必需字段不可玩。

- [ ] **Step 1: 写失败测试**

```ts
it('xzdd 关、xlch 开：只显示血流卡，血战卡不可玩', () => {
  store.games.mahjong = {
    enabled: false, baseScoreLevels: [],
    variants: { xzdd: { enabled: false }, xlch: { enabled: true, freeRoomEnabled: true,
      baseScoreLevels: [{ name: 'B', baseScore: 15 }] } },
  } as never;
  store.setActiveMode('mahjong', 'xlch');
  expect(store.variantEnabled('xzdd')).toBe(false);
  expect(store.variantEnabled('xlch')).toBe(true);
  expect(store.variantPlayable('xlch')).toBe(true);
  expect(store.activeLevels[0]?.baseScore).toBe(15);
  expect(store.activeHasSessions).toBe(true);
});

it('非麻将 ddz/pdk 不走 variants，档位/场次逐字不变', () => {
  store.setActiveMode('doudizhu');
  expect(store.activeLevels).toEqual(store.games.doudizhu?.baseScoreLevels ?? []);
});

it('半成品 variants.xlch 缺档位 ⇒ 不可玩', () => {
  store.games.mahjong = { enabled: true, baseScoreLevels: [],
    variants: { xlch: { enabled: true, entryMultiplier: 10 } } } as never;
  expect(store.variantPlayable('xlch')).toBe(false);
});
```

- [ ] **Step 2: 跑红**

```bash
pnpm -C apps/client test -- --run src/stores/game
```

- [ ] **Step 3: 实现**

- `variantEnabled`/`variantPlayable`/`activeVariantConfig` 按 §7.2；
- 所有 active getter 走 activeVariantConfig，非麻将回落 `games[activeMode]`；
- `activeHasSessions = activeFreeRoomEnabled || activeGoldRoomEnabled`；
- `gamePlayable('mahjong')` 任一 variantPlayable；`modeEnabled` 不改；
- `repairActiveVariant` 可用集合重选；
- `repairRoomMode` 按变体档位；
- `mahjongRulesByVariant`；`refreshMahjongRules(variant)` in-flight 以 variant 为键。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C apps/client test -- --run src/stores/game src/composables
pnpm -C apps/client run lint
```

- [ ] **Step 5: 提交**

```bash
git add apps/client/src/stores/game.ts apps/client/src/composables/useClientConfig.ts apps/client/src/stores/game*.test.ts apps/client/src/composables/*.test.ts
git commit -m "feat(client): 两变体配置解析与 store 读点"
```

### Task C2: 大厅/玩法页接线

**Files:**
- Modify: `apps/client/src/pages/lobby/lobby.vue`
- Modify: `apps/client/src/pages/game/game.vue`
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（规则弹层入口如涉及）
- Test: `apps/client/src/pages/lobby/*.test.ts`、`apps/client/src/pages/game/*.test.ts`

**Interfaces:**
- Consumes: C1。
- Produces: 两卡按 `variantPlayable` 渲染；档位/场次/门槛/规则弹层按 active variant；
  `enterLevel`/join/rematch 带 activeVariant；好友房列表按 variant。

- [ ] **Step 1: 写失败测试**

```ts
it('大厅：xzdd 关、xlch 开 ⇒ 只渲染血流卡；档位取 xlch', async () => {
  mountLobby({ variants: { xzdd: { enabled: false }, xlch: { enabled: true,
    freeRoomEnabled: true, baseScoreLevels: [{ name: 'B', baseScore: 15 }] } } });
  expect(wrapper.findAll('.lobby__mode')).toHaveLength(1);
  expect(wrapper.text()).toContain('血流成河');
  expect(wrapper.text()).toContain('底分 15');
});
```

- [ ] **Step 2: 跑红**

```bash
pnpm -C apps/client test -- --run src/pages/lobby src/pages/game
```

- [ ] **Step 3: 实现**

- `visibleModes`/`:key`/选中态/规则弹层按复合键与 variantPlayable；
- `sessionOptions`/档位卡/门槛提示按 active variant；
- `enterLevel` 带 variant；game 页标题/场次/底分/门槛按 active variant；
- 手输房号从房间列表取 `room.variant`；再来一局带 activeVariant；
- 好友房列表按 variant 过滤/标注。

- [ ] **Step 4: 跑绿**

```bash
pnpm -C apps/client test
pnpm -C apps/client run lint
pnpm -C apps/client run build:h5
```

- [ ] **Step 5: 提交**

```bash
git add apps/client/src/pages/lobby/lobby.vue apps/client/src/pages/game/game.vue apps/client/src/pages/lobby apps/client/src/pages/game
git commit -m "feat(client): 大厅与玩法页两变体接线"
```

---

## Phase D：后台

### Task D1: IA 组头总闸 + 两变体域

**Files:**
- Modify: `admin/app.js`
- Modify: `admin/index.html`
- Modify: `scripts/verify-admin-static.mjs`
- Test: `node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`

**Interfaces:**
- Consumes: Task A1 的键面。
- Produces: CONFIG_IA 组 `四川麻将` + `groupHeaderKeys:['game.mahjong.enabled']`；
  两个 domain（xzdd/xlch），各 headerKeys + 3 tabs；CFG_NAV/index 两片叶；
  组头卡在子域视图顶部渲染；计数/未分组/搜索正确。

- [ ] **Step 1: 写失败探针/断言**

在 `verify-admin-static.mjs` 增加：
```js
// 两变体叶与组头键
const IA_TEXT = readAdmin();
assertIncludes(IA_TEXT, "groupHeaderKeys: ['game.mahjong.enabled']");
assertIncludes(IA_TEXT, "id: 'mahjong-xzdd'");
assertIncludes(IA_TEXT, "id: 'mahjong-xlch'");
assertNotIncludes(IA_TEXT, "id: 'mahjong',\n        name: '四川麻将'");
```
`admin-config-tabs-probe.mjs` 的 SNAPSHOT/旧叶改为 `nav-cfg-mahjong-xzdd-btn`/`-xlch-btn`，
断言两域各 3 页签。

- [ ] **Step 2: 跑红**

```bash
node scripts/verify-admin-static.mjs
node scripts/admin-config-tabs-probe.mjs
```

- [ ] **Step 3: 实现**

- `CONFIG_IA` 组级 `groupHeaderKeys`；`IA_DOMAINS` 保留组头键；
- `IA_KEY_SET` 收录；`renderCfgDomain` 在域头前渲染组头卡；
- `domainSnapshotCount`/`updateCfgNav` 组头计一次；
- `CFG_NAV`/`index.html` 两变体叶，删除旧麻将叶；
- `verify-admin-static` 支持 groupHeaderKeys；
- 搜索/未分组：组头键走组头渲染或排除。

- [ ] **Step 4: 跑绿**

```bash
node scripts/verify-admin-static.mjs
node scripts/admin-config-tabs-probe.mjs
```

- [ ] **Step 5: 提交**

```bash
git add admin/app.js admin/index.html scripts/verify-admin-static.mjs scripts/admin-config-tabs-probe.mjs
git commit -m "feat(admin): 四川麻将组头总闸与两变体域"
```

### Task D2: 两套规则表单

**Files:**
- Modify: `admin/app.js`（`buildMahjongRulesEditor`/预设重置/默认补齐/移除未知字段/dispatch）
- Modify: `scripts/admin-mahjong-rules-form-probe.mjs`
- Test: `pnpm verify:admin-mahjong-rules`

**Interfaces:**
- Consumes: D1 的两变体叶/规则键。
- Produces: `buildMahjongRulesEditor(body, ctx, rulesKey)`；两表单分别写
  `game.mahjong.xzdd.rules`/`game.mahjong.xlch.rules`；探针 lastPut.key 分别断言。

- [ ] **Step 1: 改失败探针**

`scripts/admin-mahjong-rules-form-probe.mjs`：

1. `baseSnapshot(rules)` 改为：
```js
function baseSnapshot(xzddRules, xlchRules) {
  return {
    'game.doudizhu.enabled': true,
    'game.paodekuai.enabled': false,
    'game.mahjong.enabled': true,
    'game.levels.mahjong.xzdd': [{ name: '血战休闲', baseScore: 15, entryFeePercent: 0 }],
    'game.levels.mahjong.xlch': [{ name: '血流休闲', baseScore: 15, entryFeePercent: 0 }],
    'game.mahjong.xzdd.rules': xzddRules,
    'game.mahjong.xlch.rules': xlchRules,
  };
}
```
2. `openMahjong(dom)` 改为 `openVariant(dom, variant)`：点 `nav-cfg-mahjong-${variant}-btn`，
   等 `[data-key="game.mahjong.${variant}.rules"]`。
3. `cardOf`/`fieldOf`/`saveBtnOf`/`footStateOf`/`waitVersion` 全部接受 `rulesKey` 参数
   （`game.mahjong.xzdd.rules` / `game.mahjong.xlch.rules`）。
4. 现有每组用例跑两遍 `for (const variant of ['xzdd','xlch'])`；每次断言：
```js
expect(state.lastPut.key).toBe(`game.mahjong.${variant}.rules`);
```
5. 负对照：在 xzdd 表单点预设重置后，`state.lastPut.key` 不得是 `game.mahjong.xlch.rules`；
   xlch 同理。

- [ ] **Step 2: 跑红**

```bash
pnpm verify:admin-mahjong-rules
```

- [ ] **Step 3: 实现**

- `buildMahjongRulesEditor(body, ctx, rulesKey)`；所有 PUT 使用 rulesKey；
- 预设重置/默认补齐/移除未知字段/dispatch 都按 rulesKey；
- 两变体规则 tab 的 keys 指向各自 levels/rules。

- [ ] **Step 4: 跑绿**

```bash
pnpm verify:admin-mahjong-rules
pnpm verify:admin
```

- [ ] **Step 5: 提交**

```bash
git add admin/app.js scripts/admin-mahjong-rules-form-probe.mjs
git commit -m "feat(admin): 两套麻将规则表单按变体键"
```

### Task D3: CONFIG_NOTES/计数/最后玩法提示

**Files:**
- Modify: `admin/app.js`（CONFIG_NOTES/GAME_SWITCH_KEYS/DEFAULTS/lastEnabledGameWarning）
- Modify: `scripts/verify-admin-static.mjs`
- Test: `node scripts/verify-admin-static.mjs`

**Interfaces:**
- Produces: 22 新键说明、旧 12 键文案删除；`GAME_SWITCH_KEYS` 拆总闸/变体；
  最后玩法提示按“没有可玩变体”判断；计数以 125 现算。

- [ ] **Step 1: 写失败断言**

```js
// verify：CONFIG_KEYS 125、CONFIG_NOTES/CONTROLS 新数、两变体 header 键、组头键
```

- [ ] **Step 2: 跑红**

```bash
node scripts/verify-admin-static.mjs
```

- [ ] **Step 3: 实现**

- CONFIG_NOTES 22 键；删除旧键文案；
- `GAME_SWITCH_KEYS`/`DEFAULTS` 分成总闸 + 变体；
- `lastEnabledGameWarning`：总闸关或两变体都关 ⇒ 提示；
- 搜索/未分组组头键识别；
- 计数现算。

- [ ] **Step 4: 跑绿**

```bash
node scripts/verify-admin-static.mjs
node scripts/admin-config-tabs-probe.mjs
pnpm verify:admin
```

- [ ] **Step 5: 提交**

```bash
git add admin/app.js scripts/verify-admin-static.mjs
git commit -m "feat(admin): 两变体配置说明与门禁计数"
```

---

## Phase E：conformance + 文档 + 全量

### Task E1: slice-36/slice-38 旧键迁移

**Files:**
- Modify: `tools/conformance/src/slices/slice-36-mahjong.ts`
- Modify: `tools/conformance/src/slices/slice-38-mahjong-xlch.ts`
- Modify: `tools/conformance/baselines.json`（仅在实测后）
- Test: 定向轮 slice-36/38

**Interfaces:**
- Consumes: A-E 的服务端/客户端。
- Produces: 两片改用 `game.mahjong.xzdd.*` / `xlch.*` 键；快照/还原列表 23 键；
  断言数保持 ≥68/175（用独立变体断言补足，不得下调 floor）。

- [ ] **Step 1: 改键常量/快照/还原**

- `MAHJONG_ENABLED_KEY` → `game.mahjong.enabled` + `game.mahjong.xzdd.enabled`；
- `MAHJONG_FREE_KEY` → `game.mahjong.xzdd.freeRoomEnabled`；
- slice-38 的 13 键列表换成 23 键（master + 22 变体键）；
- finally 还原两套键。

- [ ] **Step 2: 跑定向轮（CI）**

```bash
gh workflow run conformance.yml --ref dev -f only=slice-36-mahjong,slice-38-mahjong-xlch
```

Expected: 两片 exit 0；记录断言数。若 <68/175，补独立变体断言，不得下调基线。

- [ ] **Step 3: 回填 baselines**

把实测数写进 `baselines.json` 的 `full`（只上调）。

- [ ] **Step 4: 提交**

```bash
git add tools/conformance/src/slices/slice-36-mahjong.ts tools/conformance/src/slices/slice-38-mahjong-xlch.ts tools/conformance/baselines.json
git commit -m "test(conformance): 麻将两变体配置键迁移"
```

### Task E2: slice-39 + 真栈迁移夹具

**Files:**
- Create: `tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts`
- Modify: `tools/conformance/src/run.ts`
- Modify: `tools/conformance/baselines.json`
- Modify: `package.json`（仅当尚无 slice-39 script；有则复用现有命名）

**Interfaces:**
- Consumes: 全部服务端/客户端/后台。
- Produces: slice-39 覆盖 §9.1 的 11 个场景 + 真栈迁移升级夹具；run.ts 注册；
  `baselines.full["slice-39-mahjong-parallel-config"]` 实测回填。

- [ ] **Step 1: 写 slice 骨架与第一组断言**

- 保存/还原 23 键配置快照；
- `/api/config` 两变体 + 顶层镜像；
- admin 125 键、旧键缺席。

- [ ] **Step 2: 跑红（新增片无基线/未注册）**

```bash
pnpm -C tools/conformance test
node tools/conformance/dist/run.js --list  # 本机仅检查注册
```

- [ ] **Step 3: 实现全部场景**

按 §9.1 逐组实现；真栈迁移夹具步骤：
- seed 旧键非默认值（`mysql` 容器）；
- 删除 22 新键 + `migrations_config` 对应行；
- `docker restart ftl-config-service`；
- 断言两套新键逐值、旧键消失、version=迁移前 globalMax；
- down 反向 SQL 验证。

- [ ] **Step 4: 定向轮**

```bash
gh workflow run conformance.yml --ref dev -f only=slice-39-mahjong-parallel-config,slice-36-mahjong,slice-38-mahjong-xlch
```

Expected: exit 0；记录断言数，回填 `baselines.full`。

- [ ] **Step 5: 提交**

```bash
git add tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts tools/conformance/src/run.ts tools/conformance/baselines.json package.json
git commit -m "test(conformance): 麻将两变体完整平行配置 slice-39"
```

### Task E3: 文档/规则/doc-sync

**Files:**
- Modify: `docs/games/mahjong.md` §8
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`
- Modify: `docs/superpowers/plans/2026-12-05-mahjong-variant-config-handoff.md`（新建）
- Modify: `docs/superpowers/plans/deviation-ledger.md`

**Interfaces:**
- Produces: 文档键表 = 125 新键；doc-sync 关键词断言同步；交接/偏差记录。

- [ ] **Step 1: 改文档键表**

§8 改为两变体 11 键表 + master；删除旧共用键说明。

- [ ] **Step 2: 跑 doc-sync 红→绿**

```bash
pnpm -C packages/shared exec vitest run src/mahjong/doc-sync.test.ts
```

- [ ] **Step 3: 写交接/台账**

记录：迁移、变体开关语义、旧键删除、客户端镜像、xlch 暗上线、开闸顺序。

- [ ] **Step 4: 提交**

```bash
git add docs/games/mahjong.md packages/shared/src/mahjong/doc-sync.test.ts docs/superpowers/plans/2026-12-05-mahjong-variant-config-handoff.md docs/superpowers/plans/deviation-ledger.md
git commit -m "docs(mahjong): 两变体配置文档与交接"
```

### Task E4: 全量验证与权威轮

- [ ] **Step 1: 本机全量**

```bash
pnpm exec turbo run test lint --force --concurrency=1
pnpm verify:admin
pnpm verify:admin-mahjong-rules
pnpm -C apps/client run build:h5
node scripts/check-baselines.mjs --self-test
```

Expected: turbo 全绿、admin 探针全绿、H5 build 0、baseline self-test 全绿。

- [ ] **Step 2: 推 dev 并跑全序权威轮**

```bash
git push origin dev
gh workflow run conformance.yml --ref dev
```

watch 到终态；若 slice-39 读数 < 回填值，先查断言被跳过/环境分支，按“只上调、有证据才校正”处理；
不得直接下调 baseline。

- [ ] **Step 3: 测试服部署/重启缓存（如用户要求部署）**

```bash
bash scripts/deploy/deploy-dev.sh
```

部署后按 spec §14 重启/排空配置缓存，冒烟 `/api/admin/config` 125 键、`/api/config` 23 顶层键 +
两变体 variants + 顶层血战镜像；xzdd 开局；xlch 隐藏/12012。不得在本步骤打开 `xlch.enabled`。

- [ ] **Step 4: 回填最终读数并提交**

handoff/spec §最终验证记录写 run id、slice-39 读数、43/43 结果；提交文档。

```bash
git add docs/superpowers/specs/2026-12-05-mahjong-variant-config-design.md docs/superpowers/plans/2026-12-05-mahjong-variant-config-handoff.md
git commit -m "docs(mahjong): 两变体配置最终验证读数"
```

- [ ] **Step 5: 交付报告**

给用户：玩家可见变化、验证证据、未完成项（真机验收、开闸等待「开」）。

---

## Self-Review（计划自审）

- [ ] Spec §4 键面：Task A1/A2/A3/A4 全覆盖。
- [ ] Spec §5 迁移：A2（假 runner）+ E2（真栈夹具）。
- [ ] Spec §6 服务端：B1–B5 覆盖 getter/六点执法/匹配/房间/开局/结算/机器人/规则快照。
- [ ] Spec §7 客户端：C1/C2 覆盖 store/getter/rules/大厅/玩法页/旧服务端。
- [ ] Spec §8 后台：D1/D2/D3 覆盖 IA/规则表单/计数/探针。
- [ ] Spec §9 测试：A–E 各任务 + E1/E2/E4。
- [ ] 无 “TBD/TODO”；失败测试代码、运行命令、实现要点、提交命令均在位。
- [ ] 类型/签名一致：`mahjongVariantEnabled`/`mahjongVariantPlayable`/`activeHasSessions`/
  `variantPlayable`/`rulesKey` 在跨任务引用一致。
