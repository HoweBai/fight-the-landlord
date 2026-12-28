# 五处界面体验优化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复用户反馈的 5 处体验问题：历史战绩下拉换行与麻将变体筛选、规则弹层拥挤、大厅页签与右栏错位、玩法页重复「跑」字徽章、跑得快 4 人牌桌半屏。

**Architecture:** 历史战绩变体筛选端到端扩展 `GET /api/records/mine` 的可选 `variant` 参数（网关白名单 → user-service 校验/SQL → 客户端 REST/二级下拉）；其余 4 项为纯客户端：规则弹层改为「左目录 + 右侧单段（全量 section v-show）」，大厅页签切分类自动选中首个可玩玩法，玩法页横幅改用 `modeIconSrc` 并删重复徽章，牌桌根节点改为 8px inset 铺满。所有任务按 TDD 先红后绿、一任务一提交。

**Tech Stack:** TypeScript, Vue 3 `<script setup>`, Pinia, uni-app, NestJS, Vitest, SCSS design tokens.

**Spec:** `docs/superpowers/specs/2026-12-26-ui-polish-five-fixes-design.md`

## Global Constraints

- 日常开发在 `dev` 分支；每个任务一个 commit，提交信息末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交；不夹带无关重构。
- 客户端样式只允许 `px`（设计像素）与令牌；禁止裸 `1px`（用 `$ftl-hairline`）、`rpx`、裸十六进制色值、带单位 `line-height`、`vw/vh`；所有 `<style>` 声明 `lang="scss"`。
- `game.vue` 不得出现「斗地主」字面量；客户端不得本地实现规则/算分（哑终端）。
- 不改 `packages/protocol`、WS 协议、数据库表结构；不改结算面板。
- `records.controller.mine()` 的 `variant` 必须是**第 9 个方法参数**（追加在 `playerCount` 之后），不破坏既有 8 位置参数调用。
- user-service 麻将 SQL 参数唯一顺序：`userId → [mode] → [variant] → [from, to] → [cursor…] → limit+1`；WHERE 与 params 同序构造。
- 历史页 `.history__dropdown` 的子菜单必须与一级按钮同级、位于 `.history__dropdown` 内（定位父级 = `.history__dropdown`），不能嵌进 button。
- 规则弹层 `.rule-body` 内**全部** section 必须在 DOM，用 `v-show` 切换；禁止 `v-if` 只渲染当前段。
- 玩法页横幅图片分支（`--image`）不得继承朱红背景或边框；兜底样式只挂 `--fallback`。
- 牌桌根节点使用 `margin: $ftl-space-4`（8px）+ `width/height: calc(100% - #{$ftl-space-4 * 2})`；8px 是为容纳 7px 木金外沿并满足手牌预算。
- 本机 `pnpm` 不在 PATH，统一用 `corepack pnpm ...`。
- 全量验证命令见 `docs/dev-process.md §8`：客户端 test+lint、user-service test+lint、api-gateway test+lint；能跑真浏览器的优先真浏览器。

## Review Focus

1. **历史筛选的旧数据与竞态**：`variant=NULL` 的旧麻将记录在「血战到底」筛选中必须出现；从跑得快/二人斗地主切到空结果玩法时，旧响应/旧数组不得让列表空白或污染游标。
2. **规则弹层切段/切玩法**：点击目录后可见性真的切换（不能只断言 `.text()`），模式切换（含麻将规则异步刷新）后不能停在不存在的章节；隐藏 section 的文本仍在 `.rule-body` 中。
3. **大厅配置在途点页签**：包括点击「当前已选中分类」的页签，配置返回后都必须保持当前选中/页签一致，不被旧偏好覆盖。
4. **玩法页图标兜底与叠框**：有素材时无朱红底/金框；无素材时仍回退 `iconChar` 不白屏。
5. **牌桌铺满后的预算与桌沿**：16:9 最紧档 Ddz 20 张（1276 ≤ 1278）、Pdk4 12 张（336 ≤ 343）不溢出；木金外沿 7px 在 8px margin 内不被画布裁切。

---

### Task 1: 网关 `records/mine` 白名单加入 `variant`

**Files:**
- Modify: `packages/api-gateway/src/gateway/gateway.controller.ts`（`RECORDS_QUERY_KEYS` 及注释，约 L1780-1790）
- Test: `packages/api-gateway/test/gateway.controller.test.ts`（`GatewayController（记录片 T6：records/mine 转发与 query 白名单）` describe 内）

**Interfaces:**
- Consumes: 无。
- Produces: `GET /api/records/mine?gameType=mahjong&variant=xlch` 透传到 user-service；参数顺序 `gameType` 后追加 `variant`（白名单尾部追加，旧键相对顺序不变）。

- [x] **Step 1: 写失败测试**

在 `gateway.controller.test.ts` 的白名单 describe 内新增：

```ts
it('Records variant 筛选：白名单加入 variant（仅透传，合法值由 user-service 校验）', async () => {
  const { controller, proxy } = make();
  await controller.getMyRecords(
    res,
    req({ query: { gameType: 'mahjong', variant: 'xlch', smuggle: '1' } }),
  );
  expect(proxy.forwardToUserSvc).toHaveBeenLastCalledWith(
    'GET',
    '/api/records/mine?gameType=mahjong&variant=xlch',
    null,
    res,
    {},
  );
});
```

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C packages/api-gateway test -- --run test/gateway.controller.test.ts`
Expected: FAIL，下游路径缺少 `&variant=xlch`。

- [x] **Step 3: 实现**

`RECORDS_QUERY_KEYS` 追加 `'variant'`；注释补充 `variant` 仅对 `gameType=mahjong` 有意义、值校验由 user-service 负责。

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C packages/api-gateway test -- --run test/gateway.controller.test.ts`
Expected: PASS（既有 query 顺序断言不受影响）。

- [x] **Step 5: 提交**

```bash
git add packages/api-gateway/src/gateway/gateway.controller.ts packages/api-gateway/test/gateway.controller.test.ts
git commit -m "feat(gateway): 战绩查询白名单支持 variant" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: user-service 麻将战绩 `variant` 筛选与控制器校验

**Files:**
- Modify: `packages/user-service/src/records/records.controller.ts`
- Modify: `packages/user-service/src/records/records.service.ts`
- Test: `packages/user-service/test/records.mahjong.test.ts`
- Test: `packages/user-service/test/record-pdk-query.test.ts`
- Test: `packages/user-service/test/records.ddz2.test.ts`（核对既有 8 参调用仍通过，必要时不新增用例）

**Interfaces:**
- Consumes: Task 1 的 query 透传。
- Produces:
  - `RecordsController.mine(userId, cursor?, limit?, mode?, from?, to?, gameType?, playerCount?, variant?)`
  - `RecordsService.getMyMahjongRecords(userId, query: { cursor?; limit?; mode?; from?; to?; variant?: unknown })`
  - `getMyMahjongRecords` 返回分页 `MahjongRecordsPage`；`variant` 为合法变体时按 `(r.variant = ? OR (IS NULL AND xzdd))` 过滤。

- [x] **Step 1: 写失败测试（service）**

`records.mahjong.test.ts` 顶部补 `import { ErrCode } from '@fight-the-landlord/protocol';`；新用例插入现有 `describe('RecordsService.getMyMahjongRecords')` 内、`page`/`players` 夹具定义之后（否则引用未定义）：

```ts
it('variant 筛选：非 xzdd 精确匹配；SQL 与 params 同序（userId → mode → variant → from/to → limit+1）', async () => {
  const { service, calls } = serviceWith({ page, players });
  await service.getMyMahjongRecords('u-me', {
    mode: 'gold',
    variant: 'xlch',
    from: T0,
    to: T0 + 86_400_000,
    limit: '1',
  });
  const q = calls[0]!;
  expect(q.params).toEqual(['u-me', 'gold', 'xlch', T0, T0 + 86_400_000, 2]);
  expect(q.sql).toMatch(
    /r\.`mode` = \? AND r\.`variant` = \? AND mine\.`ended_at` >= \? AND mine\.`ended_at` < \?/,
  );
});

it('variant=xzdd 时包含旧行 variant IS NULL；无 variant 不追加子句', async () => {
  const a = serviceWith({ page, players });
  await a.service.getMyMahjongRecords('u-me', { variant: 'xzdd' });
  expect(a.calls[0]!.sql).toContain('(r.`variant` = ? OR r.`variant` IS NULL)');
  expect(a.calls[0]!.params).toEqual(['u-me', 'xzdd', 21]);

  const b = serviceWith({ page, players });
  await b.service.getMyMahjongRecords('u-me');
  expect(b.calls[0]!.sql).not.toContain('r.`variant` = ?');
  expect(b.calls[0]!.params).toEqual(['u-me', 21]);
});

it('非法 variant 抛 BAD_PARAM，文案列出合法变体（不是 mode 取值）', async () => {
  const { service } = serviceWith({ page, players });
  for (const bad of ['bogus', '']) {
    const err = await service.getMyMahjongRecords('u-me', { variant: bad }).catch((e: unknown) => e);
    expect(err).toMatchObject({
      code: ErrCode.BAD_PARAM,
      message: expect.stringContaining('variant 须为 xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx'),
    });
    expect((err as Error).message).not.toContain('random/practice/gold');
  }
});
```

- [x] **Step 2: 写失败测试（controller + 修假绿）**

以下用例插入 `record-pdk-query.test.ts` 现有 `describe('S7.2：控制器 gameType 分支')` 内、`controllerWith` 定义之后。原「非法 gameType ⇒ 10001」改为：

```ts
it('非法 gameType ⇒ 10001（BAD_PARAM，消息含 gameType，避免 TypeError 假绿）', async () => {
  const controller = controllerWith({} as never);
  const err = await controller
    .mine('u1', undefined, undefined, undefined, undefined, undefined, 'bogus')
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(HttpException);
  expect((err as HttpException).getResponse()).toMatchObject({ code: ErrCode.BAD_PARAM });
  expect((err as HttpException).getResponse()).toMatchObject({ message: expect.stringContaining('gameType') });
});
```

并新增：

```ts
it('gameType=mahjong 且 variant 合法 ⇒ 调用 getMyMahjongRecords 并透传 variant', async () => {
  const calls: Array<{ query: Record<string, unknown> }> = [];
  const svc = {
    getMyMahjongRecords: async (_uid: string, query: Record<string, unknown>) => {
      calls.push({ query });
      return { items: [], nextCursor: null };
    },
  };
  const controller = controllerWith(svc as never);
  await controller.mine('u1', undefined, undefined, undefined, undefined, undefined, 'mahjong', undefined, 'xlch');
  expect(calls).toHaveLength(1);
  expect(calls[0]!.query.variant).toBe('xlch');
});

it('variant 仅支持麻将 / 非法 variant ⇒ 10001', async () => {
  const calls: string[] = [];
  const controller = controllerWith({
    getMyRecords: async () => { calls.push('ddz'); return { items: [], nextCursor: null }; },
  } as never);
  const nonMj = await controller
    .mine('u1', undefined, undefined, undefined, undefined, undefined, 'doudizhu', undefined, 'xlch')
    .catch((e: unknown) => e);
  expect((nonMj as HttpException).getResponse()).toMatchObject({
    code: ErrCode.BAD_PARAM,
    message: expect.stringContaining('仅支持 gameType=mahjong'),
  });
  expect(calls).toHaveLength(0);

  const bad = await controller
    .mine('u1', undefined, undefined, undefined, undefined, undefined, 'mahjong', undefined, 'bogus')
    .catch((e: unknown) => e);
  expect((bad as HttpException).getResponse()).toMatchObject({
    code: ErrCode.BAD_PARAM,
    message: expect.stringContaining('xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx'),
  });
});
```

- [x] **Step 3: 跑红**

Run: `corepack pnpm -C packages/user-service test -- --run test/records.mahjong.test.ts test/record-pdk-query.test.ts`
Expected: FAIL（service 未过滤 variant；controller 无第 9 参）。

- [x] **Step 4: 实现 controller**

`records.controller.ts`：
- 从 `@fight-the-landlord/protocol` 导入 `isMahjongVariant`。
- `mine()` 追加第 9 个方法参数 `@Query('variant') variant?: string`。
- `gameType` 校验后追加：
  ```ts
  if (variant !== undefined) {
    if (gameType !== 'mahjong') {
      throw httpException(ErrCode.BAD_PARAM, 'variant 仅支持 gameType=mahjong 的记录查询');
    }
    if (!isMahjongVariant(variant)) {
      throw httpException(ErrCode.BAD_PARAM, 'variant 必须是 xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx 之一');
    }
  }
  ```
- `query` 增加 `variant` 字段（仅麻将分支消费）。

- [x] **Step 5: 实现 service**

`records.service.ts`：
- 从 protocol 导入 `MAHJONG_VARIANTS`；把 `throwInvalidParam(field: string)` 扩展为 `throwInvalidParam(field: string, allowed: readonly string[] = RECORDS_MODE_VALUES)`，消息用 `allowed.join('/')`。
- `getMyMahjongRecords` 入参类型加 `variant?: unknown`；在 `mode` 解析后按同一模式解析：
  ```ts
  const variant =
    typeof query.variant === 'string' && isMahjongVariant(query.variant)
      ? query.variant
      : query.variant === undefined
        ? null
        : throwInvalidParam('variant', MAHJONG_VARIANTS);
  ```
- `queryMahjongPage(..., mode, variant, dateRange)`；WHERE 与 params 严格按序追加：mode → variant → dateRange → cursor → LIMIT。
  - `variant === DEFAULT_MAHJONG_VARIANT`：`(r.\`variant\` = ? OR r.\`variant\` IS NULL)`，push `variant`；
  - 否则 `r.\`variant\` = ?`，push `variant`。

- [x] **Step 6: 跑绿 + ddz2 回归**

Run: `corepack pnpm -C packages/user-service test -- --run test/records.mahjong.test.ts test/record-pdk-query.test.ts test/records.ddz2.test.ts`
Expected: PASS（`records.ddz2.test.ts` 既有 8 参调用不位移）。

- [x] **Step 7: 提交**

```bash
git add packages/user-service/src/records/records.controller.ts packages/user-service/src/records/records.service.ts packages/user-service/test/records.mahjong.test.ts packages/user-service/test/record-pdk-query.test.ts
git commit -m "feat(records): 麻将战绩支持 variant 筛选" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: 客户端 REST `variant` 参数与协议文档

**Files:**
- Modify: `apps/client/src/net/rest.ts`（`FetchRecordsOptions` 与 `fetchMyRecords`）
- Modify: `docs/client-protocol.md`（records 说明，约 L107-112）
- Test: `apps/client/test/history-records.test.ts`（`② rest.fetchMyRecords` describe 内）

**Interfaces:**
- Consumes: Task 1/2 后端参数。
- Produces: `rest.FetchRecordsOptions.variant?: MahjongVariant`；`fetchMyRecords` 产出 `gameType=mahjong&variant=xlch`（variant 紧跟 gameType 之后、playerCount 之前）。

- [x] **Step 1: 写失败测试**

在 `history-records.test.ts` 的 REST describe 内新增：

```ts
it('fetchMahjongRecords({ variant }) ⇒ gameType=mahjong&variant=xlch；不传 variant URL 不变', async () => {
  clientConfig.token = 'a1';
  saveSession({ accessToken: 'a1', refreshToken: 'r1', userId: 'u1', phone: '', nickname: '' });
  const { calls } = stubFetch(() => ({ code: 0, data: page([], null) }));

  await rest.fetchMahjongRecords({ variant: 'xlch' });
  expect(calls[0]!.url).toContain('/records/mine?gameType=mahjong&variant=xlch');

  await rest.fetchMahjongRecords();
  expect(calls[1]!.url).toContain('/records/mine?gameType=mahjong');
  expect(calls[1]!.url).not.toContain('variant=');
});
```

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/history-records.test.ts`
Expected: FAIL（URL 无 variant）。

- [x] **Step 3: 实现**

- `FetchRecordsOptions` 加 `variant?: MahjongVariant;`（`MahjongVariant` 已导入）。
- `fetchMyRecords` 在 `gameType` 后、`playerCount` 前：
  ```ts
  if (options?.variant !== undefined) params.push(`variant=${encodeURIComponent(options.variant)}`);
  ```
- `docs/client-protocol.md` records 段补一行：
  `- 战绩麻将变体筛选（2026-12-26）：GET /api/records/mine?gameType=mahjong&variant=xzdd|xlch|xzdd_hz|xlch_hz|tdh|sx；缺省 variant = 全部麻将；旧记录 variant NULL 在 xzdd 筛选下计入。`

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/history-records.test.ts`
Expected: PASS。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/net/rest.ts apps/client/test/history-records.test.ts docs/client-protocol.md
git commit -m "feat(client): 战绩查询 REST 支持麻将 variant 参数" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: 历史战绩下拉修复与麻将二级菜单

**Files:**
- Modify: `apps/client/src/pages/history/history.vue`
- Test: `apps/client/test/history-mahjong.test.ts`
- Test: `apps/client/test/history-records.test.ts`
- Test: `apps/client/test/history-pdk.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `FetchRecordsOptions.variant`。
- Produces:
  - 一级选项标签 `.history__dropdown-label`；麻将一级按钮带 `.history__dropdown-arrow`；
  - 子菜单 `.history__dropdown-sub`，其内 7 个 `.history__dropdown-item`：`全部麻将` + 6 个短名；
  - `selectGame(game: HistoryGame, variant?: MahjongVariant)`；
  - `loadFirst()` 清空 `ddz2Records`；pdk 分支带 generation 守卫。

- [x] **Step 1: 更新/新增失败测试（history-mahjong）**

修改 helper：

```ts
async function chooseMahjong(
  wrapper: ReturnType<typeof mountHistory>['wrapper'],
  variantName = '全部麻将',
): Promise<void> {
  await wrapper.find('.history__select').trigger('click');
  const mother = wrapper
    .findAll('.history__dropdown-item')
    .find((w) => flat(w.find('.history__dropdown-label').text()) === '麻将');
  expect(mother, '缺麻将一级选项').toBeTruthy();
  await mother!.trigger('click');
  await flushPromises();
  const item = wrapper
    .findAll('.history__dropdown-sub .history__dropdown-item')
    .find((w) => flat(w.text()) === variantName);
  expect(item, `缺麻将子选项：${variantName}`).toBeTruthy();
  await item!.trigger('click');
  await flushPromises();
}
```

更新一级文案断言（读取 `.history__dropdown-label`），并新增：

```ts
it('点「麻将」不立即请求，展开全部麻将 + 6 个变体；选变体带 variant 查询', async () => {
  const { wrapper, calls } = mountHistory([mahjongRecord()]);
  await flushPromises();
  const before = calls.length;
  await wrapper.find('.history__select').trigger('click');
  const mother = wrapper
    .findAll('.history__dropdown-item')
    .find((w) => flat(w.find('.history__dropdown-label').text()) === '麻将');
  await mother!.trigger('click');
  await flushPromises();
  expect(calls.length, '点一级麻将只展开子菜单').toBe(before);
  expect(wrapper.findAll('.history__dropdown-sub .history__dropdown-item').map((w) => flat(w.text()))).toEqual([
    '全部麻将', '血战到底', '血流成河', '红中血战', '红中血流', '广东推倒胡', '山西麻将',
  ]);

  const xzdd = wrapper
    .findAll('.history__dropdown-sub .history__dropdown-item')
    .find((w) => flat(w.text()) === '血战到底')!;
  await xzdd.trigger('click');
  await flushPromises();
  const url = calls.at(-1)!.url;
  expect(url).toContain('gameType=mahjong');
  expect(url).toContain('variant=xzdd');
  expect(flat(wrapper.find('.history__select-value').text())).toBe('麻将·血战到底');
  expect(wrapper.findAll('.history__card')).toHaveLength(1);
});

it('全部麻将不带 variant；切到斗地主后再切回麻将变体正常', async () => {
  const { wrapper, calls } = mountHistory();
  await flushPromises();
  await chooseMahjong(wrapper, '血流成河');
  expect(calls.at(-1)!.url).toContain('variant=xlch');

  // 再开麻将 → 全部麻将
  await wrapper.find('.history__select').trigger('click');
  const mother = wrapper.findAll('.history__dropdown-item').find(
    (w) => flat(w.find('.history__dropdown-label').text()) === '麻将',
  )!;
  await mother.trigger('click');
  await flushPromises();
  const allMj = wrapper.findAll('.history__dropdown-sub .history__dropdown-item').find(
    (w) => flat(w.text()) === '全部麻将',
  )!;
  await allMj.trigger('click');
  await flushPromises();
  expect(calls.at(-1)!.url).toContain('gameType=mahjong');
  expect(calls.at(-1)!.url).not.toContain('variant=');
  expect(flat(wrapper.find('.history__select-value').text())).toBe('麻将');

  // 切斗地主
  await wrapper.find('.history__select').trigger('click');
  const ddz = wrapper.findAll('.history__dropdown-item').find(
    (w) => flat(w.find('.history__dropdown-label').text()) === '斗地主',
  )!;
  await ddz.trigger('click');
  await flushPromises();
  expect(calls.at(-1)!.url).not.toContain('gameType=');
  expect(calls.at(-1)!.url).not.toContain('variant=');

  // 再切回麻将：展开子菜单无 active 项；重新选变体带 variant
  await wrapper.find('.history__select').trigger('click');
  const mother2 = wrapper.findAll('.history__dropdown-item').find(
    (w) => flat(w.find('.history__dropdown-label').text()) === '麻将',
  )!;
  await mother2.trigger('click');
  await flushPromises();
  expect(wrapper.findAll('.history__dropdown-sub .history__dropdown-item--active')).toHaveLength(0);
  const xlch = wrapper.findAll('.history__dropdown-sub .history__dropdown-item').find(
    (w) => flat(w.text()) === '血流成河',
  )!;
  await xlch.trigger('click');
  await flushPromises();
  expect(calls.at(-1)!.url).toContain('gameType=mahjong');
  expect(calls.at(-1)!.url).toContain('variant=xlch');
  expect(flat(wrapper.find('.history__select-value').text())).toBe('麻将·血流成河');
});

it('单菜单互斥：子菜单展开后点「场次」再回「玩法」不残留；遮罩点击收起', async () => {
  const { wrapper } = mountHistory();
  await flushPromises();
  await wrapper.find('.history__select').trigger('click');
  const mother = wrapper.findAll('.history__dropdown-item').find(
    (w) => flat(w.find('.history__dropdown-label').text()) === '麻将',
  )!;
  await mother.trigger('click');
  await flushPromises();
  expect(wrapper.find('.history__dropdown-sub').exists()).toBe(true);

  const groups = wrapper.findAll('.history__filter-group');
  await groups[1]!.find('.history__select').trigger('click'); // 场次
  await flushPromises();
  await groups[0]!.find('.history__select').trigger('click'); // 回玩法
  await flushPromises();
  expect(wrapper.find('.history__dropdown-sub').exists(), '子菜单不残留').toBe(false);

  await wrapper.find('.history__filter-shade').trigger('click');
  await flushPromises();
  expect(wrapper.find('.history__dropdown').exists()).toBe(false);
});
```

- [x] **Step 2: 新增失败测试（空态 + pdk 竞态 + 样式）**

在 `history-mahjong.test.ts` 新增空态回归（自建 fetch：先返回 ddz2 记录，再返回空麻将页）：

```ts
it('二人斗地主 → 空结果麻将变体：显示空态而不是空白列表', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('playerCount=2')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ code: 0, data: { items: [{
          gameType: 'doudizhu', playerCount: 2, roomCode: 'D2', mode: 'random', endedAt: T0,
          baseScore: 15, winner: 'landlord', landlordSeat: 0, letCount: 0, grabCount: 0,
          multiplier: 1, spring: 'none', landlordScoreChange: 15, farmerScoreChange: -15,
          mySeat: 0, moneyDelta: null, bottomCards: [{ r: 3, s: 0 }, { r: 4, s: 0 }, { r: 5, s: 0 }],
          deadCards: Array.from({ length: 9 }, () => ({ r: 6, s: 0 })),
          players: [
            { seat: 0, nickname: null, role: 'landlord', scoreChange: 15, won: true, hand: Array.from({ length: 21 }, () => ({ r: 3, s: 0 })) },
            { seat: 1, nickname: null, role: 'farmer', scoreChange: -15, won: false, hand: Array.from({ length: 21 }, () => ({ r: 3, s: 0 })) },
          ],
        }], nextCursor: null } }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: 0, data: { items: [], nextCursor: null } }) };
    }),
  );
  const wrapper = mount(HistoryPage, { global: { plugins: [pinia] } });
  await flushPromises();
  await wrapper.find('.history__select').trigger('click');
  const ddz2 = wrapper.findAll('.history__dropdown-item').find((w) => flat(w.text()).includes('二人斗地主'))!;
  await ddz2.trigger('click');
  await flushPromises();
  expect(wrapper.findAll('.history__card')).toHaveLength(1);

  await chooseMahjong(wrapper, '血战到底');
  expect(wrapper.findAll('.history__card')).toHaveLength(0);
  expect(flat(wrapper.find('.history__empty').text())).toContain('还没有对局记录');
});
```

在 `history-pdk.test.ts` 新增 pdk 晚到响应用例（自建 `fetch` 计数 + 挂起 Promise）：第 1 发（选跑得快）返回 `pdkRecord({ roomCode: 'PDK-A', multiplier: 2 })` + `nextCursor: 'C1'`；触发 `scrolltolower` 挂起第 2 发；改日期筛选（日期 trigger → 今日）发第 3 发并立即返回 `pdkRecord({ roomCode: 'PDK-B', multiplier: 7 })` + `nextCursor: null`；随后释放旧第 2 发返回 `pdkRecord({ roomCode: 'PDK-OLD', multiplier: 9 })` + `nextCursor: 'C_OLD'`。断言：列表恰 1 张卡且文本含「倍数 7」、不含「倍数 9」；再次触发 `scrolltolower` 后 `calls.length` 不变（`nextCursor` 未被旧页污染成 `C_OLD`）。注意必须先让第 3 发返回一条记录，`.history__list` 才存在，才能触发 `scrolltolower`。

在 `history-records.test.ts` 的源码 describe 补：

```ts
it('下拉与子菜单样式：min-width 200px，选项不换行', () => {
  const historySrc = stripComments(readFileSync(join(SRC_ROOT, 'pages/history/history.vue'), 'utf8'));
  expect(historySrc).toMatch(/\.history__dropdown\s*\{[^}]*min-width:\s*200px/);
  expect(historySrc).toMatch(/\.history__dropdown-sub\s*\{[^}]*min-width:\s*200px/);
  const itemBlock = /\.history__dropdown-item\s*\{([^}]*)\}/.exec(historySrc)?.[1] ?? '';
  expect(itemBlock).toContain('white-space: nowrap');
});
```

- [x] **Step 3: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/history-mahjong.test.ts test/history-pdk.test.ts test/history-records.test.ts`
Expected: FAIL（无二级菜单、无 variant、样式未改）。

- [x] **Step 4: 实现 `history.vue`**

按 spec §4.2：
- 状态/菜单数据/标签 computed/toggle/selectGame/buildFetchOptions/模板/样式全部落地（注意 `HISTORY_MAHJONG_VARIANTS` 用 `flatMap` 显式收窄，不引入未使用导入）。
- 模板中「全部麻将」active：`filterGame === 'mahjong' && filterMahjongVariant === undefined`；变体 active：`filterGame === 'mahjong' && filterMahjongVariant === v.variant`。
- `loadFirst()` 补 `ddz2Records.value = []`。
- `load()` pdk 分支 `await` 后补 `if (generation !== loadGeneration) return;`。
- 更新「按 GameType 去重」注释；保留 `.history__dropdown-item` 块前部 `display:flex`。
- 长文案：`.history__select-value` 已有 nowrap，模板改绑 `historyGameLabel`。

- [x] **Step 5: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/history-mahjong.test.ts test/history-pdk.test.ts test/history-ddz2.test.ts test/history-records.test.ts`
Expected: PASS。

- [x] **Step 6: 提交**

```bash
git add apps/client/src/pages/history/history.vue apps/client/test/history-mahjong.test.ts apps/client/test/history-pdk.test.ts apps/client/test/history-records.test.ts
git commit -m "fix(client): 历史战绩下拉单行显示并支持麻将变体二级筛选" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 5: 大厅分类页签切换自动选中首个玩法

**Files:**
- Modify: `apps/client/src/pages/lobby/lobby.vue`（`selectFamily`、状态/模板注释）
- Test: `apps/client/test/lobby-mode-families.test.ts`

**Interfaces:**
- Consumes: 现有 `selectMode(key: string)`、`visibleModes`、`selectedVisibleMode`、`markSelectionTouched()`。
- Produces: `selectFamily(familyId)` 行为：先 `markSelectionTouched()`；当前选中不属于目标分类时选中该分类首个 `visibleModes` 条目。

- [x] **Step 1: 更新/新增失败测试**

`lobby-mode-families.test.ts`：
- 主用例改为：点麻将页签后 `expect(store.activeModeKey).toBe('mahjong:xzdd')`、`levels-current` 含「血战到底」、`loadLobbyPrefs('u1').lastModeKey === 'mahjong:xzdd'`、xzdd 卡 active；选中 xlch 后再点麻将页签保持 `mahjong:xlch`；点扑克页签后 `expect(store.activeModeKey).toBe('doudizhu')`。
- 键盘用例：Enter 麻将页签后 `expect(store.activeModeKey).toBe('mahjong:xzdd')`。
- 「配置在途点页签」用例：点麻将页签后 `expect(store.activeModeKey).toBe('mahjong:xzdd')`；resolve 后仍为 `mahjong:xzdd`，`lastModeKey` 为 `mahjong:xzdd`（不被旧偏好 `mahjong:xlch` 覆盖）。
- 新增：

```ts
it('配置在途点「当前已选中分类」页签：仍视为已交互，不被旧偏好覆盖', async () => {
  loginAs('u1');
  const store = useGameStore();
  store.setClientConfig(normalizeClientConfig(allModesData() as never));
  recordLobbyEnter('u1', 'paodekuai', 80);
  let resolveConfig!: (v: unknown) => void;
  const pending = new Promise<unknown>((r) => { resolveConfig = r; });
  stubFetch(() => pending);
  const wrapper = mountLobby();
  await flushPromises();
  expect(store.activeModeKey).toBe('doudizhu');

  await familyTab(wrapper, '扑克')!.trigger('click'); // 当前已在扑克分类
  resolveConfig(ALL);
  await flushPromises();
  expect(store.activeModeKey, '不被旧偏好 paodekuai 覆盖').toBe('doudizhu');
  expect(familyTab(wrapper, '扑克')!.attributes('aria-selected')).toBe('true');
});
```

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/lobby-mode-families.test.ts`
Expected: FAIL（点页签不改选中；新用例被旧偏好覆盖）。

- [x] **Step 3: 实现**

`lobby.vue#selectFamily`：

```ts
function selectFamily(familyId: GameModeFamily): void {
  markSelectionTouched();
  viewFamily.value = familyId;
  if (selectedVisibleMode.value?.family === familyId) return;
  const first = visibleModes.value.find((m) => m.family === familyId);
  if (first) selectMode(modeKeyOf(first));
}
```

同步更新函数上方注释、`viewFamily` 状态注释、模板注释（「点分类页签只切换浏览视图，点玩法卡才切换选中」→ 新语义）。

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/lobby-mode-families.test.ts test/lobby-prefs.test.ts test/mahjong-rules-intro.test.ts`
Expected: PASS（`lobby-prefs` 与 `mahjong-rules-intro` 既有断言保持通过）。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/pages/lobby/lobby.vue apps/client/test/lobby-mode-families.test.ts
git commit -m "fix(client): 大厅切分类页签自动选中该分类首个玩法" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: 玩法页横幅使用真实图标并删除重复徽章

**Files:**
- Modify: `apps/client/src/pages/game/game.vue`
- Test: `apps/client/test/game-page-entries.test.ts`

**Interfaces:**
- Consumes: `modeIconSrc` from `apps/client/src/game/ui-icons.ts`。
- Produces: `.game__hero-icon--image`（有素材）或 `.game__hero-icon--fallback`（缺图）；无 `.game__scene-emblem`。

- [x] **Step 1: 写失败测试**

在 `game-page-entries.test.ts` 的 `gameConfig()` 中补 `paodekuai` 游戏配置（`game('paodekuai')`，`supportedPlayerCounts: [2,3,4]`, `defaultPlayerCount: 3`）；`setupStore` 联合类型扩为包含 `{ id: 'paodekuai' }` 并处理 `store.setActiveMode('paodekuai')`。新增：

```ts
it('玩法横幅使用真实图标素材，场次卡不再重复显示 iconChar 徽章', async () => {
  setupStore({ id: 'paodekuai' });
  loginAndEnterGame();
  const wrapper = mountGame();
  await flushPromises();
  const icon = wrapper.find('.game__hero-icon');
  expect(icon.classes()).toContain('game__hero-icon--image');
  expect(icon.attributes('src')).toBe('/static/ui/mode-pdk.png');
  expect(wrapper.findAll('.game__hero-icon')).toHaveLength(1);
  expect(wrapper.find('.game__hero-icon--fallback').exists()).toBe(false);
  expect(wrapper.find('.game__scene-emblem').exists()).toBe(false);

  const code = stripComments(
    collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue')!.content,
  );
  expect(code, '缺图兜底分支保留').toContain('game__hero-icon--fallback');
  expect(code).toContain('mode.iconChar');
  const fallbackBlock = /\.game__hero-icon--fallback\s*\{([^}]*)\}/.exec(code)?.[1] ?? '';
  expect(fallbackBlock, '兜底样式只挂 fallback').toMatch(/background:\s*linear-gradient/);
  const imageBlock = /\.game__hero-icon--image\s*\{([^}]*)\}/.exec(code)?.[1] ?? '';
  expect(imageBlock).not.toMatch(/background(?:-image)?\s*:/);
  expect(imageBlock).not.toMatch(/border(?:-color)?\s*:/);
  // 共享基块与小屏收敛块也不得带背景/边框（否则图片分支会继承朱红底/金框）
  const baseBlocks = [...code.matchAll(/\.game__hero-icon\s*\{([^}]*)\}/g)].map((m) => m[1]!);
  expect(baseBlocks.length).toBeGreaterThanOrEqual(2);
  for (const block of baseBlocks) {
    expect(block).not.toMatch(/background(?:-image)?\s*:/);
    expect(block).not.toMatch(/border(?:-color)?\s*:/);
  }
});
```

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/game-page-entries.test.ts`
Expected: FAIL（hero 仍为 fallback 样式/文字、存在 `.game__scene-emblem`）。

- [x] **Step 3: 实现 `game.vue`**

- 导入 `modeIconSrc`。
- 横幅图标按 spec §4.5 模板双分支；删除 `.game__scene-emblem` 节点与两处 CSS。
- 拆分 `.game__hero-icon` 基础盒与 `--image` / `--fallback` 样式；小屏收敛 `--fallback` 字号。

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/game-page-entries.test.ts test/mode-theme.test.ts`
Expected: PASS。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/pages/game/game.vue apps/client/test/game-page-entries.test.ts
git commit -m "fix(client): 玩法页横幅改用真实图标并去除重复徽章" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 7: 规则弹层加宽与章节导航

**Files:**
- Modify: `apps/client/src/components/GameRuleDialog.vue`
- Test: `apps/client/test/game-rule-dialog.test.ts`

**Interfaces:**
- Consumes: 现有 `ruleSections`、`scopeLabel`、`mode`、`modeKeyOf`。
- Produces:
  - `.rule-content` / `.rule-nav` / `.rule-nav-item`（及 `${prefix}__rule-*` 双写）；
  - `activeSection`、`activeIndex`、`selectSection(index)`；
  - `.rule-body` 内全部 `.rule-section` 用 `v-show="si === activeIndex"`。

- [x] **Step 1: 写失败测试**

在 `game-rule-dialog.test.ts` 新增：

```ts
it('章节导航：默认第一段可见，点击切换只显示目标 section，全文仍在 DOM', async () => {
  const wrapper = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
  const navItems = wrapper.findAll('.rule-nav-item');
  const sections = wrapper.findAll('.rule-section');
  expect(navItems.length).toBe(sections.length);
  expect(navItems.length).toBeGreaterThan(1);
  expect(navItems.map((n) => n.text().trim())).toEqual(
    wrapper.findAll('.rule-section-title').map((t) => t.text().trim()),
  );
  expect(navItems[0]!.classes()).toContain('rule-nav-item--active');
  expect(sections[0]!.element.style.display).not.toBe('none');
  expect(sections[1]!.element.style.display).toBe('none');

  await navItems[1]!.trigger('click');
  expect(wrapper.findAll('.rule-nav-item')[1]!.classes()).toContain('rule-nav-item--active');
  expect(wrapper.findAll('.rule-section')[0]!.element.style.display).toBe('none');
  expect(wrapper.findAll('.rule-section')[1]!.element.style.display).not.toBe('none');
  expect(wrapper.find('.rule-body').text(), '非当前段文本仍在 DOM').toContain('王炸');
});

it('切换 modeKey 后章节复位到第一段，不越界', async () => {
  const wrapper = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
  const navItems = wrapper.findAll('.rule-nav-item');
  await navItems[navItems.length - 1]!.trigger('click');
  await wrapper.setProps({ modeKey: 'paodekuai' });
  await nextTick();
  const first = wrapper.findAll('.rule-section')[0]!;
  expect(first.element.style.display).not.toBe('none');
  expect(wrapper.findAll('.rule-nav-item')[0]!.classes()).toContain('rule-nav-item--active');
  expect(wrapper.find('.rule-body').text()).toContain('超时与托管');
});

it('源码级：加宽面板、flex 内容区与双写锚点', () => {
  const component = collectSourceFiles().find(
    (f) => f.path === 'src/components/GameRuleDialog.vue',
  )!;
  const code = stripComments(component.content);
  const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');
  expect(style).toMatch(/\.rule-panel\s*\{[^}]*width:\s*1040px/);
  expect(style).toMatch(/\.rule-panel\s*\{[^}]*max-width:\s*88%/);
  expect(style).toMatch(/\.rule-panel\s*\{[^}]*max-height:\s*86%/);
  expect(style).toMatch(/\.rule-content\s*\{[^}]*min-height:\s*0/);
  expect(style).toMatch(/\.rule-nav\s*\{[^}]*min-height:\s*0/);
  expect(code).toContain('v-show="si === activeIndex"');
  expect(code).toContain('${prefix}__rule-nav');
});
```

注意：`nextTick` 需要从 `vue` 导入（已有测试文件若没有则补）。

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/game-rule-dialog.test.ts`
Expected: FAIL（无 `.rule-nav-item` 等）。

- [x] **Step 3: 实现 `GameRuleDialog.vue`**

按 spec §4.4：
- 导入改为 `import { computed, ref, watch } from 'vue';`；把 `activeSection`、`activeIndex`、`selectSection` 与两个 `watch` **追加在 `ruleSections` 定义之后、`</script>` 之前**（`watch` 的 getter 引用 `mode`/`ruleSections`，放前面会 TDZ 崩溃）。
- 模板改为头部（标题 + scope + 关闭）+ `.rule-content`（`.rule-nav` + `.rule-body :key="activeIndex"` 内 `v-show` sections）。
- 样式按要求落地；保留 `.table__rule-dialog { z-index: 16 }`、`.rule-dialog` 定位块、第一个 `.rule-close {}` 块内容与 `game-rule-dialog.test.ts` 既有源码闸顺序（`display:flex` 等）。
- 不移动 `.rule-scope` 的颜色/字号既有规则本体，只调整布局间距。

- [x] **Step 4: 跑全量规则相关测试**

Run: `corepack pnpm -C apps/client test -- --run test/game-rule-dialog.test.ts test/game-page-entries.test.ts test/lobby-modes.test.ts test/mahjong-rules-intro.test.ts test/more-menu.test.ts test/game-mahjong-exchange-ui.test.ts test/friend-room-rules.test.ts`
Expected: PASS（既有读取 `.xx__rule-body.text()` 的断言全部保持通过）。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/GameRuleDialog.vue apps/client/test/game-rule-dialog.test.ts
git commit -m "feat(client): 玩法规则弹层加宽并增加章节导航" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 8: 牌桌铺满与预算账目同步

**Files:**
- Modify: `apps/client/src/components/table/pdk/PdkBoard.vue`
- Modify: `apps/client/src/components/table/ddz/DdzBoard.vue`（根样式 + 预算注释）
- Modify: `apps/client/src/uni.scss`（预算注释）
- Modify: `apps/client/src/composables/useLandscapeCanvas.ts`（预算注释）
- Test: `apps/client/test/board-full-bleed.test.ts`（新建）
- Test: `apps/client/test/card-hand-interaction.test.ts`
- Test: `apps/client/test/ddz2-board.test.ts`
- Test: `apps/client/test/pdk-board.test.ts`
- Modify: `scripts/browser-e2e.mjs`（pdk4 geometry）

**Interfaces:**
- Consumes: 无。
- Produces: 根节点铺满（8px inset），既有 `.pdk` / `.table` 类名与子节点几何锚点不变。

- [x] **Step 1: 写失败测试**

新建 `apps/client/test/board-full-bleed.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

function rootBlocks(content: string, selector: string): string[] {
  const code = stripComments(content);
  const out: string[] = [];
  const re = new RegExp(`\\.${selector}\\s*\\{`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < code.length && depth > 0) {
      if (code[i] === '{') depth += 1;
      else if (code[i] === '}') depth -= 1;
      i += 1;
    }
    if (depth === 0) out.push(code.slice(start, i - 1));
  }
  return out;
}

describe('牌桌根节点铺满', () => {
  const files = collectSourceFiles();
  for (const [path, selector] of [
    ['src/components/table/pdk/PdkBoard.vue', 'pdk'],
    ['src/components/table/ddz/DdzBoard.vue', 'table'],
  ] as const) {
    it(`${path} 根 .${selector} 使用 8px inset 撑满画布，不得 width/height:auto`, () => {
      const blocks = rootBlocks(files.find((f) => f.path === path)!.content, selector);
      expect(blocks.length).toBeGreaterThanOrEqual(2);
      const all = blocks.join('\n');
      expect(all).not.toMatch(/(^|[;{\s])width:\s*auto\s*;/);
      expect(all).not.toMatch(/(^|[;{\s])height:\s*auto\s*;/);
      const last = blocks.at(-1)!;
      expect(last).toMatch(/margin:\s*\$ftl-space-4\s*;/);
      expect(last).toMatch(/width:\s*calc\(100%\s*-\s*#\{\$ftl-space-4\s*\*\s*2\}\)\s*;/);
      expect(last).toMatch(/height:\s*calc\(100%\s*-\s*#\{\$ftl-space-4\s*\*\s*2\}\)\s*;/);
    });
  }

  it('提取器能处理 #{...} SCSS 插值（正反对照，防 [^}]* 截断导致假红/假绿）', () => {
    const ok = `.pdk { width: calc(100% - #{$ftl-space-4 * 2}); height: calc(100% - #{$ftl-space-4 * 2}); }`;
    const blocks = rootBlocks(ok, 'pdk');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain('#{$ftl-space-4 * 2}');
    expect(rootBlocks('.pdk { width: auto; }', 'pdk')[0]).toMatch(/width:\s*auto/);
  });
});
```

更新预算测试：
- `card-hand-interaction.test.ts`：`const AVAILABLE = 1278;` 并更新注释算式（含 margin 8）；⑤ 可追加对 `.table` 根覆盖的断言（或由上面的新测试负责）。
- `ddz2-board.test.ts`：`expect(155 + 23 * (155 - overlapTwo)).toBeLessThanOrEqual(1278);`
- `pdk-board.test.ts`：`const innerW = 1334 - 2 * 8 - 2 * 12;`（1294）；更新注释；保留断言。

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/board-full-bleed.test.ts test/card-hand-interaction.test.ts test/ddz2-board.test.ts test/pdk-board.test.ts`
Expected: FAIL（根规则仍 `width: auto`/`height: auto`）。

- [x] **Step 3: 实现**

- 两组件末尾根覆盖改为：
  ```scss
  margin: $ftl-space-4;
  width: calc(100% - #{$ftl-space-4 * 2});
  height: calc(100% - #{$ftl-space-4 * 2});
  ```
  删除 `width: auto; height: auto;`。
- 同步预算注释，不得保留与实现冲突的「可用宽 1294」口径：`apps/client/src/uni.scss`（约 L273、L304-308、L315、L323）、`apps/client/src/components/table/ddz/DdzBoard.vue`（约 L1818-1823、L1919-1923、L1954）、`apps/client/src/composables/useLandscapeCanvas.ts`（约 L13，按 1278 口径改写或去掉过期算式）。
- `scripts/browser-e2e.mjs` pdk4 geometry：返回对象加 `board: rect(document.querySelector('.pdk'))`，`if (!... ) return null` 加 `.pdk` 守卫；新增 check：
  ```js
  'S6.4(4p)：牌桌铺满画布（.pdk 宽高 ≥ 96% 画布）',
  geometry !== null &&
    geometry.board.width >= geometry.canvas.width * 0.96 &&
    geometry.board.height >= geometry.canvas.height * 0.96,
  ```

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/board-full-bleed.test.ts test/card-hand-interaction.test.ts test/ddz2-board.test.ts test/pdk-board.test.ts`
Expected: PASS。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/table/pdk/PdkBoard.vue apps/client/src/components/table/ddz/DdzBoard.vue apps/client/src/uni.scss apps/client/src/composables/useLandscapeCanvas.ts apps/client/test/board-full-bleed.test.ts apps/client/test/card-hand-interaction.test.ts apps/client/test/ddz2-board.test.ts apps/client/test/pdk-board.test.ts scripts/browser-e2e.mjs
git commit -m "fix(client): 牌桌铺满画布并同步手牌宽度预算" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 9: 代码审查、全量验证与收尾

**Files:**
- 无新功能文件；按审查结果修补对应文件。

- [x] **Step 1: 独立代码审查**

派独立 reviewer 审 `BASE..HEAD`（本轮改动起点 `7ee2993`）对照 spec/plan，分级 Critical / Important / Minor；Critical 与 Important 必须修并补测试。

- [x] **Step 2: 定向 + 全量验证**

Run:
```bash
corepack pnpm -C packages/user-service test
corepack pnpm -C packages/user-service run lint
corepack pnpm -C packages/api-gateway test
corepack pnpm -C packages/api-gateway run lint
corepack pnpm -C apps/client test
corepack pnpm -C apps/client run lint
```
Expected: 全部 PASS / 退出码 0。

- [ ] **Step 3: 真浏览器 pdk4（环境允许时）**（未执行：本机无 9 容器真栈）

Run: `node scripts/browser-e2e.mjs --scenario pdk4`
Expected: 若本机栈可用，pdk4 几何与铺满断言 PASS；若依赖的真栈不可用，按 `docs/dev-process.md` 如实记录未执行与原因，不得声称已验证。

- [x] **Step 4: 工作区检查与收尾**

Run: `git status --short`
Expected: 干净（本 spec/plan 文档已在开工前单独提交；若审查修复产生新 commit，确保已提交）。

- [x] **Step 5: 交付报告**

报告变更内容与最终行为、验证证据（命令/测试数量/结果）、提交范围 SHA、是否推送/部署、已知边界（旧网关灰度顺序、非法 variant 脏数据、真浏览器是否执行）。


## 计划审查记录（2026-12-26）

**独立计划对抗审查**：结论「需修订」，2 条阻断、5 条高、若干低；已全部在本文修订处置：

| 级别 | 问题 | 处置 |
|---|---|---|
| 阻断 | Task 2 service 测试使用 `ErrCode.BAD_PARAM` 但 `records.mahjong.test.ts` 未导入 | Task 2 Step 1 明确补 `import { ErrCode } from '@fight-the-landlord/protocol';`，并注明新用例插入现有 describe 的 `page`/`players` 之后 |
| 阻断 | `board-full-bleed.test.ts` 的 `[^}]*` 正则在 `#{...}` 插值处截断，正确实现也必红 | 改为花括号配平 `rootBlocks` 提取器，并加 `#{...}` 正反对照自证 |
| 高 | GameRuleDialog `watch` 插入点未限定，放 `mode`/`ruleSections` 前会 TDZ；导入漏 `ref` | Task 7 Step 3 明确 `import { computed, ref, watch } from 'vue'` 并把状态/watch 追加在 `ruleSections` 之后、`</script>` 之前 |
| 高 | service 非法 variant 沿用 `throwInvalidParam` 的 mode 文案；测试只断言错误码 | spec §4.1 与 Task 2 改为 `throwInvalidParam(field, allowed = RECORDS_MODE_VALUES)`，variant 传 `MAHJONG_VARIANTS`；service/controller 测试断言各自可区分的消息 |
| 高 | 玩法页图标测试只查 `--image` 块，未查共享 `.game__hero-icon` 基块（可继承朱红底） | Task 6 测试增加基块/小屏块不得含 `background`/`border` 的负断言 |
| 高 | pdk 晚到响应测试若第 3 发返回空页，`.history__list` 不存在无法触底，断言会恒真/报错 | Task 4 改为同玩法改日期筛选：第 3 发返回一条记录 + `nextCursor:null`，验证旧 pdk 页不污染列表与游标 |
| 高 | 「切回麻将不残留」测试没真正回到麻将，断言恒真 | Task 4 测试补齐切回麻将流程：子菜单无 active、再选变体带 variant 且按钮文案正确 |
| 低 | 测试片段插入位置未注明（`page/players`、`controllerWith`） | Task 2 Step 1/2 已注明插入位置 |
| 低 | spec/plan 未跟踪与 Task 9 工作区干净冲突 | 开工前先单独提交 spec/plan 文档（本记录随该提交）；Task 9 说明 |
| 低 | 预算注释同步范围不完整 | Task 8 列出 `uni.scss`、`DdzBoard.vue`、`useLandscapeCanvas.ts` 全部需改注释位置 |
| 低 | 规则导航测试未比标题、未查 `.rule-nav` min-height:0 | Task 7 测试补 nav 标题逐项相等与 `.rule-nav` 源码断言 |
| 低 | spec 写「增加 watch（如需要）」有 `noUnusedLocals` 风险 | spec §4.2 改为明确不导入 `watch` |


## 代码审查记录（2026-12-26）

- 独立代码审查范围：`46e34fa..HEAD`（审查期间外部提交 `34f04bc` 推进 HEAD，与本计划无冲突）。
- **Important（已修复）**：规则章节导航只有 `@click`，uni-button 无原生键盘行为 ⇒ 键盘/读屏不可达。修复 commit `4a35ca0`：补 `tabindex="0"`、Enter/Space/方向键/Home/End 切换、tab↔panel 的 `id`/`aria-controls`/`aria-labelledby`；新增测试「章节导航键盘可达：Enter/Space 切换章节，ARIA 关联 tab 与 panel」RED→GREEN。
- **Minor（登记，未在本片处理）**：
  1. `ruleSections.length` 收缩 watch 缺同 modeKey 的独立用例；
  2. `game-page-entries` 的 `--image` 负断言缺规则块非空守卫；
  3. `PdkBoard.vue` 注释残留旧列宽 351、根覆盖注释「不改变几何」不准确；
  4. `HISTORY_MAHJONG_VARIANTS` 未显式限定 `id === mahjong`（当前数据安全）；
  5. 历史页二级菜单按钮缺键盘可达性（历史页既有下拉同模式）；
  6. `lobby-mode-families` 文件头旧语义注释 + 页签路径底分回落未专项覆盖；
  7. 网关对空串 `variant=` 静默丢弃与直连 user-service 不一致（既有 `mode=` 同模式）。
- **验证**：受影响客户端测试 123 passed；客户端全量 178 files / 2476 tests passed + 2 skipped，唯一失败套件 `test/app-endpoint.test.ts` 为未改动脚本的既有 `SyntaxError`；user-service 全量 479 tests passed + 2 个未改动 bcrypt 原生绑定套件失败；api-gateway 全量 528 tests passed；三包 lint/type-check 通过；真浏览器 pdk4 未执行（本机无真栈）。
