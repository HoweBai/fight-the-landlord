import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { DEFAULT_CHENGDU_RULES, type ClientGameConfig, type MahjongRulesClientView } from '@fight-the-landlord/protocol';
import { useGameStore } from '../src/stores/game';
import { FAILSAFE_CLIENT_CONFIG } from '../src/composables/useClientConfig';

function rulesView(exchangeThreeEnabled: boolean): MahjongRulesClientView {
  return {
    scoringPolicy: DEFAULT_CHENGDU_RULES.scoringPolicy,
    fanBase: DEFAULT_CHENGDU_RULES.fanBase,
    fanCap: DEFAULT_CHENGDU_RULES.fanCap,
    fanTable: { ...DEFAULT_CHENGDU_RULES.fanTable },
    additiveFanTable: { ...DEFAULT_CHENGDU_RULES.additiveFanTable },
    optionalFans: { ...DEFAULT_CHENGDU_RULES.optionalFans },
    rootIncludesKong: DEFAULT_CHENGDU_RULES.rootIncludesKong,
    selfDrawMode: DEFAULT_CHENGDU_RULES.selfDrawMode,
    minFanToHu: DEFAULT_CHENGDU_RULES.minFanToHu,
    exchangeThreeEnabled,
    exchangeDirection: DEFAULT_CHENGDU_RULES.exchangeDirection,
    lastFourForcedHu: DEFAULT_CHENGDU_RULES.lastFourForcedHu,
    passHuMode: DEFAULT_CHENGDU_RULES.passHuMode,
    directGangMode: DEFAULT_CHENGDU_RULES.directGangMode,
    gangTransfer: DEFAULT_CHENGDU_RULES.gangTransfer,
    refundOnDraw: DEFAULT_CHENGDU_RULES.refundOnDraw,
    huazhuMode: DEFAULT_CHENGDU_RULES.huazhuMode,
    huazhuPayees: DEFAULT_CHENGDU_RULES.huazhuPayees,
    chajiaoEnabled: DEFAULT_CHENGDU_RULES.chajiaoEnabled,
    chajiaoAllSameState: DEFAULT_CHENGDU_RULES.chajiaoAllSameState,
  };
}

function mahjongCfg(over: Partial<ClientGameConfig> = {}): ClientGameConfig {
  return {
    enabled: true,
    supportedPlayerCounts: [4],
    defaultPlayerCount: 4,
    baseScoreLevels: [{ name: '场', baseScore: 15 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: false,
    entryMultiplier: 10,
    mahjongRules: rulesView(true),
    ...over,
  };
}

function setup(selectable: boolean, rulesOn = true) {
  const store = useGameStore();
  const rules = rulesView(rulesOn);
  store.setClientConfig({
    ...FAILSAFE_CLIENT_CONFIG,
    games: {
      mahjong: mahjongCfg({
        mahjongRules: rules,
        variants: {
          xzdd: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '场', baseScore: 15 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: false,
            exchangeThreeSelectable: selectable,
            mahjongRules: rules,
          },
        },
      }),
    },
    mahjongRules: rules,
    mahjongRulesByVariant: { xzdd: rules },
  });
  store.setActiveMode('mahjong', 'xzdd');
  return store;
}

describe('换三张大厅选项（store）', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('未开放选项：selectable=false，profileId 为空（走 base profile），选中值仅作默认展示', () => {
    const store = setup(false, true);
    expect(store.mahjongExchangeThreeSelectable('xzdd')).toBe(false);
    expect(store.mahjongExchangeThreeDefault('xzdd')).toBe(true);
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(true);
    expect(store.activeMahjongProfileId).toBeUndefined();
    store.setMahjongExchangeThree('xzdd', false);
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(true);
    expect(store.activeMahjongProfileId).toBeUndefined();
  });

  it('开放选项：默认取规则视图值；切换后 activeMahjongProfileId 指向对应 option profile', () => {
    const store = setup(true, true);
    expect(store.mahjongExchangeThreeSelectable('xzdd')).toBe(true);
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(true);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_on');
    store.setMahjongExchangeThree('xzdd', false);
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(false);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_off');
    store.setMahjongExchangeThree('xzdd', true);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_on');
  });

  it('规则视图默认关（exchangeThreeEnabled=false）且开放选项 ⇒ 默认 profile 为 off', () => {
    const store = setup(true, false);
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(false);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_off');
  });

  it('配置刷新为不可选时清理旧选择；非麻将/红中无配置时返回 false/undefined', () => {
    const store = setup(true, true);
    store.setMahjongExchangeThree('xzdd', false);
    const offRules = rulesView(false);
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          mahjongRules: offRules,
          variants: {
            xzdd: {
              enabled: true,
              entryMultiplier: 10,
              baseScoreLevels: [{ name: '场', baseScore: 15 }],
              freeRoomEnabled: true,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              exchangeThreeSelectable: false,
              mahjongRules: offRules,
            },
          },
        }),
      },
      mahjongRules: offRules,
      mahjongRulesByVariant: { xzdd: offRules },
    });
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(false);
    expect(store.activeMahjongProfileId).toBeUndefined();
    expect(store.mahjongExchangeThreeSelectable('tdh')).toBe(false);
  });
});
