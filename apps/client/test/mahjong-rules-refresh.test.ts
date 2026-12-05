/**
 * 麻将规则介绍的轻量刷新（记牌器收费片 T11 起；2026-12-05 两变体按变体分键）。
 *
 * 判据：
 *  - `refreshMahjongRules(variant)` 只更新对应变体的规则视图（xzdd 还同步顶层单值，
 *    保留旧读点与旧服务端回退）；不修玩法/场次/底分；
 *  - in-flight **以 variant 为键**：同变体并发单飞、不同变体互不复用 promise；
 *  - xzdd 缺 `variants.xzdd.mahjongRules` ⇒ 回落顶层 `games.mahjong.mahjongRules`（旧服务端）；
 *  - 响应缺字段/坏值 ⇒ `false` 且保留旧值。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_RULES,
  DEFAULT_SBR_RULES,
  mahjongRulesClientView,
} from '@fight-the-landlord/protocol';
import { clientConfig } from '../src/config';
import { refreshMahjongRules } from '../src/composables/useClientConfig';
import { useGameStore } from '../src/stores/game';

const chengdu = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
const sbr = mahjongRulesClientView(DEFAULT_SBR_RULES);

function stubConfig(body: unknown) {
  const calls: string[] = [];
  const mock = vi.fn(async (url: string) => {
    calls.push(url);
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  });
  vi.stubGlobal('fetch', mock);
  return { calls, mock };
}

/** 新服务端形态：`games.mahjong.variants.<v>.mahjongRules`。 */
const okBody = (rules: unknown, variant: 'xzdd' | 'xlch' = 'xzdd') => ({
  code: 0,
  data: { version: 7, games: { mahjong: { variants: { [variant]: { mahjongRules: rules } } } } },
});

/** 旧服务端形态：只有顶层 `games.mahjong.mahjongRules`。 */
const legacyBody = (rules: unknown) => ({
  code: 0,
  data: { version: 7, games: { mahjong: { mahjongRules: rules } } },
});

describe('refreshMahjongRules', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    clientConfig.token = 't';
  });
  afterEach(() => vi.unstubAllGlobals());

  it('xzdd 成功 ⇒ 只更新该变体规则（顶层单值同步），不改 activeMode/roomMode/底分', async () => {
    const store = useGameStore();
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    const beforeMode = store.activeMode;
    const beforeRoom = store.roomMode;
    const beforeScore = store.selectedBaseScore;
    stubConfig(okBody(sbr, 'xzdd'));
    expect(await refreshMahjongRules('xzdd')).toBe(true);
    expect(store.mahjongRules, '顶层单值保留为 xzdd/旧服务端回退').toEqual(sbr);
    expect(store.mahjongRulesByVariant.xzdd).toEqual(sbr);
    expect(store.mahjongRulesByVariant.xlch).toBeUndefined();
    expect(store.activeMode).toBe(beforeMode);
    expect(store.roomMode).toBe(beforeRoom);
    expect(store.selectedBaseScore).toBe(beforeScore);
  });

  it('旧服务端：xzdd 缺 variants.xzdd.mahjongRules ⇒ 回落顶层 games.mahjong.mahjongRules', async () => {
    const store = useGameStore();
    stubConfig(legacyBody(chengdu));
    expect(await refreshMahjongRules('xzdd')).toBe(true);
    expect(store.mahjongRules).toEqual(chengdu);
  });

  it('xlch 成功 ⇒ 只写 xlch 槽；顶层单值（xzdd）不动', async () => {
    const store = useGameStore();
    store.setMahjongRules('xzdd', chengdu);
    stubConfig(okBody(sbr, 'xlch'));
    expect(await refreshMahjongRules('xlch')).toBe(true);
    expect(store.mahjongRulesByVariant.xlch).toEqual(sbr);
    expect(store.mahjongRulesByVariant.xzdd, 'xzdd 槽不受 xlch 刷新影响').toEqual(chengdu);
    expect(store.mahjongRules, '顶层单值仍代表 xzdd').toEqual(chengdu);
  });

  it('同变体并发调用单飞：只发一次请求', async () => {
    const { mock } = stubConfig(okBody(chengdu, 'xzdd'));
    const [a, b] = await Promise.all([
      refreshMahjongRules('xzdd'),
      refreshMahjongRules('xzdd'),
    ]);
    expect([a, b]).toEqual([true, true]);
    expect(mock.mock.calls.length).toBe(1);
  });

  it('不同变体互不复用 in-flight：xzdd + xlch 并发 ⇒ 两次请求、各写各槽', async () => {
    let calls = 0;
    const mock = vi.fn(async () => {
      calls += 1;
      // 第 1 次（xzdd）与第 2 次（xlch）返回不同规则，断言不串槽。
      const rules = calls === 1 ? chengdu : sbr;
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            code: 0,
            data: {
              version: 7,
              games: {
                mahjong: {
                  variants: {
                    xzdd: { mahjongRules: rules },
                    xlch: { mahjongRules: rules },
                  },
                },
              },
            },
          }),
      };
    });
    vi.stubGlobal('fetch', mock);

    const [xzdd, xlch] = await Promise.all([
      refreshMahjongRules('xzdd'),
      refreshMahjongRules('xlch'),
    ]);
    expect([xzdd, xlch]).toEqual([true, true]);
    expect(mock.mock.calls.length, '不同变体不得复用同一个 promise').toBe(2);

    const store = useGameStore();
    expect(store.mahjongRulesByVariant.xzdd).toEqual(chengdu);
    expect(store.mahjongRulesByVariant.xlch).toEqual(sbr);
  });

  it('响应缺该变体规则 ⇒ 保留旧值（返回 false）', async () => {
    const store = useGameStore();
    store.setMahjongRules('xzdd', chengdu);
    stubConfig({ code: 0, data: { version: 8, games: { mahjong: { variants: {} } } } });
    expect(await refreshMahjongRules('xzdd')).toBe(false);
    expect(store.mahjongRules).toEqual(chengdu);
    expect(store.mahjongRulesByVariant.xzdd).toEqual(chengdu);
  });

  it('坏值 ⇒ 保留旧值（返回 false）', async () => {
    const store = useGameStore();
    store.setMahjongRules('xzdd', chengdu);
    stubConfig(okBody({ scoringPolicy: 'named' }, 'xzdd'));
    expect(await refreshMahjongRules('xzdd')).toBe(false);
    expect(store.mahjongRules).toEqual(chengdu);
  });
});
