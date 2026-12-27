import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import type { Card, PdkPlayerView } from '@fight-the-landlord/protocol';
import PdkBoard from '../src/components/table/pdk/PdkBoard.vue';
import TablePage from '../src/pages/table/table.vue';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { useGameStore } from '../src/stores/game';
import { useAuthStore } from '../src/stores/auth';
import { FakeSocket, makeCards } from './helpers/fake-socket';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

/** 断言模板文本时先折叠空白。 */
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/**
 * S6.1（spec §4.10.2）：跑得快牌桌。
 *
 * 判据：2/3/4 人渲染（无叫抢/底牌/地主徽标/记牌器）；动作栏 出牌/不出/提示；
 * `view.canPass` 控制「不出」；提示用 `pdkRules`；5 人合成视图 ⇒ 壳提示并回大厅。
 */
const RULES = {
  bareTrioEnabled: true,
  trioWithPairEnabled: false,
  bareAirplaneEnabled: false,
  fourWithTwoEnabled: true,
  fourWithTwoPairKickerAllowed: false,
  airplaneWings: 'pairs' as const,
  bombMultiplierEnabled: true,
  guanMultiplierEnabled: true,
  springMultiplierEnabled: true,
  multiplierCap: 64,
  baobenEnabled: true,
};

function pdkView(over: Partial<PdkPlayerView> = {}): PdkPlayerView {
  const hand = over.hand ?? makeCards(3, 4, 5);
  return {
    roomCode: 'PDK1',
    gameType: 'paodekuai',
    playerCount: 3,
    version: 1,
    state: 'playing',
    baseScore: 15,
    seat: 0,
    hand,
    cardCounts: [hand.length, 16, 16],
    trustees: [false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 1_700_000_030_000,
    canPass: false,
    bombCount: 0,
    pdkRules: RULES,
    ...over,
  };
}

function boardProps(over: Partial<Record<string, unknown>> = {}) {
  return {
    view: pdkView(),
    mySeat: 0,
    seconds: 25,
    busy: false,
    interactive: true,
    settlementArrived: false,
    settlementRevealed: false,
    waitingForDeal: false,
    roomCode: 'PDK1',
    seatNames: { 1: '甲', 2: '乙' },
    balances: [null, null, null],
    levelName: '休闲场',
    ...over,
  };
}

describe('S6.1：PdkBoard', () => {
  it('3 人渲染：无叫抢/底牌/地主徽标/记牌器；手牌与剩余张数来自视图', () => {
    const wrapper = mount(PdkBoard, { props: boardProps() });

    expect(wrapper.find('.pdk').exists()).toBe(true);
    expect(wrapper.findAll('.pdk__me .card')).toHaveLength(3);
    expect(wrapper.find('.table__bid-grab').exists(), '跑得快没有叫抢').toBe(false);
    expect(wrapper.find('.bottom-cards').exists(), '跑得快没有底牌').toBe(false);
    expect(wrapper.findAll('.seat__badge'), '跑得快不画地主徽标').toHaveLength(0);
    expect(wrapper.find('.counter').exists(), '跑得快没有记牌器').toBe(false);
    expect(wrapper.text()).toContain('炸弹 0');
    expect(wrapper.find('.pdk__bar-center').text()).toContain('底分 15');
    expect(wrapper.findAll('.seat__score'), '免费场座位不显示底分占位').toHaveLength(0);
    expect(wrapper.find('.pdk__scene-base').exists(), '3 人中央不再重复底分').toBe(false);
    expect(flat(wrapper.text()).match(/底分/g), '全页底分仅顶栏一处').toHaveLength(1);
    expect(wrapper.find('.pdk__level').exists(), '2/3 人顶栏不渲染场次名').toBe(false);

    const myPlayed = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({
          currentPlayer: 1,
          recentActions: [{ seat: 0, cards: makeCards(3) }],
        }),
      }),
    });
    expect(myPlayed.find('.pdk__my-play .card--mid').exists(), '3 人自家出牌仍 mid').toBe(true);
    expect(myPlayed.find('.pdk__my-play .card--play4').exists()).toBe(false);
  });

  it('3 人布局：两个对手座 + 右列在场；左=上家(seat2)、右=下家(seat1)；无顶部行', () => {
    const wrapper = mount(PdkBoard, { props: boardProps() });
    expect(wrapper.findAll('.pdk__seat')).toHaveLength(2);
    expect(wrapper.find('.pdk__play-col--right').exists()).toBe(true);
    expect(wrapper.find('.pdk__center').exists()).toBe(true);
    expect(wrapper.find('.pdk__phase-overlay').exists()).toBe(true);
    expect(wrapper.find('.pdk__mid--two').exists()).toBe(false);
    expect(wrapper.find('.pdk--two').exists()).toBe(false);
    expect(wrapper.find('.pdk--four').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-opp').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-center').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-play').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-timer').exists()).toBe(false);
    expect(wrapper.find('.pdk__four').exists()).toBe(false);
    expect(wrapper.find('.seat--horizontal').exists()).toBe(false);
    expect(wrapper.find('.seat--compact').exists()).toBe(false);
    expect(wrapper.find('.seat--hero').exists()).toBe(false);
    expect(wrapper.find('.seat__hero').exists()).toBe(false);
    expect(wrapper.find('.pdk__top').exists(), '3 人无顶部对家').toBe(false);
    expect(wrapper.find('.pdk__mid--four').exists()).toBe(false);
    expect(flat(wrapper.find('.pdk__seat--right .seat__name').text())).toBe('甲');
    const left = wrapper
      .findAll('.pdk__seat')
      .find((w) => !w.classes().includes('pdk__seat--right') && !w.classes().includes('pdk__seat--top'));
    expect(flat(left!.find('.seat__name').text())).toBe('乙');

    const played = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({ recentActions: [{ seat: 1, cards: makeCards(8) }] }),
      }),
    });
    expect(played.find('.pdk__play-col .card--mid').exists()).toBe(true);
    expect(played.find('.pdk__play-col .card--small').exists()).toBe(false);
  });

  it('2 人布局：对手居中置顶（水平档 Seat + 顶部出牌区），无左/右列/顶部行/阶段遮罩', () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({ playerCount: 2, cardCounts: [3, 16], trustees: [false, false] }),
        seatNames: { 1: '甲' },
        balances: [null, null],
      }),
    });

    expect(wrapper.find('.pdk--two').exists()).toBe(true);
    expect(wrapper.find('.pdk--four').exists()).toBe(false);
    expect(wrapper.find('.pdk__mid--two').exists()).toBe(true);
    expect(wrapper.find('.pdk__mid--four').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-opp').exists()).toBe(true);
    expect(wrapper.find('.pdk__two-play').exists()).toBe(true);
    expect(wrapper.find('.pdk > .pdk__two-center').exists()).toBe(true);
    expect(wrapper.find('.pdk__mid .pdk__two-center').exists()).toBe(false);
    expect(flat(wrapper.find('.pdk__two-center').text())).toContain('休闲场');
    expect(flat(wrapper.find('.pdk__two-center').text()), '2 人中央不重复底分').not.toContain('底分');
    expect(flat(wrapper.find('.pdk__bar-center').text())).toContain('底分 15');
    expect(wrapper.findAll('.seat__score')).toHaveLength(0);
    expect(flat(wrapper.text()).match(/底分/g)).toHaveLength(1);
    expect(wrapper.findAll('.pdk__seat')).toHaveLength(1);
    expect(wrapper.find('.pdk__two-opp .seat--horizontal').exists()).toBe(true);
    expect(wrapper.find('.pdk__two-opp .seat--hero').exists()).toBe(true);
    expect(wrapper.find('.pdk__two-opp .seat__hero').exists()).toBe(true);
    expect(wrapper.find('.pdk__two-opp .seat__stack').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-opp .seat__column').exists()).toBe(false);
    expect(wrapper.find('.pdk__four').exists()).toBe(false);
    expect(wrapper.find('.seat--compact').exists()).toBe(false);
    expect(flat(wrapper.find('.pdk__two-opp .seat__name').text())).toBe('甲');
    expect(flat(wrapper.find('.pdk__two-opp .seat__count-tile').text())).toBe('16');
    expect(wrapper.find('.pdk__seat--right').exists()).toBe(false);
    expect(wrapper.find('.pdk__play-col').exists()).toBe(false);
    expect(wrapper.find('.pdk__play-col--right').exists()).toBe(false);
    expect(wrapper.find('.pdk__top').exists()).toBe(false);
    expect(wrapper.find('.pdk__center').exists()).toBe(false);
    expect(wrapper.find('.pdk__phase-overlay').exists()).toBe(false);
    expect(wrapper.findAll('.pdk__me .card')).toHaveLength(3);
  });

  it('2 人 mySeat=1 ⇒ 对手为 seat 0', () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        mySeat: 1,
        view: pdkView({ playerCount: 2, cardCounts: [16, 3], trustees: [false, false] }),
        seatNames: { 0: '乙' },
        balances: [null, null],
      }),
    });

    expect(wrapper.find('.pdk__two-opp .seat--horizontal').exists()).toBe(true);
    expect(flat(wrapper.find('.pdk__two-opp .seat__name').text())).toBe('乙');
    expect(flat(wrapper.find('.pdk__two-opp .seat__count-tile').text())).toBe('16');
  });

  it('2 人 mySeat=null ⇒ 对手为 seat 1', () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        mySeat: null,
        view: pdkView({ playerCount: 2, cardCounts: [12, 16], trustees: [false, false] }),
        seatNames: { 0: '丙', 1: '甲' },
        balances: [null, null],
      }),
    });

    expect(wrapper.find('.pdk__two-opp .seat--horizontal').exists()).toBe(true);
    expect(flat(wrapper.find('.pdk__two-opp .seat__name').text())).toBe('甲');
    expect(flat(wrapper.find('.pdk__two-opp .seat__count-tile').text())).toBe('16');
  });

  it('2 人对手动作：有牌/不出/仅我动作/无动作', () => {
    const base = {
      view: pdkView({ playerCount: 2, cardCounts: [3, 16], trustees: [false, false] }),
      seatNames: { 1: '甲' },
      balances: [null, null],
    };

    const played = mount(PdkBoard, {
      props: boardProps({
        ...base,
        view: pdkView({
          playerCount: 2,
          cardCounts: [3, 16],
          trustees: [false, false],
          recentActions: [{ seat: 1, cards: makeCards(8) }],
        }),
      }),
    });
    expect(played.find('.pdk__two-play .pdk__played-slot').exists()).toBe(true);
    expect(played.findAll('.pdk__two-play .card')).toHaveLength(1);
    expect(played.find('.pdk__two-play .card--mid').exists()).toBe(true);
    expect(played.find('.pdk__two-play .card--small').exists()).toBe(false);

    const passed = mount(PdkBoard, {
      props: boardProps({
        ...base,
        view: pdkView({
          playerCount: 2,
          cardCounts: [3, 16],
          trustees: [false, false],
          recentActions: [{ seat: 1, cards: null }],
        }),
      }),
    });
    expect(flat(passed.find('.pdk__two-play .pdk__play-pass').text())).toBe('不出');

    const mineOnly = mount(PdkBoard, {
      props: boardProps({
        ...base,
        view: pdkView({
          playerCount: 2,
          cardCounts: [3, 16],
          trustees: [false, false],
          currentPlayer: 1,
          recentActions: [{ seat: 0, cards: makeCards(3) }],
        }),
      }),
    });
    expect(mineOnly.findAll('.pdk__two-play .card')).toHaveLength(0);
    expect(mineOnly.find('.pdk__two-play .pdk__play-pass').exists()).toBe(false);
    expect(mineOnly.find('.pdk__my-play .card--mid').exists(), '2 人自家出牌仍 mid').toBe(true);
    expect(mineOnly.find('.pdk__my-play .card--play4').exists()).toBe(false);

    const noAction = mount(PdkBoard, { props: boardProps(base) });
    expect(noAction.find('.pdk__two-play').exists()).toBe(true);
    expect(noAction.findAll('.pdk__two-play .card')).toHaveLength(0);
    expect(noAction.find('.pdk__two-play .pdk__play-pass').exists()).toBe(false);
  });

  it('2 人倒计时：对手回合显示钟，我回合不显示', () => {
    const oppTurn = mount(PdkBoard, {
      props: boardProps({
        seconds: 20,
        view: pdkView({
          playerCount: 2,
          cardCounts: [3, 16],
          trustees: [false, false],
          currentPlayer: 1,
        }),
        seatNames: { 1: '甲' },
        balances: [null, null],
      }),
    });
    expect(flat(oppTurn.find('.pdk__two-timer .turn-timer').text())).toContain('20s');

    const myTurn = mount(PdkBoard, {
      props: boardProps({
        seconds: 20,
        view: pdkView({
          playerCount: 2,
          cardCounts: [3, 16],
          trustees: [false, false],
          currentPlayer: 0,
        }),
        seatNames: { 1: '甲' },
        balances: [null, null],
      }),
    });
    expect(myTurn.find('.pdk__two-timer .turn-timer').exists()).toBe(false);
  });

  it('2 人座位映射：余额与托管按 twoSeat 取值（mySeat=1 ⇒ 对手 seat 0）', () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        mySeat: 1,
        balances: [100, 200],
        view: pdkView({
          playerCount: 2,
          cardCounts: [16, 3],
          trustees: [true, false],
        }),
        seatNames: { 0: '乙' },
      }),
    });

    expect(flat(wrapper.find('.pdk__two-opp .seat__coin-value').text())).toBe('100');
    expect(flat(wrapper.find('.pdk__two-opp .seat__trustee').text())).toBe('托管中');
  });

  it('2 人：结算揭示隐藏中央提示；等待发牌不渲染顶部块与提示', () => {
    const revealed = mount(PdkBoard, {
      props: boardProps({
        settlementRevealed: true,
        view: pdkView({ playerCount: 2, cardCounts: [3, 16], trustees: [false, false] }),
        seatNames: { 1: '甲' },
        balances: [null, null],
      }),
    });
    expect(revealed.find('.pdk__two-center').exists()).toBe(false);

    const waiting = mount(PdkBoard, {
      props: boardProps({
        waitingForDeal: true,
        view: pdkView({ playerCount: 2, cardCounts: [3, 16], trustees: [false, false] }),
        seatNames: { 1: '甲' },
        balances: [null, null],
      }),
    });
    expect(waiting.find('.pdk__two-opp').exists()).toBe(false);
    expect(waiting.find('.pdk__two-center').exists()).toBe(false);
  });

  it('4 人布局：紧凑环绕（三座 compact、中央舞台三槽），无旧顶部行/中段列', () => {
    const hand12 = makeCards(3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14);
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({
          playerCount: 4,
          hand: hand12,
          cardCounts: [12, 12, 12, 12],
          trustees: [false, false, false, false],
        }),
        seatNames: { 1: '甲', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });

    expect(wrapper.find('.pdk--four').exists()).toBe(true);
    expect(wrapper.find('.pdk__four').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-top').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-body').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-stage').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-center').exists()).toBe(false);
    expect(flat(wrapper.find('.pdk__level').text())).toBe('休闲场');
    const barText = flat(wrapper.find('.pdk__bar-center').text());
    expect(barText).toContain('休闲场');
    expect(barText).toContain('底分 15');
    expect(barText).toContain('炸弹 0');
    expect(wrapper.findAll('.seat__score'), '4 人免费场座位不显示底分占位').toHaveLength(0);
    expect(flat(wrapper.text()).match(/底分/g), '4 人全页底分仅顶栏一处').toHaveLength(1);
    expect(wrapper.findAll('.pdk__seat')).toHaveLength(3);
    expect(wrapper.findAll('.pdk__four .pdk__four-seat')).toHaveLength(3);
    expect(wrapper.findAll('.pdk__four .seat--compact')).toHaveLength(3);
    expect(wrapper.findAll('.pdk__four .seat--hero')).toHaveLength(3);
    expect(wrapper.findAll('.pdk__four .seat__hero')).toHaveLength(3);
    expect(wrapper.find('.seat__stack').exists()).toBe(false);
    expect(wrapper.find('.seat__column').exists()).toBe(false);
    expect(flat(wrapper.find('.pdk__seat--top .seat__name').text())).toBe('乙');
    expect(flat(wrapper.find('.pdk__seat--right .seat__name').text())).toBe('甲');
    const left = wrapper
      .findAll('.pdk__seat')
      .find((w) => !w.classes().includes('pdk__seat--right') && !w.classes().includes('pdk__seat--top'));
    expect(flat(left!.find('.seat__name').text())).toBe('丁');
    expect(wrapper.find('.pdk__four-top .pdk__seat--top').exists()).toBe(true);
    expect(wrapper.findAll('.pdk__four-top .pdk__seat')).toHaveLength(1);
    expect(wrapper.find('.pdk__four-side--left .pdk__seat').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-side--right .pdk__seat--right').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-side--right .seat--right').exists()).toBe(true);
    // body 直接子节点顺序：左座侧列 → 舞台 → 右座侧列；stage 下恰 3 个槽
    expect(
      wrapper.findAll('.pdk__four-body > *').map((w) => w.classes()).map((c) => c.join(' ')),
    ).toEqual([
      expect.stringContaining('pdk__four-side--left'),
      expect.stringContaining('pdk__four-stage'),
      expect.stringContaining('pdk__four-side--right'),
    ]);
    expect(wrapper.find('.pdk__four-body > .pdk__four-stage').exists()).toBe(true);
    expect(wrapper.findAll('.pdk__four-stage > .pdk__four-slot')).toHaveLength(3);
    expect(wrapper.find('.pdk__four-stage > .pdk__four-slot--top').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-stage > .pdk__four-slot--left').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-stage > .pdk__four-slot--right').exists()).toBe(true);
    expect(wrapper.find('.pdk__top').exists()).toBe(false);
    expect(wrapper.find('.pdk__mid').exists()).toBe(false);
    expect(wrapper.find('.pdk__mid--four').exists()).toBe(false);
    expect(wrapper.find('.pdk__center').exists()).toBe(false);
    expect(wrapper.find('.pdk__phase-overlay').exists()).toBe(false);
    expect(wrapper.find('.pdk__play-col').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-opp').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-center').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-play').exists()).toBe(false);
    expect(wrapper.find('.pdk__two-timer').exists()).toBe(false);
    expect(wrapper.find('.seat--horizontal').exists()).toBe(false);
    expect(wrapper.findAll('.pdk__four-slot')).toHaveLength(3);
    expect(wrapper.find('.pdk__four-slot--top').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-slot--left').exists()).toBe(true);
    expect(wrapper.find('.pdk__four-slot--right').exists()).toBe(true);
    expect(wrapper.findAll('.pdk__me .card')).toHaveLength(12);
  });

  it('4 人顶栏场次名：null 不渲染，长名仍渲染并可截断', () => {
    const base: Partial<PdkPlayerView> = {
      playerCount: 4,
      cardCounts: [3, 12, 12, 12],
      trustees: [false, false, false, false],
    };
    const none = mount(PdkBoard, {
      props: boardProps({
        levelName: null,
        view: pdkView(base),
        seatNames: { 1: '甲', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });
    expect(none.find('.pdk__level').exists()).toBe(false);

    const longName = '超级无敌长名字休闲场测试档位';
    const long = mount(PdkBoard, {
      props: boardProps({
        levelName: longName,
        view: pdkView(base),
        seatNames: { 1: '甲', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });
    expect(flat(long.find('.pdk__level').text())).toBe(longName);
  });

  it('4 人中央三槽：出牌/不出/无动作/仅我动作', () => {
    const fourView = (over: Partial<PdkPlayerView> = {}) =>
      pdkView({
        playerCount: 4,
        cardCounts: [3, 12, 12, 12],
        trustees: [false, false, false, false],
        ...over,
      });
    const extra = {
      seatNames: { 1: '甲', 2: '乙', 3: '丁' },
      balances: [null, null, null, null],
    };

    const played = mount(PdkBoard, {
      props: boardProps({
        ...extra,
        view: fourView({
          recentActions: [
            { seat: 2, cards: makeCards(8) },
            { seat: 3, cards: null },
            { seat: 1, cards: makeCards(9) },
          ],
        }),
      }),
    });
    expect(played.find('.pdk__four-slot--top .pdk__played-slot').exists()).toBe(true);
    expect(played.findAll('.pdk__four-slot--top .card--play4')).toHaveLength(1);
    expect(flat(played.find('.pdk__four-slot--left .pdk__play-pass').text())).toBe('不出');
    expect(played.findAll('.pdk__four-slot--right .card--play4')).toHaveLength(1);
    expect(played.findAll('.pdk__four-slot .card--mid')).toHaveLength(0);
    expect(played.findAll('.pdk__four-slot .card--small')).toHaveLength(0);

    const allThree = mount(PdkBoard, {
      props: boardProps({
        ...extra,
        view: fourView({
          recentActions: [
            { seat: 2, cards: makeCards(8) },
            { seat: 3, cards: makeCards(7) },
            { seat: 1, cards: makeCards(9) },
          ],
        }),
      }),
    });
    expect(allThree.findAll('.pdk__four-slot--top .card--play4')).toHaveLength(1);
    expect(allThree.findAll('.pdk__four-slot--left .card--play4')).toHaveLength(1);
    expect(allThree.findAll('.pdk__four-slot--right .card--play4')).toHaveLength(1);
    expect(allThree.findAll('.pdk__four-slot .card--mid')).toHaveLength(0);
    expect(allThree.findAll('.pdk__four-slot .card--small')).toHaveLength(0);

    const noAction = mount(PdkBoard, { props: boardProps({ ...extra, view: fourView() }) });
    expect(noAction.findAll('.pdk__four-slot')).toHaveLength(3);
    expect(noAction.findAll('.pdk__four-slot .card')).toHaveLength(0);
    expect(noAction.findAll('.pdk__four-slot .pdk__play-pass')).toHaveLength(0);

    const mineOnly = mount(PdkBoard, {
      props: boardProps({
        ...extra,
        view: fourView({
          currentPlayer: 1,
          recentActions: [{ seat: 0, cards: makeCards(3) }],
        }),
      }),
    });
    expect(mineOnly.findAll('.pdk__four-slot .card')).toHaveLength(0);
    expect(mineOnly.find('.pdk__my-play .card--play4').exists()).toBe(true);
    expect(mineOnly.find('.pdk__my-play .card--mid').exists()).toBe(false);

    const ended = mount(PdkBoard, {
      props: boardProps({
        ...extra,
        view: fourView({
          state: 'ended',
          currentPlayer: 1,
          recentActions: [{ seat: 0, cards: makeCards(3) }],
        }),
      }),
    });
    expect(ended.find('.pdk__my-play .card--play4').exists()).toBe(true);
    expect(ended.find('.pdk__my-play .card--mid').exists()).toBe(false);
  });

  it('4 人倒计时：对家/左家/右家/我回合钟位正确', () => {
    const mountTurn = (currentPlayer: number) =>
      mount(PdkBoard, {
        props: boardProps({
          seconds: 20,
          view: pdkView({
            playerCount: 4,
            cardCounts: [3, 12, 12, 12],
            trustees: [false, false, false, false],
            currentPlayer,
          }),
          seatNames: { 1: '甲', 2: '乙', 3: '丁' },
          balances: [null, null, null, null],
        }),
      });

    const topTurn = mountTurn(2);
    expect(flat(topTurn.find('.pdk__four-timer--top .turn-timer').text())).toContain('20s');
    expect(topTurn.find('.pdk__four-timer--left .turn-timer').exists()).toBe(false);
    expect(topTurn.find('.pdk__four-timer--right .turn-timer').exists()).toBe(false);

    const leftTurn = mountTurn(3);
    expect(leftTurn.find('.pdk__four-timer--left .turn-timer').exists()).toBe(true);
    expect(leftTurn.find('.pdk__four-timer--top .turn-timer').exists()).toBe(false);
    expect(leftTurn.find('.pdk__four-timer--right .turn-timer').exists()).toBe(false);

    const rightTurn = mountTurn(1);
    expect(rightTurn.find('.pdk__four-timer--right .turn-timer').exists()).toBe(true);
    expect(rightTurn.find('.pdk__four-timer--top .turn-timer').exists()).toBe(false);
    expect(rightTurn.find('.pdk__four-timer--left .turn-timer').exists()).toBe(false);

    const myTurn = mountTurn(0);
    expect(myTurn.findAll('.pdk__four .turn-timer')).toHaveLength(0);
  });

  it('4 人座位映射：mySeat=1 与 mySeat=null', () => {
    const my1 = mount(PdkBoard, {
      props: boardProps({
        mySeat: 1,
        view: pdkView({
          playerCount: 4,
          cardCounts: [11, 2, 13, 4],
          trustees: [false, false, false, false],
        }),
        seatNames: { 0: '丙', 1: '我', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });
    expect(flat(my1.find('.pdk__four-top .pdk__seat--top .seat__name').text())).toBe('丁');
    expect(flat(my1.find('.pdk__four-top .pdk__seat--top .seat__count-tile').text())).toBe('4');
    expect(flat(my1.find('.pdk__four-side--left .seat__name').text())).toBe('丙');
    expect(flat(my1.find('.pdk__four-side--left .seat__count-tile').text())).toBe('11');
    expect(flat(my1.find('.pdk__four-side--right .seat__name').text())).toBe('乙');
    expect(flat(my1.find('.pdk__four-side--right .seat__count-tile').text())).toBe('13');

    const nullSeat = mount(PdkBoard, {
      props: boardProps({
        mySeat: null,
        view: pdkView({
          playerCount: 4,
          cardCounts: [11, 12, 13, 14],
          trustees: [false, false, false, false],
        }),
        seatNames: { 0: '甲', 1: '乙', 2: '丙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });
    expect(flat(nullSeat.find('.pdk__four-top .pdk__seat--top .seat__name').text())).toBe('丙');
    expect(flat(nullSeat.find('.pdk__four-top .pdk__seat--top .seat__count-tile').text())).toBe('13');
    expect(flat(nullSeat.find('.pdk__four-side--left .seat__name').text())).toBe('丁');
    expect(flat(nullSeat.find('.pdk__four-side--left .seat__count-tile').text())).toBe('14');
    expect(flat(nullSeat.find('.pdk__four-side--right .seat__name').text())).toBe('乙');
    expect(flat(nullSeat.find('.pdk__four-side--right .seat__count-tile').text())).toBe('12');
  });

  it('源码级：4 人旧环绕布局（play4 74×96）/预算与关键规则', () => {
    const files = collectSourceFiles();
    const uni = files.find((f) => f.path === 'src/uni.scss');
    const board = files.find((f) => f.path === 'src/components/table/pdk/PdkBoard.vue');
    const seat = files.find((f) => f.path === 'src/components/Seat.vue');
    expect(uni && board && seat).toBeDefined();
    const uniCode = stripComments(uni!.content);
    const boardCode = stripComments(board!.content);
    const rawUni = uni!.content;
    const rawBoard = board!.content;
    const seatCode = stripComments(seat!.content);
    const norm = (v: string): string => v.replace(/\s+/g, ' ');
    const token = (name: string): number => {
      const m = new RegExp(`\\$${name}:\\s*(\\d+)px`, 'm').exec(uniCode);
      expect(m, `uni.scss 缺少 $${name}`).not.toBeNull();
      return Number(m![1]);
    };
    const cssBlock = (code: string, selector: string): string => {
      const start = code.indexOf(`${selector} {`);
      if (start < 0) return '';
      const open = code.indexOf('{', start);
      if (open < 0) return '';
      let depth = 1;
      let i = open + 1;
      const from = i;
      while (i < code.length && depth > 0) {
        if (code[i] === '{') depth += 1;
        else if (code[i] === '}') depth -= 1;
        i += 1;
      }
      return depth === 0 ? code.slice(from, i - 1) : '';
    };
    expect(cssBlock('.a :deep(.card + .card) { margin-left: -1; }', '.a :deep(.card + .card)')).toContain('margin-left');
    expect(cssBlock('.b { width: calc(100% - #{x}); }', '.b')).toContain('#{x}');
    expect(cssBlock('.missing { width: 1; }', '.nope')).toBe('');

    const actionH = token('ftl-size-action-bar-h');
    const play4W = token('ftl-card-play4-w');
    const play4H = token('ftl-card-play4-h');
    const overlapPlay4 = token('ftl-card-overlap-play4');
    const actionFour = token('ftl-size-action-bar-h-four');
    const barH = token('ftl-bar-h');
    const topH = token('ftl-size-clock-h');
    expect(actionH).toBe(140);
    expect(play4W).toBe(74);
    expect(play4H).toBe(96);
    expect(overlapPlay4).toBe(50);
    expect(actionFour).toBe(100);

    const cols = 2;
    const sideCol = 292;
    const columnGap = 8;
    const innerW = 1334 - 2 * 8 - 2 * 12;
    const stageW = innerW - 2 * sideCol - 2 * columnGap;
    const slotW = (stageW - columnGap) / cols;
    const twelveCards = play4W + 11 * (play4W - overlapPlay4);
    expect(slotW).toBe(343);
    expect(twelveCards, '4 人 12 张 play4 牌必须 ≤ 单列宽').toBeLessThanOrEqual(slotW);
    expect(twelveCards).toBe(338);

    const pdkH = 750 - 2 * 8;
    const contentH = pdkH - 2 * 4;
    const fourH = contentH - barH - actionFour - 256 - 3 * 4;
    const bodyH = fourH - topH - 4;
    const stageH = 2 + play4H * 2 + 4;
    expect(fourH).toBe(294);
    expect(bodyH).toBe(198);
    expect(stageH).toBe(198);
    expect(stageH).toBeLessThanOrEqual(bodyH);

    expect(uniCode).toContain('$ftl-card-play4-w: 74px;');
    expect(uniCode).toContain('$ftl-card-play4-h: 96px;');
    expect(uniCode).toContain('$ftl-card-overlap-play4: 50px;');
    expect(uniCode).toContain('$ftl-size-action-bar-h-four: 100px;');
    expect(rawUni).not.toContain('ftl-card-overlap-four');
    expect(rawBoard).not.toContain('ftl-card-overlap-four');
    expect(uniCode).not.toContain('ftl-card-overlap-four');
    expect(boardCode).not.toContain('ftl-card-overlap-four');

    // top 行：仅对家居中（相对定位 wrap，非绝对定位）
    const topBlock = norm(cssBlock(boardCode, '.pdk__four-top'));
    expect(topBlock).toContain('justify-content: center');
    expect(topBlock).toContain('height: $ftl-size-clock-h');
    expect(topBlock).not.toContain('position: relative');
    expect(topBlock).not.toContain('space-between');
    expect(boardCode).not.toMatch(/\.pdk__four-top\s+\.pdk__four-seat-wrap/);
    expect(norm(boardCode)).toMatch(/\.pdk__four-seat-wrap\s*\{[^}]*position:\s*relative/);
    expect(norm(boardCode)).not.toMatch(/\.pdk__four-seat-wrap\s*\{[^}]*position:\s*absolute/);

    // 左右侧座：高度 92，贴左右
    expect(norm(cssBlock(boardCode, '.pdk__four-side'))).toContain('height: $ftl-size-clock-h');
    expect(norm(cssBlock(boardCode, '.pdk__four-side'))).toContain('align-items: center');
    expect(norm(cssBlock(boardCode, '.pdk__four-side--right'))).toContain('justify-content: flex-end');
    expect(cssBlock(boardCode, '.pdk__four .pdk__four-seat')).toMatch(/margin-bottom:\s*0/);

    // body：292 / 1fr / 292 网格
    const bodyBlock = norm(cssBlock(boardCode, '.pdk__four-body'));
    expect(bodyBlock).toContain('display: grid');
    expect(bodyBlock).toContain('grid-template-columns: 292px minmax(0, 1fr) 292px');
    expect(bodyBlock).toContain('column-gap: $ftl-space-4');
    expect(bodyBlock).toContain('align-items: start');
    expect(bodyBlock).not.toContain('display: flex');
    expect(bodyBlock).not.toContain('justify-content: center');

    // stage：两列两行 + 显式 grid-row（杜绝自动换行）
    const stageBlock = norm(cssBlock(boardCode, '.pdk__four-stage'));
    expect(stageBlock).toContain('grid-template-columns: 1fr 1fr');
    expect(stageBlock).toContain('grid-template-rows: auto auto');
    expect(stageBlock).toContain('align-content: start');
    expect(stageBlock).toContain('padding-top: 2px');
    expect(stageBlock).toContain('row-gap: $ftl-space-2');
    expect(stageBlock).toContain('column-gap: $ftl-space-4');
    expect(stageBlock).not.toContain('1fr 1fr 1fr');
    expect(norm(cssBlock(boardCode, '.pdk__four-slot--top'))).toContain('grid-column: 1 / 3');
    expect(cssBlock(boardCode, '.pdk__four-slot--top')).toMatch(/grid-row:\s*1;/);
    expect(cssBlock(boardCode, '.pdk__four-slot--left')).toMatch(/grid-column:\s*1;/);
    expect(cssBlock(boardCode, '.pdk__four-slot--left')).toMatch(/grid-row:\s*2;/);
    expect(cssBlock(boardCode, '.pdk__four-slot--right')).toMatch(/grid-column:\s*2;/);
    expect(cssBlock(boardCode, '.pdk__four-slot--right')).toMatch(/grid-row:\s*2;/);
    expect(boardCode).not.toMatch(/grid-row:\s*3/);
    expect(boardCode).not.toMatch(/grid-column:\s*3/);
    expect(cssBlock(boardCode, '.pdk__four-slot')).toContain('min-height: $ftl-card-play4-h;');
    expect(boardCode).not.toContain('pdk__four-center');

    // 叠放与自家出牌
    expect(norm(cssBlock(boardCode, '.pdk__four-slot .pdk__played-slot :deep(.hand)'))).toContain(
      'padding-left: $ftl-card-overlap-play4;',
    );
    expect(norm(cssBlock(boardCode, '.pdk__four-slot .pdk__played-slot :deep(.hand .card)'))).toContain(
      'margin-left: -$ftl-card-overlap-play4;',
    );
    expect(norm(cssBlock(boardCode, '.pdk--four .pdk__my-play :deep(.card + .card)'))).toContain(
      'margin-left: -$ftl-card-overlap-play4;',
    );
    expect(norm(cssBlock(boardCode, '.pdk--four .pdk__action-bar'))).toContain(
      'height: $ftl-size-action-bar-h-four;',
    );

    const levelBlock = cssBlock(boardCode, '.pdk__level');
    expect(levelBlock).toContain('max-width: 240px;');
    expect(levelBlock).toContain('overflow: hidden;');
    expect(levelBlock).toContain('text-overflow: ellipsis;');
    expect(levelBlock).toContain('white-space: nowrap;');
    expect(rawBoard).not.toContain('最小列宽 351');
    expect(seatCode).toMatch(/\.seat--opponent\.seat--hero\.seat--right \.seat__trustee/);
  });

  it('4 人：结算揭示保留 4 人结构；等待发牌不渲染 .pdk__four', () => {
    const revealed = mount(PdkBoard, {
      props: boardProps({
        settlementRevealed: true,
        view: pdkView({
          playerCount: 4,
          cardCounts: [3, 12, 12, 12],
          trustees: [false, false, false, false],
        }),
        seatNames: { 1: '甲', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });
    expect(revealed.find('.pdk__four').exists()).toBe(true);
    expect(revealed.findAll('.pdk__four-slot')).toHaveLength(3);
    const barText = flat(revealed.find('.pdk__bar-center').text());
    expect(barText).toContain('休闲场');
    expect(barText).toContain('底分 15');
    expect(barText).toContain('炸弹 0');
    expect(revealed.find('.pdk__phase-overlay').exists()).toBe(false);

    const waiting = mount(PdkBoard, {
      props: boardProps({
        waitingForDeal: true,
        view: pdkView({
          playerCount: 4,
          cardCounts: [3, 12, 12, 12],
          trustees: [false, false, false, false],
        }),
        seatNames: { 1: '甲', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });
    expect(waiting.find('.pdk__waiting').exists()).toBe(true);
    expect(waiting.find('.pdk__four').exists()).toBe(false);
  });

  it('4 人跟牌：窗口 3（出牌+两次过牌）仍按目标跟牌（提示选 8，不是首出的 3）', async () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({
          playerCount: 4,
          hand: makeCards(3, 8),
          cardCounts: [2, 12, 12, 12],
          trustees: [false, false, false, false],
          canPass: true,
          recentActions: [
            { seat: 2, cards: makeCards(3) },
            { seat: 3, cards: null },
            { seat: 1, cards: null },
          ],
        }),
        seatNames: { 1: '甲', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });

    expect(wrapper.find('.pdk__hint').exists()).toBe(true);
    await wrapper.find('.pdk__hint').trigger('click');
    await wrapper.vm.$nextTick();
    await wrapper.find('.pdk__play').trigger('click');
    expect(wrapper.emitted('play')?.[0]?.[0]).toEqual([{ r: 8, s: 0 }]);
  });

  it('4 人跟牌：手牌全 ≤ 目标 ⇒ 只出现「不出」（窗口坏掉会误出牌）', () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({
          playerCount: 4,
          hand: makeCards(3, 4),
          cardCounts: [2, 12, 12, 12],
          trustees: [false, false, false, false],
          canPass: true,
          recentActions: [
            { seat: 2, cards: makeCards(8) },
            { seat: 3, cards: null },
            { seat: 1, cards: null },
          ],
        }),
        seatNames: { 1: '甲', 2: '乙', 3: '丁' },
        balances: [null, null, null, null],
      }),
    });

    expect(wrapper.find('.pdk__pass').exists()).toBe(true);
    expect(wrapper.find('.pdk__play').exists(), '无解时不得出现出牌').toBe(false);
    expect(wrapper.find('.pdk__hint').exists(), '无解时不得出现提示').toBe(false);
  });

  it('动作栏：首出不可过（无「不出」）；跟牌 canPass=true 时有「不出」', () => {
    const lead = mount(PdkBoard, { props: boardProps() });
    expect(lead.find('.pdk__pass').exists()).toBe(false);
    expect(lead.find('.pdk__play').exists()).toBe(true);

    const follow = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({ canPass: true, recentActions: [{ seat: 1, cards: makeCards(3) }] }),
      }),
    });
    expect(follow.find('.pdk__pass').exists()).toBe(true);
  });

  it('出牌/不出上抛：选中一张合法单张 → play；点不出 → pass', async () => {
    const wrapper = mount(PdkBoard, { props: boardProps() });
    await wrapper.find('.pdk__me .card').trigger('click');
    await wrapper.vm.$nextTick();
    await wrapper.find('.pdk__play').trigger('click');
    const played = wrapper.emitted('play')?.[0]?.[0] as Card[];
    expect(played).toHaveLength(1);

    const follow = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({ hand: makeCards(5), canPass: true, recentActions: [{ seat: 1, cards: makeCards(3) }] }),
      }),
    });
    await follow.find('.pdk__pass').trigger('click');
    expect(follow.emitted('pass')).toHaveLength(1);
  });

  it('提示：跟单张时选出能压过的最小单张（用 pdkRules，不本地判规则）', async () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({
          hand: makeCards(4, 8),
          canPass: true,
          recentActions: [{ seat: 1, cards: makeCards(3) }],
        }),
      }),
    });
    expect(wrapper.find('.pdk__hint').exists()).toBe(true);
    await wrapper.find('.pdk__hint').trigger('click');
    await wrapper.vm.$nextTick();
    await wrapper.find('.pdk__play').trigger('click');

    const played = wrapper.emitted('play')?.[0]?.[0] as Card[];
    expect(played).toEqual([{ r: 4, s: 0 }]);
  });

  it('提示：窗口 = [对手出牌, 另一对手过牌] 时，跟牌目标仍是那张真牌（过牌不重置目标）', async () => {
    const wrapper = mount(PdkBoard, {
      props: boardProps({
        view: pdkView({
          hand: makeCards(4, 8),
          canPass: true,
          recentActions: [
            { seat: 1, cards: makeCards(3) },
            { seat: 2, cards: null },
          ],
        }),
      }),
    });
    await wrapper.find('.pdk__hint').trigger('click');
    await wrapper.vm.$nextTick();
    await wrapper.find('.pdk__play').trigger('click');
    const played = wrapper.emitted('play')?.[0]?.[0] as Card[];
    expect(played).toEqual([{ r: 4, s: 0 }]);
  });

  it('更多 / 返回大厅上抛；结算揭示时动作按钮让位', async () => {
    const wrapper = mount(PdkBoard, { props: boardProps() });
    await wrapper.find('.pdk__more').trigger('click');
    await wrapper.find('.pdk__back').trigger('click');
    expect(wrapper.emitted('more')).toHaveLength(1);
    expect(wrapper.emitted('leave')).toHaveLength(1);

    const revealed = mount(PdkBoard, {
      props: boardProps({ settlementArrived: true, settlementRevealed: true }),
    });
    expect(revealed.find('.pdk__play').exists()).toBe(false);
  });
});

describe('S6.1：壳对 2/4/5 人的处置', () => {
  let pinia: ReturnType<typeof createPinia>;
  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
  });
  afterEach(() => {
    stopGameSession();
  });

  it('收到 5 人合成 pdk 视图 ⇒ 提示「暂不支持该人数」并回大厅（store 级防御，协议入站不可达）', async () => {
    const socket = new FakeSocket();
    startGameSession(() => socket);
    const auth = useAuthStore();
    auth.enterAsDevUser();
    auth.navigate('table');
    const store = useGameStore();

    store.applySnapshot(
      pdkView({
        playerCount: 5 as unknown as PdkPlayerView['playerCount'],
        hand: makeCards(3, 4, 5),
        cardCounts: [3, 12, 12, 12, 12],
        trustees: [false, false, false, false, false],
      }),
    );
    const wrapper = mount(TablePage, { global: { plugins: [pinia] } });
    await flushPromises();

    expect(store.view, '不支持的人数必须复位（不渲染成 3 人桌）').toBeNull();
    expect(auth.page).toBe('lobby');
    expect(wrapper.text()).toContain('当前客户端暂不支持该人数的跑得快');
    const leaves = socket.emittedOf('room.leave');
    expect(leaves, '退房必须带 roomCode').toHaveLength(1);
    expect(leaves[0]!.env.payload).toEqual({ roomCode: 'PDK1' });
  });

  it('收到 2 人 pdk 视图 ⇒ 正常渲染（不再回大厅）', async () => {
    const socket = new FakeSocket();
    startGameSession(() => socket);
    const auth = useAuthStore();
    auth.enterAsDevUser();
    auth.navigate('table');
    const store = useGameStore();

    store.applySnapshot(
      pdkView({
        playerCount: 2,
        hand: makeCards(3, 4, 5),
        cardCounts: [3, 16],
        trustees: [false, false],
      }),
    );
    const wrapper = mount(TablePage, { global: { plugins: [pinia] } });
    await flushPromises();

    expect(store.view).not.toBeNull();
    expect(auth.page).toBe('table');
    expect(wrapper.findAll('.pdk__seat')).toHaveLength(1);
    expect(socket.emittedOf('room.leave')).toHaveLength(0);
  });

  it('收到 4 人 pdk 视图 ⇒ 正常渲染（紧凑环绕：3 个对手座）', async () => {
    const socket = new FakeSocket();
    startGameSession(() => socket);
    const auth = useAuthStore();
    auth.enterAsDevUser();
    auth.navigate('table');
    const store = useGameStore();

    store.applySnapshot(
      pdkView({
        playerCount: 4,
        hand: makeCards(3, 4, 5),
        cardCounts: [3, 12, 12, 12],
        trustees: [false, false, false, false],
      }),
    );
    const wrapper = mount(TablePage, { global: { plugins: [pinia] } });
    await flushPromises();

    expect(store.view).not.toBeNull();
    expect(auth.page).toBe('table');
    expect(wrapper.findAll('.pdk__seat')).toHaveLength(3);
    expect(wrapper.find('.pdk__seat--top').exists()).toBe(true);
    expect(socket.emittedOf('room.leave')).toHaveLength(0);
  });

  it('金币场：各座仍显示互异余额，不显示底分占位', () => {
    const cases = [
      { playerCount: 2 as const, balances: [1001, 2002], counts: [3, 16], trustees: [false, false], names: { 1: '甲' } },
      { playerCount: 3 as const, balances: [1001, 2002, 3003], counts: [3, 16, 16], trustees: [false, false, false], names: { 1: '甲', 2: '乙' } },
      { playerCount: 4 as const, balances: [1001, 2002, 3003, 4004], counts: [3, 12, 12, 12], trustees: [false, false, false, false], names: { 1: '甲', 2: '乙', 3: '丁' } },
    ];
    for (const c of cases) {
      const w = mount(PdkBoard, {
        props: boardProps({
          balances: c.balances,
          seatNames: c.names,
          view: pdkView({
            playerCount: c.playerCount,
            cardCounts: c.counts,
            trustees: c.trustees,
          }),
        }),
      });
      const coins = w.findAll('.seat__coin-value').map((x) => flat(x.text()));
      expect(coins, `${c.playerCount} 人金币余额数量`).toHaveLength(c.playerCount);
      expect(flat(w.find('.pdk__me-info .seat__coin-value').text()), '我（seat0）').toBe('1001');
      if (c.playerCount === 2) {
        expect(flat(w.find('.pdk__two-opp .seat__coin-value').text()), '2 人对手 seat1').toBe('2002');
      } else if (c.playerCount === 3) {
        expect(
          flat(w.find('.pdk__seat:not(.pdk__seat--right) .seat__coin-value').text()),
          '3 人左座 seat2',
        ).toBe('3003');
        expect(flat(w.find('.pdk__seat--right .seat__coin-value').text()), '3 人右座 seat1').toBe(
          '2002',
        );
      } else {
        expect(
          flat(w.find('.pdk__four-side--left .seat__coin-value').text()),
          '4 人左座 seat3',
        ).toBe('4004');
        expect(
          flat(w.find('.pdk__seat--top .seat__coin-value').text()),
          '4 人对家 seat2',
        ).toBe('3003');
        expect(
          flat(w.find('.pdk__four-side--right .seat__coin-value').text()),
          '4 人右座 seat1',
        ).toBe('2002');
      }
      expect(w.findAll('.seat__score')).toHaveLength(0);
      expect(flat(w.find('.pdk__bar-center').text())).toContain('底分 15');
    }
  });

  it('4 人视图：seat 3 的余额按人数投影显示（不再写死 3 座）', async () => {
    const socket = new FakeSocket();
    startGameSession(() => socket);
    const auth = useAuthStore();
    auth.enterAsDevUser();
    auth.navigate('table');
    const store = useGameStore();

    store.applySnapshot(
      pdkView({
        playerCount: 4,
        hand: makeCards(3, 4, 5),
        cardCounts: [3, 12, 12, 12],
        trustees: [false, false, false, false],
      }),
    );
    store.applyBalances({
      balances: [
        { seat: 0, balance: 100 },
        { seat: 1, balance: 200 },
        { seat: 2, balance: 300 },
        { seat: 3, balance: 9999 },
      ],
    });
    const wrapper = mount(TablePage, { global: { plugins: [pinia] } });
    await flushPromises();

    const values = wrapper.findAll('.seat__coin-value').map((w) => flat(w.text()));
    expect(values).toContain('9999');
  });
});
