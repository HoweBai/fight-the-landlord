/**
 * T26（血流成河 S3）：store 的变体状态、门槛、快照回写与 `repairActiveVariant`。
 *
 * 判据来源：spec §4.8.1 / D2 / D14。
 *  - `activeVariant` 初值 xzdd；卡片复合键 = `modeKeyOf`（单一真源，T25）；
 *  - `variantEnabled('xlch')` 读 `games.mahjong.variants.xlch.enabled`
 *    （缺省/旧服务端 ⇒ false；xzdd 是基线变体 ⇒ 恒可见，行为零变化）；
 *  - xlch 门槛 = baseScore × `variants.xlch.entryMultiplier`；
 *    xzdd/非麻将走既有「玩法级 ⇒ 顶层」回退链（行为零变化）；
 *  - `applySnapshot` 从视图回写 `activeVariant ?? 'xzdd'`；`reset()` 不清（与 activeMode 同族）；
 *  - `repairActiveVariant`：非麻将 ⇒ xzdd；麻将 + 关闸/旧服务端无 variants ⇒ xzdd；开闸保留。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_RULES,
  type ClientGameConfig,
  type MahjongPlayerView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { useGameStore } from '../src/stores/game';
import {
  FAILSAFE_CLIENT_CONFIG,
  refreshClientConfig,
  repairActiveVariant,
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

  it('旧服务端（无 games / 无 variants）⇒ xlch false；xzdd 是基线变体恒可见', () => {
    const store = useGameStore();
    expect(store.variantEnabled('xlch')).toBe(false);
    expect(store.variantEnabled('xzdd')).toBe(true);

    // 10-23 形态：麻将配置在、variants 缺。
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: { mahjong: mahjongCfg() },
    });
    expect(store.variantEnabled('xlch')).toBe(false);
  });

  it('只有服务端明确 enabled=true 才算开；false/缺省都算关', () => {
    const store = useGameStore();
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: { enabled: true, entryMultiplier: 30 } } }),
      },
    });
    expect(store.variantEnabled('xlch')).toBe(true);

    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: { enabled: false, entryMultiplier: 30 } } }),
      },
    });
    expect(store.variantEnabled('xlch')).toBe(false);
  });
});

describe('T26：门槛 —— xlch 用 variants.xlch.entryMultiplier；xzdd/非麻将行为零变化', () => {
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
          variants: { xlch: { enabled: true, entryMultiplier: 30 } },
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

  it('xlch 变体倍率缺省 ⇒ 回退麻将玩法级倍率；全都缺 ⇒ null（不做门槛提示，不编数）', () => {
    const store = useGameStore();
    // variants.xlch 在但缺 entryMultiplier（运行时坏形状）⇒ 回落麻将玩法级倍率。
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({
          entryMultiplier: 10,
          // 服务端类型保证 entryMultiplier 必有；这里刻意模拟**运行时**坏形状。
          variants: { xlch: { enabled: true } } as never,
        }),
      },
    } as never);
    store.setActiveMode('mahjong', 'xlch');
    expect(store.activeEntryMultiplier).toBe(10);
    expect(store.goldThreshold(10)).toBe(100);

    // 全未知（旧服务端、还没取到）⇒ null。
    store.setClientConfig({ ...FAILSAFE_CLIENT_CONFIG });
    store.setActiveMode('mahjong', 'xlch');
    expect(store.activeEntryMultiplier).toBeNull();
    expect(store.goldThreshold(10)).toBeNull();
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

describe('T26：repairActiveVariant（配置加载后的变体可用性修复）', () => {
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
        mahjong: mahjongCfg({ variants: { xlch: { enabled: false, entryMultiplier: 30 } } }),
      },
    });
    repairActiveVariant();
    expect(store.activeVariant).toBe('xzdd');

    // 开闸：保留用户的选择。
    store.setActiveMode('mahjong', 'xlch');
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: mahjongCfg({ variants: { xlch: { enabled: true, entryMultiplier: 30 } } }),
      },
    });
    repairActiveVariant();
    expect(store.activeVariant).toBe('xlch');

    // 开闸且本来选 xzdd ⇒ 保持 xzdd（修复不越权改用户选择）。
    store.setActiveVariant('xzdd');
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
      variants: { xlch: { enabled: xlchEnabled, entryMultiplier: 30 } },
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
});
