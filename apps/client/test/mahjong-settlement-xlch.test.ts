/**
 * T31（血流成河 S3）：结算面板——多胡逐条、净分输赢语义、截断明细合并。
 *
 * 判据来源：spec §4.8.2 / D12b / D15。
 *  - 一人多胡：`fanDetails` 按座位分组**逐条列出**，delta 列是该座**合计净额**；
 *  - 行高亮 = `winnerSeats`（胡过即高亮，哪怕净负）；
 *    标题「你赢了/你输了」按**净分**（不是 winnerSeats）；
 *  - 截断明细（D12b）：`game.balances.writtenOff` 到达后合并进事件明细，逐条
 *    「座位 N 因余额不足少付 X」/「花猪余额不足少扣 X」；规则级 `settlement.writtenOff`
 *    与 store 明细**只显示一处**（store 优先）；消息未到/旧服务端无字段 ⇒ 保持规则值；
 *  - variant 文案：xlch 显示「血流成河」+「牌墙摸完」/「荒庄」；xzdd 既有文案零变化。
 *
 * ⚠️ 面板是**哑终端**：这里只验证「服务端给什么就显示什么」，不重算任何金额。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type {
  MahjongScoreEvent,
  MahjongSettlementResult,
} from '@fight-the-landlord/protocol';
import MahjongSettlement from '../src/components/MahjongSettlement.vue';
import { useGameStore } from '../src/stores/game';

let pinia: ReturnType<typeof createPinia>;

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  localStorage.clear();
});

/** 最小合法结算载荷：4 座零和（-2 × 3 + 6 = 0），单胡。 */
function settlement(over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult {
  return {
    roomCode: 'MJ1',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 1,
    winnerSeats: [1],
    scoreChanges: [
      { seat: 0, delta: -2 },
      { seat: 1, delta: 6 },
      { seat: 2, delta: -2 },
      { seat: 3, delta: -2 },
    ],
    fanDetails: [{ seat: 1, fan: 1, multiplier: 1, items: ['平胡+1'] }],
    events: [huEvent(1, 1, null, ['平胡+1'])],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'threeWinners',
    writtenOff: [],
    revealedHands: [],
    meldsBySeat: [],
    lackSuits: [null, null, null, null],
    rulesPreset: 'chengdu',
    ...over,
  };
}

function huEvent(
  seq: number,
  seat: number,
  fromSeat: number | null,
  items: string[],
): MahjongScoreEvent {
  return {
    kind: 'hu',
    seq,
    seat,
    fromSeat,
    fan: items.length,
    multiplier: 1,
    payers: [],
    items,
  };
}

function mountSettlement(s: MahjongSettlementResult) {
  return mount(MahjongSettlement, {
    props: { settlement: s },
    global: { plugins: [pinia] },
  });
}

async function expandEvents(w: ReturnType<typeof mountSettlement>): Promise<void> {
  const toggle = w.find('.mj-settlement__events-toggle');
  expect(toggle.exists(), '有事件时详情开关必须存在').toBe(true);
  await toggle.trigger('click');
  await nextTick();
}

function rowBySeat(w: ReturnType<typeof mountSettlement>, seat: number) {
  // rows 按座位升序渲染（模板 sorted by seat）。
  return w.findAll('.mj-settlement__row')[seat]!;
}

/** 多人多胡夹具：座位 1 胡两次（合计 +8），座位 2 胡一次但净负（-2）。 */
function multiHuSettlement(): MahjongSettlementResult {
  return settlement({
    variant: 'xlch',
    winnerSeats: [1, 2],
    scoreChanges: [
      { seat: 0, delta: -3 },
      { seat: 1, delta: 8 },
      { seat: 2, delta: -2 },
      { seat: 3, delta: -3 },
    ],
    fanDetails: [
      { seat: 1, fan: 1, multiplier: 1, items: ['平胡+1'] },
      { seat: 1, fan: 2, multiplier: 2, items: ['对对胡+2'] },
      { seat: 2, fan: 4, multiplier: 4, items: ['清一色+4'] },
    ],
    events: [
      huEvent(1, 1, null, ['平胡+1']),
      huEvent(2, 1, 0, ['对对胡+2']),
      huEvent(3, 2, 3, ['清一色+4']),
    ],
    endReason: 'wallEmptyWithHu',
  });
}

describe('T31：多胡逐条列出 + 合计净额（D15/§4.8.2）', () => {
  it('一人多胡：该座 fanDetails 逐条列出（不覆盖），delta 列是合计净额', () => {
    const w = mountSettlement(multiHuSettlement());

    const row1 = rowBySeat(w, 1);
    const row1Fans = row1.findAll('.mj-settlement__row-fan');
    expect(
      row1Fans.map((t) => t.text().replace(/\s+/g, '')),
      '座位 1 两次胡的番型必须各占一行（旧实现 Map.set 只留最后一条）；文本保留原始后缀',
    ).toEqual(['平胡+1', '对对胡+2']);
    expect(
      row1Fans.map((t) => t.find('.mj-settlement__fan-icon').attributes('src')),
      '番型图标按项匹配',
    ).toEqual([
      '/pages/table/static/ui/icons/settle-pinghu.png',
      '/pages/table/static/ui/icons/settle-duiduihu.png',
    ]);
    const row1Types = row1.findAll('.mj-settlement__hu-type');
    expect(
      row1Types.map((t) => t.text().replace(/\s+/g, '')),
      '两次胡的自摸/点炮小标也必须逐条对应（无 emoji）',
    ).toEqual(['自摸', '点炮']);
    expect(
      row1Types.map((t) => t.find('.mj-settlement__hu-type-icon').attributes('src')),
    ).toEqual([
      '/pages/table/static/ui/icons/settle-zimo.png',
      '/pages/table/static/ui/icons/settle-dianpao.png',
    ]);
    expect(row1.find('.mj-settlement__delta').text(), 'delta 列 = 合计净额').toBe('+8');

    const row2 = rowBySeat(w, 2);
    expect(row2.findAll('.mj-settlement__row-fan').map((t) => t.text().replace(/\s+/g, ''))).toEqual([
      '清一色+4',
    ]);
    expect(row2.find('.mj-settlement__fan-icon').attributes('src')).toBe(
      '/pages/table/static/ui/icons/settle-qingyise.png',
    );
    expect(row2.find('.mj-settlement__delta').text()).toBe('-2');
  });

  it('胡过但净负：行仍按 winnerSeats 高亮；标题按净分「你输了」', () => {
    const store = useGameStore();
    store.setMySeat(2);
    const w = mountSettlement(multiHuSettlement());

    const row2 = rowBySeat(w, 2);
    expect(row2.classes(), 'winnerSeats 里有座位 2 ⇒ 行高亮（胡过）').toContain(
      'mj-settlement__row--winner',
    );
    expect(
      w.find('.mj-settlement__headline').text().replace(/\s+/g, ''),
      '标题按净分：胡过但净负 ⇒ 你输了',
    ).toBe('你输了-2');
  });

  it('净胜但不在 winnerSeats：标题按净分「你赢了」，行不高亮', () => {
    const store = useGameStore();
    store.setMySeat(1);
    const w = mountSettlement(
      settlement({
        variant: 'xlch',
        winnerSeats: [2],
        scoreChanges: [
          { seat: 0, delta: -2 },
          { seat: 1, delta: 6 },
          { seat: 2, delta: -2 },
          { seat: 3, delta: -2 },
        ],
      }),
    );

    expect(
      w.find('.mj-settlement__headline').text().replace(/\s+/g, ''),
      '标题按净分：净胜但未胡 ⇒ 你赢了',
    ).toBe('你赢了+6');
    expect(
      rowBySeat(w, 1).classes(),
      '行高亮只看 winnerSeats（没胡过不高亮）',
    ).not.toContain('mj-settlement__row--winner');
  });

  it('xzdd 单胡：番型列与今天一致（一条），文本保留后缀并配图标', () => {
    const w = mountSettlement(settlement());
    const row1 = rowBySeat(w, 1);
    expect(row1.findAll('.mj-settlement__row-fan').map((t) => t.text().replace(/\s+/g, ''))).toEqual([
      '平胡+1',
    ]);
    expect(row1.find('.mj-settlement__fan-icon').attributes('src')).toBe(
      '/pages/table/static/ui/icons/settle-pinghu.png',
    );
    expect(row1.findAll('.mj-settlement__hu-type').map((t) => t.text().replace(/\s+/g, ''))).toEqual([
      '自摸',
    ]);
    expect(row1.find('.mj-settlement__hu-type-icon').attributes('src')).toBe(
      '/pages/table/static/ui/icons/settle-zimo.png',
    );
  });

  it('多项番型：分隔符在项前、项间恰一个 + 且无尾随 +', () => {
    const w = mountSettlement(
      settlement({
        fanDetails: [{ seat: 1, fan: 4, multiplier: 4, items: ['平胡+1', '根+1', '杠上花+2'] }],
        events: [huEvent(1, 1, null, ['平胡+1', '根+1', '杠上花+2'])],
      }),
    );
    const row1 = rowBySeat(w, 1);
    const fans = row1.findAll('.mj-settlement__row-fan');
    expect(fans).toHaveLength(1);
    expect(fans[0]!.findAll('.mj-settlement__fan-name').map((t) => t.text())).toEqual([
      '平胡+1',
      '根+1',
      '杠上花+2',
    ]);
    expect(fans[0]!.text().replace(/\s+/g, '')).toBe('平胡+1+根+1+杠上花+2');
    expect(fans[0]!.findAll('.mj-settlement__fan-icon').map((i) => i.attributes('src'))).toEqual([
      '/pages/table/static/ui/icons/settle-pinghu.png',
      '/pages/table/static/ui/icons/settle-gen.png',
      '/pages/table/static/ui/icons/settle-gangshangkaihua.png',
    ]);
  });

  it('别名与 × 后缀：碰碰胡/龙七对/根（每组）/十三幺/自摸×2/海底 命中图标且原文保留', () => {
    const w = mountSettlement(
      settlement({
        variant: 'sx',
        fanDetails: [
          { seat: 1, fan: 5, multiplier: 6, items: ['碰碰胡+2', '龙七对+4', '自摸×2', '海底+1'] },
          { seat: 2, fan: 3, multiplier: 2, items: ['根（每组）+2', '十三幺×10'] },
        ],
        events: [
          huEvent(1, 1, null, ['碰碰胡+2', '龙七对+4', '自摸×2', '海底+1']),
          huEvent(2, 2, 3, ['根（每组）+2', '十三幺×10']),
        ],
      }),
    );
    const row1 = rowBySeat(w, 1);
    expect(
      row1.findAll('.mj-settlement__row-fan .mj-settlement__fan-name').map((t) => t.text()),
    ).toEqual(['碰碰胡+2', '龙七对+4', '自摸×2', '海底+1']);
    expect(row1.findAll('.mj-settlement__fan-icon').map((i) => i.attributes('src'))).toEqual([
      '/pages/table/static/ui/icons/settle-duiduihu.png',
      '/pages/table/static/ui/icons/settle-qidui.png',
      '/pages/table/static/ui/icons/settle-zimo.png',
      '/pages/table/static/ui/icons/settle-haidilaoyue.png',
    ]);
    const row2 = rowBySeat(w, 2);
    expect(row2.findAll('.mj-settlement__fan-icon').map((i) => i.attributes('src'))).toEqual([
      '/pages/table/static/ui/icons/settle-gen.png',
      '/pages/table/static/ui/icons/settle-shisanyao.png',
    ]);
  });

  it('新增 10 个番型图标：带幺九/清对/将对/金钩钓/杠上炮/断幺九/每杠/十八罗汉/天胡/地胡', () => {
    const cases: Array<[string, string]> = [
      ['带幺九+2', 'daiyaojiu'],
      ['清对+2', 'qingdui'],
      ['将对+4', 'jiangdui'],
      ['金钩钓+4', 'jingoudiao'],
      ['杠上炮+1', 'gangshangpao'],
      ['断幺九+1', 'duanyaojiu'],
      ['每杠+1', 'meigang'],
      ['十八罗汉+64', 'shibaluohan'],
      ['天胡+32', 'tianhu'],
      ['地胡+8', 'dihu'],
    ];
    for (const [item, slug] of cases) {
      const w = mountSettlement(
        settlement({
          fanDetails: [{ seat: 1, fan: 2, multiplier: 2, items: [item] }],
          events: [huEvent(1, 1, null, [item])],
        }),
      );
      const row1 = rowBySeat(w, 1);
      expect(row1.find('.mj-settlement__row-fan').text().replace(/\s+/g, '')).toBe(item);
      expect(
        row1.find('.mj-settlement__fan-icon').attributes('src'),
        `${item} 的图标`,
      ).toBe(`/pages/table/static/ui/icons/settle-${slug}.png`);
    }
  });

  it('抢杠胡事件：类型小标用闪电图标（非 emoji）', () => {
    const w = mountSettlement(
      settlement({
        events: [huEvent(1, 1, 2, ['抢杠胡+1'])],
        fanDetails: [{ seat: 1, fan: 1, multiplier: 1, items: ['抢杠胡+1'] }],
      }),
    );
    const row1 = rowBySeat(w, 1);
    const type = row1.find('.mj-settlement__hu-type');
    expect(type.text().replace(/\s+/g, '')).toBe('抢杠胡');
    expect(type.find('.mj-settlement__hu-type-icon').attributes('src')).toBe(
      '/pages/table/static/ui/icons/settle-qiangganghu.png',
    );
    expect(row1.find('.mj-settlement__fan-icon').attributes('src')).toBe(
      '/pages/table/static/ui/icons/settle-qiangganghu.png',
    );
  });

  it('未知番型只渲染原文、无图标；空 items 仍显示番数文本', () => {
    const w = mountSettlement(
      settlement({
        variant: 'tdh',
        fanDetails: [
          { seat: 1, fan: 1, multiplier: 2, items: ['鸡胡×1', '自摸×2'] },
          { seat: 2, fan: 2, multiplier: 2, items: [] },
        ],
        events: [huEvent(1, 1, null, ['鸡胡×1', '自摸×2']), huEvent(2, 2, 1, [])],
      }),
    );
    const row1 = rowBySeat(w, 1);
    expect(
      row1.findAll('.mj-settlement__row-fan .mj-settlement__fan-name').map((t) => t.text()),
    ).toEqual(['鸡胡×1', '自摸×2']);
    expect(row1.findAll('.mj-settlement__fan-icon').map((i) => i.attributes('src'))).toEqual([
      '/pages/table/static/ui/icons/settle-zimo.png',
    ]);
    const row2 = rowBySeat(w, 2);
    expect(row2.findAll('.mj-settlement__row-fan').map((t) => t.text().replace(/\s+/g, ''))).toEqual([
      '2番',
    ]);
    expect(row2.find('.mj-settlement__fan-icon').exists()).toBe(false);
  });

  it('仅有番型（无 hu 事件）/ 仅有类型（无 fanDetails）都不抛错且分别渲染', () => {
    const onlyFan = mountSettlement(
      settlement({
        events: [],
        fanDetails: [{ seat: 1, fan: 1, multiplier: 1, items: ['平胡+1'] }],
      }),
    );
    const r1 = rowBySeat(onlyFan, 1);
    expect(r1.findAll('.mj-settlement__row-fan').map((t) => t.text().replace(/\s+/g, ''))).toEqual([
      '平胡+1',
    ]);
    expect(r1.find('.mj-settlement__hu-type').exists()).toBe(false);

    const onlyType = mountSettlement(
      settlement({
        fanDetails: [],
        events: [huEvent(1, 1, null, ['平胡+1'])],
      }),
    );
    const r2 = rowBySeat(onlyType, 1);
    expect(r2.find('.mj-settlement__row-fan').exists()).toBe(false);
    expect(r2.find('.mj-settlement__hu-type').text().replace(/\s+/g, '')).toBe('自摸');
  });

  it('金币列三态：未达未定格「结算中…」无锁；定格后带锁图标；余额到达后数字无锁', async () => {
    vi.useFakeTimers();
    try {
      const store = useGameStore();
      store.$patch({ seatBalances: { 0: 1, 1: 2, 2: 3, 3: 4 } });
      const w = mountSettlement(settlement());
      await nextTick();
      const firstBefore = w.find('.mj-settlement__gold');
      expect(firstBefore.text().trim()).toBe('结算中…');
      expect(firstBefore.find('.mj-settlement__gold-lock').exists()).toBe(false);
      expect(firstBefore.attributes('aria-label')).toBeUndefined();
      expect(w.text()).not.toContain('🔒');

      vi.advanceTimersByTime(5000);
      await nextTick();
      const firstFrozen = w.find('.mj-settlement__gold');
      expect(firstFrozen.text().trim()).toBe('结算中…');
      expect(firstFrozen.find('.mj-settlement__gold-lock').attributes('src')).toBe(
        '/static/ui/icon-lock.png',
      );
      expect(firstFrozen.attributes('aria-label')).toBe('结算中');

      store.applyBalances({
        balances: [
          { seat: 0, balance: 11 },
          { seat: 1, balance: 22 },
          { seat: 2, balance: 33 },
          { seat: 3, balance: 44 },
        ],
        writtenOff: [],
      });
      await nextTick();
      expect(w.findAll('.mj-settlement__gold').map((t) => t.text())).toEqual([
        '11',
        '22',
        '33',
        '44',
      ]);
      expect(w.find('.mj-settlement__gold-lock').exists()).toBe(false);
      expect(
        w.findAll('.mj-settlement__gold').every((g) => g.attributes('aria-label') === undefined),
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('事件明细去 emoji：保留原始番型文本与数值后缀', async () => {
    const w = mountSettlement(multiHuSettlement());
    await expandEvents(w);
    const lines = w.findAll('.mj-settlement__event').map((t) => t.text());
    const huLine = lines.find((l) => l.startsWith('胡：'));
    expect(huLine).toBeDefined();
    expect(huLine).toContain('平胡+1');
    expect(lines.join('\n'), '事件明细不得残留任何 emoji/象形符号').not.toMatch(
      /\p{Extended_Pictographic}/u,
    );
  });
});

describe('T31：截断明细合并进事件明细（D12b/§4.8.2）', () => {
  it('game.balances.writtenOff 到达后逐条显示精确提示；金币列显示真实余额', async () => {
    const store = useGameStore();
    const w = mountSettlement(settlement({ variant: 'xlch' }));
    await expandEvents(w);
    expect(
      w.findAll('.mj-settlement__event').map((t) => t.text()).join('\n'),
      '消息未到 ⇒ 不显示截断明细',
    ).not.toContain('因余额不足');

    store.applyBalances({
      balances: [
        { seat: 0, balance: 11 },
        { seat: 1, balance: 22 },
        { seat: 2, balance: 33 },
        { seat: 3, balance: 44 },
      ],
      writtenOff: [
        { seat: 0, amount: 3, reason: 'insufficientBalance' },
        { seat: 3, amount: 5, reason: 'flowerPigBurn' },
      ],
    });
    await nextTick();

    const lines = w.findAll('.mj-settlement__event').map((t) => t.text());
    expect(lines).toContain('座位 0 因余额不足少付 3');
    expect(lines).toContain('花猪余额不足少扣 5');
    expect(store.settlementWrittenOff).toEqual([
      { seat: 0, amount: 3, reason: 'insufficientBalance' },
      { seat: 3, amount: 5, reason: 'flowerPigBurn' },
    ]);
    expect(
      w.findAll('.mj-settlement__gold').map((t) => t.text()),
      '金币列同时显示结算时刻真实余额',
    ).toEqual(['11', '22', '33', '44']);
  });

  it('只显示一处：store 明细优先，规则级 settlement.writtenOff 不重复渲染', async () => {
    const store = useGameStore();
    const w = mountSettlement(
      settlement({
        variant: 'xlch',
        writtenOff: [{ seat: 0, amount: 4, reason: 'insufficientBalance' }],
      }),
    );
    store.applyBalances({
      balances: [
        { seat: 0, balance: 1 },
        { seat: 1, balance: 2 },
        { seat: 2, balance: 3 },
        { seat: 3, balance: 4 },
      ],
      writtenOff: [{ seat: 2, amount: 7, reason: 'insufficientBalance' }],
    });
    await expandEvents(w);

    const text = w.text();
    expect(text, 'store 明细必须显示').toContain('座位 2 因余额不足少付 7');
    expect(text, '规则级同形字段不得同时渲染').not.toContain('座位 0 因余额不足少付 4');
    expect(
      text.split('因余额不足少付').length - 1,
      '截断明细只出现一处',
    ).toBe(1);
  });

  it('截断明细与胡事件同块共存（合并进同一个事件明细区块）', async () => {
    const store = useGameStore();
    const w = mountSettlement(settlement({ variant: 'xlch' }));
    store.applyBalances({
      balances: [
        { seat: 0, balance: 1 },
        { seat: 1, balance: 2 },
        { seat: 2, balance: 3 },
        { seat: 3, balance: 4 },
      ],
      writtenOff: [{ seat: 0, amount: 3, reason: 'insufficientBalance' }],
    });
    await expandEvents(w);

    const blocks = w.findAll('.mj-settlement__events');
    expect(blocks, '不得拆成两个明细区块（D12b「合并进事件明细」）').toHaveLength(1);
    const lines = blocks[0]!.findAll('.mj-settlement__event').map((t) => t.text());
    expect(lines.some((l) => l.startsWith('胡：')), '胡事件仍在').toBe(true);
    expect(lines, '截断明细与事件同列').toContain('座位 0 因余额不足少付 3');
  });

  it('只有截断明细、无事件：开关仍出现，展开只显示截断明细', async () => {
    const store = useGameStore();
    const w = mountSettlement(
      settlement({ variant: 'xlch', events: [], fanDetails: [] }),
    );
    expect(
      w.find('.mj-settlement__events-toggle').exists(),
      '无事件/无明细 ⇒ 不出现空详情开关',
    ).toBe(false);

    store.applyBalances({
      balances: [
        { seat: 0, balance: 1 },
        { seat: 1, balance: 2 },
        { seat: 2, balance: 3 },
        { seat: 3, balance: 4 },
      ],
      writtenOff: [{ seat: 2, amount: 6, reason: 'insufficientBalance' }],
    });
    await nextTick();
    await expandEvents(w);

    expect(
      w.findAll('.mj-settlement__event').map((t) => t.text()),
      '只有截断明细时它就是唯一事件行',
    ).toEqual(['座位 2 因余额不足少付 6']);
  });

  it('旧服务端无 writtenOff：不报错，保持规则值（不编造）', async () => {
    const store = useGameStore();
    const w = mountSettlement(
      settlement({
        variant: 'xlch',
        writtenOff: [{ seat: 1, amount: 4, reason: 'insufficientBalance' }],
      }),
    );
    // 旧服务端：game.balances 不带 writtenOff 键。
    store.applyBalances({
      balances: [
        { seat: 0, balance: 1 },
        { seat: 1, balance: 2 },
        { seat: 2, balance: 3 },
        { seat: 3, balance: 4 },
      ],
    });
    await expandEvents(w);

    expect(store.settlementWrittenOff).toBeNull();
    const lines = w.findAll('.mj-settlement__event').map((t) => t.text());
    expect(lines).toContain('座位 1 因余额不足少付 4');
    expect(lines.filter((l) => l.includes('因余额不足少付'))).toHaveLength(1);
  });

  it('新服务端明确到达空明细数组 ⇒ 以服务端事实为准（规则值不再显示）', async () => {
    const store = useGameStore();
    const w = mountSettlement(
      settlement({
        variant: 'xlch',
        writtenOff: [{ seat: 1, amount: 4, reason: 'insufficientBalance' }],
      }),
    );
    store.applyBalances({
      balances: [
        { seat: 0, balance: 1 },
        { seat: 1, balance: 2 },
        { seat: 2, balance: 3 },
        { seat: 3, balance: 4 },
      ],
      writtenOff: [],
    });
    await expandEvents(w);

    expect(store.settlementWrittenOff).toEqual([]);
    expect(w.text()).not.toContain('因余额不足少付');
  });
});

describe('T31：variant 文案与结束原因（§4.8.2）', () => {
  it('xlch：显示「血流成河」；牌墙摸完 / 荒庄 按 liuju', () => {
    const wall = mountSettlement(
      settlement({ variant: 'xlch', endReason: 'wallEmptyWithHu', liuju: false }),
    );
    const wallText = wall.find('.mj-settlement__formula-text').text();
    expect(wallText, 'variant 文案').toContain('血流成河');
    expect(wallText, 'xlch 墙空有胡 ⇒ 牌墙摸完').toContain('牌墙摸完');
    expect(wallText, 'xlch 不使用 xzdd 的「摸最后一张自摸」').not.toContain('摸最后一张自摸');

    const draw = mountSettlement(
      settlement({
        variant: 'xlch',
        winnerSeats: [],
        scoreChanges: [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
          { seat: 2, delta: 0 },
          { seat: 3, delta: 0 },
        ],
        fanDetails: [],
        events: [],
        liuju: true,
        endReason: 'wallEmpty',
      }),
    );
    const drawText = draw.find('.mj-settlement__formula-text').text();
    expect(drawText).toContain('血流成河');
    expect(drawText).toContain('荒庄');
    expect(drawText).not.toContain('荒庄（牌墙摸空）');
  });

  it('xzdd：文案与今天逐字一致（无血流成河；三家胡牌 / 摸最后一张自摸 / 荒庄（牌墙摸空））', () => {
    const three = mountSettlement(settlement({ endReason: 'threeWinners' }));
    expect(three.find('.mj-settlement__formula-text').text()).toContain('三家胡牌');
    expect(three.text()).not.toContain('血流成河');

    const wallHu = mountSettlement(settlement({ endReason: 'wallEmptyWithHu' }));
    expect(wallHu.find('.mj-settlement__formula-text').text()).toContain('摸最后一张自摸');

    const liuju = mountSettlement(
      settlement({
        winnerSeats: [],
        scoreChanges: [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
          { seat: 2, delta: 0 },
          { seat: 3, delta: 0 },
        ],
        fanDetails: [],
        events: [],
        liuju: true,
        endReason: 'wallEmpty',
      }),
    );
    expect(liuju.find('.mj-settlement__formula-text').text()).toContain('荒庄（牌墙摸空）');
  });

  it('红中变体：xzdd_hz 红中血战到底 / xlch_hz 红中血流成河，chengdu_hz 显示成都红中预设', () => {
    const xzddHz = mountSettlement(
      settlement({ variant: 'xzdd_hz', rulesPreset: 'chengdu_hz', endReason: 'threeWinners' }),
    );
    const xzddText = xzddHz.find('.mj-settlement__formula-text').text();
    expect(xzddText).toContain('红中血战到底');
    expect(xzddText).toContain('成都红中预设');
    expect(xzddText).toContain('三家胡牌');
    expect(xzddText).not.toContain('血流成河');
    expect(xzddText).not.toContain('chengdu_hz');

    const xlchHz = mountSettlement(
      settlement({ variant: 'xlch_hz', rulesPreset: 'chengdu_hz', endReason: 'wallEmptyWithHu', liuju: false }),
    );
    const xlchText = xlchHz.find('.mj-settlement__formula-text').text();
    expect(xlchText).toContain('红中血流成河');
    expect(xlchText).toContain('成都红中预设');
    expect(xlchText).toContain('牌墙摸完');
    expect(xlchText).not.toContain('红中血战到底');
    expect(xlchText).not.toContain('摸最后一张自摸');

    const xlchHzDraw = mountSettlement(
      settlement({
        variant: 'xlch_hz',
        rulesPreset: 'chengdu_hz',
        winnerSeats: [],
        scoreChanges: [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
          { seat: 2, delta: 0 },
          { seat: 3, delta: 0 },
        ],
        fanDetails: [],
        events: [],
        liuju: true,
        endReason: 'wallEmpty',
      }),
    );
    expect(xlchHzDraw.find('.mj-settlement__formula-text').text()).toContain('荒庄');

    // 普通变体回归（无红中字样）
    const xzdd = mountSettlement(settlement({ variant: 'xzdd', rulesPreset: 'chengdu' }));
    const xzddNorm = xzdd.find('.mj-settlement__formula-text').text();
    expect(xzddNorm).toContain('成都预设');
    expect(xzddNorm).not.toContain('红中');
    const xlch = mountSettlement(settlement({ variant: 'xlch', rulesPreset: 'chengdu' }));
    const xlchNorm = xlch.find('.mj-settlement__formula-text').text();
    expect(xlchNorm).toContain('血流成河');
    expect(xlchNorm).not.toContain('红中');
    const tdh = mountSettlement(settlement({ variant: 'tdh', rulesPreset: 'tuidaohu' }));
    expect(tdh.find('.mj-settlement__formula-text').text()).toContain('广东推倒胡');
    const sx = mountSettlement(settlement({ variant: 'sx', rulesPreset: 'shanxi' }));
    expect(sx.find('.mj-settlement__formula-text').text()).toContain('山西麻将');
  });
});
