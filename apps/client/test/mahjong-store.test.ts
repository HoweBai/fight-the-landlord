import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_RULES,
  type MahjongPlayerView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { useGameStore } from '../src/stores/game';

/**
 * T11：store 的麻将感知。
 *
 * - 麻将视图按 `gameType` 窄化；ddz 系 getter 全部让位（不得把麻将当斗地主）；
 * - 多行动者窗口：`isMyTurn` 看 `activeSeats`，`actorSeat` 给窗口首座；
 * - `game.current_turn` 的 `seats`/`windowId`、`game.finished` 的麻将形状原样落库；
 * - 麻将专属字段存在但缺 `gameType` ⇒ 丢弃（fail closed）。
 */
function tile(s: 0 | 1 | 2, r: number): Tile {
  return { s, r };
}

function mahjongView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'MJ1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 1,
    seat: 0,
    hand: [
      tile(0, 1), tile(0, 1), tile(0, 2), tile(0, 2), tile(0, 3), tile(0, 3),
      tile(1, 4), tile(1, 5), tile(1, 6), tile(2, 7), tile(2, 8), tile(2, 9),
      tile(1, 9), tile(0, 9),
    ],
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

describe('T11：store 麻将视图', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('麻将快照 ⇒ mahjong；ddz getter 全部让位；手牌走 mahjongView', () => {
    const store = useGameStore();
    expect(store.applySnapshot(mahjongView())).toBe('applied');

    expect(store.gameType).toBe('mahjong');
    expect(store.activeMode).toBe('mahjong');
    expect(store.playerCount).toBe(4);
    expect(store.mahjongView?.wallCount).toBe(40);
    expect(store.hand).toEqual([]);
    expect(store.ddzView).toBeNull();
    expect(store.landlordSeat).toBeNull();
    expect(store.bottomCards).toBeNull();
    expect(store.ddzBidPhase).toBeNull();
    expect(store.ddzPlayPhase).toBeNull();
  });

  it('多行动者窗口：actorSeat=首座，isMyTurn 看 activeSeats 是否包含我', () => {
    const store = useGameStore();
    store.applySnapshot(mahjongView({ seat: 0, activeSeats: [2, 0] }));
    store.setMySeat(0);
    expect(store.actorSeat).toBe(2);
    expect(store.isMyTurn).toBe(true);

    store.applySnapshot(mahjongView({ version: 2, seat: 0, activeSeats: [2] }));
    expect(store.isMyTurn).toBe(false);

    store.setMySeat(2);
    expect(store.isMyTurn).toBe(true);
  });

  it('game.current_turn 保存 seats/windowId（旧形状缺省不影响）', () => {
    const store = useGameStore();
    store.applySnapshot(mahjongView());
    expect(
      store.applyEvent({
        type: 'game.current_turn',
        version: 2,
        payload: { seat: 0, seats: [0, 2], timeoutMs: 15000, windowId: 'claim:4' },
      }),
    ).toBe(true);
    expect(store.activeTurn).toMatchObject({
      seat: 0,
      seats: [0, 2],
      windowId: 'claim:4',
      timeoutMs: 15000,
    });
  });

  it('game.finished 保存麻将形状（winnerSeats/endReason/huazhuSeats）', () => {
    const store = useGameStore();
    store.applySnapshot(mahjongView());
    store.applyEvent({
      type: 'game.finished',
      version: 9,
      payload: {
        gameType: 'mahjong',
        winnerSeats: [0, 2],
        endReason: 'threeWinners',
        huazhuSeats: [3],
      },
    });
    expect(store.finished).toEqual({
      gameType: 'mahjong',
      winnerSeats: [0, 2],
      endReason: 'threeWinners',
      huazhuSeats: [3],
    });
  });

  it('麻将专属字段存在但缺 gameType ⇒ 丢弃（fail closed）', () => {
    const store = useGameStore();
    const malformed = { ...mahjongView(), gameType: undefined };
    expect(store.applySnapshot(malformed as never)).toBe('discarded');
    expect(store.view).toBeNull();
  });
});

/**
 * T31（血流成河 S3 / D12b）：`game.balances.writtenOff` ⇒ `settlementWrittenOff`。
 *
 * 判据：
 *  - 同一载荷写入（与 `settlementBalances` 同源）；
 *  - **旧服务端无字段** ⇒ `null`（不编造；面板回落规则级 `settlement.writtenOff`）；
 *    新服务端显式空数组 ⇒ `[]`（服务端事实：没有截断）；
 *  - `reset()` 同时机清空（换局/回厅不得把上一局的截断明细当本局事实）。
 */
describe('T31：结算截断明细 settlementWrittenOff', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  const balances = [
    { seat: 0, balance: 5 },
    { seat: 1, balance: 100 },
    { seat: 2, balance: 50 },
    { seat: 3, balance: 0 },
  ];

  it('applyBalances 写入明细（与结算余额同一载荷、同一时刻）', () => {
    const store = useGameStore();
    expect(store.settlementWrittenOff).toBeNull();

    store.applyBalances({
      balances,
      writtenOff: [
        { seat: 0, amount: 3, reason: 'insufficientBalance' },
        { seat: 3, amount: 5, reason: 'flowerPigBurn' },
      ],
    });

    expect(store.settlementWrittenOff).toEqual([
      { seat: 0, amount: 3, reason: 'insufficientBalance' },
      { seat: 3, amount: 5, reason: 'flowerPigBurn' },
    ]);
    expect(store.settlementBalances).toEqual({ 0: 5, 1: 100, 2: 50, 3: 0 });
  });

  it('旧服务端无 writtenOff 键 ⇒ null（不编造）；显式空数组 ⇒ []', () => {
    const store = useGameStore();

    store.applyBalances({ balances });
    expect(store.settlementWrittenOff, '缺键 = 服务端没有这条事实').toBeNull();

    store.applyBalances({ balances, writtenOff: [] });
    expect(store.settlementWrittenOff, '显式空 = 服务端说「没有截断」').toEqual([]);
  });

  it('reset() 与 settlementBalances 同时机清空', () => {
    const store = useGameStore();
    store.applyBalances({
      balances,
      writtenOff: [{ seat: 0, amount: 1, reason: 'insufficientBalance' }],
    });
    expect(store.settlementWrittenOff).not.toBeNull();

    store.reset();
    expect(store.settlementWrittenOff).toBeNull();
    expect(store.settlementBalances).toBeNull();
  });
});
