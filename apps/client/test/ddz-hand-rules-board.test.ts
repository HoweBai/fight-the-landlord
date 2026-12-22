import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import {
  DEFAULT_DDZ_HAND_RULES,
  type DdzHandRulesConfig,
  type PlayerView,
} from '@fight-the-landlord/protocol';
import DdzBoard from '../src/components/table/ddz/DdzBoard.vue';
import { playerViewFixture, makeCards } from './helpers/fake-socket';

function boardProps(over: Record<string, unknown> = {}) {
  return {
    view: playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
    }) as PlayerView,
    mySeat: 0,
    seconds: 25,
    busy: false,
    interactive: true,
    settlementArrived: false,
    settlementRevealed: false,
    waitingForDeal: false,
    roomCode: 'ROOM1',
    seatNames: { 1: '甲', 2: '乙' },
    balances: [null, null, null],
    levelName: '休闲场',
    cardCounterGate: false,
    redealVisible: false,
    redealEpoch: 0,
    dealEnterMode: 'deal' as const,
    ...over,
  };
}

function rules(over: Partial<DdzHandRulesConfig>): DdzHandRulesConfig {
  return { ...DEFAULT_DDZ_HAND_RULES, ...over };
}

describe('斗地主牌桌读取本局 ddzHandRules 快照', () => {
  it('自定义顺子最短长度：本地选 4 张顺子可出；默认规则下不可出', async () => {
    const view = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
      ddzHandRules: rules({ straightMinLength: 4 }),
    }) as PlayerView;
    const wrapper = mount(DdzBoard, { props: boardProps({ view }) });
    const myCards = wrapper.findAll('.table__me .card');
    expect(myCards).toHaveLength(4);
    for (const card of myCards) await card.trigger('click');
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.table__play').attributes('disabled')).toBeUndefined();

    const plainView = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
    }) as PlayerView;
    const second = mount(DdzBoard, { props: boardProps({ view: plainView }) });
    for (const card of second.findAll('.table__me .card')) await card.trigger('click');
    await second.vm.$nextTick();
    expect(second.find('.table__play').attributes('disabled')).toBeDefined();
  });

  it('禁用三带一：本地选 4445 不合法（出牌禁用）；默认规则下可出', async () => {
    const view = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(4, 4, 4, 5),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
      ddzHandRules: rules({ trioWithSingleEnabled: false }),
    }) as PlayerView;
    const wrapper = mount(DdzBoard, { props: boardProps({ view }) });
    for (const card of wrapper.findAll('.table__me .card')) await card.trigger('click');
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.table__play').attributes('disabled')).toBeDefined();

    const plainView = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(4, 4, 4, 5),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
    }) as PlayerView;
    const second = mount(DdzBoard, { props: boardProps({ view: plainView }) });
    for (const card of second.findAll('.table__me .card')) await card.trigger('click');
    await second.vm.$nextTick();
    expect(second.find('.table__play').attributes('disabled')).toBeUndefined();
  });

  it('部分/坏形状视图 ddzHandRules 回落默认标准规则，不误关牌型', async () => {
    const partialView = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
      ddzHandRules: { straightMinLength: 4 } as never,
    }) as PlayerView;
    const partial = mount(DdzBoard, { props: boardProps({ view: partialView }) });
    for (const card of partial.findAll('.table__me .card')) await card.trigger('click');
    await partial.vm.$nextTick();
    // 坏/部分形状按默认标准规则（4 张顺子非法）
    expect(partial.find('.table__play').attributes('disabled')).toBeDefined();

    const validBad = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(4, 4, 4, 5),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
      ddzHandRules: { nope: true } as never,
    }) as PlayerView;
    const bad = mount(DdzBoard, { props: boardProps({ view: validBad }) });
    for (const card of bad.findAll('.table__me .card')) await card.trigger('click');
    await bad.vm.$nextTick();
    // 回落默认标准规则 ⇒ 三带一合法
    expect(bad.find('.table__play').attributes('disabled')).toBeUndefined();
  });

  it('自定义规则下跟合法 4 张顺子目标无解 ⇒ pass-only（要不起）；默认规则保守显示按钮', async () => {
    const target = makeCards(10, 11, 12, 13);
    const view = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [{ seat: 1, cards: target }],
      landlordSeat: 0,
      ddzHandRules: rules({ straightMinLength: 4 }),
    }) as PlayerView;
    const wrapper = mount(DdzBoard, { props: boardProps({ view }) });
    expect(wrapper.find('.table__play').exists()).toBe(false);
    expect(wrapper.find('.table__hint').exists()).toBe(false);
    expect(wrapper.find('.table__pass').exists()).toBe(true);

    const plainView = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [{ seat: 1, cards: target }],
      landlordSeat: 0,
    }) as PlayerView;
    const second = mount(DdzBoard, { props: boardProps({ view: plainView }) });
    expect(second.find('.table__play').exists()).toBe(true);
  });
});
