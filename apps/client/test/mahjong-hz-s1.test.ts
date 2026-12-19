import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  mahjongRulesClientView,
  type ClientGameConfig,
  type ClientGameVariantConfig,
} from '@fight-the-landlord/protocol';
import { useGameStore } from '../src/stores/game';
import { normalizeClientConfig } from '../src/composables/useClientConfig';

function hzVariant(over: Partial<ClientGameVariantConfig> = {}): ClientGameVariantConfig {
  return {
    enabled: true,
    entryMultiplier: 10,
    baseScoreLevels: [{ name: '红中场', baseScore: 15 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: false,
    mahjongRules: mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES),
    ...over,
  };
}

function cfg(variants: NonNullable<ClientGameConfig['variants']>): ClientGameConfig {
  return {
    enabled: true,
    supportedPlayerCounts: [4],
    defaultPlayerCount: 4,
    baseScoreLevels: [{ name: '红中场', baseScore: 15 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: false,
    entryMultiplier: 10,
    variants,
  };
}

describe('红中玩法 S1 客户端配置', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('normalizeClientConfig：合法 hz 保留；坏 hz 忽略但基础视图保留', () => {
    const validRules = mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES);
    const badRules = { ...validRules, hz: { hongzhong: { discardable: 'yes' } } };
    const state = normalizeClientConfig({
      baseScoreLevels: [],
      friendRoomEnabled: true,
      freeRoomEnabled: true,
      goldRoomEnabled: false,
      reliefEnabled: false,
      entryMultiplier: 10,
      version: 1,
      games: {
        mahjong: {
          enabled: true,
          supportedPlayerCounts: [4],
          defaultPlayerCount: 4,
          baseScoreLevels: [],
          variants: {
            xzdd_hz: { enabled: true, mahjongRules: validRules },
            xlch_hz: { enabled: true, mahjongRules: badRules },
          },
        },
      },
    } as never);
    expect(state.mahjongRulesByVariant?.xzdd_hz?.hz).toBeDefined();
    expect(state.mahjongRulesByVariant?.xlch_hz).toBeDefined();
    expect(state.mahjongRulesByVariant?.xlch_hz?.hz).toBeUndefined();
    expect(state.mahjongRulesByVariant?.xlch_hz?.scoringPolicy).toBe('named');
  });

  it('store：hz 变体可玩/规则视图/可切换', () => {
    const store = useGameStore();
    store.setClientConfig(
      normalizeClientConfig({
        baseScoreLevels: [],
        friendRoomEnabled: true,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        reliefEnabled: false,
        entryMultiplier: 10,
        version: 1,
        games: {
          mahjong: cfg({ xzdd_hz: hzVariant(), xlch_hz: hzVariant({ enabled: false }) }),
        },
      } as never),
    );
    expect(store.variantEnabled('xzdd_hz')).toBe(true);
    expect(store.variantPlayable('xzdd_hz')).toBe(true);
    expect(store.variantPlayable('xlch_hz')).toBe(false);
    expect(store.gamePlayable('mahjong')).toBe(true);
    expect(store.mahjongRulesByVariant.xzdd_hz?.hz).toBeDefined();
    store.setActiveMode('mahjong', 'xzdd_hz');
    expect(store.activeModeKey).toBe('mahjong:xzdd_hz');
    expect(store.activeVariantConfig?.entryMultiplier).toBe(10);
  });
});
