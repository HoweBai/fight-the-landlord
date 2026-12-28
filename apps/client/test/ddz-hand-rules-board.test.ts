import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import {
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_DDZ_RULES,
  type Ddz2PlayerView,
  type DdzHandRulesConfig,
  type DdzRulesConfig,
  type PlayerView,
} from '@fight-the-landlord/protocol';
import DdzBoard from '../src/components/table/ddz/DdzBoard.vue';
import { playerViewFixture, makeCards } from './helpers/fake-socket';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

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

function rules(over: Partial<DdzHandRulesConfig> = {}): DdzHandRulesConfig {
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

function ddzRules(over: Partial<DdzRulesConfig> = {}): DdzRulesConfig {
  return { ...DEFAULT_DDZ_RULES, ...over };
}

function ddz2View(over: Partial<Ddz2PlayerView> = {}): Ddz2PlayerView {
  return {
    roomCode: 'ROOM1',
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
      decisions: [],
    },
    playPhase: { bombCount: 0 },
    ...over,
  };
}

describe('DdzBoard HUD 规则偏差说明（三人/二人）', () => {
  it('非默认计分+牌型 → HUD 外显示 .table__rules-note；.table__hud 本身不含说明', () => {
    const view = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
      ddzRules: ddzRules({
        bombMultiplierEnabled: false,
        springMultiplierEnabled: false,
        multiplierCap: 8,
      }),
      ddzHandRules: rules({ trioWithSingleEnabled: false, straightMinLength: 4 }),
    }) as PlayerView;
    const wrapper = mount(DdzBoard, { props: boardProps({ view }) });
    const note = wrapper.find('.table__hud-wrap > .table__rules-note');
    expect(note.exists()).toBe(true);
    expect(wrapper.find('.table__hud-wrap > .table__hud').exists()).toBe(true);
    const text = note.text();
    expect(text).toContain('炸弹不翻倍');
    expect(text).toContain('春天/反春不翻倍');
    expect(text).toContain('封顶 8 倍');
    expect(text).toContain('禁用三带一');
    expect(text).toContain('顺子至少 4 张');
    expect(wrapper.find('.table__hud').text()).not.toContain('炸弹不翻倍');
    expect(wrapper.find('.table__hud').text()).not.toContain('禁用三带一');
    expect(wrapper.text()).not.toContain('undefined');
  });

  it('仅 rules / 仅 handRules 单边生效；默认与坏对象不渲染', () => {
    const onlyRulesView = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
      ddzRules: ddzRules({ multiplierCap: 32 }),
    }) as PlayerView;
    const onlyRules = mount(DdzBoard, { props: boardProps({ view: onlyRulesView }) });
    const onlyRulesText = onlyRules.find('.table__rules-note').text();
    expect(onlyRulesText).toContain('封顶 32 倍');
    expect(onlyRulesText).not.toContain('禁用');

    const onlyHandView = playerViewFixture({
      seat: 0,
      state: 'playing',
      hand: makeCards(3, 4, 5, 6),
      cardCounts: [4, 17, 17],
      currentPlayer: 0,
      recentActions: [],
      landlordSeat: 0,
      ddzHandRules: rules({ straightMinLength: 4 }),
    }) as PlayerView;
    const onlyHand = mount(DdzBoard, { props: boardProps({ view: onlyHandView }) });
    const onlyHandText = onlyHand.find('.table__rules-note').text();
    expect(onlyHandText).toContain('顺子至少 4 张');
    expect(onlyHandText).not.toContain('封顶');

    for (const over of [
      {},
      { ddzRules: ddzRules(), ddzHandRules: rules() },
      { ddzRules: { multiplierCap: 8 } as never },
      { ddzHandRules: { nope: true } as never },
    ]) {
      const view = playerViewFixture({
        seat: 0,
        state: 'playing',
        hand: makeCards(3, 4, 5, 6),
        cardCounts: [4, 17, 17],
        currentPlayer: 0,
        recentActions: [],
        landlordSeat: 0,
        ...over,
      }) as PlayerView;
      const w = mount(DdzBoard, { props: boardProps({ view }) });
      expect(w.find('.table__rules-note').exists()).toBe(false);
    }
  });

  it('二人斗地主视图（Ddz2PlayerView）同样展示规则说明；默认无提示', () => {
    const custom = mount(DdzBoard, {
      props: boardProps({
        view: ddz2View({
          ddzRules: ddzRules({ bombMultiplierEnabled: false, multiplierCap: 12 }),
        }),
      }),
    });
    expect(custom.find('.table__hud-wrap > .table__rules-note').exists()).toBe(true);
    const text = custom.find('.table__rules-note').text();
    expect(text).toContain('炸弹不翻倍');
    expect(text).toContain('封顶 12 倍');

    const plain = mount(DdzBoard, { props: boardProps({ view: ddz2View() }) });
    expect(plain.find('.table__rules-note').exists()).toBe(false);
  });

  it('源码级：HUD 提示行有布局约束；DdzBoard 仍无本地算分/×N 痕迹', () => {
    const file = collectSourceFiles().find(
      (f) => f.path === 'src/components/table/ddz/DdzBoard.vue',
    );
    expect(file).toBeDefined();
    const code = stripComments(file!.content);
    const wrapBlock = /\.table__hud-wrap\s*\{([^}]*)\}/.exec(code)?.[1] ?? '';
    expect(wrapBlock).toMatch(/display:\s*flex/);
    expect(wrapBlock).toMatch(/flex-direction:\s*column/);
    expect(wrapBlock).toMatch(/min-width:\s*0/);
    const noteBlock = /\.table__rules-note\s*\{([^}]*)\}/.exec(code)?.[1] ?? '';
    expect(noteBlock).toMatch(/max-width:/);
    expect(noteBlock).toMatch(/overflow-wrap|word-break/);
    expect(code, '不得出现 ×N 倍数').not.toMatch(/×\s*\d/);
    expect(code, '不得出现幂运算').not.toMatch(/Math\.pow/);
  });
});
