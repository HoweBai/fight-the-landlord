import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { Ddz2PlayerView } from '@fight-the-landlord/protocol';
import DdzBoard from '../src/components/table/ddz/DdzBoard.vue';
import { makeCards } from './helpers/fake-socket';

function ddz2View(over: Partial<Ddz2PlayerView> = {}): Ddz2PlayerView {
  return {
    roomCode: 'D2R1',
    gameType: 'doudizhu',
    playerCount: 2,
    version: 1,
    state: 'bidding',
    baseScore: 15,
    seat: 0,
    hand: makeCards(3, 4),
    cardCounts: [2, 2],
    trustees: [false, false],
    bottomCards: null,
    deadCards: null,
    landlordSeat: null,
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: Date.now() + 30_000,
    bidPhase: {
      currentBidder: 0,
      bidMultiplier: 2,
      landlordCandidate: -1,
      grabCount: 1,
      letCount: 1,
      redealCount: 0,
      kind: 'rob',
      decisions: [{ seat: 0, kind: 'rob', grab: true }],
    },
    playPhase: { bombCount: 0 },
    ...over,
  };
}

function props(view: Ddz2PlayerView, over: Record<string, unknown> = {}) {
  return {
    view,
    mySeat: 0,
    seconds: 25,
    busy: false,
    interactive: true,
    settlementArrived: false,
    settlementRevealed: false,
    waitingForDeal: false,
    roomCode: 'D2R1',
    seatNames: { 1: '对手' },
    balances: [null, null],
    levelName: '休闲场',
    cardCounterGate: true,
    redealVisible: false,
    redealEpoch: 0,
    dealEnterMode: 'deal' as const,
    ...over,
  };
}

describe('DdzBoard 二人斗地主（竞技版）', () => {
  it('叫抢视图：唯一顶部对手、无右列、显示让牌数、抢地主文案、记牌器不渲染', () => {
    const wrapper = mount(DdzBoard, { props: props(ddz2View()) });
    expect(wrapper.findAll('.table__seat')).toHaveLength(1);
    expect(wrapper.find('.table__seat--right').exists()).toBe(false);
    expect(wrapper.find('.table__play-col--right').exists()).toBe(false);
    const text = wrapper.text();
    expect(text).toContain('让牌 1 张');
    expect(text).toContain('已抢 1 次');
    expect(wrapper.find('.table__bid-grab').text()).toBe('抢地主');
    expect(wrapper.find('.table__bid-pass').text()).toBe('不抢');
    // 即便传入门控 true，2 人也不渲染记牌器
    expect(wrapper.find('.counter').exists()).toBe(false);
  });

  it('2 人跟牌可过牌；领出不可过牌（农民领出同样不可过）', async () => {
    const follow = ddz2View({
      state: 'playing',
      seat: 1,
      hand: makeCards(4),
      cardCounts: [24, 1],
      landlordSeat: 0,
      currentPlayer: 1,
      recentActions: [{ seat: 0, cards: makeCards(3) }],
    });
    const w1 = mount(DdzBoard, { props: props(follow, { mySeat: 1 }) });
    expect(w1.find('.table__pass').exists()).toBe(true);
    await w1.find('.table__pass').trigger('click');
    expect(w1.emitted('pass')).toHaveLength(1);

    const lead = ddz2View({
      state: 'playing',
      seat: 1,
      hand: makeCards(5, 6),
      cardCounts: [24, 2],
      landlordSeat: 0,
      currentPlayer: 1,
      recentActions: [{ seat: 1, cards: makeCards(4) }],
    });
    const w2 = mount(DdzBoard, { props: props(lead, { mySeat: 1 }) });
    expect(w2.find('.table__pass').exists(), '领出不可过牌').toBe(false);
  });

  it('ended：公开 3 张地主牌与 9 张废牌', () => {
    const ended = ddz2View({
      state: 'ended',
      landlordSeat: 0,
      winner: 'landlord',
      bottomCards: makeCards(7, 8, 9),
      deadCards: Array.from({ length: 9 }, (_, i) => ({ r: 10 + i, s: 0 })),
    });
    const wrapper = mount(DdzBoard, { props: props(ended) });
    expect(wrapper.find('.table__two-dead').exists()).toBe(true);
    expect(wrapper.find('.table__two-dead').text()).toContain('废牌');
    expect(wrapper.findAll('.table__two-dead .card')).toHaveLength(9);
  });

  it('3 人视图回归：左右两对手座仍在', () => {
    const three = {
      ...ddz2View(),
      gameType: 'doudizhu' as const,
      playerCount: 3,
      cardCounts: [2, 2, 2] as [number, number, number],
      trustees: [false, false, false] as [boolean, boolean, boolean],
      hand: makeCards(3, 4),
      bidPhase: {
        currentBidder: 0,
        bidMultiplier: 1,
        landlordCandidate: -1,
        grabActions: 0,
        redealCount: 0,
        kind: 'call' as const,
        decisions: [],
      },
    } as never;
    const wrapper = mount(DdzBoard, {
      props: props(three as never, { seatNames: { 1: '甲', 2: '乙' }, cardCounterGate: false }),
    });
    expect(wrapper.findAll('.table__seat')).toHaveLength(2);
    expect(wrapper.find('.table__two-opp').exists()).toBe(false);
  });
});
