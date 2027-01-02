import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { Ddz2PlayerView } from '@fight-the-landlord/protocol';
import DdzBoard from '../src/components/table/ddz/DdzBoard.vue';
import { makeCards } from './helpers/fake-socket';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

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
      bottomCards: makeCards(5, 6, 7),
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
      bottomCards: makeCards(7, 8, 9),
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

  it('2 人布局：场景胶囊唯一底分、左侧底牌面板、三人版座位结构、阶段胶囊与 HUD 去重', () => {
    const wrapper = mount(DdzBoard, { props: props(ddz2View()) });
    expect(wrapper.find('.table').classes()).toContain('table--two');
    expect(wrapper.find('.table__bar-center--two .table__scene-name').text()).toBe('休闲场');
    expect(wrapper.find('.table__bar-center--two .table__scene-base').text()).toBe('底分 15');
    expect(wrapper.find('.table__bar-center .table__bottom').exists()).toBe(false);
    expect(wrapper.findAll('.seat__score')).toHaveLength(0);

    expect(wrapper.find('.table__two-center').exists()).toBe(false);
    const seat = wrapper.find('.table__two-opp .table__seat');
    expect(seat.exists()).toBe(true);
    expect(seat.classes()).not.toContain('seat--horizontal');
    expect(seat.classes()).not.toContain('seat--hero');
    expect(seat.find('.seat__stack').exists()).toBe(true);
    expect(seat.classes().some((c) => c.startsWith('ftl-avatar-tone-'))).toBe(true);
    expect(seat.find('.seat__avatar-img').exists()).toBe(false);
    expect(seat.find('.seat__avatar-initial').exists()).toBe(true);
    expect(seat.find('.seat__name').text()).toBe('对手');
    expect(seat.find('.seat__count-tile').text().trim()).toBe('2');

    const panel = wrapper.find('.table__two-bottom');
    expect(panel.exists()).toBe(true);
    expect(panel.find('.table__two-bottom-title').text()).toBe('底牌');
    expect(panel.find('.table__badge-value').text()).toBe('2');
    expect(panel.find('.table__bottom--hidden').exists()).toBe(true);
    expect(panel.findAll('.table__bottom--hidden .card--back')).toHaveLength(3);
    expect(panel.find('.table__muted').exists()).toBe(false);
    expect(panel.find('.table__two-bottom-hint').text()).toBe('定地主后翻开');

    expect(wrapper.find('.table__phase-overlay').exists()).toBe(false);
    const status = wrapper.find('.table__two-status');
    expect(status.exists()).toBe(true);
    expect(status.find('.table__phase').text()).toBe('叫抢中');
    expect(status.find('.table__let').text()).toContain('让牌 1 张');
    expect(status.findAll('.table__grab-dot')).toHaveLength(5);
    expect(status.findAll('.table__grab-dot--on')).toHaveLength(1);

    expect(wrapper.find('.hud__item--multiplier').exists()).toBe(false);
    expect(wrapper.find('.hud__item--bomb').exists()).toBe(true);
    expect(wrapper.find('.hud__item--room').exists()).toBe(true);
  });

  it('2 人出牌：底牌翻开 3 张带翻转动画；场次名退场；对手行动钟在头像左侧', () => {
    const playing = ddz2View({
      state: 'playing',
      seat: 0,
      hand: makeCards(3, 4),
      cardCounts: [2, 20],
      landlordSeat: 0,
      currentPlayer: 1,
      bottomCards: makeCards(5, 6, 7),
      recentActions: [{ seat: 1, cards: makeCards(4) }],
    });
    const wrapper = mount(DdzBoard, { props: props(playing) });
    expect(wrapper.find('.table__bar-center--two .table__scene-name').exists()).toBe(false);
    expect(wrapper.find('.table__bar-center--two .table__scene-base').text()).toBe('底分 15');
    const panel = wrapper.find('.table__two-bottom');
    expect(panel.find('.table__bottom--hidden').exists()).toBe(false);
    expect(panel.find('.anim-reveal-in').exists()).toBe(true);
    expect(panel.findAll('.table__bottom .card[data-value]').map((c) => c.attributes('data-value'))).toEqual([
      '5',
      '6',
      '7',
    ]);
    expect(panel.find('.table__two-bottom-hint').text()).toBe('已并入地主手牌');
    expect(wrapper.find('.table__two-opp .table__two-timer .turn-timer').exists()).toBe(true);
    expect(wrapper.find('.table__two-play .card').exists()).toBe(true);
    expect(wrapper.find('.table__two-play .table__play-bid-echo').exists()).toBe(false);
  });

  it('2 人重发：横幅替换阶段胶囊内容（原 phase 让位）', () => {
    const wrapper = mount(DdzBoard, {
      props: props(ddz2View(), { redealVisible: true, redealEpoch: 1 }),
    });
    expect(wrapper.find('.table__two-status .table__redeal-banner').exists()).toBe(true);
    expect(wrapper.find('.table__two-status .table__redeal-text').text()).toBe('都不叫，重新发牌');
    expect(wrapper.find('.table__two-status .table__phase').exists()).toBe(false);
    expect(wrapper.find('.table__phase-overlay').exists()).toBe(false);
  });

  it('源码级：2 人 24 张手牌宽度账目 ≤1278 且重叠覆盖规则存在', () => {
    const sources = collectSourceFiles();
    const src = stripComments(
      sources.find((f) => f.path === 'src/components/table/ddz/DdzBoard.vue')!.content,
    );
    const scss = stripComments(sources.find((f) => f.path === 'src/uni.scss')!.content);
    const overlapTwo = Number(/\$ftl-card-overlap-two:\s*(\d+)px/.exec(scss)?.[1]);
    expect(overlapTwo).toBeGreaterThan(0);
    expect(155 + 23 * (155 - overlapTwo)).toBeLessThanOrEqual(1278);
    expect(src).toMatch(
      /\.table--two \.table__me :deep\(\.hand \.card \+ \.card\)\s*\{[^}]*margin-left:\s*-\$ftl-card-overlap-two;/,
    );
    expect(src, '阶段胶囊含 2px 边框仍须锁 28px 高').toMatch(
      /\.table__two-status-pill\s*\{[^}]*box-sizing:\s*border-box;/,
    );
    expect(src, '2 人对手托管徽标必须绝对定位（不撑高纵向预算）').toMatch(
      /\.table--two \.table__two-opp :deep\(\.seat__trustee\)\s*\{[^}]*position:\s*absolute;/,
    );
  });

  it('源码级：2 人底牌面板与废牌层必须低于结算遮罩（不覆盖结算页）', () => {
    const sources = collectSourceFiles();
    const ddz = stripComments(
      sources.find((f) => f.path === 'src/components/table/ddz/DdzBoard.vue')!.content,
    );
    const table = stripComments(sources.find((f) => f.path === 'src/pages/table/table.vue')!.content);
    const scrimZ = Number(/\.table__scrim\s*\{[^}]*z-index:\s*(\d+);/.exec(table)?.[1]);
    const bottomZ = Number(/\.table__two-bottom\s*\{[^}]*z-index:\s*(\d+);/.exec(ddz)?.[1]);
    const deadZ = Number(/\.table__two-dead\s*\{[^}]*z-index:\s*(\d+);/.exec(ddz)?.[1]);
    expect(scrimZ, '结算遮罩 z-index 必须存在').toBeGreaterThan(0);
    expect(bottomZ, '底牌面板 z-index 必须低于结算遮罩').toBeLessThan(scrimZ);
    expect(deadZ, '废牌层 z-index 必须低于结算遮罩').toBeLessThan(scrimZ);
  });

  it('2 人终局结算延迟：显示即将结算/立即结算并 emit skip-reveal', async () => {
    const ended = ddz2View({
      state: 'ended',
      hand: makeCards(3, 4),
      cardCounts: [2, 20],
      landlordSeat: 0,
      winner: 'landlord',
      bottomCards: makeCards(12, 13, 14),
      deadCards: makeCards(3, 4, 5, 6, 7, 8, 9, 10, 11),
      recentActions: [{ seat: 0, cards: makeCards(9, 9) }],
    });
    const wrapper = mount(DdzBoard, {
      props: props(ended, { settlementArrived: true, settlementRevealed: false }),
    });
    expect(wrapper.find('.table__reveal-text').text()).toBe('即将结算');
    expect(
      wrapper.findAll('.table__my-play .card').map((c) => c.attributes('data-value')),
      '亮牌期间我的最后一手仍渲染（不被立即结算条挤掉）',
    ).toEqual(['9', '9']);
    const btn = wrapper.find('.table__skip-reveal');
    expect(btn.text()).toBe('立即结算');
    await btn.trigger('click');
    expect(wrapper.emitted('skip-reveal')).toHaveLength(1);

    const revealed = mount(DdzBoard, {
      props: props(ended, { settlementArrived: true, settlementRevealed: true }),
    });
    expect(revealed.find('.table__reveal-bar').exists()).toBe(false);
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

  it('2 人座位透传 seatAvatars：合法预置 ID 渲染对应头像', () => {
    const wrapper = mount(DdzBoard, {
      props: props(ddz2View(), { seatAvatars: { 1: 'preset_04' } }),
    });
    const seat = wrapper.find('.table__two-opp .table__seat');
    const img = seat.find('.seat__avatar-img');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toContain('/static/avatars/preset_04.png');
  });
});
