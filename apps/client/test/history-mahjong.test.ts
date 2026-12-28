/**
 * 血流成河 T32：历史页的变体标签 / `won` 胜口径 / 胡次数。
 *
 * 判别矩阵（每条都对着一种「最像正确答案」的错实现）：
 *  ① **玩法筛选按 GameType 去重**：T25 把 `GAME_MODES` 的麻将拆成血战/血流两条卡；
 *     历史接口仍是 `gameType=mahjong` 一次覆盖两种变体 ⇒ 下拉里**只能有一条**麻将
 *     （渲染两条 = 同一张表筛两次，玩家看到两个「麻将」）；
 *  ② **变体标签**：卡片标签来自 `record.variant`（血战到底 / 血流成河）；缺省/旧记录
 *     ⇒ 血战到底（与全场 `variant ?? 'xzdd'` 的缺省口径一致）；
 *  ③ **胜口径**：`胡/未胡` 读 `won`（血流恒 `isOut=0` —— 读 `isOut` 会把所有 xlch 赢家
 *     都显示成「未胡」）；xzdd 单胡（isOut=1/won=1）逐字不变；
 *  ④ **胡次数**：`N = huHistory.length > 0 ? huHistory.length : (won ? 1 : 0)`；
 *     N>1 才显示「胡×N」；旧记录 `huHistory` 缺失/空 ⇒ 按 `won` 回落单胡。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import type { MahjongRecordView } from '../src/net/rest';
import HistoryPage from '../src/pages/history/history.vue';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { stopGameSession } from '../src/composables/useGameSession';
import { installUniStub } from './helpers/uni-stub';

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();

type Seat = MahjongRecordView['seats'][number];
type Hu = NonNullable<Seat['huHistory']>[number];

function hu(seat: number, over: Partial<Hu> = {}): Hu {
  return {
    seat,
    fromSeat: null,
    tile: { r: 11, s: 0 },
    fan: 1,
    multiplier: 2,
    items: ['平胡'],
    selfDraw: true,
    ...over,
  };
}

function seatFixture(seat: number, over: Partial<Seat> = {}): Seat {
  return { seat, melds: [], discards: [], lackSuit: null, isOut: false, won: false, delta: 0, ...over };
}

const T0 = new Date(2026, 10, 30, 12, 0).getTime();

/**
 * 一条麻将记录：我 = 座位 0。
 * 缺省是「血战单胡赢家」——旧库形态：`won` 有、`huHistory` 可能为空。
 */
function mahjongRecord(over: Partial<MahjongRecordView> = {}): MahjongRecordView {
  return {
    roomCode: 'MJ001',
    endedAt: T0,
    gameType: 'mahjong',
    mode: 'random',
    playerCount: 4,
    variant: 'xzdd',
    dealerSeat: 0,
    ownSeat: 0,
    seats: [
      seatFixture(0, { isOut: true, won: true, delta: 15, fan: 1, huHistory: [hu(0)] }),
      seatFixture(1, { delta: -5 }),
      seatFixture(2, { delta: -5 }),
      seatFixture(3, { delta: -5 }),
    ],
    ...over,
  };
}

let pinia: ReturnType<typeof createPinia>;

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  installUniStub();
  localStorage.clear();
  clientConfig.token = '';
});

afterEach(() => {
  stopGameSession();
  clearSession();
  vi.restoreAllMocks();
});

function mountHistory(records: MahjongRecordView[] = []) {
  const calls: Array<{ url: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push({ url });
      const body = url.includes('gameType=mahjong')
        ? { code: 0, data: { items: records, nextCursor: null } }
        : { code: 0, data: { items: [], nextCursor: null } };
      return { ok: true, status: 200, text: async () => JSON.stringify(body) };
    }),
  );
  const wrapper = mount(HistoryPage, { global: { plugins: [pinia] } });
  return { wrapper, calls };
}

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

describe('T32 ① 玩法筛选：一级玩法 + 麻将二级变体', () => {
  it('玩法下拉四条（斗地主/二人斗地主/麻将/跑得快）——「麻将」只出现一次', async () => {
    const { wrapper } = mountHistory();
    await flushPromises();

    await wrapper.find('.history__select').trigger('click');
    const labels = wrapper
      .findAll('.history__dropdown > .history__dropdown-item .history__dropdown-label')
      .map((i) => flat(i.text()));

    expect(labels, '历史接口按玩法/人数筛：斗地主、二人斗地主、麻将、跑得快').toEqual([
      '斗地主',
      '二人斗地主',
      '麻将',
      '跑得快',
    ]);
    expect(labels.filter((l) => l.includes('麻将')), '不得出现两条「麻将」').toHaveLength(1);
  });

  it('选「麻将」⇒ 请求带 gameType=mahjong，且渲染麻将卡片', async () => {
    const { wrapper, calls } = mountHistory([mahjongRecord()]);
    await flushPromises();

    await chooseMahjong(wrapper);

    expect(calls.at(-1)!.url).toContain('gameType=mahjong');
    expect(wrapper.findAll('.history__card')).toHaveLength(1);
    expect(flat(wrapper.find('.history__card').text())).toContain('4 人局');
  });

  it('点「麻将」不立即请求，展开全部麻将 + 7 个变体；选变体带 variant 查询', async () => {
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
    expect(
      wrapper.findAll('.history__dropdown-sub .history__dropdown-item').map((w) => flat(w.text())),
    ).toEqual([
      '全部麻将',
      '血战到底',
      '血流成河',
      '红中血战',
      '红中血流',
      '广东推倒胡',
      '山西麻将',
      '二人麻将',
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

    await wrapper.find('.history__select').trigger('click');
    const ddz = wrapper.findAll('.history__dropdown-item').find(
      (w) => flat(w.find('.history__dropdown-label').text()) === '斗地主',
    )!;
    await ddz.trigger('click');
    await flushPromises();
    expect(calls.at(-1)!.url).not.toContain('gameType=');
    expect(calls.at(-1)!.url).not.toContain('variant=');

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

  it('二人斗地主 → 空结果麻将变体：显示空态而不是空白列表', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('playerCount=2')) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                code: 0,
                data: {
                  items: [
                    {
                      gameType: 'doudizhu',
                      playerCount: 2,
                      roomCode: 'D2',
                      mode: 'random',
                      endedAt: T0,
                      baseScore: 15,
                      winner: 'landlord',
                      landlordSeat: 0,
                      letCount: 0,
                      grabCount: 0,
                      multiplier: 1,
                      spring: 'none',
                      landlordScoreChange: 15,
                      farmerScoreChange: -15,
                      mySeat: 0,
                      moneyDelta: null,
                      bottomCards: [
                        { r: 3, s: 0 },
                        { r: 4, s: 0 },
                        { r: 5, s: 0 },
                      ],
                      deadCards: Array.from({ length: 9 }, () => ({ r: 6, s: 0 })),
                      players: [
                        {
                          seat: 0,
                          nickname: null,
                          role: 'landlord',
                          scoreChange: 15,
                          won: true,
                          hand: Array.from({ length: 21 }, () => ({ r: 3, s: 0 })),
                        },
                        {
                          seat: 1,
                          nickname: null,
                          role: 'farmer',
                          scoreChange: -15,
                          won: false,
                          hand: Array.from({ length: 21 }, () => ({ r: 3, s: 0 })),
                        },
                      ],
                    },
                  ],
                  nextCursor: null,
                },
              }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ code: 0, data: { items: [], nextCursor: null } }),
        };
      }),
    );
    const wrapper = mount(HistoryPage, { global: { plugins: [pinia] } });
    await flushPromises();
    await wrapper.find('.history__select').trigger('click');
    const ddz2 = wrapper
      .findAll('.history__dropdown-item')
      .find((w) => flat(w.text()).includes('二人斗地主'))!;
    await ddz2.trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.history__card')).toHaveLength(1);

    await chooseMahjong(wrapper, '血战到底');
    expect(wrapper.findAll('.history__card')).toHaveLength(0);
    expect(flat(wrapper.find('.history__empty').text())).toContain('还没有对局记录');
  });
});

describe('T32 ② 变体标签：record.variant ⇒ 血战到底 / 血流成河（缺省旧记录 = 血战）', () => {
  it('variant=xlch 显示「血流成河」；variant=xzdd 显示「血战到底」', async () => {
    const { wrapper } = mountHistory([
      mahjongRecord({ roomCode: 'MJ-XLCH', endedAt: T0 + 60_000, variant: 'xlch' }),
      mahjongRecord({ roomCode: 'MJ-XZDD', endedAt: T0, variant: 'xzdd' }),
    ]);
    await flushPromises();
    await chooseMahjong(wrapper);

    const cards = wrapper.findAll('.history__card');
    expect(cards).toHaveLength(2);
    expect(flat(cards[0]!.text()), '血流记录').toContain('血流成河');
    expect(flat(cards[0]!.text())).not.toContain('血战到底');
    expect(flat(cards[1]!.text()), '血战记录').toContain('血战到底');
    expect(flat(cards[1]!.text())).not.toContain('血流成河');
  });

  it('旧记录缺 variant ⇒ 按血战到底展示（与 variant ?? xzdd 的缺省口径一致）', async () => {
    const legacy = mahjongRecord({ roomCode: 'MJ-OLD' });
    delete legacy.variant;
    const { wrapper } = mountHistory([legacy]);
    await flushPromises();
    await chooseMahjong(wrapper);

    expect(flat(wrapper.find('.history__card').text())).toContain('血战到底');
    expect(flat(wrapper.find('.history__card').text())).not.toContain('血流成河');
  });

  it('红中变体标签：xzdd_hz 红中血战到底 / xlch_hz 红中血流成河', async () => {
    const { wrapper } = mountHistory([
      mahjongRecord({ roomCode: 'MJ-HZ-XLCH', endedAt: T0 + 120_000, variant: 'xlch_hz' }),
      mahjongRecord({ roomCode: 'MJ-HZ-XZDD', endedAt: T0, variant: 'xzdd_hz' }),
    ]);
    await flushPromises();
    await chooseMahjong(wrapper);
    const texts = wrapper.findAll('.history__card').map((c) => flat(c.text()));
    expect(texts.some((x) => x.includes('红中血流成河'))).toBe(true);
    expect(texts.some((x) => x.includes('红中血战到底'))).toBe(true);
    const xlchCard = texts.find((x) => x.includes('红中血流成河'))!;
    expect(xlchCard).not.toContain('血战到底');
    const xzddCard = texts.find((x) => x.includes('红中血战到底'))!;
    expect(xzddCard).not.toContain('血流成河');
  });
});

describe('T32 ③ 胜口径：胡/未胡读 won（不读 isOut）', () => {
  it('xlch 赢家 isOut=0 / won=1 显示「胡」并带胜利样式', async () => {
    const record = mahjongRecord({
      variant: 'xlch',
      seats: [
        seatFixture(0, { isOut: false, won: true, delta: 9, huHistory: [hu(0)] }),
        seatFixture(1, { isOut: false, won: false, delta: -3 }),
        seatFixture(2, { isOut: false, won: false, delta: -3 }),
        seatFixture(3, { isOut: false, won: false, delta: -3 }),
      ],
    });
    const { wrapper } = mountHistory([record]);
    await flushPromises();
    await chooseMahjong(wrapper);

    const result = wrapper.find('.history__result');
    expect(flat(result.text()), '血流赢家恒 isOut=0：必须显示「胡」而不是「未胡」').toBe('胡');
    expect(result.classes()).toContain('history__result--win');
  });

  it('xzdd 单胡（isOut=1 / won=1）保持「胡」；未胡座位（won=0）显示「未胡」', async () => {
    const loser = mahjongRecord({
      roomCode: 'MJ-LOSE',
      endedAt: T0 + 60_000,
      seats: [
        seatFixture(0, { isOut: false, won: false, delta: -15 }),
        seatFixture(1, { isOut: true, won: true, delta: 15 }),
        seatFixture(2, { delta: -5 }),
        seatFixture(3, { delta: -5 }),
      ],
    });
    const { wrapper } = mountHistory([mahjongRecord(), loser]);
    await flushPromises();
    await chooseMahjong(wrapper);

    const results = wrapper.findAll('.history__result');
    expect(flat(results[0]!.text()), 'xzdd 单胡文案逐字不变').toBe('胡');
    expect(results[0]!.classes()).toContain('history__result--win');
    expect(flat(results[1]!.text()), 'won=0 ⇒ 未胡').toBe('未胡');
    expect(results[1]!.classes()).toContain('history__result--lose');
  });

  it('展开：每座「已胡/未胡」也读 won（xlch 赢家 isOut=0 仍显「已胡」）', async () => {
    const record = mahjongRecord({
      variant: 'xlch',
      seats: [
        seatFixture(0, { isOut: false, won: true, delta: 9, huHistory: [hu(0)] }),
        seatFixture(1, { isOut: false, won: false, delta: -3 }),
        seatFixture(2, { isOut: false, won: false, delta: -3 }),
        seatFixture(3, { isOut: false, won: false, delta: -3 }),
      ],
    });
    const { wrapper } = mountHistory([record]);
    await flushPromises();
    await chooseMahjong(wrapper);

    await wrapper.find('.history__summary').trigger('click');
    const rows = wrapper.findAll('.history__player');
    expect(rows).toHaveLength(4);
    expect(flat(rows[0]!.text()), '我（赢家）').toContain('已胡');
    expect(flat(rows[1]!.text())).toContain('未胡');
  });
});

describe('T32 ④ 胡次数：N = huHistory.length，>1 显示「胡×N」', () => {
  it('多胡（huHistory 两条）⇒「胡×2」并带胜利样式', async () => {
    const record = mahjongRecord({
      variant: 'xlch',
      seats: [
        seatFixture(0, {
          isOut: false,
          won: true,
          delta: 12,
          huHistory: [hu(0), hu(0, { fromSeat: 2 })],
        }),
        seatFixture(1, { delta: -4 }),
        seatFixture(2, { delta: -4 }),
        seatFixture(3, { delta: -4 }),
      ],
    });
    const { wrapper } = mountHistory([record]);
    await flushPromises();
    await chooseMahjong(wrapper);

    const result = wrapper.find('.history__result');
    expect(flat(result.text())).toBe('胡×2');
    expect(result.classes()).toContain('history__result--win');
  });

  it('单条 huHistory ⇒「胡」（不显示「胡×1」）', async () => {
    const record = mahjongRecord({
      seats: [
        seatFixture(0, { isOut: true, won: true, delta: 6, huHistory: [hu(0)] }),
        seatFixture(1, { delta: -2 }),
        seatFixture(2, { delta: -2 }),
        seatFixture(3, { delta: -2 }),
      ],
    });
    const { wrapper } = mountHistory([record]);
    await flushPromises();
    await chooseMahjong(wrapper);

    expect(flat(wrapper.find('.history__result').text())).toBe('胡');
  });
});

describe('T32 ⑤ 旧记录兼容：huHistory 缺失/空 ⇒ 按 won 回落单胡', () => {
  it('旧行无 huHistory 键、won=1 ⇒「胡」（胜口径回落到 won，不看 isOut）', async () => {
    const record = mahjongRecord({
      seats: [
        seatFixture(0, { isOut: false, won: true, delta: 9 }),
        seatFixture(1, { delta: -3 }),
        seatFixture(2, { delta: -3 }),
        seatFixture(3, { delta: -3 }),
      ],
    });
    // 旧行形态：`hu_history` NULL ⇒ DTO 里可能是缺键（T22 之前）或空数组（T22 之后）
    record.seats = record.seats.map((s) => {
      const copy = { ...s };
      delete copy.huHistory;
      return copy;
    });
    const { wrapper } = mountHistory([record]);
    await flushPromises();
    await chooseMahjong(wrapper);

    expect(flat(wrapper.find('.history__result').text())).toBe('胡');
  });

  it('huHistory 为空数组、won=1 ⇒「胡」；won=0 ⇒「未胡」', async () => {
    const winner = mahjongRecord({
      seats: [
        seatFixture(0, { isOut: true, won: true, delta: 9, huHistory: [] }),
        seatFixture(1, { delta: -3 }),
        seatFixture(2, { delta: -3 }),
        seatFixture(3, { delta: -3 }),
      ],
    });
    const loser = mahjongRecord({
      roomCode: 'MJ-LOSE',
      endedAt: T0 + 60_000,
      seats: [
        seatFixture(0, { isOut: false, won: false, delta: -9, huHistory: [] }),
        seatFixture(1, { delta: 3 }),
        seatFixture(2, { delta: 3 }),
        seatFixture(3, { delta: 3 }),
      ],
    });
    const { wrapper } = mountHistory([winner, loser]);
    await flushPromises();
    await chooseMahjong(wrapper);

    const results = wrapper.findAll('.history__result');
    expect(flat(results[0]!.text()), 'won=1 + 空 huHistory ⇒ 回落单胡').toBe('胡');
    expect(flat(results[1]!.text()), 'won=0 ⇒ 未胡').toBe('未胡');
    expect(results[1]!.classes()).toContain('history__result--lose');
  });

  it('旧行无 variant / 无 huHistory：显「血战到底」+「胡」（两个缺省同时回落）', async () => {
    const legacy = mahjongRecord();
    delete legacy.variant;
    legacy.seats = legacy.seats.map((s) => {
      const copy = { ...s };
      delete copy.huHistory;
      return copy;
    });
    const { wrapper } = mountHistory([legacy]);
    await flushPromises();
    await chooseMahjong(wrapper);

    const card = wrapper.find('.history__card');
    expect(flat(card.text())).toContain('血战到底');
    expect(flat(wrapper.find('.history__result').text())).toBe('胡');
  });
});

describe('山西麻将 sx 历史记录展示', () => {
  it('显示山西麻将标签；缺门列显示 —；得分单位用「分」而非「番」', async () => {
    const rec = mahjongRecord({
      roomCode: 'MJ-SX',
      variant: 'sx',
      seats: [
        seatFixture(0, { isOut: true, won: true, delta: 30, fan: 3, huHistory: [hu(0, { fan: 3, items: ['点数×3', '自摸×2'] })] }),
        seatFixture(1, { delta: -10 }),
        seatFixture(2, { delta: -10 }),
        seatFixture(3, { delta: -10 }),
      ],
    });
    const { wrapper } = mountHistory([rec]);
    await flushPromises();
    await chooseMahjong(wrapper);
    const card = wrapper.find('.history__card');
    expect(flat(card.text())).toContain('山西麻将');
    expect(flat(card.text())).toContain('3 分');
    expect(flat(card.text())).not.toContain('3 番');
    expect(flat(card.text())).not.toContain('四川麻将');
    await wrapper.find('.history__summary').trigger('click');
    await flushPromises();
    const expanded = flat(wrapper.find('.history__card').text());
    expect(expanded).not.toContain('未定缺');
    expect(expanded).toContain('—');
    expect(expanded).not.toContain('番');
  });
});

describe('二人麻将 ermj 历史记录展示', () => {
  it('显示二人麻将标签；缺门列显示 —（不显示未定缺）', async () => {
    const rec = mahjongRecord({
      roomCode: 'MJ-ERMJ',
      variant: 'ermj',
      playerCount: 2,
      seats: [
        seatFixture(0, { isOut: true, won: true, delta: 90, fan: 6, huHistory: [hu(0, { fan: 6, items: ['混一色×6'] })] }),
        seatFixture(1, { delta: -90 }),
      ],
    });
    const { wrapper } = mountHistory([rec]);
    await flushPromises();
    await chooseMahjong(wrapper, '二人麻将');
    const card = wrapper.find('.history__card');
    expect(flat(card.text())).toContain('二人麻将');
    expect(flat(card.text())).not.toContain('四川麻将');
    await wrapper.find('.history__summary').trigger('click');
    await flushPromises();
    const expanded = flat(wrapper.find('.history__card').text());
    expect(expanded).not.toContain('未定缺');
    expect(expanded).toContain('—');
  });
});
