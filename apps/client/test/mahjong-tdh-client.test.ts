import { beforeEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type { MahjongSettlementResult, Tile } from '@fight-the-landlord/protocol';
import MahjongTile from '../src/components/table/mahjong/MahjongTile.vue';
import MahjongDecisionTray from '../src/components/table/mahjong/MahjongDecisionTray.vue';
import MahjongSettlement from '../src/components/MahjongSettlement.vue';

const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
});

function settlement(over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult {
  return {
    roomCode: 'TDH1',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    variant: 'tdh',
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 30 },
      { seat: 1, delta: -10 },
      { seat: 2, delta: -10 },
      { seat: 3, delta: -10 },
    ],
    fanDetails: [{ seat: 0, fan: 1, multiplier: 2, items: ['鸡胡×1', '自摸×2'] }],
    events: [],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'win',
    writtenOff: [],
    revealedHands: [],
    meldsBySeat: [],
    lackSuits: [null, null, null, null],
    rulesPreset: 'tuidaohu',
    ...over,
  };
}

describe('客户端推倒胡（tdh）展示', () => {
  it('字牌用文字牌面渲染（风/箭）与可访问 label；数字牌仍走图片', () => {
    const east = mount(MahjongTile, { props: { tile: t(3, 1), size: 'sm' } });
    expect(east.find('.mj-tile--honor').exists()).toBe(true);
    expect(east.text()).toContain('东');
    expect(east.attributes('aria-label')).toBe('东');
    expect(east.find('image').exists()).toBe(false);
    const white = mount(MahjongTile, { props: { tile: t(4, 3), direction: 'top' } });
    expect(white.text()).toContain('白');
    const wan = mount(MahjongTile, { props: { tile: t(0, 5) } });
    expect(wan.find('image').exists()).toBe(true);
    expect(wan.attributes('aria-label')).toBe('万5');
  });

  it('决策带吃选项：显示「吃 1万2万」、带 chi 样式、点击 emit claim（含 tiles）', async () => {
    const opt = {
      claim: 'chi' as const,
      tile: t(0, 3),
      tiles: [t(0, 1), t(0, 2)],
    };
    const w = mount(MahjongDecisionTray, {
      props: {
        mode: 'claim',
        options: [opt, { claim: 'pass' }],
        busy: false,
        caption: '甲 打出 万3 · 请响应',
        selectedTiles: [],
        selectedCount: 0,
        exchangeReady: false,
        recommendedSuit: null,
        exchangeResult: null,
        submittedCount: 0,
        waitingCount: 0,
        u: 1,
        hud: 1,
      },
    });
    const btns = w.findAll('.mj-tray__btn');
    expect(btns[0]!.text()).toContain('吃 1万2万');
    expect(btns[0]!.classes()).toContain('mj-tray__btn--chi');
    await btns[0]!.trigger('click');
    expect(w.emitted('claim')?.[0]).toEqual([opt]);
  });

  it('结算：广东推倒胡 / 胡牌 / 倍数明细；流局退杠事件显示', async () => {
    const win = mount(MahjongSettlement, {
      props: {
        settlement: settlement({
          events: [
            {
              kind: 'hu',
              seq: 1,
              seat: 0,
              fromSeat: null,
              fan: 1,
              multiplier: 2,
              payers: [
                { seat: 1, amount: 10 },
                { seat: 2, amount: 10 },
                { seat: 3, amount: 10 },
              ],
              items: ['鸡胡×1', '自摸×2'],
            },
          ],
        }),
      },
      global: { plugins: [createPinia()] },
    });
    await nextTick();
    expect(win.text()).toContain('广东推倒胡');
    expect(win.text()).toContain('胡牌');
    expect(win.text()).toContain('鸡胡×1');

    const draw = mount(MahjongSettlement, {
      props: {
        settlement: settlement({
          winnerSeats: [],
          scoreChanges: [
            { seat: 0, delta: 0 },
            { seat: 1, delta: 0 },
            { seat: 2, delta: 0 },
            { seat: 3, delta: 0 },
          ],
          fanDetails: [],
          events: [
            {
              kind: 'gang',
              seq: 1,
              seat: 0,
              gang: 'concealed',
              tile: t(3, 1),
              payers: [
                { seat: 1, amount: 20 },
                { seat: 2, amount: 20 },
                { seat: 3, amount: 20 },
              ],
            },
            {
              kind: 'refund',
              seq: 2,
              ref: 1,
              fromSeat: 0,
              toSeats: [
                { seat: 1, amount: 20 },
                { seat: 2, amount: 20 },
                { seat: 3, amount: 20 },
              ],
              reason: 'drawRefund',
            },
          ],
          liuju: true,
          endReason: 'wallEmpty',
        }),
      },
      global: { plugins: [createPinia()] },
    });
    await nextTick();
    expect(draw.text()).toContain('流局（黄庄）');
    const toggle = draw.find('.mj-settlement__events-toggle');
    await toggle.trigger('click');
    await nextTick();
    expect(draw.text()).toContain('流局退杠');
  });
});
