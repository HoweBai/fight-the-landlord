import { describe, expect, it } from 'vitest';
import type {
  MahjongHuInfo,
  MahjongRulesConfig,
  MahjongScoreEvent,
  MahjongVariant,
  Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES } from './rules';
import { createMahjongSession, finishMahjong, type MahjongSession } from './session';
import { settleMahjong } from './settle';
import { tingResult, tingTiles } from './ting';
import { checkHu } from './claims';

const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

function H(spec: string): Tile[] {
  const out: Tile[] = [];
  const re = /([1-9]+)([mps])|中/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(spec)) !== null) {
    if (m[0] === '中') {
      out.push({ ...RED });
      continue;
    }
    const suit = m[2] === 'm' ? 0 : m[2] === 'p' ? 1 : 2;
    for (const ch of m[1]!) out.push({ s: suit as 0 | 1 | 2, r: Number(ch) });
  }
  return out;
}

function hzRules(patch: {
  hongzhong?: Partial<NonNullable<MahjongRulesConfig['hz']>['hongzhong']>;
  wildcard?: Partial<NonNullable<MahjongRulesConfig['hz']>['wildcard']>;
  other?: Partial<NonNullable<MahjongRulesConfig['hz']>['other']>;
  top?: Partial<MahjongRulesConfig>;
}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    ...(patch.top ?? {}),
    hz: {
      hongzhong: { ...hz.hongzhong, ...(patch.hongzhong ?? {}) },
      wildcard: { ...hz.wildcard, ...(patch.wildcard ?? {}) },
      fan: { ...hz.fan },
      other: { ...hz.other, ...(patch.other ?? {}) },
    },
  };
}

const RED_ONLY = H('1111m444m555m666m'); // 13 张：只胡红中（allowOverFour 默认 true）
const READY = H('123m123m456m789m1p'); // 13 张听 1p
const NOT_READY = H('111m444m777m1p4p7p9p'); // 13 张未听非花猪
const NOT_READY_2 = H('222m555m888m2p5p8p9p');

function baseSession(
  variant: MahjongVariant,
  rules: MahjongRulesConfig,
  hands: Tile[][],
): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'HZ',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
  });
  s.variant = variant;
  s.rules = rules;
  s.players.forEach((p, i) => {
    p.hand = [...hands[i]!];
    p.lackSuit = 2;
    p.exchangePick = [];
    p.melds = [];
    p.discards = [];
    p.passedHu = [];
    p.isOut = false;
    p.hu = null;
    p.huHistory = [];
  });
  s.state = 'play';
  s.currentPlayer = 0;
  s.wall = createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.lastDraw = null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  return s;
}

function huInfo(seat: number, tile: Tile = t(0, 1)): MahjongHuInfo {
  return {
    seat,
    fromSeat: null,
    tile,
    fan: 1,
    multiplier: 1,
    items: ['平胡+1'],
    selfDraw: true,
  };
}

function endedSession(opts: {
  variant: MahjongVariant;
  rules: MahjongRulesConfig;
  hands: Tile[][];
  endReason: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu';
  hued?: number[];
  isOut?: number[];
  scoreEvents?: MahjongScoreEvent[];
}): MahjongSession {
  const s = baseSession(opts.variant, opts.rules, opts.hands);
  const hued = opts.hued ?? [];
  for (const seat of opts.isOut ?? (opts.variant === 'xzdd' ? hued : [])) {
    s.players[seat]!.isOut = true;
  }
  for (const seat of hued) {
    const info = huInfo(seat);
    s.players[seat]!.huHistory.push(info);
    s.players[seat]!.hu = info;
  }
  s.wall = [];
  s.wallCount = 0;
  s.scoreEvents.push(...(opts.scoreEvents ?? []));
  s.state = 'ended';
  s.endReason = opts.endReason;
  return finishMahjong(s, Date.now());
}

describe('红中听牌：候选门控与 allowOverFour/minFanToHu', () => {
  it('只胡红中固定牌例：默认仅红中；tingIncludesRedDragon/asWinningTile 关闭时为空', () => {
    const def = tingResult(RED_ONLY, [], 2, DEFAULT_CHENGDU_HZ_RULES);
    expect(def.tiles).toEqual([RED]);
    expect(def.maxFan).toBe(5); // 清对 4 + 根 1
    expect(tingTiles(RED_ONLY, [], 2, DEFAULT_CHENGDU_HZ_RULES)).toEqual([RED]);

    const noRed = hzRules({ other: { tingIncludesRedDragon: false } });
    expect(tingTiles(RED_ONLY, [], 2, noRed)).toEqual([]);
    expect(tingResult(RED_ONLY, [], 2, noRed)).toEqual({ tiles: [], maxFan: 0 });

    const noWinRed = hzRules({ wildcard: { asWinningTile: false } });
    expect(tingTiles(RED_ONLY, [], 2, noWinRed)).toEqual([]);
    expect(tingResult(RED_ONLY, [], 2, noWinRed)).toEqual({ tiles: [], maxFan: 0 });
  });

  it('手牌红中=4 时红中不列入候选；minFanToHu 过滤', () => {
    // 4 红中 + 123456789m（13 张）：18 张非缺门数牌可胡，红中不在候选
    const hand = H('中中中中123456789m');
    const r = tingResult(hand, [], 2, DEFAULT_CHENGDU_HZ_RULES);
    expect(r.tiles).toHaveLength(18);
    expect(r.tiles.some((x) => x.s === 4)).toBe(false);
    const highMin = hzRules({ top: { minFanToHu: 6 } });
    expect(tingTiles(hand, [], 2, highMin)).toEqual([]);
  });

  it('allowOverFour=false：候选按有效计数校验（红中候选形成 5 张同型被过滤）', () => {
    const on = tingResult(
      RED_ONLY,
      [],
      2,
      hzRules({ wildcard: { allowOverFour: true } }),
    );
    const off = tingResult(
      RED_ONLY,
      [],
      2,
      hzRules({ wildcard: { allowOverFour: false } }),
    );
    expect(on.tiles).toEqual([RED]);
    expect(off.tiles).toEqual([]);
  });
});

describe('checkHu 红中门控真值表（双门控）', () => {
  const discardHand = H('123m456m789m111p5p'); // 13 张：加红中成将即胡
  const selfDrawHand = H('123m456m789m111p5p中'); // 14 张含红中

  function check(opts: {
    rules: MahjongRulesConfig;
    selfDraw: boolean;
    robbingKong?: boolean;
    hand?: Tile[];
    variant?: MahjongVariant;
  }) {
    const s = baseSession(opts.variant ?? 'xzdd_hz', opts.rules, [
      opts.hand ?? discardHand,
      [],
      [],
      [],
    ]);
    return checkHu(
      s,
      0,
      RED,
      opts.selfDraw,
      opts.robbingKong ?? false,
    );
  }

  it('自摸红中仅受 asWinningTile 控制', () => {
    expect(check({ rules: hzRules({}), selfDraw: true, hand: selfDrawHand }).ok).toBe(true);
    expect(
      check({
        rules: hzRules({ wildcard: { asWinningTile: false } }),
        selfDraw: true,
        hand: selfDrawHand,
      }).ok,
    ).toBe(false);
  });

  it('点炮红中需 asWinningTile && discardHuable（默认 false 拒）', () => {
    expect(check({ rules: hzRules({}), selfDraw: false }).ok).toBe(false);
    const huable = hzRules({ hongzhong: { discardHuable: true } });
    expect(check({ rules: huable, selfDraw: false }).ok).toBe(true);
    const noWin = hzRules({
      hongzhong: { discardable: true, discardHuable: false },
      wildcard: { asWinningTile: false },
    });
    expect(check({ rules: noWin, selfDraw: false }).ok).toBe(false);
  });

  it('抢杠红中只需 asWinningTile（不受 discardHuable 控制）', () => {
    expect(check({ rules: hzRules({}), selfDraw: false, robbingKong: true }).ok).toBe(true);
    expect(
      check({
        rules: hzRules({ wildcard: { asWinningTile: false } }),
        selfDraw: false,
        robbingKong: true,
      }).ok,
    ).toBe(false);
    expect(
      check({
        rules: hzRules({ hongzhong: { discardHuable: true } }),
        selfDraw: false,
        robbingKong: true,
      }).ok,
    ).toBe(true);
  });

  it('非红中牌不受红中门控影响；普通非 hz 变体不进入门控', () => {
    const rules = hzRules({ wildcard: { asWinningTile: false } });
    // 普通数牌 5p 点炮胡仍成立
    const s = baseSession('xzdd_hz', rules, [H('123m456m789m111p5p'), H('123m456m789m111p5p'), [], []]);
    expect(checkHu(s, 1, t(1, 5), false).ok).toBe(true);
  });
});

describe('结算口径：只胡红中 / 花猪忽略红中 / burn48 / 亮牌红中末尾', () => {
  it('tingIncludesRedDragon 双向：查叫与退税同源（只胡红中手牌按听/未听）', () => {
    const gangBySeat0: MahjongScoreEvent = {
      kind: 'gang',
      seq: 1,
      seat: 0,
      gang: 'concealed',
      tile: t(0, 9),
      payers: [1, 2, 3].map((seat) => ({ seat, amount: 20 })),
    };
    const hands = [RED_ONLY, NOT_READY, H('123m123m456m789m1p'), NOT_READY_2];
    const off = settleMahjong(
      endedSession({
        variant: 'xzdd_hz',
        rules: hzRules({ other: { tingIncludesRedDragon: false } }),
        hands,
        endReason: 'wallEmpty',
        scoreEvents: [gangBySeat0],
      }),
    );
    // 只胡红中的 seat 0 按未听：向 seat 2 赔查叫；荒庄退税退其暗杠
    expect(off.chajiao.some((c) => c.from === 0 && c.to === 2)).toBe(true);
    expect(off.events.some((e) => e.kind === 'refund' && e.ref === 1 && e.fromSeat === 0)).toBe(true);
    expect(off.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);

    const on = settleMahjong(
      endedSession({
        variant: 'xzdd_hz',
        rules: DEFAULT_CHENGDU_HZ_RULES,
        hands,
        endReason: 'wallEmpty',
        scoreEvents: [gangBySeat0],
      }),
    );
    // seat 0 听牌：不收查叫；不进退税对象
    expect(on.chajiao.some((c) => c.from === 0)).toBe(false);
    expect(on.chajiao.some((c) => c.to === 0)).toBe(true);
    expect(on.events.some((e) => e.kind === 'refund' && e.ref === 1 && e.fromSeat === 0)).toBe(false);
    expect(on.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
  });

  it('花猪忽略红中：两门数牌+红中不是花猪；缺门牌+红中仍花猪', () => {
    const handRedTwoSuits = H('123m456m789m123p中'); // 13 张，两门
    const pigWithLack = H('123m456m789m1s2s3s中'); // 含缺门条
    const s = endedSession({
      variant: 'xzdd_hz',
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands: [handRedTwoSuits, H('123m123m456m789m1p'), NOT_READY, pigWithLack],
      endReason: 'wallEmpty',
    });
    const r = settleMahjong(s);
    expect(r.huazhuSeats).toEqual([3]);
  });

  it('huazhuMode=burn48 红中组合：产生 burn48 事件/金额 48*base', () => {
    const s = endedSession({
      variant: 'xzdd_hz',
      rules: hzRules({ top: { huazhuMode: 'burn48' } }),
      hands: [H('123m456m789m1s2s3s中'), READY, READY, READY],
      endReason: 'wallEmpty',
    });
    const r = settleMahjong(s);
    expect(r.huazhuSeats).toEqual([0]);
    expect(r.burn).toEqual([{ seat: 0, amount: 48 * 10, reason: 'flowerPig' }]);
    const ev = r.events.find((e) => e.kind === 'huazhu');
    expect(ev).toMatchObject({ seat: 0, amount: 48 * 10, mode: 'burn48' });
    expect(r.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
  });

  it('xlch_hz wallEmptyWithHu 结算零和且 variant 原样；亮牌红中排末尾', () => {
    const s = endedSession({
      variant: 'xlch_hz',
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands: [H('123m456m789m55p中'), READY, NOT_READY, NOT_READY_2],
      hued: [0],
      endReason: 'wallEmptyWithHu',
    });
    const r = settleMahjong(s);
    expect(r.variant).toBe('xlch_hz');
    expect(r.winnerSeats).toEqual([0]);
    expect(r.revealedHands![0]!.tiles.at(-1)!.s).toBe(4);
    expect(r.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
  });
});
