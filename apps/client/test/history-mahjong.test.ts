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

/**
 * 选麻将：按「文本包含 麻将」找选项（不钉死标签形态 —— 标签形态由第一个用例单独钉）。
 * 这样本文件其余用例在「去重前」也能走到渲染面，RED 失败点各自有判别力。
 */
async function chooseMahjong(wrapper: ReturnType<typeof mountHistory>['wrapper']): Promise<void> {
  await wrapper.find('.history__select').trigger('click');
  const item = wrapper
    .findAll('.history__dropdown-item')
    .find((w) => flat(w.text()).includes('麻将'));
  expect(item, '缺麻将玩法选项').toBeTruthy();
  await item!.trigger('click');
  await flushPromises();
}

describe('T32 ① 玩法筛选：麻将按 GameType 去重（T25 双卡不得漏进筛选）', () => {
  it('玩法下拉四条（斗地主/二人斗地主/麻将/跑得快）——「麻将」只出现一次', async () => {
    const { wrapper } = mountHistory();
    await flushPromises();

    await wrapper.find('.history__select').trigger('click');
    const labels = wrapper.findAll('.history__dropdown-item').map((i) => flat(i.text()));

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
