import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_RULES,
  DEFAULT_SBR_RULES,
  mahjongRulesClientView,
} from '@fight-the-landlord/protocol';
import {
  FAILSAFE_CLIENT_CONFIG,
  normalizeClientConfig,
} from '../src/composables/useClientConfig';
import { useGameStore } from '../src/stores/game';

const view = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
const xlchView = mahjongRulesClientView(DEFAULT_SBR_RULES);

describe('mahjongRules store', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('normalize 从 games.mahjong.mahjongRules 取值（旧服务端顶层形态）', () => {
    const cfg = normalizeClientConfig({
      games: { mahjong: { mahjongRules: view } },
    } as never);
    expect(cfg.mahjongRules).toEqual(view);
  });

  it('normalize 坏形状 ⇒ null', () => {
    const cfg = normalizeClientConfig({
      games: { mahjong: { mahjongRules: { scoringPolicy: 'named' } } },
    } as never);
    expect(cfg.mahjongRules).toBeNull();
  });

  it('normalize 按变体提取规则视图（坏形状剔除）', () => {
    const cfg = normalizeClientConfig({
      games: {
        mahjong: {
          variants: {
            xzdd: { mahjongRules: view },
            xlch: { mahjongRules: { scoringPolicy: 'named' } },
          },
        },
      },
    } as never);
    expect(cfg.mahjongRulesByVariant).toEqual({ xzdd: view });
  });

  it('setClientConfig 写入；缺失时保留旧值', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      mahjongRules: view,
    });
    expect(store.mahjongRules).toEqual(view);
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG, mahjongRules: null });
    expect(store.mahjongRules).toEqual(view);
  });

  it('setClientConfig 写入两变体规则；缺失时不清空已取到的值', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      mahjongRulesByVariant: { xzdd: view, xlch: xlchView },
    });
    expect(store.mahjongRulesByVariant).toEqual({ xzdd: view, xlch: xlchView });

    // 一次网络抖动/旧服务端不得把已取到的规则视图擦掉。
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG, mahjongRulesByVariant: null });
    expect(store.mahjongRulesByVariant).toEqual({ xzdd: view, xlch: xlchView });
  });

  it('mahjongRulesByVariant：xzdd 缺省回落顶层 mahjongRules（旧服务端/旧调用）', () => {
    const store = useGameStore();
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG, mahjongRules: view });
    expect(store.mahjongRulesByVariant).toEqual({ xzdd: view });
  });

  it('setMahjongRules(variant, view) 只改对应变体；xzdd 同步顶层单值', () => {
    const store = useGameStore();
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG, version: 3 });

    store.setMahjongRules('xlch', xlchView);
    expect(store.mahjongRulesByVariant.xlch).toEqual(xlchView);
    expect(store.mahjongRules, 'xlch 不写顶层单值').toBeNull();

    store.setMahjongRules('xzdd', view);
    expect(store.mahjongRulesByVariant.xzdd).toEqual(view);
    expect(store.mahjongRules, 'xzdd 同步顶层单值（旧读点仍可用）').toEqual(view);
    expect(store.clientConfigVersion).toBe(3);
  });
});
