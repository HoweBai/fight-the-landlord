import { describe, expect, it } from 'vitest';
import { ProtocolError, assertMahjongMeldView, validateOutbound } from '../validate';
import type { MahjongMeldView, MahjongPlayerView, MahjongSettlementResult } from './types';
import type { MahjongRulesConfig } from './rules';
import type { Tile } from './tile';
import type { MahjongVariant } from './variant';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const RED: Tile = { s: 4, r: 1 };

function baseView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 10,
    seat: 0,
    hand: [],
    cardCounts: [0, 13, 13, 13],
    trustees: [false, false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 1_700_000_030_000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 0,
    wallCount: 40,
    lackSuits: [null, null, null, null],
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    isOut: [false, false, false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: {} as MahjongRulesConfig,
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}

function baseSettlement(over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 10 },
      { seat: 1, delta: -10 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ],
    fanDetails: [],
    events: [],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'threeWinners',
    writtenOff: [],
    ...over,
  };
}

function peng(over: Partial<MahjongMeldView> = {}): MahjongMeldView {
  return { kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1, ...over };
}

function assertMeld(meld: unknown, variant: MahjongVariant | undefined) {
  assertMahjongMeldView(meld, '$.meld', variant);
}
function assertHzMeld(meld: unknown) {
  assertMahjongMeldView(meld, '$.meld', 'xzdd_hz');
}

describe('assertMahjongMeldView 基础与红中值域', () => {
  it('普通副露（无特殊字段）对所有变体通过', () => {
    for (const variant of [undefined, 'xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx'] as const) {
      expect(() => assertMeld(peng(), variant), String(variant)).not.toThrow();
    }
  });

  it('hz 合法特殊字段与边界：effectiveType 0..31、wildcardCount 0..3、组合约束', () => {
    const valid: MahjongMeldView[] = [
      peng({ effectiveType: 0 }),
      peng({ effectiveType: 26, wildcardCount: 1, tiles: [RED, t(2, 9), t(2, 9)] }),
      { kind: 'gang', tiles: [RED, RED, RED, t(2, 9)], effectiveType: 26, wildcardCount: 3 },
      peng({ effectiveType: 13, wildcardCount: 2, tiles: [RED, RED, t(1, 5)], claimedTile: t(1, 5) }),
      peng({ effectiveType: 27 }),
      peng({ effectiveType: 30, wildcardCount: 0 }),
      peng({ effectiveType: 31, tiles: [RED, RED, RED] }),
      peng({ effectiveType: 31, wildcardCount: 0, tiles: [RED, RED, RED] }),
      { kind: 'gang', tiles: [RED, RED, RED, RED], effectiveType: 31, wildcardCount: 0 },
      { kind: 'gang', tiles: [RED, RED, RED, RED], effectiveType: 31 },
      { kind: 'angang', tiles: [RED, RED, RED, RED], effectiveType: 31, wildcardCount: 0 },
      peng({ effectiveType: 13, wildcardCount: 0 }),
      { kind: 'chi', tiles: [t(0, 1), t(0, 2), t(0, 3)], claimedTile: t(0, 3) },
    ];
    for (const meld of valid) {
      expect(() => assertHzMeld(meld), JSON.stringify(meld)).not.toThrow();
    }
  });

  it('hz 非法字段值/组合逐项拒绝', () => {
    const invalid: Array<[string, unknown]> = [
      ['effectiveType -1', peng({ effectiveType: -1 })],
      ['effectiveType 32', peng({ effectiveType: 32 })],
      ['effectiveType 1.5', peng({ effectiveType: 1.5 })],
      ['effectiveType string', peng({ effectiveType: '13' as unknown as number })],
      ['effectiveType null', peng({ effectiveType: null as unknown as number })],
      ['effectiveType NaN', peng({ effectiveType: Number.NaN })],
      ['wildcardCount -1', peng({ effectiveType: 13, wildcardCount: -1 })],
      ['wildcardCount 4', peng({ effectiveType: 13, wildcardCount: 4 })],
      ['wildcardCount 1.5', peng({ effectiveType: 13, wildcardCount: 1.5 })],
      ['wildcardCount string', peng({ effectiveType: 13, wildcardCount: '1' as unknown as number })],
      ['wildcardCount null', peng({ effectiveType: 13, wildcardCount: null as unknown as number })],
      ['wc>0 without et', peng({ wildcardCount: 1 })],
      ['wc>0 et=27', peng({ effectiveType: 27, wildcardCount: 1 })],
      ['wc>0 et=31', peng({ effectiveType: 31, wildcardCount: 1 })],
      ['et=31 + wc=2', peng({ effectiveType: 31, wildcardCount: 2 })],
      ['angang + wc=1', { kind: 'angang', tiles: [RED, RED, RED, RED], effectiveType: 13, wildcardCount: 1 }],
      ['chi + wc=1', { kind: 'chi', tiles: [t(0, 1), t(0, 2), t(0, 3)], effectiveType: 1, wildcardCount: 1 }],
      ['kind invalid', { kind: 'foo', tiles: [t(0, 1)] }],
      ['tiles missing', { kind: 'peng' }],
      ['tiles empty', { kind: 'peng', tiles: [] }],
      ['tiles not array', { kind: 'peng', tiles: 'x' }],
      ['tile invalid', peng({ tiles: [{ s: 9, r: 1 } as unknown as Tile] })],
      ['tile wind in hz', peng({ tiles: [{ s: 3, r: 1 } as unknown as Tile] })],
      ['claimedTile invalid', peng({ claimedTile: { s: 9, r: 1 } as unknown as Tile })],
      ['fromSeat string', peng({ fromSeat: '1' as unknown as number })],
      ['not object', null],
      ['peng wc3 all-red', { kind: 'peng', tiles: [RED, RED, RED], effectiveType: 13, wildcardCount: 3 }],
      ['peng wc1 no red in tiles', { kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], effectiveType: 4, wildcardCount: 1 }],
      ['peng wc1 wrong non-red type', { kind: 'peng', tiles: [RED, t(0, 5), t(0, 6)], effectiveType: 4, wildcardCount: 1 }],
      ['gang wc1 short tiles', { kind: 'gang', tiles: [RED, t(0, 5), t(0, 5)], effectiveType: 4, wildcardCount: 1 }],
      ['et31 chi', { kind: 'chi', tiles: [RED, RED, RED], effectiveType: 31, wildcardCount: 0 }],
      ['et31 peng short', { kind: 'peng', tiles: [RED, RED], effectiveType: 31, wildcardCount: 0 }],
      ['et31 peng non-red', { kind: 'peng', tiles: [RED, RED, t(0, 5)], effectiveType: 31, wildcardCount: 0 }],
      ['et31 gang short', { kind: 'gang', tiles: [RED, RED, RED], effectiveType: 31, wildcardCount: 0 }],
      ['et31 angang short', { kind: 'angang', tiles: [RED, RED, RED], effectiveType: 31, wildcardCount: 0 }],
      ['et31 claimedTile', peng({ effectiveType: 31, tiles: [RED, RED, RED], claimedTile: RED })],
    ];
    for (const [name, meld] of invalid) {
      expect(() => assertHzMeld(meld), name).toThrow(ProtocolError);
    }
  });

  it('普通变体不得出现 effectiveType/wildcardCount（含 0/null）', () => {
    for (const variant of [undefined, 'xzdd', 'xlch', 'tdh', 'sx'] as const) {
      for (const over of [
        { effectiveType: 13 },
        { effectiveType: 31 },
        { wildcardCount: 0 },
        { wildcardCount: 1, effectiveType: 13 },
        { effectiveType: null as unknown as number },
      ]) {
        expect(() => assertMeld(peng(over as Partial<MahjongMeldView>), variant), `${String(variant)} ${JSON.stringify(over)}`).toThrow(
          ProtocolError,
        );
      }
    }
  });
});

describe('协议出站接入：view 与 settlement melds', () => {
  it('hz view 含合法特殊字段通过；普通 view 含字段拒绝；melds[seat] 非数组拒绝', () => {
    const hzMeld = peng({
      effectiveType: 13,
      wildcardCount: 1,
      tiles: [t(1, 5), RED, t(1, 5)],
      claimedTile: t(1, 5),
    });
    const redWordMeld = peng({ effectiveType: 31, tiles: [RED, RED, RED] });
    const hzView = baseView({
      variant: 'xzdd_hz',
      melds: [[], [hzMeld, redWordMeld], [], []],
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: hzView }),
    ).not.toThrow();

    const normalMeld = peng({ effectiveType: 4, wildcardCount: 0 });
    const normalView = baseView({
      variant: 'xzdd',
      melds: [[normalMeld], [], [], []],
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: normalView }),
    ).toThrow(ProtocolError);

    const badList = baseView({
      variant: 'xzdd_hz',
      melds: [[peng()] as unknown as MahjongMeldView[], 'x' as unknown as MahjongMeldView[], [], []],
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: badList }),
    ).toThrow(/melds\[1\]/);

    const badField = baseView({
      variant: 'xzdd_hz',
      melds: [[peng({ effectiveType: 40 })] as MahjongMeldView[], [], [], []],
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: badField }),
    ).toThrow(ProtocolError);

    // 普通四川视图含红中副露牌仍按 tileMode 拒绝
    const redInNormal = baseView({
      variant: 'xzdd',
      melds: [[peng({ tiles: [t(0, 1), t(0, 1), RED] })], [], [], []],
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: redInNormal }),
    ).toThrow(ProtocolError);
  });

  it('settlement meldsBySeat：hz 合法通过、普通变体带字段拒绝、旧形状通过', () => {
    const hzMeld = peng({ effectiveType: 13, wildcardCount: 2, tiles: [RED, RED, t(1, 5)], claimedTile: t(1, 5) });
    const redWordMeld = peng({ effectiveType: 31, tiles: [RED, RED, RED] });
    const ok = baseSettlement({
      variant: 'xlch_hz',
      meldsBySeat: [{ seat: 1, melds: [hzMeld, redWordMeld] }],
    });
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: ok }),
    ).not.toThrow();

    const badNormal = baseSettlement({
      variant: 'xlch',
      meldsBySeat: [{ seat: 1, melds: [peng({ effectiveType: 4, wildcardCount: 0 })] }],
    });
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: badNormal }),
    ).toThrow(ProtocolError);

    const badField = baseSettlement({
      variant: 'xzdd_hz',
      meldsBySeat: [{ seat: 1, melds: [peng({ effectiveType: 40 })] }],
    });
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: badField }),
    ).toThrow(ProtocolError);

    const oldShape = baseSettlement({ variant: 'xzdd', meldsBySeat: [{ seat: 0, melds: [peng()] }] });
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: oldShape }),
    ).not.toThrow();
    const noMelds = baseSettlement();
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: noMelds }),
    ).not.toThrow();
  });
});
