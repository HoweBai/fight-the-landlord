/**
 * 麻将两变体（血战到底 xzdd / 血流成河 xlch）：store 的变体解析读点。
 *
 * 判据来源：`docs/superpowers/specs/2026-12-05-mahjong-variant-config-design.md` §7.2
 *  - `variantEnabled(v)`：读 `variants[v].enabled`（服务端已与域总闸合成）；
 *    缺 `variants.xzdd` ⇒ 回落 `games.mahjong.enabled`；缺 `variants.xlch` ⇒ false；
 *  - `variantPlayable(v)` = `enabled && (free || gold || friend)`；xlch 缺必需字段
 *    （enabled / 自带非空档位表）⇒ 不可玩（半成品 variants 不得以空档位渲染）；
 *  - `activeVariantConfig` 分派：麻将 → variants[activeVariant]（xzdd 缺字段逐项回落顶层）；
 *    非麻将 → games[activeMode]（行为逐字不变）；
 *  - 所有 active getter 走 activeVariantConfig；非麻将 ddz/pdk 逐字不变；
 *  - `gamePlayable('mahjong')` = 任一 variantPlayable；`modeEnabled` 不改造；
 *  - `repairActiveVariant` 可用集合重选；`repairRoomMode` 按当前变体的场次/档位；
 *  - `applySnapshot` 从视图回写 `activeVariant ?? 'xzdd'`；`reset()` 不清（与 activeMode 同族）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_RULES,
  type ClientGameConfig,
  type ClientGameVariantConfig,
  type MahjongPlayerView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { useGameStore } from '../src/stores/game';
import {
  FAILSAFE_CLIENT_CONFIG,
  refreshClientConfig,
  repairActiveVariant,
  repairRoomMode,
} from '../src/composables/useClientConfig';
import { playerViewFixture } from './helpers/fake-socket';

function tile(s: 0 | 1 | 2, r: number): Tile {
  return { s, r };
}

function mahjongView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'MJXL1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 1,
    seat: 0,
    hand: [tile(0, 1)],
    cardCounts: [14, 13, 13, 13],
    trustees: [false, false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 1_700_000_030_000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 0,
    wallCount: 40,
    lackSuits: [0, 1, 2, null],
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    isOut: [false, false, false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: DEFAULT_CHENGDU_RULES,
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}

function mahjongCfg(over: Partial<ClientGameConfig> = {}): ClientGameConfig {
  return {
    enabled: true,
    supportedPlayerCounts: [4],
    defaultPlayerCount: 4,
    baseScoreLevels: [{ name: '血流场', baseScore: 10 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: false,
    entryMultiplier: 10,
    ...over,
  };
}

/** 完整 xlch 变体夹具（新服务端对称交付的形态：六个字段齐全）。 */
function xlchVariant(over: Partial<ClientGameVariantConfig> = {}): ClientGameVariantConfig {
  return {
    enabled: true,
    entryMultiplier: 30,
    baseScoreLevels: [{ name: '血流场', baseScore: 20 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: false,
    ...over,
  };
}

/** 完整 xzdd 变体夹具（镜像顶层）。 */
function xzddVariant(over: Partial<ClientGameVariantConfig> = {}): ClientGameVariantConfig {
  return {
    enabled: true,
    entryMultiplier: 10,
    baseScoreLevels: [{ name: '血战场', baseScore: 10 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: false,
    ...over,
  };
}

describe('T26：store 变体状态（activeVariant/activeModeKey/setters）', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('初值 activeVariant=xzdd；activeModeKey = modeKeyOf（复合键）', () => {
    const store = useGameStore();
    expect(store.activeVariant).toBe('xzdd');
    expect(store.activeModeKey).toBe('doudizhu');

    store.setActiveMode('mahjong');
    // 旧调用（不带 variant）保持既有选择 —— 初值 xzdd。
    expect(store.activeVariant).toBe('xzdd');
    expect(store.activeModeKey).toBe('mahjong:xzdd');
  });

  it('setActiveMode(id, variant?) 与 setActiveVariant 写同一份状态（复合键跟随）', () => {
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xlch');
    expect(store.activeMode).toBe('mahjong');
    expect(store.activeVariant).toBe('xlch');
    expect(store.activeModeKey).toBe('mahjong:xlch');

    store.setActiveVariant('xzdd');
    expect(store.activeModeKey).toBe('mahjong:xzdd');

    // 旧调用兼容：只改玩法、不动变体（不会把 xlch 静默丢掉）。
    store.setActiveVariant('xlch');
    store.setActiveMode('paodekuai');
    expect(store.activeModeKey).toBe('paodekuai');
    expect(store.activeVariant).toBe('xlch');
  });
});

describe('T26：variantEnabled 读服务端变体开关（缺省/旧服务端 fail-safe）', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('旧服务端（无 games / 无 variants）⇒ xlch false；xzdd 无配置信号时保持基线可见', () => {
    const store = useGameStore();
    expect(store.variantEnabled('xlch')).toBe(false);
    // 无 `games.mahjong` = 旧服务端无信号 ⇒ 保持旧基线（xzdd 可见；gamePlayable 另管总闸）。
    expect(store.variantEnabled('xzdd')).toBe(true);

    // 10-23 形态：麻将配置在、variants 缺 ⇒ xzdd 回落顶层 `games.mahjong.enabled`。
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: { mahjong: mahjongCfg({ enabled: true }) },
    });
    expect(store.variantEnabled('xlch')).toBe(false);
    expect(store.variantEnabled('xzdd')).toBe(true);

    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: { mahjong: mahjongCfg({ enabled: false }) },
    });
    expect(store.variantEnabled('xzdd'), '缺 variants.xzdd ⇒ 回落顶层 enabled').toBe(false);
  });

  it('只有服务端明确 enabled=true 才算开；false/缺省都算关', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: xlchVariant({ enabled: true }) } }),
      },
    });
    expect(store.variantEnabled('xlch')).toBe(true);

    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: xlchVariant({ enabled: false }) } }),
      },
    });
    expect(store.variantEnabled('xlch')).toBe(false);
  });

  it('xzdd 关、xlch 开：只显示血流卡，血战卡不可玩', () => {
    const store = useGameStore();
    store.games.mahjong = {
      enabled: false,
      baseScoreLevels: [],
      variants: {
        xzdd: { enabled: false },
        xlch: {
          enabled: true,
          freeRoomEnabled: true,
          baseScoreLevels: [{ name: 'B', baseScore: 15 }],
        },
      },
    } as never;
    store.setActiveMode('mahjong', 'xlch');
    expect(store.variantEnabled('xzdd')).toBe(false);
    expect(store.variantEnabled('xlch')).toBe(true);
    expect(store.variantPlayable('xlch')).toBe(true);
    expect(store.activeLevels[0]?.baseScore).toBe(15);
    expect(store.activeHasSessions).toBe(true);
  });
});

describe('2026-12-05：variantPlayable（enabled ∧ 至少一个场次入口）与半成品兼容', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('enabled 真但三入口全关 ⇒ variantPlayable false（空卡不渲染）', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          freeRoomEnabled: false,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          variants: {
            xlch: xlchVariant({
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
            }),
          },
        }),
      },
    });
    expect(store.variantEnabled('xlch')).toBe(true);
    expect(store.variantPlayable('xlch')).toBe(false);
    expect(store.gamePlayable('mahjong'), '无任何可玩变体 ⇒ 玩法不可玩').toBe(false);
  });

  it('半成品 variants.xlch 缺档位 ⇒ 不可玩（即使 free 开着也不得空档位渲染）', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          variants: {
            // 旧服务端半成品形态 + free 开（仍缺自带档位表）。
            xlch: {
              enabled: true,
              entryMultiplier: 30,
              freeRoomEnabled: true,
            } as never,
          },
        }),
      },
    } as never);
    expect(store.variantEnabled('xlch')).toBe(true);
    expect(store.variantPlayable('xlch')).toBe(false);
    store.setActiveMode('mahjong', 'xlch');
    expect(store.activeVariantConfig, '半成品 ⇒ 没有可用的变体配置').toBeNull();
    expect(store.activeLevels, '不得回落 xzdd 档位（半成品不当完整配置）').toEqual([]);
    expect(store.activeHasSessions).toBe(false);
  });

  it('半成品 variants.xlch 缺档位 ⇒ 不可玩', () => {
    const store = useGameStore();
    store.games.mahjong = {
      enabled: true,
      baseScoreLevels: [],
      variants: { xlch: { enabled: true, entryMultiplier: 10 } },
    } as never;
    expect(store.variantPlayable('xlch')).toBe(false);
  });

  it('xlch 完整但关闸 / 空档位表 ⇒ 不可玩', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: xlchVariant({ enabled: false }) } }),
      },
    });
    expect(store.variantPlayable('xlch')).toBe(false);

    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: xlchVariant({ baseScoreLevels: [] }) } }),
      },
    });
    expect(store.variantPlayable('xlch')).toBe(false);
  });
});

describe('2026-12-05：activeVariantConfig 分派（xzdd 逐字段回落顶层；非麻将走 games）', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('xzdd 缺字段逐项回落顶层 games.mahjong（再回落 store 顶层旧回退）', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      entryMultiplier: 5,
      games: {
        mahjong: mahjongCfg({
          entryMultiplier: 10,
          freeRoomEnabled: false,
          goldRoomEnabled: true,
          friendRoomEnabled: false,
          variants: { xzdd: { baseScoreLevels: [{ name: '变体场', baseScore: 20 }] } },
        }),
      },
    });
    store.setActiveMode('mahjong', 'xzdd');

    expect(store.variantEnabled('xzdd'), '变体缺 enabled ⇒ 回落顶层 enabled').toBe(true);
    expect(store.variantPlayable('xzdd'), '入口/场次逐项回落顶层').toBe(true);
    expect(store.activeVariantConfig?.baseScoreLevels).toEqual([{ name: '变体场', baseScore: 20 }]);
    expect(store.activeLevels).toEqual([{ name: '变体场', baseScore: 20 }]);
    expect(store.activeFreeRoomEnabled).toBe(false);
    expect(store.activeGoldRoomEnabled).toBe(true);
    expect(store.activeFriendRoomEnabled).toBe(false);
    expect(store.activeEntryMultiplier).toBe(10);
    expect(store.goldThreshold(20)).toBe(200);
  });

  it('非麻将 ddz/pdk 不走 variants，档位/场次逐字不变', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        doudizhu: {
          enabled: true,
          supportedPlayerCounts: [3],
          defaultPlayerCount: 3,
          baseScoreLevels: [{ name: 'A', baseScore: 15 }],
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          entryMultiplier: 20,
        },
        paodekuai: {
          enabled: true,
          supportedPlayerCounts: [2, 3],
          defaultPlayerCount: 3,
          baseScoreLevels: [{ name: 'P', baseScore: 5 }],
          freeRoomEnabled: false,
          goldRoomEnabled: true,
          friendRoomEnabled: false,
          entryMultiplier: 8,
        },
      } as never,
    });
    store.setActiveMode('doudizhu');
    expect(store.activeLevels).toEqual(store.games.doudizhu?.baseScoreLevels ?? []);
    expect(store.activeFreeRoomEnabled).toBe(true);
    expect(store.activeGoldRoomEnabled).toBe(false);
    expect(store.activeFriendRoomEnabled).toBe(false);
    expect(store.activeEntryMultiplier).toBe(20);
    expect(store.activeHasSessions).toBe(true);
    expect(store.gamePlayable('doudizhu')).toBe(true);

    store.setActiveMode('paodekuai');
    expect(store.activeLevels).toEqual(store.games.paodekuai?.baseScoreLevels ?? []);
    expect(store.activeFreeRoomEnabled).toBe(false);
    expect(store.activeGoldRoomEnabled).toBe(true);
    expect(store.activeEntryMultiplier).toBe(8);
    expect(store.activeHasSessions).toBe(true);
    expect(store.gamePlayable('paodekuai')).toBe(true);
  });

  it('旧服务端（无 games）斗地主仍回落顶层档位表（非麻将行为零变化）', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
      freeRoomEnabled: true,
      entryMultiplier: 10,
    });
    store.setActiveMode('doudizhu');
    expect(store.activeLevels).toEqual([{ name: '休闲场', baseScore: 15 }]);
    expect(store.activeFreeRoomEnabled).toBe(true);
    expect(store.activeEntryMultiplier).toBe(10);
  });
});

describe("2026-12-05：gamePlayable('mahjong') = 任一 variantPlayable；modeEnabled 不改造", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('xzdd 关、xlch 可玩 ⇒ gamePlayable("mahjong") 真；modeEnabled 仍读顶层镜像', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          enabled: false, // 顶层镜像 = 总闸 && xzdd.enabled（xzdd 关 ⇒ false）
          baseScoreLevels: [],
          variants: { xzdd: { enabled: false }, xlch: xlchVariant() },
        }),
      },
    });
    expect(store.gamePlayable('mahjong'), '任一变体可玩 ⇒ 可玩').toBe(true);
    expect(store.modeEnabled('mahjong'), 'modeEnabled 保持读顶层 enabled（不改造）').toBe(false);
    expect(store.variantPlayable('xzdd')).toBe(false);
    expect(store.variantPlayable('xlch')).toBe(true);
  });

  it('两变体都不可玩 ⇒ gamePlayable("mahjong") 假；show 卡门控有据可依', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          variants: {
            xzdd: xzddVariant({ freeRoomEnabled: false }),
            xlch: xlchVariant({ enabled: false }),
          },
        }),
      },
    });
    expect(store.gamePlayable('mahjong')).toBe(false);
  });
});

describe('T26：门槛 —— xlch 用变体自带 entryMultiplier；xzdd/非麻将行为零变化', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('xlch：activeEntryMultiplier/goldThreshold 读变体倍率（base × 变体倍率）', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      entryMultiplier: 10,
      games: {
        mahjong: mahjongCfg({
          entryMultiplier: 10,
          variants: { xlch: xlchVariant({ entryMultiplier: 30 }) },
        }),
        doudizhu: {
          enabled: true,
          supportedPlayerCounts: [3],
          defaultPlayerCount: 3,
          baseScoreLevels: [{ name: 'A', baseScore: 15 }],
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          entryMultiplier: 20,
        },
      },
    });

    store.setActiveMode('mahjong', 'xlch');
    expect(store.activeEntryMultiplier).toBe(30);
    expect(store.goldThreshold(10)).toBe(300);

    // xzdd：既有回退链（玩法级 entryMultiplier），与改前逐字一致。
    store.setActiveVariant('xzdd');
    expect(store.activeEntryMultiplier).toBe(10);
    expect(store.goldThreshold(10)).toBe(100);

    // 非麻将：玩法级 entryMultiplier（既有行为）。
    store.setActiveMode('doudizhu');
    expect(store.activeEntryMultiplier).toBe(20);
    expect(store.goldThreshold(15)).toBe(300);
  });

  it('xlch 完整但缺 entryMultiplier ⇒ null（不回落顶层、不编数）；全部未知 ⇒ null', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      entryMultiplier: 10,
      games: {
        mahjong: mahjongCfg({
          entryMultiplier: 10,
          variants: {
            xlch: xlchVariant({ entryMultiplier: undefined }),
          },
        }),
      },
    } as never);
    store.setActiveMode('mahjong', 'xlch');
    expect(store.variantPlayable('xlch'), '缺倍率不是必需字段 ⇒ 仍可玩').toBe(true);
    expect(store.activeEntryMultiplier, '倍率未知 ⇒ null（不借用 xzdd 倍率）').toBeNull();
    expect(store.goldThreshold(10)).toBeNull();

    // 全未知（旧服务端、还没取到）⇒ null。
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG });
    store.setActiveMode('mahjong', 'xlch');
    expect(store.activeEntryMultiplier).toBeNull();
    expect(store.goldThreshold(10)).toBeNull();
  });
});

describe('2026-12-05：selectedLevelName / viewLevelName 按 active variant 的档位表', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('同一底分在两变体各查各的表名；视图名按视图回写的变体查', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          baseScoreLevels: [{ name: '血战·标准', baseScore: 10 }],
          variants: {
            xlch: xlchVariant({ baseScoreLevels: [{ name: '血流·标准', baseScore: 10 }] }),
          },
        }),
      },
    });
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(10);
    expect(store.selectedLevelName).toBe('血战·标准');

    store.applySnapshot(mahjongView({ variant: 'xzdd', baseScore: 10 }));
    expect(store.viewLevelName).toBe('血战·标准');

    store.applySnapshot(mahjongView({ variant: 'xlch', baseScore: 10, version: 2 }));
    expect(store.activeVariant, '快照回写变体').toBe('xlch');
    expect(store.selectedLevelName, '选中底分按当前变体表查').toBe('血流·标准');
    expect(store.viewLevelName, '本局场次名按当前变体表查').toBe('血流·标准');
  });
});

describe('T26：applySnapshot 回写 activeVariant；reset 不清', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('麻将快照带 variant ⇒ 回写；旧服务端缺 variant ⇒ 归一 xzdd', () => {
    const store = useGameStore();
    expect(store.applySnapshot(mahjongView({ variant: 'xlch' }))).toBe('applied');
    expect(store.activeMode).toBe('mahjong');
    expect(store.activeVariant).toBe('xlch');
    expect(store.activeModeKey).toBe('mahjong:xlch');

    // 旧服务端/旧会话：视图没有 variant 字段 ⇒ xzdd。
    expect(store.applySnapshot(mahjongView({ version: 2 }))).toBe('applied');
    expect(store.activeVariant).toBe('xzdd');
    expect(store.activeModeKey).toBe('mahjong:xzdd');
  });

  it('非麻将快照 ⇒ 变体回到基线 xzdd（跟随视图的玩法）', () => {
    const store = useGameStore();
    store.applySnapshot(mahjongView({ variant: 'xlch' }));
    expect(store.activeVariant).toBe('xlch');

    expect(store.applySnapshot(playerViewFixture({ version: 5 }))).toBe('applied');
    expect(store.activeMode).toBe('doudizhu');
    expect(store.activeVariant).toBe('xzdd');
  });

  it('discarded / rollback 快照不改 activeVariant（只有应用成功的快照才回写）', () => {
    const store = useGameStore();
    expect(store.applySnapshot(mahjongView({ variant: 'xlch', version: 7 }))).toBe('applied');
    expect(store.activeVariant).toBe('xlch');

    // 同版本 ⇒ discarded：重复送达的视图（哪怕变体不同）不得改写状态。
    expect(store.applySnapshot(mahjongView({ variant: 'xzdd', version: 7 }))).toBe('discarded');
    expect(store.activeVariant).toBe('xlch');

    // 低版本 ⇒ rollback（M08）：回退快照同样不得改写变体（修复只能来自重连后的新快照）。
    expect(store.applySnapshot(mahjongView({ variant: 'xzdd', version: 6 }))).toBe('rollback');
    expect(store.activeVariant).toBe('xlch');
    expect(store.activeModeKey).toBe('mahjong:xlch');
  });

  it('reset() 不清 activeVariant（与 activeMode 同族：跨页载体，不是对局状态）', () => {
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xlch');
    store.reset();
    expect(store.activeMode).toBe('mahjong');
    expect(store.activeVariant).toBe('xlch');
  });
});

describe('T26/2026-12-05：repairActiveVariant（配置加载后的变体可用性修复）', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('非麻将 ⇒ xzdd', () => {
    const store = useGameStore();
    store.setActiveMode('doudizhu', 'xlch');
    repairActiveVariant();
    expect(store.activeVariant).toBe('xzdd');
  });

  it('麻将 + 关闸/旧服务端无 variants ⇒ xzdd；开闸保留', () => {
    const store = useGameStore();

    // 旧服务端：无 games/variants。
    store.setActiveMode('mahjong', 'xlch');
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG });
    repairActiveVariant();
    expect(store.activeVariant).toBe('xzdd');

    // 关闸。
    store.setActiveMode('mahjong', 'xlch');
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: xlchVariant({ enabled: false }) } }),
      },
    });
    repairActiveVariant();
    expect(store.activeVariant).toBe('xzdd');

    // 开闸：保留用户的选择。
    store.setActiveMode('mahjong', 'xlch');
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: xlchVariant({ enabled: true }) } }),
      },
    });
    repairActiveVariant();
    expect(store.activeVariant).toBe('xlch');

    // 开闸且本来选 xzdd ⇒ 保持 xzdd（修复不越权改用户选择）。
    store.setActiveVariant('xzdd');
    repairActiveVariant();
    expect(store.activeVariant).toBe('xzdd');
  });

  it('xzdd 关、xlch 可玩 ⇒ 修复切到 xlch（可用集合重选；底分回新变体第一档）', () => {
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(80);
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          freeRoomEnabled: false,
          variants: {
            xzdd: xzddVariant({ enabled: false }),
            xlch: xlchVariant({ baseScoreLevels: [{ name: '血流场', baseScore: 15 }] }),
          },
        }),
      },
    });
    repairActiveVariant();
    expect(store.activeVariant, '另一个可用变体优先').toBe('xlch');
    expect(store.selectedBaseScore, '切换变体后不在新表 ⇒ 回第一档').toBe(15);
  });

  it('两变体都不可玩 ⇒ 保持/归一 xzdd（不猜一个可玩变体）', () => {
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xlch');
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          freeRoomEnabled: false,
          variants: {
            xzdd: xzddVariant({ enabled: false }),
            xlch: xlchVariant({ enabled: false }),
          },
        }),
      },
    });
    repairActiveVariant();
    expect(store.activeVariant).toBe('xzdd');
  });

  /**
   * 配置刷新（开始游戏页的价格刷新）与大厅加载共用 `repairActiveMode/repairRoomMode`；
   * 变体修复必须在同一条路径上 —— 否则管理端关闸后，客户端会继续带着 xlch 发匹配（撞 12012）。
   */
  function stubConfig(data: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ code: 0, data }),
      })),
    );
  }

  it('refreshClientConfig：xlch 开闸保留；关闸 ⇒ 回落 xzdd（玩法本身仍可玩）', async () => {
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xlch');

    const mahjongRaw = (xlchEnabled: boolean) => ({
      enabled: true,
      supportedPlayerCounts: [4],
      defaultPlayerCount: 4,
      baseScoreLevels: [{ name: '血流场', baseScore: 10 }],
      freeRoomEnabled: true,
      goldRoomEnabled: false,
      friendRoomEnabled: false,
      entryMultiplier: 10,
      variants: {
        xzdd: xzddVariant({ entryMultiplier: 10 }),
        xlch: xlchVariant({ enabled: xlchEnabled, entryMultiplier: 30 }),
      },
    });

    stubConfig({
      baseScoreLevels: [],
      freeRoomEnabled: true,
      goldRoomEnabled: true,
      entryMultiplier: 10,
      games: { mahjong: mahjongRaw(true) },
    });
    expect(await refreshClientConfig()).toBe(true);
    expect(store.activeMode, '麻将玩法仍可玩 ⇒ 不换玩法').toBe('mahjong');
    expect(store.activeVariant).toBe('xlch');

    // 管理端关闸后，下一次刷新必须把选择收回到 xzdd。
    stubConfig({
      baseScoreLevels: [],
      freeRoomEnabled: true,
      goldRoomEnabled: true,
      entryMultiplier: 10,
      games: { mahjong: mahjongRaw(false) },
    });
    expect(await refreshClientConfig()).toBe(true);
    expect(store.activeMode).toBe('mahjong');
    expect(store.activeVariant).toBe('xzdd');
    vi.unstubAllGlobals();
  });

  it('refreshClientConfig：xlch 关闸回落 xzdd 后，场次跟着新变体修复（不残留 xlch 的 gold）', async () => {
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xlch');
    store.setRoomMode('gold');

    // xlch（被关闭）：金币场；xzdd：只有免费场 ⇒ 回落 xzdd 后 roomMode 必须回到 random。
    stubConfig({
      baseScoreLevels: [],
      freeRoomEnabled: false,
      goldRoomEnabled: false,
      entryMultiplier: 10,
      games: {
        mahjong: {
          enabled: true,
          supportedPlayerCounts: [4],
          defaultPlayerCount: 4,
          baseScoreLevels: [{ name: '血战场', baseScore: 10 }],
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          entryMultiplier: 10,
          variants: {
            xzdd: xzddVariant({ freeRoomEnabled: true, goldRoomEnabled: false }),
            xlch: xlchVariant({
              enabled: false,
              freeRoomEnabled: false,
              goldRoomEnabled: true,
            }),
          },
        },
      },
    });

    expect(await refreshClientConfig()).toBe(true);
    expect(store.activeVariant, '关闸 ⇒ 回落 xzdd').toBe('xzdd');
    expect(store.roomMode, '场次修复必须在变体落定后跑（xzdd 无金币场）').toBe('random');
    vi.unstubAllGlobals();
  });
});

describe('2026-12-05：repairRoomMode 按当前变体的场次/档位修复', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('变体切换后：roomMode 按新变体入口修复；底分不在新表 ⇒ 回第一档', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          variants: {
            xlch: xlchVariant({
              freeRoomEnabled: false,
              goldRoomEnabled: true,
              baseScoreLevels: [{ name: '血流金币场', baseScore: 30 }],
            }),
          },
        }),
      },
    });
    store.setActiveMode('mahjong', 'xlch');
    store.setRoomMode('random');
    store.setSelectedBaseScore(10); // xzdd 顶层档位，不在 xlch 表里

    repairRoomMode();

    expect(store.roomMode, 'xlch 只开金币场 ⇒ 修正为 gold').toBe('gold');
    expect(store.selectedBaseScore, '选中的 10 不在 xlch 档位表 ⇒ 回第一档 30').toBe(30);
  });

  it('空档位表（配置未到/失败）不擦已有选择', () => {
    const store = useGameStore();
    store.setSelectedBaseScore(80);
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG, games: {} });
    store.setActiveMode('mahjong');
    repairRoomMode();
    expect(store.selectedBaseScore).toBe(80);
  });
});
