import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { computed, nextTick } from 'vue';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_ERMJ_RULES_CONFIG,
  DEFAULT_TUIDAOHU_RULES,
  parseMahjongRules,
  tileType,
  type MahjongClaimOption,
  type MahjongHuInfo,
  type MahjongMeldView,
  type MahjongPlayerView,
  type MahjongRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import MahjongBoard from '../src/components/table/mahjong/MahjongBoard.vue';
import MahjongHub from '../src/components/table/mahjong/MahjongHub.vue';
import MahjongRiver from '../src/components/table/mahjong/MahjongRiver.vue';
import MahjongMeld from '../src/components/table/mahjong/MahjongMeld.vue';
import MahjongSeatChip from '../src/components/table/mahjong/MahjongSeatChip.vue';
import MahjongHandBacks from '../src/components/table/mahjong/MahjongHandBacks.vue';
import MahjongSeatCallout from '../src/components/table/mahjong/MahjongSeatCallout.vue';
import MahjongDecisionTray from '../src/components/table/mahjong/MahjongDecisionTray.vue';
import MahjongPlayActions from '../src/components/table/mahjong/MahjongPlayActions.vue';
import {
  mahjongHudScale,
  mahjongTableLayoutV21,
  type SeatLoadV21,
  type TableInputV21,
} from '../src/game/mahjong-layout-v21';
import { CANVAS_METRICS_KEY, layoutMetrics } from '../src/composables/useLandscapeCanvas';
import {
  SEAT_INFO_CARD_H,
  SEAT_INFO_CARD_W,
  mahjongSeatInfoAnchor,
} from '../src/game/mahjong-info-anchor';
import { stripComments } from './helpers/source-scan';

function tile(s: 0 | 1 | 2, r: number): Tile {
  return { s, r };
}

function view(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'MJ1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 1,
    seat: 0,
    hand: [
      tile(0, 1), tile(0, 1), tile(0, 1), tile(0, 1), tile(0, 2), tile(0, 3),
      tile(0, 4), tile(1, 5), tile(1, 5), tile(1, 6), tile(1, 7), tile(2, 8),
      tile(2, 9),
    ],
    cardCounts: [13, 13, 13, 13],
    trustees: [false, false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 1_700_000_030_000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 0,
    wallCount: 40,
    lackSuits: [0, 1, 2, null],
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    isOut: [false, false, false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: DEFAULT_CHENGDU_RULES,
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}

function props(over: Partial<Record<string, unknown>> = {}) {
  return {
    view: view(),
    mySeat: 0,
    seconds: 15,
    busy: false,
    interactive: true,
    settlementArrived: false,
    settlementRevealed: false,
    waitingForDeal: false,
    roomCode: 'MJ1',
    seatNames: { 1: '甲', 2: '乙', 3: '丙' },
    balances: [12600, 4200, 15500, 8800],
    levelName: '标准场',
    ...over,
  };
}

function hu(seat: number, fan = 1, selfDraw = true): MahjongHuInfo {
  return {
    seat,
    fromSeat: null,
    tile: tile(0, 5),
    fan,
    multiplier: 1,
    items: ['平胡'],
    selfDraw,
  };
}

const PENG_5: MahjongMeldView = {
  kind: 'peng',
  tiles: [tile(0, 5), tile(0, 5), tile(0, 5)],
  fromSeat: 0,
};

type Wrapper = ReturnType<typeof mount>;

function handAll(w: Wrapper) {
  return w.findAll('.mj__hand .mj-tile');
}
function riverOf(w: Wrapper, direction: string) {
  return w.findAllComponents(MahjongRiver).find((r) => r.classes().includes(`mj-river--${direction}`))!;
}
function hubOf(w: Wrapper) {
  return w.findComponent(MahjongHub);
}
function plated(w: Wrapper, side: string) {
  return w.find(`[data-plate="${side}"]`);
}

function loadsFor(v: MahjongPlayerView, mySeat: number): TableInputV21 {
  const seatOf = (_dir: 'top' | 'left' | 'right', seat: number): SeatLoadV21 => ({
    discards: v.discards[seat]?.length ?? 0,
    meldSizes: (v.melds[seat] ?? []).map((m) => m.tiles.length),
    handCount: v.cardCounts[seat] ?? 13,
    drawnSlot: false,
  });
  const selfRevealed = v.revealedHands.find((r) => r.seat === mySeat);
  return {
    self: {
      discards: v.discards[mySeat]?.length ?? 0,
      meldSizes: (v.melds[mySeat] ?? []).map((m) => m.tiles.length),
      handCount: selfRevealed ? selfRevealed.tiles.length : v.hand.length,
      drawnSlot: false,
    },
    top: seatOf('top', (mySeat + 2) % 4),
    left: seatOf('left', (mySeat + 3) % 4),
    right: seatOf('right', (mySeat + 1) % 4),
    tingCount: 0,
  };
}

const boardSrc = readFileSync('src/components/table/mahjong/MahjongBoard.vue', 'utf8');
const boardCode = stripComments(boardSrc);
const boardStyle = [...boardCode.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
  .map((m) => m[1]!)
  .join('\n');

describe('MahjongBoard v21：装配 / 顶栏 / 全屏底', () => {
  it('只靠 props 渲染：顶栏 / 四座位 / 四河 / 手牌 / Hub / 副露层', () => {
    const w = mount(MahjongBoard, { props: props() });
    expect(w.find('.mj').exists()).toBe(true);
    expect(w.find('.mj__bar').exists()).toBe(true);
    expect(w.find('.mj__felt').exists()).toBe(true);
    expect(w.find('.mj__felt').attributes('aria-hidden')).toBe('true');
    expect(w.findAll('.mj__plate')).toHaveLength(4);
    expect(w.findAllComponents(MahjongRiver)).toHaveLength(4);
    expect(w.findAllComponents(MahjongSeatChip)).toHaveLength(4);
    expect(w.findAllComponents(MahjongHub)).toHaveLength(1);
    expect(handAll(w)).toHaveLength(13);
    expect(w.text()).toContain('MJ1');
    expect(w.text()).toContain('底分 1');
  });

  it('二人推倒胡：仅渲染自己与上方对手（无左右家）', async () => {
    const two = view({
      playerCount: 2,
      variant: 'tdh',
      cardCounts: [13, 13],
      trustees: [false, false],
      lackSuits: [null, null],
      melds: [[], []],
      discards: [[], []],
      isOut: [false, false],
      tingSeats: [],
      mahjongRules: DEFAULT_TUIDAOHU_RULES,
      ghostTypes: [34, 35, 36, 37],
    } as Partial<MahjongPlayerView>);
    const w = mount(MahjongBoard, {
      props: props({
        view: two,
        seatNames: { 1: '对手' },
        balances: [1000, 1000],
      }),
    });
    expect(w.findAll('.mj__plate')).toHaveLength(2);
    expect(w.findAll('[data-plate="top"]')).toHaveLength(1);
    expect(w.findAll('[data-plate="left"]')).toHaveLength(0);
    expect(w.findAll('[data-plate="right"]')).toHaveLength(0);
    expect(w.findAllComponents(MahjongRiver)).toHaveLength(2);
    // 2026-12-30：二人场规则摘要含买马/鬼牌（取 twoPlayer 默认；摘要挂在 aria-label + 弹层）
    const aria = w.find('.mj__bar-rules').attributes('aria-label') ?? '';
    expect(aria).toContain('买马 4 张');
    expect(aria).toContain('鬼牌 花牌');
    await w.find('.mj__bar-rules').trigger('click');
    expect(w.text()).toContain('二人场：买马 4 张 · 鬼牌 花牌');
  });

  it('推倒胡 4 人摘要不含二人场买马/鬼牌', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({ variant: 'tdh', mahjongRules: DEFAULT_TUIDAOHU_RULES }),
      }),
    });
    const aria = w.find('.mj__bar-rules').attributes('aria-label') ?? '';
    expect(aria).not.toContain('买马');
  });

  it('顶栏全宽页面层（不用 layout.rects.bar 定宽）+ 紧凑规则摘要 + 点击展开全文弹层', async () => {
    const w = mount(MahjongBoard, { props: props() });
    const bar = w.find('.mj__bar');
    expect(bar.attributes('style') ?? '').not.toContain('width:');
    expect(boardStyle).toMatch(/\.mj__bar\s*\{[^}]*width:\s*100%/);
    const compact = w.find('.mj__bar-rules');
    expect(compact.exists()).toBe(true);
    expect(compact.text()).toBe('规则');
    expect(compact.attributes('aria-label')).toBe(
      '规则：封顶 6 番 · 换三张 · 自摸加底 · 点杠花(放炮) · 命名番表',
    );
    expect(w.find('.mj__rules').exists()).toBe(false);
    await compact.trigger('click');
    expect(w.find('.mj__rules').exists()).toBe(true);
    expect(w.find('.mj__rules').text()).toContain('【基本规则】');
    expect(
      w.find('.mj__rules-close .mj__rules-close-icon').attributes('src'),
      '规则关闭按钮用 icon-close 图标（非 × 字符）',
    ).toBe('/static/ui/icon-close.png');
    expect(w.find('.mj__rules-close').text().trim()).toBe('');
    await w.find('.mj__rules-close').trigger('click');
    expect(w.find('.mj__rules').exists()).toBe(false);
    // 遮罩点击关闭
    await compact.trigger('click');
    await w.find('.mj__rules-mask').trigger('click');
    expect(w.find('.mj__rules').exists()).toBe(false);
  });

  it('绒面/框全屏：无 base offset 内联定位；金色内框 inset 12u；无 stage 深色留边逻辑', () => {
    const w = mount(MahjongBoard, { props: props() });
    const felt = w.find('.mj__felt');
    expect(felt.attributes('style') ?? '').toBe('');
    expect(boardStyle).toMatch(/\.mj__felt\s*\{[^}]*inset:\s*0/);
    expect(boardStyle).toMatch(/\.mj__felt-line\s*\{[^}]*inset:\s*calc\(12px \* var\(--mj-u/);
    expect(boardCode).not.toContain('feltStyle');
    expect(boardCode).not.toContain('1334 * layout.u');
  });

  it('返回按钮 emit leave；托管/更多按钮 emit trustee/more', async () => {
    const w = mount(MahjongBoard, { props: props() });
    expect(
      w.find('.mj__back .mj__back-icon').attributes('src'),
      '返回按钮用 back_arrow.png 图标（非 ‹ 字符）',
    ).toBe('/static/ui/back_arrow.png');
    expect(w.find('.mj__back').text().trim()).toBe('');
    await w.find('.mj__back').trigger('click');
    expect(w.emitted('leave')).toHaveLength(1);
    await w.find('.mj__trustee').trigger('click');
    expect(w.emitted('trustee')?.[0]).toEqual([true]);
    await w.find('.mj__more').trigger('click');
    expect(w.emitted('more')).toHaveLength(1);
  });
});

describe('MahjongBoard v21：布局接线（座位牌 / 角标 / 河 / 副露层 / 牌背）', () => {
  it('座位牌四矩形用 v21 layout + 保留 activeLevel/winner/isOut', () => {
    const w = mount(MahjongBoard, { props: props() });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    for (const [side, rect] of Object.entries(layout.seatPlates)) {
      const el = plated(w, side);
      expect(el.exists(), `plate ${side}`).toBe(true);
      const style = el.attributes('style') ?? '';
      expect(style).toContain(`left: ${rect.left}px`);
      expect(style).toContain(`top: ${rect.top}px`);
      expect(style).toContain(`width: ${rect.width}px`);
      expect(style).toContain(`height: ${rect.height}px`);
    }
    const chips = w.findAllComponents(MahjongSeatChip);
    const top = chips.find((c) => c.props('name') === '乙')!;
    expect(top.props('activeLevel')).toBeNull();
    expect(top.props('balance')).toBe(15500);
    expect(chips.find((c) => c.props('name') === '我')!.props('activeLevel')).toBe('strong');
    expect(chips.find((c) => c.props('name') === '我')!.props('isMe')).toBe(true);
  });

  it('角标四槽：缺右上 / 状态右下 / 庄左上 / 托左下；胡×N>听 不再吞庄/托', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          huInfos: [hu(1, 2), hu(1, 4)],
          tingSeats: [2],
          trustees: [false, false, true, true],
          dealerSeat: 3,
          lackSuits: [0, 1, null, null],
        }),
      }),
    });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    // seat 1 是右家：缺筒（单字色块）+ 胡×2
    const rightLack = w.find('[data-badge="right-lack"]');
    expect(rightLack.exists()).toBe(true);
    expect(rightLack.text()).toBe('筒');
    expect(rightLack.attributes('style')).toContain(`left: ${layout.cornerBadges.right.lack.left}px`);
    expect(rightLack.attributes('style')).toContain(`top: ${layout.cornerBadges.right.lack.top}px`);
    const rightStatus = w.find('[data-badge="right-status"]');
    expect(rightStatus.text()).toBe('胡×2');
    expect(rightStatus.attributes('style')).toContain(`left: ${layout.cornerBadges.right.status.left}px`);
    expect(rightStatus.attributes('style')).toContain(`top: ${layout.cornerBadges.right.status.top}px`);
    // seat 2 是对家：听 + 托（独立槽同时显示）
    expect(w.find('[data-badge="top-status"]').text()).toBe('听');
    expect(w.find('[data-badge="top-trustee"]').text()).toBe('托');
    expect(w.find('[data-badge="top-trustee"]').attributes('style')).toContain(
      `left: ${layout.cornerBadges.top.trustee.left}px`,
    );
    // seat 3 是左家：托 + 庄（独立槽同时显示，不再被吞）
    expect(w.find('[data-badge="left-trustee"]').text()).toBe('托');
    expect(w.find('[data-badge="left-dealer"]').text()).toBe('庄');
    expect(w.find('[data-badge="left-dealer"]').attributes('style')).toContain(
      `left: ${layout.cornerBadges.left.dealer.left}px`,
    );
    expect(w.find('[data-badge="left-status"]').exists()).toBe(false);
    // 自家：缺万（单字色块）；无状态/庄/托
    expect(w.find('[data-badge="self-lack"]').text()).toBe('万');
    expect(w.find('[data-badge="self-status"]').exists()).toBe(false);
    expect(w.find('[data-badge="self-dealer"]').exists()).toBe(false);
    expect(w.find('[data-badge="self-trustee"]').exists()).toBe(false);
    // 无缺（lackSuit null）不渲染缺浮标
    expect(w.find('[data-badge="top-lack"]').exists()).toBe(false);
  });

  it('听牌/座位听在 exchange/lack 门控隐藏；进入 play/claim/rob 第一帧出现', async () => {
    const tingView = (state: MahjongPlayerView['state']) =>
      view({
        state,
        currentPlayer: 0,
        activeSeats: state === 'lack' ? [0] : [0],
        tingTiles: [tile(0, 2), tile(0, 5)],
        tingSeats: [2],
      });
    for (const state of ['exchange', 'lack'] as const) {
      const w = mount(MahjongBoard, { props: props({ view: tingView(state) }) });
      expect(w.find('.mj__ting').exists(), state).toBe(false);
      expect(w.find('.mj__ting-label').exists(), state).toBe(false);
      expect(w.find('[data-badge="top-status"]').exists(), state).toBe(false);
    }
    for (const state of ['play', 'claim', 'rob'] as const) {
      const w = mount(MahjongBoard, { props: props({ view: tingView(state) }) });
      expect(w.find('.mj__ting').exists(), state).toBe(true);
      expect(w.find('.mj__ting-label').text(), state).toBe('听 2 张');
      expect(w.find('[data-badge="top-status"]').text(), state).toBe('听');
      // 听牌带固定 y=568 居中：2 张 = 2*30+2=62，x=667-31=636
      const style = w.find('.mj__ting').attributes('style') ?? '';
      expect(style).toContain('left: 636px');
      expect(style).toContain('top: 568px');
    }
  });

  it('牌河固定环：四河 rect/cols/rows/tile 尺寸来自 v21；不传 melds/revealed 给 River', () => {
    const w = mount(MahjongBoard, { props: props() });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    for (const [dir, river] of [
      ['my', layout.rivers.own],
      ['top', layout.rivers.top],
      ['left', layout.rivers.left],
      ['right', layout.rivers.right],
    ] as const) {
      const comp = riverOf(w, dir);
      expect(comp.props('cols'), dir).toBe(river.cols);
      expect(comp.props('rows'), dir).toBe(river.rows);
      expect(comp.props('tileW'), dir).toBe(river.tileW);
      expect(comp.props('tileH'), dir).toBe(river.tileH);
      expect(comp.props('gap'), dir).toBe(river.gap);
      expect(comp.attributes('style') ?? '', dir).toContain(`left: ${river.rect.left}px`);
      expect(Object.keys(comp.props()), dir).not.toContain('melds');
      expect(Object.keys(comp.props()), dir).not.toContain('revealed');
      expect(Object.keys(comp.props()), dir).not.toContain('meldAxis');
    }
  });

  it('副露改 Board 兄弟层：四座按 layout.melds rect 渲染，props 尺寸取布局值（含左右竖列 0.65）', () => {
    const melds: MahjongMeldView[][] = [
      [PENG_5],
      [],
      [{ kind: 'gang', tiles: [tile(0, 6), tile(0, 6), tile(0, 6), tile(0, 6)] }],
      [{ kind: 'angang', tiles: [tile(1, 3), tile(1, 3), tile(1, 3), tile(1, 3)] }],
    ];
    const w = mount(MahjongBoard, { props: props({ view: view({ melds }) }) });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view({ melds }), 0));
    expect(w.findAll('.mj__meld-layer')).toHaveLength(3);
    for (const [side, seat] of [
      ['self', 0],
      ['top', 2],
      ['left', 3],
    ] as const) {
      const layer = w.find(`[data-meld-layer="${side}"]`);
      expect(layer.exists(), side).toBe(true);
      const ml = layout.melds[side];
      const style = layer.attributes('style') ?? '';
      expect(style, side).toContain(`left: ${ml.rect.left}px`);
      expect(style, side).toContain(`top: ${ml.rect.top}px`);
      expect(style, side).toContain(`width: ${ml.rect.width}px`);
      expect(style, side).toContain(`height: ${ml.rect.height}px`);
      const meld = layer.findComponent(MahjongMeld);
      expect(meld.props('tileW'), side).toBe(ml.tileW);
      expect(meld.props('tileH'), side).toBe(ml.tileH);
      expect(meld.props('overlap'), side).toBe(ml.overlap);
      expect(meld.props('meld').tiles.length, String(seat)).toBeGreaterThan(0);
      expect(meld.props('vertical'), side).toBe(side === 'left');
    }
    // 右家有副露但自家人是 seat0，右家=seat1 无副露 → 不渲染空层
    expect(w.find('[data-meld-layer="right"]').exists()).toBe(false);
  });

  it('跨座副露 pop 隔离：新增副露只在对应座层播 pop', async () => {
    const meld: MahjongMeldView = { kind: 'peng', tiles: [tile(0, 1), tile(0, 1), tile(0, 1)] };
    const w = mount(MahjongBoard, { props: props({ view: view({ melds: [[], [], [meld], []] }) }) });
    expect(w.findAll('.anim-meld-pop')).toHaveLength(0);
    await w.setProps({ view: view({ version: 2, melds: [[], [], [meld], [meld]] }) });
    await nextTick();
    expect(w.find('[data-meld-layer="left"] .anim-meld-pop').exists()).toBe(true);
    expect(w.find('[data-meld-layer="top"] .anim-meld-pop').exists()).toBe(false);
  });

  it('对手牌背：数量与方向逐座对位；亮牌渲染在各自手牌位且无 dim（不替换河）', () => {
    const w = mount(MahjongBoard, {
      props: props({ view: view({ cardCounts: [14, 10, 7, 0] }) }),
    });
    // me=0: right=1 →10, top=2 →7, left=3 →0
    expect(w.findAll('.mj-backs-slot--right .mj-tile')).toHaveLength(10);
    expect(w.findAll('.mj-backs-slot--top .mj-tile')).toHaveLength(7);
    expect(w.findAll('.mj-backs-slot--left .mj-tile')).toHaveLength(0);
    const normalSide = w.findAllComponents(MahjongHandBacks).find((c) =>
      c.classes().includes('mj-backs-slot--left'),
    )!;
    expect(normalSide.props('revealedCols')).toBe(1);
    expect(normalSide.props('gap')).toBe(0);

    const leftHu = mount(MahjongBoard, {
      props: props({
        view: view({
          isOut: [false, false, false, true],
          discards: [[], [], [], [tile(0, 3), tile(0, 4)]],
          revealedHands: [
            { seat: 3, tiles: [tile(0, 1), tile(1, 2)], huTile: tile(1, 2) },
          ],
        }),
      }),
    });
    const backs = leftHu.findAllComponents(MahjongHandBacks).find((c) =>
      c.classes().includes('mj-backs-slot--left'),
    )!;
    expect(backs.props('revealed')).toMatchObject({
      tiles: [tile(0, 1), tile(1, 2)],
      huTile: tile(1, 2),
    });
    const layoutHu = mahjongTableLayoutV21(
      1334,
      750,
      {
        ...loadsFor(view(), 0),
        left: { discards: 2, meldSizes: [], handCount: 2, drawnSlot: false, revealed: true },
      },
    );
    expect(backs.props('revealedCols')).toBe(2);
    expect(backs.props('gap')).toBe(4);
    expect(backs.props('tileW')).toBeCloseTo(56, 2);
    expect(backs.props('tileH')).toBeCloseTo(45.714, 2);
    expect(backs.attributes('style') ?? '').toContain(`width: ${layoutHu.backs.left.rect.width}px`);
    const cols = leftHu.findAll('.mj-backs-slot--left .mj-backs__col');
    expect(cols).toHaveLength(2);
    expect(cols[0]!.findAll('.mj-tile')).toHaveLength(1);
    expect(cols[1]!.findAll('.mj-tile')).toHaveLength(1);
    expect(backs.classes()).toContain('mj-backs--grid');
    const tiles = leftHu.findAll('.mj-backs-slot--left .mj-tile');
    expect(tiles).toHaveLength(2);
    expect(tiles[0]!.attributes('src')).toContain('/left/wan-1.png');
    expect(tiles.every((t) => !t.classes().includes('mj-tile--dim'))).toBe(true);
    // 牌河仍只画弃牌（2 张），不被亮牌替换
    expect(leftHu.findAll('.mj-river--left .mj-tile')).toHaveLength(2);

    // 对家亮牌也在 backs 槽
    const topHu = mount(MahjongBoard, {
      props: props({
        view: view({
          isOut: [false, false, true, false],
          revealedHands: [
            { seat: 2, tiles: [tile(0, 1), tile(1, 2)], huTile: tile(1, 2) },
          ],
        }),
      }),
    });
    expect(topHu.findAll('.mj-backs-slot--top .mj-tile')).toHaveLength(2);
    const topBacks = topHu.findAllComponents(MahjongHandBacks).find((c) =>
      c.classes().includes('mj-backs-slot--top'),
    )!;
    expect(topBacks.props('revealedCols') ?? 1).toBe(1);
    expect(topHu.findAll('.mj-backs-slot--top .mj-backs__col')).toHaveLength(0);
  });

  it('亮牌翻转 revealNonce：挂载已有亮牌只 seed；新座位亮牌自增并传到 backs', async () => {
    const existing = view({
      isOut: [false, false, false, true],
      revealedHands: [{ seat: 3, tiles: [tile(0, 1)], huTile: tile(0, 1) }],
    });
    const w = mount(MahjongBoard, { props: props({ view: existing }) });
    const left = () =>
      w.findAllComponents(MahjongHandBacks).find((c) => c.classes().includes('mj-backs-slot--left'))!;
    expect(left().props('revealNonce')).toBe(0);
    expect(w.findAll('.anim-reveal-in')).toHaveLength(0);
    await w.setProps({
      view: view({
        version: 2,
        isOut: [false, false, true, true],
        revealedHands: [
          { seat: 3, tiles: [tile(0, 1)], huTile: tile(0, 1) },
          { seat: 2, tiles: [tile(0, 2)], huTile: tile(0, 2) },
        ],
      }),
    });
    await nextTick();
    expect(left().props('revealNonce')).toBe(1);
    expect(w.findAll('.anim-reveal-in').length).toBeGreaterThan(0);
  });

  it('听牌行：cols/tile 尺寸来自 v21；标签挂行左 8u 垂直居中', () => {
    const w = mount(MahjongBoard, {
      props: props({ view: view({ tingTiles: [tile(0, 2), tile(0, 5)], tingSeats: [0], activeSeats: [0] }) }),
    });
    const layout = mahjongTableLayoutV21(1334, 750, {
      ...loadsFor(view(), 0),
      tingCount: 2,
    });
    const ting = w.find('.mj__ting');
    const s = ting.attributes('style') ?? '';
    expect(s).toContain(`left: ${layout.ting.rect.left}px`);
    expect(s).toContain('top: 568px');
    expect(s).toContain(`grid-template-columns: repeat(2, ${layout.ting.tileW}px)`);
    expect(s).toContain(`grid-auto-rows: ${layout.ting.tileH}px`);
    expect(ting.findAll('.mj-tile')).toHaveLength(2);
    const label = w.find('.mj__ting-label');
    expect(label.text()).toBe('听 2 张');
    expect(label.attributes('style')).toContain(`left: ${636 - 8}px`);
  });
});

describe('MahjongBoard v21：手牌实际张数契约与视觉白名单', () => {
  it('13 张无摸牌：手牌宽度/尺寸与 v21 纯函数一致', () => {
    const w = mount(MahjongBoard, { props: props() });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    const hand = w.find('.mj__hand');
    expect(hand.attributes('style')).toContain(`width: ${layout.hand.rect.width}px`);
    expect(hand.attributes('style')).toContain(`--mj-tile-lift: ${layout.hand.lift}px`);
    const first = handAll(w)[0]!;
    expect(first.attributes('style')).toContain(`width: ${layout.hand.tileW}px`);
    expect(first.attributes('style')).toContain(`height: ${layout.hand.tileH}px`);
    expect(w.findAll('.mj__hand-drawn')).toHaveLength(0);
  });

  it('13→14 摸牌：第 14 张独立 drawn 包裹 + 10px 摸牌缝，宽度含 drawnGap', async () => {
    const w = mount(MahjongBoard, { props: props() });
    const hand14 = [...view().hand, tile(2, 1)];
    await w.setProps({
      view: view({ version: 2, hand: hand14, cardCounts: [14, 13, 13, 13] }),
    });
    await nextTick();
    expect(handAll(w)).toHaveLength(14);
    const drawn = w.find('.mj__hand-drawn');
    expect(drawn.exists()).toBe(true);
    expect(drawn.attributes('style')).toContain('margin-left: 10px');
    expect(drawn.attributes('style')).toContain('width: 79.65px');
    const expected = mahjongTableLayoutV21(1334, 750, {
      ...loadsFor(view(), 0),
      self: { ...loadsFor(view(), 0).self, handCount: 14, drawnSlot: true },
    });
    expect(w.find('.mj__hand').attributes('style')).toContain(`width: ${expected.hand.rect.width}px`);
    expect(drawn.find('.mj__hand-drawn-dot').exists()).toBe(true);
  });

  it('直接挂载 14 张快照（无 drawnType）：无摸牌包裹、drawnSlot=false，仍居中 14 张', () => {
    const hand14 = [...view().hand, tile(2, 1)];
    const v = view({ hand: hand14, cardCounts: [14, 13, 13, 13] });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    expect(handAll(w)).toHaveLength(14);
    expect(w.find('.mj__hand-drawn').exists()).toBe(false);
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(v, 0));
    expect(w.find('.mj__hand').attributes('style')).toContain(`width: ${layout.hand.rect.width}px`);
  });

  it('碰后 10 张无摸牌 / 4 副露 1 张：手牌宽度与副露层同帧', () => {
    const hand10 = view().hand.slice(0, 10);
    const afterPengView = view({
      hand: hand10,
      cardCounts: [10, 13, 13, 13],
      melds: [[PENG_5], [], [], []],
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: afterPengView }) });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(afterPengView, 0));
    expect(handAll(w)).toHaveLength(10);
    expect(w.find('.mj__hand-drawn').exists()).toBe(false);
    expect(w.find('.mj__hand').attributes('style')).toContain(
      `left: ${layout.hand.rect.left}px`,
    );
    expect(w.find('[data-meld-layer="self"]').attributes('style')).toContain(
      `left: ${layout.melds.self.rect.left}px`,
    );

    const fourMelds = view({
      hand: [tile(0, 1)],
      cardCounts: [1, 13, 13, 13],
      melds: [
        [
          { kind: 'angang', tiles: [tile(0, 1), tile(0, 1), tile(0, 1), tile(0, 1)] },
          { kind: 'angang', tiles: [tile(0, 2), tile(0, 2), tile(0, 2), tile(0, 2)] },
          { kind: 'angang', tiles: [tile(0, 3), tile(0, 3), tile(0, 3), tile(0, 3)] },
          { kind: 'angang', tiles: [tile(0, 4), tile(0, 4), tile(0, 4), tile(0, 4)] },
        ],
        [],
        [],
        [],
      ],
    });
    const w4 = mount(MahjongBoard, { props: props({ view: fourMelds }) });
    const l4 = mahjongTableLayoutV21(1334, 750, loadsFor(fourMelds, 0));
    expect(handAll(w4)).toHaveLength(1);
    expect(w4.find('.mj__hand').attributes('style')).toContain(`width: ${l4.hand.rect.width}px`);
    expect(w4.find('.mj__hand').attributes('style')).toContain(`left: ${l4.hand.rect.left}px`);
  });

  it('无置灰/无 dim：不可交互手牌与亮牌都没有 disabled/dim 类或 opacity 0.45', async () => {
    const w = mount(MahjongBoard, { props: props({ view: view({ currentPlayer: 1, activeSeats: [1] }) }) });
    expect(w.findAll('.mj-tile--disabled')).toHaveLength(0);
    expect(w.findAll('.mj-tile--dim')).toHaveLength(0);
    const tileSrc = readFileSync('src/components/table/mahjong/MahjongTile.vue', 'utf8');
    expect(tileSrc).not.toContain('mj-tile--disabled');
    expect(tileSrc).not.toContain('mj-tile--dim');
    // 非我回合点击不选中
    await handAll(w)[0]!.trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    expect(w.findAll('.mj-tile--selected')).toHaveLength(0);

    // 自己的亮牌（血战已胡）无 dim
    const revealed = view({
      isOut: [true, false, false, false],
      huInfos: [hu(0)],
      revealedHands: [{ seat: 0, tiles: [tile(0, 1), tile(1, 2)], huTile: tile(0, 1) }],
      activeSeats: [],
    });
    const rw = mount(MahjongBoard, { props: props({ view: revealed }) });
    expect(rw.findAll('.mj__hand .mj-tile')).toHaveLength(2);
    expect(rw.findAll('.mj__hand .mj-tile--dim')).toHaveLength(0);
    expect(rw.html()).not.toContain('dim');
  });

  it('缺门守卫：缺万时非缺门牌 lack-blocked、缺门牌 lack-first；状态提示移入 Hub（无 .mj__hand-hint）', async () => {
    const v = view({
      state: 'play',
      mustDiscardSuit: 0,
      hand: [tile(0, 1), tile(1, 2), tile(2, 3)],
      cardCounts: [3, 13, 13, 13],
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    expect(w.find('.mj__hand-hint').exists()).toBe(false);
    expect(hubOf(w).props('statusText')).toBe('先打完万');
    const tiles = handAll(w);
    expect(tiles[0]!.classes()).toContain('mj__hand-tile--lack-first');
    expect(tiles[1]!.classes()).toContain('mj__hand-tile--lack-blocked');
    expect(tiles[2]!.classes()).toContain('mj__hand-tile--lack-blocked');

    await tiles[1]!.trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    expect(hubOf(w).props('statusText')).toBe('先打完万');
    expect(w.findAll('.mj-tile--selected')).toHaveLength(0);

    await tiles[0]!.trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);
    expect(hubOf(w).props('statusText')).toBe('再点一次出牌');
    expect(boardCode).not.toContain('class="mj__hand-hint"');
    expect(boardStyle).not.toMatch(/\.mj__hand-hint\s*\{/);
    expect(boardStyle).not.toContain('.mj__hand-hint {');
  });

  it('双击缺门牌出牌；双击非缺门牌不出牌', async () => {
    const v = view({
      mustDiscardSuit: 0,
      hand: [tile(0, 1), tile(1, 2)],
      cardCounts: [2, 13, 13, 13],
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    await handAll(w)[1]!.trigger('click');
    await handAll(w)[1]!.trigger('click');
    expect(w.emitted('mahjong')).toBeUndefined();
    await handAll(w)[0]!.trigger('click');
    await handAll(w)[0]!.trigger('click');
    expect(w.emitted('mahjong')?.[0]?.[0]).toEqual({ type: 'discard', tile: tile(0, 1) });
  });

  it('xlch 摸一打一：摸牌 last-draw 金边、其它牌 draw-muted（无 disabled 视觉）；非摸牌点不动', async () => {
    const hand = [...view().hand.slice(0, -1), tile(1, 9)];
    const v = view({
      variant: 'xlch',
      hand,
      cardCounts: [13, 13, 13, 13],
      lastDrawTile: tile(1, 9),
      huInfos: [hu(0)],
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    const tiles = handAll(w);
    expect(tiles).toHaveLength(13);
    const last = w.findAll('.mj__hand-tile--last-draw');
    expect(last).toHaveLength(1);
    expect(last[0]!.attributes('aria-label')).toBe('筒9');
    expect(w.findAll('.mj__hand-tile--draw-muted')).toHaveLength(12);
    expect(w.findAll('.mj-tile--disabled')).toHaveLength(0);
    expect(last[0]!.classes()).not.toContain('mj__hand-tile--draw-muted');
    // 其它牌点击被守卫拦下
    const other = tiles.find((t) => t.attributes('aria-label') === '万2')!;
    await other.trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    // 摸牌可点选中并出牌
    await last[0]!.trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);
  });

  it('xlch 已胡者仍渲染手牌（不双渲染 revealedHands），无 dim', () => {
    const hand = [...view().hand.slice(0, -1), tile(1, 9)];
    const v = view({
      variant: 'xlch',
      hand,
      cardCounts: [13, 13, 13, 13],
      lastDrawTile: tile(1, 9),
      huInfos: [hu(0)],
      revealedHands: [{ seat: 0, tiles: hand, huTile: tile(1, 9) }],
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    expect(handAll(w)).toHaveLength(13);
    expect(w.findAll('.mj__hand .mj-tile--dim')).toHaveLength(0);
  });

  it('长按看牌型弹层：听牌文案随 shownTingTiles 变化；切到 lack 关闭弹层且听牌隐藏', async () => {
    const base = {
      state: 'play' as const,
      currentPlayer: 0,
      activeSeats: [0],
      hand: [tile(0, 1), tile(0, 2), tile(0, 3)],
      cardCounts: [3, 13, 13, 13] as [number, number, number, number],
      tingTiles: [tile(0, 4), tile(0, 5)],
    };
    const w = mount(MahjongBoard, { props: props({ view: view(base) }) });
    await handAll(w)[0]!.trigger('longpress');
    await nextTick();
    const popup = w.find('.mj__hand-hint-popup');
    expect(popup.exists()).toBe(true);
    expect(popup.text()).toContain('听 2 张');
    expect(
      popup.find('.mj__hand-hint-popup__result-icon').attributes('src'),
      '安全提示用 check 图标',
    ).toBe('/pages/table/static/ui/icons/icon-check.png');
    expect(popup.text()).toContain('仍能听牌');
    expect(popup.text()).not.toContain('✓');
    // 同一手牌、tingTiles 清空：弹层保持打开，但听牌行消失（真实驱动 shownTingTiles）
    await w.setProps({ view: view({ ...base, version: 2, tingTiles: [] }) });
    await nextTick();
    expect(w.find('.mj__hand-hint-popup').exists()).toBe(true);
    expect(w.find('.mj__hand-hint-popup__ting').exists()).toBe(false);
    // 切换 lack：phase watch 关闭弹层；即使 view 带 tingTiles 也不渲染听牌带/标签
    const lackView = view({
      state: 'lack',
      activeSeats: [0],
      hand: base.hand,
      cardCounts: base.cardCounts,
      tingTiles: [tile(0, 4)],
    });
    await w.setProps({ view: lackView });
    await nextTick();
    expect(w.find('.mj__hand-hint-popup').exists()).toBe(false);
    expect(w.find('.mj__ting').exists()).toBe(false);
    expect(w.find('.mj__ting-label').exists()).toBe(false);
  });

  it('长按看牌型弹层（警示态）：手牌还有同牌 ⇒ 用 warn 图标与「可能影响听牌」', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'play',
          currentPlayer: 0,
          activeSeats: [0],
          hand: [tile(0, 1), tile(0, 1), tile(0, 2)],
          cardCounts: [3, 13, 13, 13],
          tingTiles: [tile(0, 4)],
        }),
      }),
    });
    await handAll(w)[0]!.trigger('longpress');
    await nextTick();
    const popup = w.find('.mj__hand-hint-popup');
    expect(popup.exists()).toBe(true);
    expect(popup.find('.mj__hand-hint-popup__result-icon').attributes('src')).toBe(
      '/pages/table/static/ui/icons/icon-warn.png',
    );
    expect(popup.text()).toContain('可能影响听牌');
    expect(popup.text()).not.toContain('⚠');
  });

  it('座位高亮与 winner 语义：exchange/lack 我 active strong；ended 赢家 winner', () => {
    const ex = mount(MahjongBoard, {
      props: props({
        view: view({ state: 'exchange', activeSeats: [0], windowId: 'exchange' }),
      }),
    });
    const chips = ex.findAllComponents(MahjongSeatChip);
    const meChip = chips.find((c) => c.props('name') === '我')!;
    expect(meChip.props('activeLevel')).toBe('strong');
    expect(chips.find((c) => c.props('name') === '乙')!.props('activeLevel')).toBeNull();

    const ended = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'ended',
          activeSeats: [],
          isOut: [true, false, true, false],
          huInfos: [hu(0), hu(2)],
        }),
      }),
    });
    const endedChips = ended.findAllComponents(MahjongSeatChip);
    expect(endedChips.find((c) => c.props('name') === '我')!.props('winner')).toBe(true);
    expect(endedChips.find((c) => c.props('name') === '甲')!.props('winner')).toBe(false);
  });
});

describe('MahjongBoard v21：牌河契约（claimed / claimSource / last-discard）保留', () => {
  it('claim 保护来源河最后一张：只渲染 [3万,5万]，最后一枚描边可点', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 0,
          activeSeats: [0],
          windowId: 'claim:0',
          discards: [[tile(0, 5), tile(0, 3), tile(0, 5)], [], [], []],
          melds: [[], [PENG_5], [], []],
          claimsForMe: [{ claim: 'peng', tile: tile(0, 5) }, { claim: 'pass' }],
        }),
      }),
    });
    const tiles = w.findAll('.mj-river--my .mj-tile');
    expect(tiles).toHaveLength(2);
    expect(tiles[0]!.attributes('aria-label')).toBe('万3');
    expect(tiles[1]!.attributes('aria-label')).toBe('万5');
    expect(tiles[1]!.classes()).toContain('mj-river__tile--latest');
    expect(tiles[1]!.classes()).toContain('mj-river__tile--filtered');
    expect(tiles[0]!.classes()).not.toContain('mj-river__tile--filtered');
    const own = riverOf(w, 'my');
    expect(own.props('interactive')).toBe(true);
    expect(own.props('claimSourceIndex')).toBe(1);
    expect(own.props('windowStart')).toBe(0);
    expect(own.props('windowCount')).toBe(2);
    expect(own.props('latestIndex')).toBe(1);
    await tiles[0]!.trigger('click');
    expect(w.emitted('mahjong')).toBeUndefined();
  });

  it('rob 窗口（生产形态 state=claim + windowId=rob:N）：无河牌可点、来源副露高亮', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'rob:1',
          discards: [[tile(0, 5)], [], [tile(0, 3)], []],
          melds: [[], [PENG_5], [], []],
          claimsForMe: [{ claim: 'hu', tile: tile(0, 5) }],
        }),
      }),
    });
    for (const river of w.findAllComponents(MahjongRiver)) {
      expect(river.props('interactive')).toBe(false);
      expect(river.props('claimSourceIndex')).toBeNull();
    }
    const meld = w.find('[data-meld-layer="right"]').findComponent(MahjongMeld);
    expect(meld.props('highlight')).toBe(true);
  });

  it('碰后旧牌不亮；再出 4 万亮新牌', async () => {
    const w = mount(MahjongBoard, {
      props: props({ view: view({ discards: [[tile(0, 5)], [], [], []] }) }),
    });
    expect(w.findAll('.mj-river--my .mj-tile')).toHaveLength(1);
    expect(w.find('.mj-river--my .mj-river__tile--latest').exists()).toBe(true);
    await w.setProps({
      view: view({
        version: 2,
        discards: [[tile(0, 5)], [], [], []],
        melds: [[], [PENG_5], [], []],
      }),
    });
    await nextTick();
    expect(w.findAll('.mj-river--my .mj-tile')).toHaveLength(0);
    await w.setProps({
      view: view({
        version: 3,
        discards: [[tile(0, 5), tile(0, 4)], [], [], []],
        melds: [[], [PENG_5], [], []],
      }),
    });
    await nextTick();
    const tiles = w.findAll('.mj-river--my .mj-tile');
    expect(tiles).toHaveLength(1);
    expect(tiles[0]!.attributes('aria-label')).toBe('万4');
    expect(tiles[0]!.classes()).toContain('mj-river__tile--latest');
  });

  it('peng→addedGang 单组只隐藏 1 张；29 张河 19+N 局部徽标矩形', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          discards: [[tile(0, 5), tile(0, 5)], [], [], []],
          melds: [
            [],
            [{ kind: 'gang', tiles: [tile(0, 5), tile(0, 5), tile(0, 5), tile(0, 5)], fromSeat: 0 }],
            [],
            [],
          ],
        }),
      }),
    });
    expect(w.findAll('.mj-river--my .mj-tile')).toHaveLength(1);

    const many = view({
      discards: [Array.from({ length: 29 }, (_, i) => tile((Math.floor(i / 9) % 3) as 0 | 1 | 2, (i % 9) + 1)), [], [], []],
    });
    const w29 = mount(MahjongBoard, { props: props({ view: many }) });
    const own = riverOf(w29, 'my');
    expect(own.props('windowCount')).toBe(19);
    expect(own.props('badgeCount')).toBe(10);
    expect(w29.findAll('.mj-river--my .mj-tile')).toHaveLength(19);
    expect(w29.find('.mj-river--my .mj-river__badge').text()).toBe('+10');
    const br = own.props('badgeRect') as { left: number; top: number };
    // 局部坐标：第 20 格 (row1 col9) = left 9*(37.168+2), top 56+2
    expect(br.left).toBeCloseTo(9 * (37.168 + 2), 1);
    expect(br.top).toBeCloseTo(56 + 2, 1);
  });
});

describe('MahjongBoard v21：发牌 / Hub / 托管 / z-index', () => {
  it('v1 exchange/lack 挂载播发牌；v5 play 中途挂载不播；摸牌位不带发牌类', async () => {
    const ex = mount(MahjongBoard, {
      props: props({ view: view({ version: 1, state: 'exchange', activeSeats: [0], windowId: 'exchange' }) }),
    });
    expect(ex.findAll('.anim-deal-in-radial').length).toBeGreaterThan(0);
    const lack = mount(MahjongBoard, {
      props: props({ view: view({ version: 1, state: 'lack', activeSeats: [0], windowId: 'lack' }) }),
    });
    expect(lack.findAll('.anim-deal-in-radial').length).toBeGreaterThan(0);
    const mid = mount(MahjongBoard, { props: props({ view: view({ version: 5 }) }) });
    expect(mid.findAll('.anim-deal-in-radial')).toHaveLength(0);

    const small = mount(MahjongBoard, {
      props: props({
        view: view({
          version: 1,
          state: 'exchange',
          activeSeats: [0],
          windowId: 'exchange',
          hand: view().hand.slice(0, 3),
          cardCounts: [3, 13, 13, 13],
        }),
      }),
    });
    expect(small.findAll('.anim-deal-in-radial')).toHaveLength(3);
    await small.setProps({
      view: view({
        version: 2,
        state: 'play',
        currentPlayer: 0,
        activeSeats: [0],
        hand: [...view().hand.slice(0, 3), tile(2, 1)],
        cardCounts: [4, 13, 13, 13],
      }),
    });
    await nextTick();
    const drawn = small.find('.mj__hand-drawn .mj-tile');
    expect(drawn.exists()).toBe(true);
    expect(drawn.classes()).not.toContain('anim-deal-in-radial');
  });

  it('Hub：v21 指针仅 play 指向 currentPlayer；status 反映阶段/等待', () => {
    const w = mount(MahjongBoard, {
      props: props({ view: view({ state: 'play', currentPlayer: 2, activeSeats: [2] }) }),
    });
    expect(hubOf(w).props('pointerDir')).toBe('top');
    expect(hubOf(w).props('statusText')).toBe('等待出牌');
    const mine = mount(MahjongBoard, {
      props: props({ view: view({ state: 'play', currentPlayer: 0, activeSeats: [0] }) }),
    });
    expect(hubOf(mine).props('pointerDir')).toBe('self');
    expect(hubOf(mine).props('statusText')).toBe('请出牌');
    for (const state of ['claim', 'rob', 'exchange', 'lack', 'ended'] as const) {
      const st = mount(MahjongBoard, { props: props({ view: view({ state, activeSeats: state === 'ended' ? [] : [0] }) }) });
      expect(hubOf(st).props('pointerDir'), state).toBeNull();
    }
  });

  it('血战结束文案：荒庄/已胡N家；xlch 牌墙摸完/荒庄', () => {
    const xzddPlain = mount(MahjongBoard, {
      props: props({ view: view({ variant: 'xzdd', state: 'ended', activeSeats: [] }) }),
    });
    expect(hubOf(xzddPlain).props('statusText')).toBe('本局结束');
    const xzddHu = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd',
          state: 'ended',
          activeSeats: [],
          isOut: [true, false, true, false],
          huInfos: [hu(0), hu(2)],
        }),
      }),
    });
    expect(hubOf(xzddHu).props('statusText')).toBe('已胡2家');
    const xlchHu = mount(MahjongBoard, {
      props: props({
        view: view({ variant: 'xlch', state: 'ended', activeSeats: [], huInfos: [hu(0)] }),
      }),
    });
    expect(hubOf(xlchHu).props('statusText')).toBe('牌墙摸完');
    const xlchNone = mount(MahjongBoard, {
      props: props({ view: view({ variant: 'xlch', state: 'ended', activeSeats: [], huInfos: [] }) }),
    });
    expect(hubOf(xlchNone).props('statusText')).toBe('荒庄');
  });

  it('托管：遮罩存在，取消按钮 emit trustee(false)；遮罩 z-index 6', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({ trustees: [true, false, false, false] }),
      }),
    });
    expect(w.find('.mj__trustee-mask').exists()).toBe(true);
    const maskRule = /\.mj__trustee-mask\s*\{([^}]*)\}/.exec(boardStyle);
    expect(maskRule?.[1]).toContain('z-index: 6');
    await w.find('.mj__trustee-cancel').trigger('click');
    expect(w.emitted('trustee')?.[0]).toEqual([false]);
  });

  it('源码闸：z-index 分层写在各层 class；无旧 v3 布局引用', () => {
    expect(boardCode).not.toContain('mahjong-layout-v3');
    expect(boardCode).not.toContain('mahjongTableLayoutV3');
    expect(boardStyle).toMatch(/\.mj__felt\s*\{[^}]*z-index:\s*0/);
    expect(boardStyle).toMatch(/\.mj-river-slot\s*\{[^}]*z-index:\s*1/);
    expect(boardStyle).toMatch(/\.mj__meld-layer\s*\{[^}]*z-index:\s*1/);
    expect(boardStyle).toMatch(/\.mj__plate\s*\{[^}]*z-index:\s*2/);
    expect(boardStyle).toMatch(/\.mj__badge\s*\{[^}]*z-index:\s*3/);
    expect(boardStyle).toMatch(/\.mj__ting\s*\{[^}]*z-index:\s*2/);
  });

  it('hu 金光水位：新胡才自增，reduced-motion 不闪，flash-done 清零', async () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = undefined as unknown as typeof window.matchMedia;
    try {
      const w = mount(MahjongBoard, { props: props({ view: view({ huInfos: [] }) }) });
      expect(hubOf(w).props('flashKey')).toBe(0);
      await w.setProps({ view: view({ version: 2, huInfos: [hu(0)] }) });
      await nextTick();
      expect(hubOf(w).props('flashKey')).toBe(1);
      hubOf(w).vm.$emit('flash-done');
      await nextTick();
      expect(hubOf(w).props('flashKey')).toBe(0);
      await w.setProps({ view: view({ version: 3, huInfos: [hu(0)] }) });
      await nextTick();
      expect(hubOf(w).props('flashKey')).toBe(0);
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});

describe('MahjongBoard v21：DecisionTray / PlayActions 操作区（Task 4）', () => {
  function trayTexts(w: Wrapper) {
    return w.findAll('.mj-tray__btn').map((b) => b.text());
  }

  it('play 我回合：未选且无胡/杠/报听不显示操作条；选一张后出现可出牌 emit discard；取消选中隐藏；busy 禁用', async () => {
    const w = mount(MahjongBoard, { props: props() });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    expect(w.find('.mj-tray').exists()).toBe(false);
    expect(w.find('.mj-play').exists()).toBe(false);

    const wan1 = handAll(w).find((t) => t.attributes('aria-label') === '万1')!;
    await wan1.trigger('click');
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);
    const play = w.find('.mj-play');
    expect(play.exists()).toBe(true);
    const playStyle = play.attributes('style') ?? '';
    expect(playStyle).toContain(`left: ${layout.playBar.left}px`);
    expect(playStyle).toContain(`top: ${layout.playBar.top}px`);
    expect(playStyle).toContain(`width: ${layout.playBar.width}px`);
    expect(playStyle).toContain(`height: ${layout.playBar.height}px`);
    const discard = w.find('.mj-play__discard');
    expect(discard.exists()).toBe(true);
    expect(discard.attributes('disabled')).toBeUndefined();
    await discard.trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      { type: 'discard', tile: tile(0, 1) },
      'turn:1',
    ]);

    // 取消选中（>400ms 后再点同牌）→ 操作条隐藏
    const w2 = mount(MahjongBoard, { props: props() });
    await handAll(w2).find((t) => t.attributes('aria-label') === '万1')!.trigger('click');
    expect(w2.find('.mj-play').exists()).toBe(true);
    const nowSpy = vi.spyOn(Date, 'now');
    try {
      nowSpy.mockReturnValue(Date.now() + 1000);
      await handAll(w2).find((t) => t.attributes('aria-label') === '万1')!.trigger('click');
      expect(w2.findAll('.mj-tile--selected')).toHaveLength(0);
      expect(w2.find('.mj-play').exists()).toBe(false);
    } finally {
      nowSpy.mockRestore();
    }

    const busy = mount(MahjongBoard, { props: props({ busy: true }) });
    const busyWan = handAll(busy).find((t) => t.attributes('aria-label') === '万1')!;
    await busyWan.trigger('click');
    expect(busy.find('.mj-play').exists()).toBe(true);
    expect(busy.find('.mj-play__discard').attributes('disabled')).toBeDefined();
    await busy.find('.mj-play__discard').trigger('click');
    expect(busy.emitted('mahjong')).toBeUndefined();
  });

  it('play 胡/杠：未选牌即显示操作条（出牌禁用占位，顺序 胡/杠/出牌）；胡 emit selfDrawHu；单杠 emit concealedGang/addedGang；多杠展开牌面列表；选中后出牌启用', async () => {
    const huView = view({
      claimsForMe: [
        { claim: 'hu', tile: tile(0, 5), fan: 2 },
        { claim: 'gang', tile: tile(0, 1) },
      ],
      currentPlayer: 0,
      activeSeats: [0],
    });
    const hu = mount(MahjongBoard, { props: props({ view: huView }) });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(huView, 0));
    const bar = hu.find('.mj-play');
    expect(bar.exists()).toBe(true);
    expect(bar.attributes('style')).toContain(`left: ${layout.playBar.left}px`);
    expect(bar.attributes('style')).toContain(`top: ${layout.playBar.top}px`);
    expect(hu.find('[data-slot="hu"]').exists()).toBe(true);
    expect(hu.find('[data-slot="gang"]').exists()).toBe(true);
    expect(hu.find('[data-slot="hu"]').attributes('style')).toBeUndefined();
    expect(hu.find('[data-slot="gang"]').attributes('style')).toBeUndefined();
    expect(hu.findAll('.mj-play__btn').map((b) => b.text())).toEqual(['胡', '杠', '出牌']);
    expect(hu.find('.mj-play__discard').attributes('disabled')).toBeDefined();
    await hu.find('.mj-play__slot-action--hu').trigger('click');
    expect(hu.emitted('mahjong')?.[0]).toEqual([{ type: 'selfDrawHu' }, 'turn:1']);
    await hu.find('.mj-play__slot-action--gang').trigger('click');
    expect(hu.emitted('mahjong')?.[1]).toEqual([
      { type: 'concealedGang', tile: tile(0, 1) },
      'turn:1',
    ]);
    // 选中 1 张后出牌启用
    await handAll(hu).find((t) => t.attributes('aria-label') === '万1')!.trigger('click');
    expect(hu.find('.mj-play__discard').attributes('disabled')).toBeUndefined();

    const multi = mount(MahjongBoard, {
      props: props({
        view: view({
          claimsForMe: [
            { claim: 'gang', tile: tile(0, 1) },
            { claim: 'gang', tile: tile(1, 5) },
          ],
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    const gangBtn = multi.find('.mj-play__slot-action--gang');
    expect(gangBtn.text()).toContain('2');
    await gangBtn.trigger('click');
    const items = multi.findAll('.mj-play__gang-item');
    expect(items.map((i) => i.text())).toEqual(['1万', '5筒']);
    await items[1]!.trigger('click');
    expect(multi.emitted('mahjong')?.[0]).toEqual([
      { type: 'addedGang', tile: tile(1, 5) },
      'turn:1',
    ]);
  });

  it('claim：按 server options 渲染 胡/杠/碰/过；点击 emit claim/pass 带 windowId；隐藏出牌按钮', async () => {
    const claims: MahjongClaimOption[] = [
      { claim: 'hu', tile: tile(0, 5), fan: 1 },
      { claim: 'gang', tile: tile(0, 5) },
      { claim: 'peng', tile: tile(0, 5) },
      { claim: 'pass' },
    ];
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'claim:1',
          claimsForMe: claims,
        }),
      }),
    });
    expect(w.find('.mj-play').exists()).toBe(false);
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    const tray = w.find('.mj-tray');
    expect(tray.exists()).toBe(true);
    expect(tray.attributes('style')).toContain(`left: ${layout.prompt.left}px`);
    expect(tray.attributes('style')).toContain(`top: ${layout.prompt.top}px`);
    expect(tray.attributes('style')).toContain(`width: ${layout.prompt.width}px`);
    expect(tray.attributes('style')).toContain(`height: ${layout.prompt.height}px`);
    expect(w.find('.mj-tray__caption').text()).toBe('甲 打出 万5 · 请响应');
    expect(trayTexts(w)).toEqual(['胡', '杠', '碰', '过']);
    await w.findAll('.mj-tray__btn')[2]!.trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      { type: 'claim', claim: 'peng' },
      'claim:1',
    ]);
    await w.findAll('.mj-tray__btn')[3]!.trigger('click');
    expect(w.emitted('mahjong')?.[1]).toEqual([
      { type: 'claim', claim: 'pass' },
      'claim:1',
    ]);
  });

  it('claim 强制胡（options 只有 hu）：不渲染过', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'claim:1',
          claimsForMe: [{ claim: 'hu', tile: tile(0, 5) }],
        }),
      }),
    });
    expect(trayTexts(w)).toEqual(['胡']);
    expect(w.findAll('button').some((b) => b.text() === '过')).toBe(false);
  });

  it('claim 来源牌点击 toggle 过滤选项（点旧牌无效）', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 0,
          activeSeats: [0],
          windowId: 'claim:0',
          discards: [[tile(0, 5), tile(0, 3), tile(0, 5)], [], [], []],
          melds: [[], [PENG_5], [], []],
          claimsForMe: [
            { claim: 'peng', tile: tile(0, 5) },
            { claim: 'peng', tile: tile(1, 2) }, // 不同牌型（合成）：来源点击应被过滤
            { claim: 'pass' },
          ],
        }),
      }),
    });
    expect(trayTexts(w)).toEqual(['碰', '碰', '过']);
    const tiles = w.findAll('.mj-river--my .mj-tile');
    await tiles[0]!.trigger('click'); // 旧牌
    expect(trayTexts(w)).toEqual(['碰', '碰', '过']);
    await tiles[1]!.trigger('click'); // 来源：过滤不同牌型但保留「过」（D10）
    expect(trayTexts(w)).toEqual(['碰', '过']);
    await tiles[1]!.trigger('click');
    expect(trayTexts(w)).toEqual(['碰', '碰', '过']);
  });

  it('rob 生产形态（state=claim + windowId=rob:N）：抢杠文案 + 来源副露高亮 + 无出牌/无过', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'rob:1',
          discards: [[tile(0, 5)], [], [tile(0, 3)], []],
          melds: [[], [PENG_5], [], []],
          claimsForMe: [{ claim: 'hu', tile: tile(0, 5) }],
        }),
      }),
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--rob');
    expect(w.find('.mj-tray__caption').text()).toBe('抢杠胡 · 来自 甲 的杠牌');
    expect(trayTexts(w)).toEqual(['胡']);
    expect(w.find('.mj-play').exists()).toBe(false);
    const meld = w.find('[data-meld-layer="right"]').findComponent(MahjongMeld);
    expect(meld.props('highlight')).toBe(true);
    for (const river of w.findAllComponents(MahjongRiver)) {
      expect(river.props('interactive')).toBe(false);
    }
  });

  it('exchange 选择：选 3 张同花后可确认，emit exchange（带 windowId）', async () => {
    const hand = [
      tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4), tile(0, 5),
      tile(1, 1), tile(1, 2), tile(1, 3), tile(1, 4),
      tile(2, 1), tile(2, 2), tile(2, 3), tile(2, 4),
    ];
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'exchange',
          activeSeats: [0],
          windowId: 'exchange',
          hand,
          cardCounts: [13, 13, 13, 13],
        }),
      }),
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--exchange');
    expect(w.find('.mj-play').exists()).toBe(false);
    const tiles = handAll(w);
    for (const label of ['万1', '万2', '万3']) {
      const t = tiles.find((x) => x.attributes('aria-label') === label)!;
      await t.trigger('click');
    }
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
    expect(w.find('.mj-tray__confirm').text()).toContain('已选 3/3');
    await w.find('.mj-tray__confirm').trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      {
        type: 'exchange',
        tiles: [tile(0, 1), tile(0, 2), tile(0, 3)],
      },
      'exchange',
    ]);
  });

  it('exchange 等待：我已交（activeSeats 不含我）显示只读等待带 + 手牌锁定', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'exchange',
          activeSeats: [1, 2, 3],
          windowId: 'exchange',
        }),
      }),
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--exchangeWait');
    expect(w.find('.mj-tray__wait').text()).toBe('已提交，等待其他玩家… (已交 1/4)');
    expect(w.findAll('.mj-tray__btn')).toHaveLength(0);
    expect(w.find('.mj-play').exists()).toBe(false);
    await handAll(w)[0]!.trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    expect(w.findAll('.mj-tile--selected')).toHaveLength(0);
  });

  it('lack 选择：首帧即呈现定缺 + exchangeResult 摘要；无字段省略摘要；点击 emit lack', async () => {
    const exchangeResult = {
      direction: 'clockwise' as const,
      myPick: [tile(0, 1), tile(0, 2), tile(0, 3)],
    };
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'lack',
          activeSeats: [0],
          windowId: 'lack',
          lackSuits: [null, null, null, null],
          exchangeResult,
        }),
      }),
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--lack');
    expect(w.find('.mj-tray__summary').text()).toContain('换给下家 · 我的 3 张换出牌');
    expect(w.find('.mj-tray__summary').findAll('.mj-tile')).toHaveLength(3);
    expect(w.find('.mj-tray__summary').classes()).toContain('mj-tray__summary--compact');
    expect(w.findAll('.mj-tray__lack-btn')).toHaveLength(3);
    await w.findAll('.mj-tray__lack-btn')[1]!.trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([{ type: 'lack', suit: 1 }, 'lack']);

    const noSummary = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'lack',
          activeSeats: [0],
          windowId: 'lack',
          lackSuits: [null, null, null, null],
        }),
      }),
    });
    expect(noSummary.find('.mj-tray__summary').exists()).toBe(false);
    expect(noSummary.findAll('.mj-tray__lack-btn')).toHaveLength(3);
  });

  it('lack 等待：已提交显示摘要 + 未定 n/4，手牌锁定无按钮', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'lack',
          activeSeats: [1],
          windowId: 'lack',
          lackSuits: [0, null, null, null],
          exchangeResult: { direction: 'opposite', myPick: [tile(2, 1), tile(2, 2), tile(2, 3)] },
        }),
      }),
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--lackWait');
    expect(w.find('.mj-tray__summary').text()).toContain('换给对家');
    expect(w.find('.mj-tray__wait').text()).toBe('等待其他玩家定缺 (未定 1/4)');
    expect(w.findAll('.mj-tray__lack-btn')).toHaveLength(0);
    await handAll(w)[0]!.trigger('click');
    expect(w.emitted('select')).toBeUndefined();
  });

  it('等待态真值表：play 等待他人 / claim 非我 active / 托管均不渲染决策带与出牌按钮', () => {
    const waitingPlay = mount(MahjongBoard, {
      props: props({
        view: view({ state: 'play', currentPlayer: 1, activeSeats: [1] }),
      }),
    });
    expect(waitingPlay.find('.mj-tray').exists()).toBe(false);
    expect(waitingPlay.find('.mj-play').exists()).toBe(false);

    const waitingClaim = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [2],
          windowId: 'claim:1',
          claimsForMe: [],
        }),
      }),
    });
    expect(waitingClaim.find('.mj-tray').exists()).toBe(false);
    expect(waitingClaim.find('.mj-play').exists()).toBe(false);

    const trustee = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'play',
          currentPlayer: 0,
          activeSeats: [0],
          trustees: [true, false, false, false],
        }),
      }),
    });
    expect(trustee.find('.mj-tray').exists()).toBe(false);
    expect(trustee.find('.mj-play').exists()).toBe(false);
    expect(trustee.find('.mj__trustee-mask').exists()).toBe(true);

    // 托管 + exchange 选择：决策带与托管互斥
    const trusteeEx = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'exchange',
          activeSeats: [0],
          windowId: 'exchange',
          trustees: [true, false, false, false],
        }),
      }),
    });
    expect(trusteeEx.find('.mj-tray').exists()).toBe(false);
    expect(trusteeEx.find('.mj__trustee-mask').exists()).toBe(true);
  });

  it('源码闸：Board 不再引用 MahjongActionBar/.mj-action-bar', () => {
    expect(boardCode).not.toContain('MahjongActionBar');
    expect(boardCode).not.toContain('mj-action-bar');
  });
});

describe('MahjongBoard v21：SeatCallout 事件 / 胡牌张 chip（Task 5）', () => {
  function callout(w: Wrapper, slot: string) {
    return w.find(`.mj-callout--${slot}`);
  }
  function activeMain(w: Wrapper): string | null {
    const el = w.find('.mj-callout__main');
    return el.exists() ? el.text() : null;
  }

  it('新胡事件 FIFO：按座位槽锚点显示（callouts rect），done 后显示下一条；挂载 seed 不补播', async () => {
    const seeded = mount(MahjongBoard, {
      props: props({ view: view({ huInfos: [hu(1, 2)] }) }),
    });
    expect(activeMain(seeded)).toBeNull();
    // 常驻胡牌 chip 仍在
    expect(callout(seeded, 'right').findAll('.mj-callout__chip')).toHaveLength(1);

    const w = mount(MahjongBoard, { props: props({ view: view({ huInfos: [] }) }) });
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    await w.setProps({ view: view({ version: 2, huInfos: [hu(1, 2), hu(2, 3, false)] }) });
    await nextTick();
    expect(activeMain(w)).toBe('自摸');
    // seat1=右家槽
    const right = callout(w, 'right');
    expect(right.attributes('style')).toContain(`left: ${layout.callouts.right.left}px`);
    expect(right.attributes('style')).toContain(`top: ${layout.callouts.right.top}px`);
    expect(right.find('.mj-callout__sub').text()).toBe('2 番');
    expect(callout(w, 'top').find('.mj-callout__main').exists()).toBe(false);
    // done → 第二条（seat2=对家槽；selfDraw=false → 胡）
    right.findComponent(MahjongSeatCallout).vm.$emit('done');
    await nextTick();
    expect(activeMain(w)).toBe('胡');
    expect(callout(w, 'top').attributes('style')).toContain(
      `top: ${layout.callouts.top.top}px`,
    );
    expect(callout(w, 'top').find('.mj-callout__sub').text()).toBe('3 番');
    callout(w, 'top').findComponent(MahjongSeatCallout).vm.$emit('done');
    await nextTick();
    expect(activeMain(w)).toBeNull();
  });

  it('副露事件：新增碰→碰；同座同牌碰→杠→杠；暗杠→下雨；新座同牌直杠→刮风', async () => {
    const pengTop = { kind: 'peng' as const, tiles: [tile(0, 5), tile(0, 5), tile(0, 5)] };
    const gangTop = {
      kind: 'gang' as const,
      tiles: [tile(0, 5), tile(0, 5), tile(0, 5), tile(0, 5)],
    };
    const anGang = {
      kind: 'angang' as const,
      tiles: [tile(1, 2), tile(1, 2), tile(1, 2), tile(1, 2)],
    };
    const directGangLeft = {
      kind: 'gang' as const,
      tiles: [tile(0, 5), tile(0, 5), tile(0, 5), tile(0, 5)],
      fromSeat: 0,
    };
    const leftSeat = 3;
    const topSeatIdx = 2;

    // 碰
    const w1 = mount(MahjongBoard, { props: props({ view: view({ melds: [[], [], [], []] }) }) });
    await w1.setProps({
      view: view({ version: 2, melds: [[], [], [[pengTop][0]!], []] }),
    });
    await nextTick();
    expect(activeMain(w1)).toBe('碰');
    callout(w1, 'top').findComponent(MahjongSeatCallout).vm.$emit('done');
    await nextTick();
    expect(activeMain(w1)).toBeNull();

    // 同座同牌碰 → 杠 = 杠
    const w2 = mount(MahjongBoard, {
      props: props({ view: view({ melds: [[], [], [pengTop], []] }) }),
    });
    await w2.setProps({
      view: view({ version: 2, melds: [[], [], [gangTop], []] }),
    });
    await nextTick();
    expect(activeMain(w2)).toBe('杠');
    callout(w2, 'top').findComponent(MahjongSeatCallout).vm.$emit('done');
    await nextTick();
    expect(activeMain(w2)).toBeNull();

    // 暗杠 → 下雨
    const w3 = mount(MahjongBoard, { props: props({ view: view({ melds: [[], [], [], []] }) }) });
    await w3.setProps({
      view: view({ version: 2, melds: [[], [], [anGang], []] }),
    });
    await nextTick();
    expect(activeMain(w3)).toBe('下雨');
    callout(w3, 'top').findComponent(MahjongSeatCallout).vm.$emit('done');
    await nextTick();

    // 新座同牌直杠（另一座没有碰）→ 刮风
    const w4 = mount(MahjongBoard, {
      props: props({ view: view({ melds: [[], [], [pengTop], []] }) }),
    });
    const melds4: MahjongMeldView[][] = [[], [], [pengTop], []];
    melds4[leftSeat] = [directGangLeft];
    await w4.setProps({ view: view({ version: 2, melds: melds4 }) });
    await nextTick();
    expect(activeMain(w4)).toBe('刮风');
    expect(topSeatIdx).toBe(2);
  });

  it('自家新增副露不弹座位 callout，副露组与弹出动画仍在', async () => {
    const peng = { kind: 'peng' as const, tiles: [tile(0, 5), tile(0, 5), tile(0, 5)] };
    const w = mount(MahjongBoard, { props: props({ view: view({ melds: [[], [], [], []] }) }) });
    await w.setProps({
      view: view({ version: 2, melds: [[peng], [], [], []] }), // seat0 = 我
    });
    await nextTick();
    expect(activeMain(w), '自家副露不弹 callout').toBeNull();
    expect(w.find('.mj__meld-layer[data-meld-layer="self"] .mj__meld-group').exists()).toBe(true);
    expect(
      w.find('.mj__meld-layer[data-meld-layer="self"] .anim-meld-pop').exists(),
      '自家副露弹出动画仍在',
    ).toBe(true);
  });

  it('同一更新自家与对手同时新增副露：只弹对手座位 callout', async () => {
    const peng = { kind: 'peng' as const, tiles: [tile(0, 5), tile(0, 5), tile(0, 5)] };
    const w = mount(MahjongBoard, { props: props({ view: view({ melds: [[], [], [], []] }) }) });
    await w.setProps({
      view: view({ version: 2, melds: [[peng], [], [peng], []] }),
    });
    await nextTick();
    expect(activeMain(w)).toBe('碰');
    expect(w.find('.mj-callout--top .mj-callout__main').exists()).toBe(true);
    expect(w.find('.mj-callout--self .mj-callout__main').exists()).toBe(false);
  });

  it('mySeat=null 时 seat0 新增副露仍弹 callout（不依赖 me.value 的 null→0 缺省）', async () => {
    const peng = { kind: 'peng' as const, tiles: [tile(0, 5), tile(0, 5), tile(0, 5)] };
    const w = mount(MahjongBoard, {
      props: props({ mySeat: null, view: view({ melds: [[], [], [], []] }) }),
    });
    await w.setProps({ view: view({ version: 2, melds: [[peng], [], [], []] }) });
    await nextTick();
    expect(w.find('.mj-callout--self .mj-callout__main').text()).toBe('碰');
  });

  it('挂载时已有副露/胡：只 seed 不补播事件；同座血流多胡逐张 chip', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xlch',
          melds: [[], [], [{ kind: 'peng', tiles: [tile(0, 5), tile(0, 5), tile(0, 5)] }], []],
          huInfos: [hu(0, 1), hu(0, 4)],
        }),
      }),
    });
    expect(activeMain(w)).toBeNull();
    expect(callout(w, 'self').findAll('.mj-callout__chip')).toHaveLength(2);
    expect(callout(w, 'top').findAll('.mj-callout__chip')).toHaveLength(0);

    // 同座第二次胡仍入队
    await w.setProps({
      view: view({
        variant: 'xlch',
        version: 2,
        melds: [[], [], [{ kind: 'peng', tiles: [tile(0, 5), tile(0, 5), tile(0, 5)] }], []],
        huInfos: [hu(0, 1), hu(0, 4), hu(0, 7)],
      }),
    });
    await nextTick();
    expect(activeMain(w)).toBe('自摸');
    expect(callout(w, 'self').find('.mj-callout__sub').text()).toBe('7 番');
  });

  it('reduced-motion：无 animationend 由下一版 view 出队（同版本不出队）；settlementRevealed 清空', async () => {
    const orig = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: true,
      media: q,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      const w = mount(MahjongBoard, { props: props({ view: view({ huInfos: [] }) }) });
      await w.setProps({ view: view({ version: 2, huInfos: [hu(0, 1)] }) });
      await nextTick();
      expect(activeMain(w)).toBe('自摸');
      // 同版本重复下发不出队
      await w.setProps({ view: view({ version: 2, huInfos: [hu(0, 1)] }) });
      await nextTick();
      expect(activeMain(w)).toBe('自摸');
      // 下一版 view 出队
      await w.setProps({ view: view({ version: 3, huInfos: [hu(0, 1)] }) });
      await nextTick();
      expect(activeMain(w)).toBeNull();

      // settlementRevealed 清空当前事件
      await w.setProps({ view: view({ version: 4, huInfos: [hu(1, 2)] }) });
      await nextTick();
      expect(activeMain(w)).toBe('自摸');
      await w.setProps({ settlementRevealed: true });
      await nextTick();
      expect(activeMain(w)).toBeNull();
    } finally {
      window.matchMedia = orig;
    }
  });

  it('自家浮条：row 变体、位于 layout.callouts.self（手牌上方），对手仍 stack', () => {
    const w = mount(MahjongBoard, {
      props: props({ view: view({ huInfos: [hu(0, 1)] }) }),
    });
    const self = callout(w, 'self');
    expect(self.classes()).toContain('mj-callout--row');
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    expect(self.attributes('style')).toContain(`left: ${layout.callouts.self.left}px`);
    expect(self.attributes('style')).toContain(`top: ${layout.callouts.self.top}px`);
    expect(self.attributes('style')).toContain(`width: ${layout.callouts.self.width}px`);
    expect(self.attributes('style')).toContain(`height: ${layout.callouts.self.height}px`);
    const right = callout(w, 'right');
    expect(right.classes()).not.toContain('mj-callout--row');
    expect(right.attributes('style')).toContain(`left: ${layout.callouts.right.left}px`);
  });

  it('自家胡：隐藏自家 status 角标（不回落已报听）；他家胡保留；自家未胡报听仍显示', () => {
    const both = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd',
          huInfos: [hu(0, 1), hu(1, 4), hu(1, 6)],
          declaredTing: [true, false, false, false],
          tingSeats: [0],
        }),
      }),
    });
    expect(both.find('[data-badge="self-status"]').exists()).toBe(false);
    expect(both.find('[data-badge="right-status"]').text()).toBe('胡×2');
    expect(callout(both, 'self').findAll('.mj-callout__chip')).toHaveLength(1);

    const declared = mount(MahjongBoard, {
      props: props({
        view: view({ declaredTing: [true, false, false, false] }),
      }),
    });
    expect(declared.find('[data-badge="self-status"]').text()).toBe('已报听');

    const tingOnly = mount(MahjongBoard, {
      props: props({ view: view({ tingSeats: [0] }) }),
    });
    expect(tingOnly.find('[data-badge="self-status"]').text()).toBe('听');
  });

  it('自家胡信息存在即隐藏听牌带（非 xlch、isOut=false 兜底）；他家胡/无胡时听牌带保留', () => {
    const baseView = {
      variant: 'xzdd' as const,
      state: 'play' as const,
      isOut: [false, false, false, false] as boolean[],
      tingTiles: [tile(0, 2), tile(0, 5)],
    };
    const w = mount(MahjongBoard, {
      props: props({ view: view({ ...baseView, huInfos: [hu(0, 1)] }) }),
    });
    expect(w.find('.mj__ting').exists()).toBe(false);
    expect(w.find('.mj__ting-label').exists()).toBe(false);
    expect(callout(w, 'self').findAll('.mj-callout__chip')).toHaveLength(1);

    const plain = mount(MahjongBoard, {
      props: props({ view: view({ ...baseView }) }),
    });
    expect(plain.find('.mj__ting').exists()).toBe(true);

    const otherHu = mount(MahjongBoard, {
      props: props({ view: view({ ...baseView, huInfos: [hu(1, 4)] }) }),
    });
    expect(otherHu.find('.mj__ting').exists()).toBe(true);
    expect(otherHu.find('[data-badge="right-status"]').text()).toBe('胡');

    const rotHu = mount(MahjongBoard, {
      props: props({
        mySeat: 1,
        view: view({ seat: 1, ...baseView, huInfos: [hu(1, 1)] }),
      }),
    });
    expect(rotHu.find('.mj__ting').exists()).toBe(false);
    expect(rotHu.find('[data-badge="self-status"]').exists()).toBe(false);
    const rotOther = mount(MahjongBoard, {
      props: props({
        mySeat: 1,
        view: view({ seat: 1, ...baseView, huInfos: [hu(0, 4)] }),
      }),
    });
    expect(rotOther.find('.mj__ting').exists()).toBe(true);
    expect(rotOther.find('[data-badge="left-status"]').text()).toBe('胡');
    expect(rotOther.find('[data-badge="self-status"]').exists()).toBe(false);
  });

  it('自家 5 次胡：Board 层 callout 最多 3 张 chip + +N', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xlch',
          huInfos: [hu(0, 1), hu(0, 2), hu(0, 3), hu(0, 4), hu(0, 5)],
        }),
      }),
    });
    const self = callout(w, 'self');
    expect(self.findAll('.mj-callout__chip')).toHaveLength(3);
    expect(self.find('.mj-callout__more').text()).toBe('+2');
  });

  it('托管 + 自家胡：遮罩仍在，自家浮条 row 与胡牌张仍渲染；Board 遮罩保持 z 6', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd',
          trustees: [true, false, false, false],
          huInfos: [hu(0, 1)],
        }),
      }),
    });
    expect(w.find('.mj__trustee-mask').exists()).toBe(true);
    const self = callout(w, 'self');
    expect(self.classes()).toContain('mj-callout--row');
    expect(self.findAll('.mj-callout__chip')).toHaveLength(1);
    expect(boardStyle).toMatch(/\.mj__trustee-mask\s*\{[^}]*z-index:\s*6/);
  });

  it('不再渲染 HuBanner：Board 源码/模板无 MahjongHuBanner；单事件单播', () => {
    expect(boardCode).not.toContain('MahjongHuBanner');
    expect(boardCode).not.toContain('HuBanner');
    const w = mount(MahjongBoard, { props: props({ view: view({ huInfos: [] }) }) });
    return w.setProps({ view: view({ version: 2, huInfos: [hu(0, 1)] }) }).then(async () => {
      await nextTick();
      expect(w.findAll('.mj-callout__main')).toHaveLength(1);
    });
  });
});


describe('MahjongBoard v21：响应式画布接线（生产 layoutMetrics 口径）', () => {
  const r2 = (v: number): number => Math.round(v * 100) / 100;
  function styleNum(w: Wrapper, selector: string, prop: string): number {
    const el = w.find(selector);
    expect(el.exists(), selector).toBe(true);
    const style = el.attributes('style') ?? '';
    const m = style.match(new RegExp(`(?:^|;)\\s*${prop}:\\s*(-?[\\d.]+)px`));
    expect(m, `${selector} ${prop} in ${style}`).not.toBeNull();
    return Number(m![1]);
  }
  const near = (actual: number, expected: number, tol = 0.02): void => {
    expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(tol);
  };

  it('生产 2400×1080（layoutMetrics 设计画布）：u≈1、--mj-u:1、hub scale(1)；样式与 layout 一致', () => {
    const m = layoutMetrics(2400, 1080);
    expect(m.scale).toBeCloseTo(1.44, 6);
    expect(m.width).toBeCloseTo(1666.6666667, 4);
    expect(m.height).toBeCloseTo(750, 6);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const v = view();
    const w = mount(MahjongBoard, {
      props: props({ view: v }),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v, 0));
    expect(layout.u).toBeCloseTo(1, 9);
    expect(layout.designW).toBeCloseTo(m.width, 4);
    expect(layout.designH).toBeCloseTo(m.height, 6);
    const plate = w.find('[data-plate="self"]');
    expect(plate.attributes('style')).toContain(`left: ${layout.seatPlates.self.left}px`);
    expect(plate.attributes('style')).toContain(`width: ${layout.seatPlates.self.width}px`);
    expect(w.find('.mj__hand').attributes('style')).toContain(
      `left: ${layout.hand.rect.left}px`,
    );
    expect(w.find('.mj__hand').attributes('style')).toContain(
      `width: ${layout.hand.rect.width}px`,
    );
    expect(riverOf(w, 'my').attributes('style')).toContain(
      `left: ${layout.rivers.own.rect.left}px`,
    );
    expect(w.find('[data-badge="self-lack"]').attributes('style')).toContain(
      `left: ${layout.cornerBadges.self.lack.left}px`,
    );
    expect(hubOf(w).attributes('style')).toContain('transform: scale(1)');
    expect(w.find('.mj').attributes('style') ?? '').toMatch(/--mj-u:\s*1(?:;|$)/);
  });

  it('宽设计画布（layoutMetrics(844,390)）：左右贴边独立锚点 + 居中 + 与 layout 一致', async () => {
    const m = layoutMetrics(844, 390);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const v = view();
    const w = mount(MahjongBoard, {
      props: props({ view: v }),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    await handAll(w).find((t) => t.attributes('aria-label') === '万1')!.trigger('click');
    const hud = mahjongHudScale(m.scale);
    expect(hud).toBeCloseTo(1.4, 6);
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v, 0), { hudScale: hud });
    expect(layout.u).toBeCloseTo(1, 9);
    expect(layout.hud).toBeCloseTo(1.4, 6);
    const seatW = 64 * hud;
    near(styleNum(w, '[data-plate="left"]', 'left'), 12);
    near(styleNum(w, '[data-plate="right"]', 'left'), r2(m.width - 12 - seatW));
    near(styleNum(w, '[data-plate="right"]', 'width'), r2(seatW));
    near(
      styleNum(w, '[data-plate="right"]', 'left') +
        styleNum(w, '[data-plate="right"]', 'width'),
      m.width - 12,
      0.02,
    );
    const handLeft = styleNum(w, '.mj__hand', 'left');
    const handWidth = styleNum(w, '.mj__hand', 'width');
    near(handLeft + handWidth / 2, m.width / 2);
    const backsTopLeft = styleNum(w, '.mj-backs-slot--top', 'left');
    const backsTopWidth = styleNum(w, '.mj-backs-slot--top', 'width');
    near(backsTopLeft + backsTopWidth / 2, m.width / 2);
    near(styleNum(w, '.mj__hand', 'top'), 618);
    near(styleNum(w, '.mj-river-slot--my', 'left'), layout.rivers.own.rect.left);
    near(styleNum(w, '[data-badge="right-lack"]', 'left'), r2(m.width - 12 - 22 * hud));
    near(styleNum(w, '[data-badge="right-lack"]', 'top'), 330);
    near(styleNum(w, '.mj-play', 'left'), r2(m.width / 2 - 280));
    near(styleNum(w, '.mj-play', 'top'), 441);
    near(styleNum(w, '.mj-play', 'width'), 560);
    near(styleNum(w, '.mj-play', 'height'), 122);
    // 与 layout 返回值一致
    near(styleNum(w, '[data-plate="right"]', 'left'), layout.seatPlates.right.left);
    near(styleNum(w, '.mj__hand', 'left'), layout.hand.rect.left);
    near(styleNum(w, '.mj__hand', 'width'), layout.hand.rect.width);
    near(styleNum(w, '[data-badge="right-lack"]', 'left'), layout.cornerBadges.right.lack.left);
    near(styleNum(w, '[data-badge="right-lack"]', 'top'), layout.cornerBadges.right.lack.top);
    near(styleNum(w, '.mj-play', 'left'), layout.playBar.left);
    near(styleNum(w, '.mj-play', 'top'), layout.playBar.top);
  });

  it('窄画布（layoutMetrics(844,390)，hud=1.4）：信息卡外框同步乘 hud（旧口径只乘 u）', async () => {
    const m = layoutMetrics(844, 390);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const w = mount(MahjongBoard, {
      props: props(),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    const hud = mahjongHudScale(m.scale);
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(view(), 0), { hudScale: hud });
    expect(layout.hud).toBeCloseTo(1.4, 6);
    await w.find('.mj__plate[data-plate="top"]').trigger('click');
    const slot = w.find('.mj-info-slot');
    expect(slot.exists()).toBe(true);
    const style = slot.attributes('style') ?? '';
    const expectedW = r2(SEAT_INFO_CARD_W * layout.u * layout.hud);
    const expectedH = r2(SEAT_INFO_CARD_H * layout.u * layout.hud);
    const width = parseFloat(/width:\s*(-?[\d.]+)px/.exec(style)![1]!);
    const height = parseFloat(/height:\s*(-?[\d.]+)px/.exec(style)![1]!);
    near(width, expectedW);
    near(height, expectedH);
    // 真守卫：必须大于旧的未乘 hud 外框（SEAT_INFO_CARD_W/H × u）
    expect(width).toBeGreaterThan(SEAT_INFO_CARD_W * layout.u + 0.02);
    expect(height).toBeGreaterThan(SEAT_INFO_CARD_H * layout.u + 0.02);
    const anchor = mahjongSeatInfoAnchor(
      layout.seatPlates.top,
      'top',
      expectedW,
      expectedH,
      m.width,
      m.height,
    );
    expect(style).toContain(`left: ${anchor.left}px`);
    expect(style).toContain(`top: ${anchor.top}px`);
  });

  it('高设计画布（layoutMetrics(1024,768)）：顶部/底部独立锚点 + 与 layout 一致', async () => {
    const m = layoutMetrics(1024, 768);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const v = view();
    const w = mount(MahjongBoard, {
      props: props({ view: v }),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    await handAll(w).find((t) => t.attributes('aria-label') === '万1')!.trigger('click');
    const hud = mahjongHudScale(m.scale);
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v, 0), { hudScale: hud });
    expect(layout.u).toBeCloseTo(1, 9);
    near(styleNum(w, '.mj__hand', 'top'), r2(m.height - 132));
    near(styleNum(w, '[data-plate="self"]', 'top'), r2(m.height - 146 - 102 * hud));
    near(styleNum(w, '[data-plate="self"]', 'left'), 12);
    near(styleNum(w, '[data-badge="self-lack"]', 'top'), r2(m.height - 146 - 102 * hud));
    near(styleNum(w, '.mj-play', 'top'), r2(m.height / 2 - 35 + 101));
    near(styleNum(w, '.mj-river-slot--my', 'top'), r2(m.height / 2 - 35 + 109));
    near(styleNum(w, '.mj-callout--self', 'top'), r2(m.height - 182));
    near(styleNum(w, '.mj-callout--self', 'left'), r2(m.width / 2 - 240));
    near(styleNum(w, '.mj-callout--self', 'width'), 480);
    near(styleNum(w, '.mj-callout--self', 'height'), 44);
    const hub = hubOf(w);
    expect(hub.attributes('style')).toContain(`top: ${layout.hub.cy - 80}px`);
    // 与 layout 返回值一致
    near(styleNum(w, '.mj__hand', 'top'), layout.hand.rect.top);
    near(styleNum(w, '[data-plate="self"]', 'top'), layout.seatPlates.self.top);
    near(styleNum(w, '.mj-play', 'top'), layout.playBar.top);
    near(styleNum(w, '.mj-play', 'left'), layout.playBar.left);
    near(styleNum(w, '.mj-callout--self', 'top'), layout.callouts.self.top);
  });

  it('高设计画布居中操作条：胡/杠可用即显示（行内 DOM 顺序），根 style 匹配 layout.playBar', async () => {
    const m = layoutMetrics(1024, 768);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const v = view({
      claimsForMe: [
        { claim: 'hu', tile: tile(0, 5) },
        { claim: 'gang', tile: tile(0, 1) },
      ],
    });
    const w = mount(MahjongBoard, {
      props: props({ view: v }),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    const hud = mahjongHudScale(m.scale);
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v, 0), { hudScale: hud });
    expect(w.find('.mj-play').exists()).toBe(true);
    const hu = w.find('[data-slot="hu"]');
    const gang = w.find('[data-slot="gang"]');
    expect(hu.exists()).toBe(true);
    expect(gang.exists()).toBe(true);
    expect(hu.attributes('style')).toBeUndefined();
    expect(gang.attributes('style')).toBeUndefined();
    expect(w.findAll('.mj-play__btn').map((b) => b.text())).toEqual(['胡', '杠', '出牌']);
    near(styleNum(w, '.mj-play', 'left'), layout.playBar.left);
    near(styleNum(w, '.mj-play', 'top'), layout.playBar.top);
    near(styleNum(w, '.mj-play', 'width'), layout.playBar.width);
    near(styleNum(w, '.mj-play', 'height'), layout.playBar.height);
    near(styleNum(w, '.mj-play', 'left') + styleNum(w, '.mj-play', 'width') / 2, m.width / 2);
  });

  it('宽设计画布决策带（claim）：.mj-tray 居中并匹配 layout.prompt', () => {
    const m = layoutMetrics(844, 390);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const v = view({
      state: 'claim',
      windowId: 'claim:1',
      currentPlayer: 1,
      activeSeats: [0],
      discards: [[], [], [], []],
      claimsForMe: [
        { claim: 'peng', tile: tile(0, 5) },
        { claim: 'pass' },
      ],
    });
    const w = mount(MahjongBoard, {
      props: props({ view: v }),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v, 0));
    const tray = w.find('.mj-tray');
    expect(tray.exists()).toBe(true);
    near(styleNum(w, '.mj-tray', 'left'), layout.prompt.left);
    near(styleNum(w, '.mj-tray', 'top'), layout.prompt.top);
    near(styleNum(w, '.mj-tray', 'width'), layout.prompt.width);
    near(styleNum(w, '.mj-tray', 'height'), layout.prompt.height);
    near(
      styleNum(w, '.mj-tray', 'left') + styleNum(w, '.mj-tray', 'width') / 2,
      m.width / 2,
    );
  });

  it('高设计画布决策带（lack）：.mj-tray 贴底部组上方并匹配 layout.prompt', () => {
    const m = layoutMetrics(1024, 768);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const v = view({
      state: 'lack',
      windowId: 'lack',
      activeSeats: [0, 1, 2, 3],
      lackSuits: [0, 1, 2, null],
      tingTiles: [],
      tingSeats: [],
      discards: [[], [], [], []],
    });
    const w = mount(MahjongBoard, {
      props: props({ view: v }),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v, 0));
    const tray = w.find('.mj-tray');
    expect(tray.exists()).toBe(true);
    near(styleNum(w, '.mj-tray', 'top'), r2(m.height / 2 - 35 + 101));
    near(styleNum(w, '.mj-tray', 'top'), layout.prompt.top);
    near(styleNum(w, '.mj-tray', 'left'), layout.prompt.left);
    near(
      styleNum(w, '.mj-tray', 'left') + styleNum(w, '.mj-tray', 'width') / 2,
      m.width / 2,
    );
  });

  it('安全区设计画布（layoutMetrics(844,390,{left:47})）：不二次吃 inset', () => {
    const m = layoutMetrics(844, 390, { left: 47 });
    expect(m.width).toBeCloseTo(1532.692308, 4);
    const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
    const v = view();
    const w = mount(MahjongBoard, {
      props: props({ view: v }),
      global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
    });
    const hud = mahjongHudScale(m.scale);
    const layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v, 0), { hudScale: hud });
    expect(layout.u).toBeCloseTo(1, 9);
    expect(layout.designW).toBeCloseTo(m.width, 4);
    const seatW = 64 * hud;
    near(styleNum(w, '[data-plate="left"]', 'left'), 12);
    near(styleNum(w, '[data-plate="right"]', 'left'), r2(m.width - 12 - seatW));
    near(styleNum(w, '[data-plate="right"]', 'width'), r2(seatW));
    near(
      styleNum(w, '[data-plate="right"]', 'left') +
        styleNum(w, '[data-plate="right"]', 'width'),
      m.width - 12,
    );
    near(styleNum(w, '.mj__hand', 'left'), layout.hand.rect.left);
  });
});

describe('MahjongBoard v21：代码审查修复回归', () => {
  it('重连首个非空 view（null→含副露/胡）：只 seed 不补播事件/副露 pop，chips 常驻', async () => {
    const w = mount(MahjongBoard, { props: props({ view: null, waitingForDeal: true }) });
    const reconnected = view({
      version: 7,
      melds: [[], [PENG_5], [], []],
      huInfos: [hu(1, 3)],
    });
    await w.setProps({ view: reconnected, waitingForDeal: false });
    await nextTick();
    expect(w.findAll('.mj-callout__main')).toHaveLength(0);
    expect(w.findAll('.anim-meld-pop')).toHaveLength(0);
    expect(w.find('.mj-callout--right').findAll('.mj-callout__chip')).toHaveLength(1);
  });

  it('杠后补牌（lastDrawTile，手牌减少）：drawnSlot=true + 补牌在摸牌位', async () => {
    const w = mount(MahjongBoard, { props: props() });
    const handAfterGang = [
      tile(0, 2), tile(0, 3), tile(0, 4),
      tile(1, 5), tile(1, 5), tile(1, 6), tile(1, 7),
      tile(2, 8), tile(2, 9),
      tile(0, 9), // 杠后补牌
    ];
    const gangMeld: MahjongMeldView = {
      kind: 'angang',
      tiles: [tile(0, 1), tile(0, 1), tile(0, 1), tile(0, 1)],
    };
    const v = view({
      version: 2,
      hand: handAfterGang,
      cardCounts: [10, 13, 13, 13],
      melds: [[gangMeld], [], [], []],
      lastDrawTile: tile(0, 9),
      currentPlayer: 0,
      activeSeats: [0],
    });
    await w.setProps({ view: v });
    await nextTick();
    expect(handAll(w)).toHaveLength(10);
    const drawn = w.find('.mj__hand-drawn');
    expect(drawn.exists()).toBe(true);
    expect(drawn.find('.mj-tile').attributes('aria-label')).toBe('万9');
    expect(drawn.attributes('style')).toContain('margin-left: 10px');
    const layout = mahjongTableLayoutV21(1334, 750, {
      self: { discards: 0, meldSizes: [4], handCount: 10, drawnSlot: true },
      top: { discards: 0, meldSizes: [], handCount: 13, drawnSlot: false },
      left: { discards: 0, meldSizes: [], handCount: 13, drawnSlot: false },
      right: { discards: 0, meldSizes: [], handCount: 13, drawnSlot: false },
      tingCount: 0,
    });
    expect(w.find('.mj__hand').attributes('style')).toContain(`width: ${layout.hand.rect.width}px`);
  });
});

describe('MahjongBoard UI 修复片：四槽角标 / 身份 / 顶栏 / HUD 变量', () => {
  it('默认夹具：庄/缺角标独立、无余额隐藏分数、规则按钮/规则弹层、identity props', async () => {
    const w = mount(MahjongBoard, { props: props({ balances: [null, null, null, null] }) });
    expect(w.find('[data-badge="self-lack"]').text()).toBe('万');
    expect(w.find('[data-badge="self-dealer"]').text()).toBe('庄');
    // 默认无人托管/无人胡听：无 status/trustee 角标
    expect(w.find('[data-badge="self-status"]').exists()).toBe(false);
    expect(w.find('[data-badge="self-trustee"]').exists()).toBe(false);
    // 座位牌只显示头像 + 金币：昵称/分数/内嵌信息行 DOM 均不存在
    expect(w.findAll('.mj-chip__info')).toHaveLength(0);
    expect(w.findAll('.mj-chip__name')).toHaveLength(0);
    expect(w.findAll('.mj-chip__score')).toHaveLength(0);
    const selfChip = w.findAllComponents(MahjongSeatChip).find((c) => c.props('name') === '我')!;
    expect(selfChip.props('side')).toBe('self');
    expect(selfChip.props('relationLabel')).toBe('');
    const rightChip = w.findAllComponents(MahjongSeatChip).find((c) => c.props('name') === '甲')!;
    expect(rightChip.props('side')).toBe('right');
    expect(rightChip.props('relationLabel')).toBe('下家');
    expect(boardCode).not.toMatch(/:relation=/);
    expect(boardCode).not.toContain('relationOf(');
    const rules = w.find('.mj__bar-rules');
    expect(rules.element.tagName).toBe('BUTTON');
    expect(rules.text()).toBe('规则');
    expect(rules.attributes('aria-label')).toContain('规则：封顶 6 番');
    await rules.trigger('click');
    expect(w.find('.mj__rules').exists()).toBe(true);
  });

  it('HUD CSS 变量：844×390/800×450 → 1.4；1334×750 全1（删 widthCap 后窄帧不再钳 1.32531）', () => {
    const styleVar = (style: string, name: string): number => {
      const m = style.match(new RegExp(`${name}\\s*:\\s*([-\\d.]+)`));
      expect(m, `${name} in ${style}`).not.toBeNull();
      return Number(m![1]);
    };
    for (const [vw, vh] of [
      [844, 390],
      [800, 450],
      [1280, 720],
      [1334, 750],
    ] as Array<[number, number]>) {
      const m = layoutMetrics(vw, vh);
      const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
      const w = mount(MahjongBoard, {
        props: props(),
        global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
      });
      const expected = mahjongTableLayoutV21(m.width, m.height, loadsFor(view(), 0), {
        hudScale: mahjongHudScale(m.scale),
      });
      const style = w.find('.mj').attributes('style') ?? '';
      expect(styleVar(style, '--mj-u'), `${vw}x${vh} u`).toBeCloseTo(expected.u, 6);
      expect(styleVar(style, '--mj-hs'), `${vw}x${vh} hs`).toBeCloseTo(expected.hud, 5);
      expect(styleVar(style, '--mj-hs-hub')).toBeCloseTo(Math.min(expected.hud, 1.15), 5);
      expect(styleVar(style, '--mj-hs-tray')).toBeCloseTo(expected.hud, 5);
      expect(styleVar(style, '--mj-hs-lack')).toBeCloseTo(Math.min(expected.hud, 1.2), 5);
      expect(styleVar(style, '--mj-hs-soft')).toBeCloseTo(Math.min(expected.hud, 1.15), 5);
      expect(styleVar(style, '--mj-hs-bar')).toBeCloseTo(Math.min(expected.hud, 1.3), 5);
      if (vw === 800) {
        expect(expected.hud).toBeCloseTo(1.4, 4);
        expect(styleVar(style, '--mj-hs')).toBeCloseTo(1.4, 4);
      }
      if (vw === 1334) expect(expected.hud).toBe(1);
    }
  });

  it('听牌门控拆分：我胡/退场隐藏自己听牌带，他人听角标保留；drawn CSS 存在', () => {
    // xlch 我胡：自己听牌带隐藏，但 top（seat2）听角标保留
    const xlchSelfHu = view({
      variant: 'xlch',
      huInfos: [hu(0)],
      tingTiles: [tile(0, 4), tile(0, 5)],
      tingSeats: [2],
      currentPlayer: 1,
      activeSeats: [1],
    });
    const w1 = mount(MahjongBoard, { props: props({ view: xlchSelfHu }) });
    expect(w1.find('.mj__ting').exists()).toBe(false);
    expect(w1.find('.mj__ting-label').exists()).toBe(false);
    expect(w1.find('[data-badge="top-status"]').text()).toBe('听');
    const l1 = mahjongTableLayoutV21(1334, 750, loadsFor(xlchSelfHu, 0));
    expect(w1.find('.mj__hand').attributes('style')).toContain(`top: ${l1.hand.rect.top}px`);

    // xzdd 我已退场：自己听牌带隐藏，他人听角标保留
    const xzddSelfOut = view({
      variant: 'xzdd',
      isOut: [true, false, false, false],
      tingTiles: [tile(0, 4), tile(0, 5)],
      tingSeats: [2],
      currentPlayer: 1,
      activeSeats: [1],
    });
    const w2 = mount(MahjongBoard, { props: props({ view: xzddSelfOut }) });
    expect(w2.find('.mj__ting').exists()).toBe(false);
    expect(w2.find('[data-badge="top-status"]').text()).toBe('听');
    const l2 = mahjongTableLayoutV21(1334, 750, loadsFor(xzddSelfOut, 0));
    expect(w2.find('.mj__hand').attributes('style')).toContain(`top: ${l2.hand.rect.top}px`);

    // 座位防御门控：isOut 座的 tingSeats 不显示“听”（无胡时无 status）
    const outSeatTing = view({
      variant: 'xzdd',
      isOut: [false, false, true, false],
      tingSeats: [2],
      currentPlayer: 1,
      activeSeats: [1],
    });
    const w3 = mount(MahjongBoard, { props: props({ view: outSeatTing }) });
    expect(w3.find('[data-badge="top-status"]').exists()).toBe(false);

    expect(boardStyle).toMatch(/\.mj__hand-tile--drawn/);
    expect(boardStyle).toMatch(/var\(--mj-hs-soft/);
  });

  it('waitingForDeal / view=null：不渲染规则按钮', () => {
    const w = mount(MahjongBoard, {
      props: props({ view: null, waitingForDeal: true }),
    });
    expect(w.find('.mj__bar-rules').exists()).toBe(false);
  });

  it('Board 向 DecisionTray / PlayActions 传 layout.hud（800×450 现为 1.4）与 barStyle；Callout 不传 hud', () => {
    const claimClaims: MahjongClaimOption[] = [
      { claim: 'hu', tile: tile(0, 5), fan: 1 },
      { claim: 'pass' },
    ];
    for (const [vw, vh] of [
      [800, 450],
      [960, 720],
      [1000, 1000],
      [844, 390],
    ] as Array<[number, number]>) {
      const m = layoutMetrics(vw, vh);
      const metrics = computed(() => ({ width: m.width, height: m.height, scale: m.scale }));
      const playView = view({ claimsForMe: [{ claim: 'hu', tile: tile(0, 5), fan: 1 }] });
      const playLayout = mahjongTableLayoutV21(
        m.width,
        m.height,
        loadsFor(playView, 0),
        { hudScale: mahjongHudScale(m.scale) },
      );
      const play = mount(MahjongBoard, {
        props: props({ view: playView }),
        global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
      });
      const playComp = play.findComponent(MahjongPlayActions);
      expect(playComp.exists(), `${vw}x${vh} play bar exists`).toBe(true);
      expect(playComp.props('hud'), `${vw}x${vh} play hud`).toBeCloseTo(playLayout.hud, 6);
      expect(playComp.props('u'), `${vw}x${vh} play u`).toBeCloseTo(playLayout.u, 6);
      const barStyle = playComp.props('barStyle') as Record<string, string>;
      expect(barStyle.left, `${vw}x${vh} bar left`).toBe(`${playLayout.playBar.left}px`);
      expect(barStyle.top, `${vw}x${vh} bar top`).toBe(`${playLayout.playBar.top}px`);
      expect(barStyle.width, `${vw}x${vh} bar width`).toBe(`${playLayout.playBar.width}px`);
      expect(barStyle.height, `${vw}x${vh} bar height`).toBe(`${playLayout.playBar.height}px`);
      expect('hud' in play.findComponent(MahjongSeatCallout).vm.$props).toBe(false);

      const claimView = view({
        state: 'claim',
        currentPlayer: 1,
        activeSeats: [0],
        windowId: 'claim:1',
        claimsForMe: claimClaims,
      });
      const claimLayout = mahjongTableLayoutV21(
        m.width,
        m.height,
        loadsFor(claimView, 0),
        { hudScale: mahjongHudScale(m.scale) },
      );
      const claim = mount(MahjongBoard, {
        props: props({ view: claimView }),
        global: { provide: { [CANVAS_METRICS_KEY]: metrics } },
      });
      expect(
        claim.findComponent(MahjongDecisionTray).props('hud'),
        `${vw}x${vh} tray hud`,
      ).toBeCloseTo(claimLayout.hud, 6);
      if (vw === 800) {
        expect(claimLayout.hud).toBeCloseTo(1.4, 4);
        expect(claim.findComponent(MahjongDecisionTray).props('hud')).toBeCloseTo(1.4, 4);
      }
    }
  });

  it('mySeat≠0 旋转：方位与 aria-label（昵称/关系/金币）按座位重映射', () => {
    const w = mount(MahjongBoard, {
      props: props({
        mySeat: 1,
        view: view({ seat: 1 }),
        seatNames: { 0: '甲', 2: '乙', 3: '丙' },
      }),
    });
    const plate = (side: string) => w.find(`[data-plate="${side}"]`);
    const aria = (side: string) => plate(side).attributes('aria-label') ?? '';
    expect(w.find('.mj-chip__rel').exists()).toBe(false);
    expect(w.find('.mj-chip__name').exists()).toBe(false);
    expect(w.find('.mj-chip__nameline').exists()).toBe(false);
    // 自家：昵称固定「我」，无关系段
    expect(aria('self')).toContain('我');
    expect(aria('self')).not.toContain('上家');
    expect(aria('self')).not.toContain('下家');
    expect(aria('self')).not.toContain('对家');
    expect(plate('self').classes()).toContain('mj-chip--side-self');
    // me=1：上家=(1+3)%4=0 甲；下家=(1+1)%4=2 乙；对家=(1+2)%4=3 丙
    expect(aria('left')).toContain('甲');
    expect(aria('left')).toContain('上家');
    expect(aria('left')).toContain('金币 12,600');
    expect(plate('left').classes()).toContain('mj-chip--side-left');
    expect(aria('right')).toContain('乙');
    expect(aria('right')).toContain('下家');
    expect(aria('right')).toContain('金币 15,500');
    expect(plate('right').classes()).toContain('mj-chip--side-right');
    expect(aria('top')).toContain('丙');
    expect(aria('top')).toContain('对家');
    expect(aria('top')).toContain('金币 8,800');
    expect(plate('top').classes()).toContain('mj-chip--side-top');
  });
});

describe('MahjongBoard：山西麻将报听展示（sx）', () => {
  const sxRules = {
    ...DEFAULT_CHENGDU_RULES,
    preset: 'shanxi' as const,
    sx: {
      tingMode: 'required' as const,
      lackMode: 'none' as const,
      jiangMode: 'any' as const,
      allowDiscardWin: true,
      allowMultiWin: false,
      allowRobKong: true,
      scoringMode: 'fan' as const,
      baopaiMode: 'none' as const,
      refundGangOnDraw: false,
      drawWallStacks: 7,
      drawWallStacksPerGang: 1,
      dealerMultiplier: 1,
      gangScores: { melded: 1, added: 1, concealed: 2 },
      multipliers: { selfDraw: 2, winAfterKong: 2, robbingKong: 2, haiDi: 2 },
      pointMinSelfDraw: 3,
      pointMinDiscardWin: 6,
      pointSelfDrawMultiplier: 2,
      fanTable: { pingHu: 1, pengPengHu: 2, qiDui: 2, qingYiSe: 4, haoHuaQiDui: 4, yiTiaoLong: 4, qingLong: 8, ziYiSe: 8, shiSanYao: 8 },
    },
  };
  it('declaredTing 座位显示「已报听」徽标；declareTingTiles 渲染报听槽', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'sx',
          mahjongRules: sxRules,
          declaredTing: [true, false, false, false],
          claimsForMe: [],
        }),
      }),
    });
    expect(w.text()).toContain('已报听');
    expect(w.find('[data-slot="ting"]').exists()).toBe(false);

    const w2 = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'sx',
          mahjongRules: sxRules,
          declaredTing: [false, false, false, false],
          declareTingTiles: [tile(0, 2)],
          claimsForMe: [],
        }),
      }),
    });
    expect(w2.find('.mj-play').exists()).toBe(true);
    expect(w2.find('[data-slot="ting"]').exists()).toBe(true);
    expect(w2.find('.mj-play__slot-action--ting').attributes('disabled')).toBeDefined();
    expect(w2.find('.mj-play__discard').attributes('disabled')).toBeDefined();
  });

  it('托管时即使有胡/杠选项或已选牌也不渲染操作条（方案 B 防空断言）', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          trustees: [true, false, false, false],
          claimsForMe: [{ claim: 'hu', tile: tile(0, 5), fan: 1 }],
        }),
      }),
    });
    expect(w.find('.mj-play').exists()).toBe(false);
    const w2 = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'play',
          currentPlayer: 0,
          activeSeats: [0],
          trustees: [true, false, false, false],
        }),
      }),
    });
    await handAll(w2).find((t) => t.attributes('aria-label') === '万1')!.trigger('click');
    expect(w2.find('.mj-play').exists()).toBe(false);
  });
});

describe('红中弃牌兜底与 drawOnly 最小同步（S3）', () => {
  const RED_TILE: Tile = { s: 4, r: 1 };

  function hzDiscardRules(discardable: boolean, exchangeable = false): MahjongRulesConfig {
    const base = DEFAULT_CHENGDU_HZ_RULES;
    const hz = base.hz!;
    return {
      ...base,
      hz: {
        hongzhong: { ...hz.hongzhong, discardable, exchangeable },
        wildcard: { ...hz.wildcard },
        fan: { ...hz.fan },
        other: { ...hz.other },
      },
    };
  }

  function labelOf(w: Wrapper, label: string) {
    const found = handAll(w).find((x) => x.attributes('aria-label') === label);
    expect(found, `缺手牌 ${label}`).toBeTruthy();
    return found!;
  }

  it('xlch_hz 已胡摸红中 discardable=false：红中禁选禁双击、非红中可出、无 draw-muted、金边保留', async () => {
    const hand = [tile(0, 1), tile(0, 2), tile(0, 3), tile(1, 5), { ...RED_TILE }];
    const v = view({
      variant: 'xlch_hz',
      hand,
      cardCounts: [hand.length, 13, 13, 13],
      lastDrawTile: { ...RED_TILE },
      huInfos: [hu(0)],
      mahjongRules: hzDiscardRules(false),
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    const red = labelOf(w, '中');
    await red.trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    await red.trigger('click');
    expect(w.emitted('mahjong')).toBeUndefined();

    const lasts = w.findAll('.mj__hand-tile--last-draw');
    expect(lasts).toHaveLength(1);
    expect(lasts[0]!.attributes('aria-label')).toBe('中');
    expect(w.findAll('.mj__hand-tile--draw-muted')).toHaveLength(0);

    await labelOf(w, '万1').trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);
    const discard = w.find('.mj-play__discard');
    expect(discard.exists()).toBe(true);
    await discard.trigger('click');
    expect(w.emitted('mahjong')?.[0]?.[0]).toEqual({ type: 'discard', tile: tile(0, 1) });
  });

  it('xlch_hz 已胡摸红中 discardable=false 手仅红中：红中兜底可选中并出牌', async () => {
    const hand = [{ ...RED_TILE }, { ...RED_TILE }];
    const v = view({
      variant: 'xlch_hz',
      hand,
      cardCounts: [hand.length, 13, 13, 13],
      lastDrawTile: { ...RED_TILE },
      huInfos: [hu(0)],
      mahjongRules: hzDiscardRules(false),
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    await labelOf(w, '中').trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);
    await w.find('.mj-play__discard').trigger('click');
    expect(w.emitted('mahjong')?.[0]?.[0]).toEqual({ type: 'discard', tile: RED_TILE });
  });

  it('xlch_hz 已胡摸红中 discardable=true：保持 drawOnly（仅刚摸红中可点、有 draw-muted）', async () => {
    const hand = [tile(0, 1), tile(1, 5), { ...RED_TILE }];
    const v = view({
      variant: 'xlch_hz',
      hand,
      cardCounts: [hand.length, 13, 13, 13],
      lastDrawTile: { ...RED_TILE },
      huInfos: [hu(0)],
      mahjongRules: hzDiscardRules(true),
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    expect(w.findAll('.mj__hand-tile--draw-muted')).toHaveLength(2);
    await labelOf(w, '万1').trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    await labelOf(w, '中').trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
  });

  it('普通 play discardable=false：红中点击/双击被拦，非红中双击出牌', async () => {
    const v = view({
      variant: 'xzdd_hz',
      hand: [tile(0, 5), tile(1, 9), { ...RED_TILE }],
      cardCounts: [3, 13, 13, 13],
      mahjongRules: hzDiscardRules(false),
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    const red = labelOf(w, '中');
    await red.trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    await red.trigger('click');
    expect(w.emitted('mahjong')).toBeUndefined();

    const m5 = labelOf(w, '万5');
    await m5.trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
    await m5.trigger('click');
    expect(w.emitted('mahjong')?.[0]?.[0]).toEqual({ type: 'discard', tile: tile(0, 5) });
  });

  it('普通 play discardable=false 手仅红中：红中可点；discardable=true/缺 hz 旧视图不拦', async () => {
    const onlyRed = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          hand: [{ ...RED_TILE }],
          cardCounts: [1, 13, 13, 13],
          mahjongRules: hzDiscardRules(false),
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await labelOf(onlyRed, '中').trigger('click');
    expect(onlyRed.emitted('select')).toHaveLength(1);
    await onlyRed.find('.mj-play__discard').trigger('click');
    expect(onlyRed.emitted('mahjong')?.[0]?.[0]).toEqual({ type: 'discard', tile: RED_TILE });

    const enabled = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          hand: [tile(0, 5), { ...RED_TILE }],
          cardCounts: [2, 13, 13, 13],
          mahjongRules: hzDiscardRules(true),
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await labelOf(enabled, '中').trigger('click');
    expect(enabled.emitted('select')).toHaveLength(1);

    const oldRules = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          hand: [tile(0, 5), { ...RED_TILE }],
          cardCounts: [2, 13, 13, 13],
          mahjongRules: DEFAULT_CHENGDU_RULES,
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await labelOf(oldRules, '中').trigger('click');
    expect(oldRules.emitted('select')).toHaveLength(1);
  });

  it('缺门优先：discardable=false 缺门守卫仍拦截红中并保留原提示', async () => {
    const v = view({
      variant: 'xzdd_hz',
      mustDiscardSuit: 0,
      hand: [tile(0, 1), { ...RED_TILE }],
      cardCounts: [2, 13, 13, 13],
      mahjongRules: hzDiscardRules(false),
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    await labelOf(w, '中').trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    expect(hubOf(w).props('statusText')).toBe('先打完万');
  });

  it('换三张阶段不被红中兜底拦截（门控仅 play；exchangeable=true 允许红中）', async () => {
    const v = view({
      variant: 'xzdd_hz',
      state: 'exchange',
      windowId: 'exchange',
      activeSeats: [0],
      hand: [tile(0, 5), tile(0, 6), { ...RED_TILE }],
      cardCounts: [3, 13, 13, 13],
      mahjongRules: hzDiscardRules(false, true),
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    await labelOf(w, '中').trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);
  });

  it('选中红中后规则切换为 discardable=false：onDiscard 守卫阻止出牌', async () => {
    const base = {
      variant: 'xzdd_hz' as const,
      hand: [tile(0, 5), { ...RED_TILE }],
      cardCounts: [2, 13, 13, 13] as [number, number, number, number],
      currentPlayer: 0,
      activeSeats: [0],
    };
    const w = mount(MahjongBoard, {
      props: props({ view: view({ ...base, version: 1, mahjongRules: hzDiscardRules(true) }) }),
    });
    await labelOf(w, '中').trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);

    await w.setProps({
      view: view({ ...base, version: 2, mahjongRules: hzDiscardRules(false) }),
    });
    await nextTick();
    expect(w.findAll('.mj-tile--selected')).toHaveLength(1);
    await w.find('.mj-play__discard').trigger('click');
    expect(w.emitted('mahjong')).toBeUndefined();
  });

  it('xlch_hz 已胡 discardable=false 摸非红中：保持 drawOnly（仅刚摸可点，红中也禁）', async () => {
    const drawn = tile(1, 9);
    const hand = [tile(0, 5), drawn, { ...RED_TILE }];
    const v = view({
      variant: 'xlch_hz',
      hand,
      cardCounts: [hand.length, 13, 13, 13],
      lastDrawTile: { ...drawn },
      huInfos: [hu(0)],
      mahjongRules: hzDiscardRules(false),
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: props({ view: v }) });
    expect(w.findAll('.mj__hand-tile--draw-muted')).toHaveLength(2);
    const lasts = w.findAll('.mj__hand-tile--last-draw');
    expect(lasts).toHaveLength(1);
    expect(lasts[0]!.attributes('aria-label')).toBe('筒9');
    await labelOf(w, '万5').trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    await labelOf(w, '中').trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    await labelOf(w, '筒9').trigger('click');
    expect(w.emitted('select')).toHaveLength(1);
  });

  it('hz 双门控：preset 非 chengdu_hz 或缺少 hz/hongzhong 时不拦截不抛错', async () => {
    const chengduWithHz = {
      ...DEFAULT_CHENGDU_RULES,
      hz: DEFAULT_CHENGDU_HZ_RULES.hz,
    } as MahjongRulesConfig;
    const wPreset = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          hand: [tile(0, 5), { ...RED_TILE }],
          cardCounts: [2, 13, 13, 13],
          mahjongRules: chengduWithHz,
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await labelOf(wPreset, '中').trigger('click');
    expect(wPreset.emitted('select')).toHaveLength(1);

    const noHzObj = { ...DEFAULT_CHENGDU_HZ_RULES } as { hz?: unknown };
    delete noHzObj.hz;
    const noHz = noHzObj as unknown as MahjongRulesConfig;
    const wNoHz = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          hand: [tile(0, 5), { ...RED_TILE }],
          cardCounts: [2, 13, 13, 13],
          mahjongRules: noHz,
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await labelOf(wNoHz, '中').trigger('click');
    expect(wNoHz.emitted('select')).toHaveLength(1);

    const brokenHz = {
      ...DEFAULT_CHENGDU_HZ_RULES,
      hz: { ...DEFAULT_CHENGDU_HZ_RULES.hz!, hongzhong: undefined },
    } as unknown as MahjongRulesConfig;
    const wBroken = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          hand: [tile(0, 5), { ...RED_TILE }],
          cardCounts: [2, 13, 13, 13],
          mahjongRules: brokenHz,
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await labelOf(wBroken, '中').trigger('click');
    expect(wBroken.emitted('select')).toHaveLength(1);
  });
});

describe('S4 红中癞子副露展示（Board）', () => {
  const RED: Tile = { s: 4, r: 1 };
  it('同座两组同型癞子碰渲染为两个 MahjongMeld（唯一 key）且含红中牌面', () => {
    const meldA: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, tile(1, 5)],
      fromSeat: 0,
      claimedTile: tile(1, 5),
      effectiveType: 13,
      wildcardCount: 2,
    };
    const meldB: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, tile(1, 5)],
      fromSeat: 2,
      claimedTile: tile(1, 5),
      effectiveType: 13,
      wildcardCount: 2,
    };
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          mahjongRules: DEFAULT_CHENGDU_HZ_RULES,
          melds: [[], [meldA, meldB], [], []],
        }),
      }),
    });
    const layer = w.find('[data-meld-layer="right"]');
    expect(layer.exists()).toBe(true);
    const melds = layer.findAllComponents(MahjongMeld);
    expect(melds).toHaveLength(2);
    for (const m of melds) {
      expect(
        m
          .findAll('.mj-tile')
          .map((x: { attributes: (name: string) => string | undefined }) => x.attributes('aria-label')),
      ).toEqual([
        '中',
        '中',
        '筒5',
      ]);
    }
  });

  it('rob 窗口同座双同型癞子碰：高亮最新一组（key 与 claimSource 一致）', () => {
    const meldA: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, tile(1, 5)],
      fromSeat: 0,
      claimedTile: tile(1, 5),
      effectiveType: 13,
      wildcardCount: 2,
    };
    const meldB: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, tile(1, 5)],
      fromSeat: 2,
      claimedTile: tile(1, 5),
      effectiveType: 13,
      wildcardCount: 2,
    };
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd_hz',
          mahjongRules: DEFAULT_CHENGDU_HZ_RULES,
          state: 'claim',
          windowId: 'rob:1',
          currentPlayer: 1,
          activeSeats: [0],
          claimsForMe: [{ claim: 'hu', tile: tile(1, 5) }],
          melds: [[], [meldA, meldB], [], []],
        }),
      }),
    });
    const melds = w.find('[data-meld-layer="right"]').findAllComponents(MahjongMeld);
    expect(melds).toHaveLength(2);
    expect(melds[0]!.props('highlight')).toBe(false);
    expect(melds[1]!.props('highlight')).toBe(true);
  });
});


describe('S5 红中字牌副露按钮与展示', () => {
  const RED: Tile = { s: 4, r: 1 };

  it('play 红中暗杠候选（手 4 红）点击 emit concealedGang；红中碰+手 1 红 emit addedGang', async () => {
    const hand4 = [RED, RED, RED, RED, tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4), tile(0, 5), tile(0, 6), tile(0, 7), tile(0, 8), tile(0, 9)];
    const wConcealed = mount(MahjongBoard, {
      props: props({
        view: view({
          hand: hand4,
          cardCounts: [hand4.length, 13, 13, 13],
          claimsForMe: [{ claim: 'gang', tile: RED }],
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await wConcealed.find('.mj-play__slot-action--gang').trigger('click');
    expect(wConcealed.emitted('mahjong')?.[0]?.[0]).toEqual({
      type: 'concealedGang',
      tile: RED,
    });

    const redPeng: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 1,
      effectiveType: 31,
      wildcardCount: 0,
    };
    const hand1 = [RED, tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4), tile(0, 5), tile(0, 6), tile(0, 7), tile(0, 8), tile(0, 9)];
    const wAdded = mount(MahjongBoard, {
      props: props({
        view: view({
          hand: hand1,
          cardCounts: [hand1.length, 13, 13, 13],
          melds: [[redPeng], [], [], []],
          claimsForMe: [{ claim: 'gang', tile: RED }],
          currentPlayer: 0,
          activeSeats: [0],
        }),
      }),
    });
    await wAdded.find('.mj-play__slot-action--gang').trigger('click');
    expect(wAdded.emitted('mahjong')?.[0]?.[0]).toEqual({ type: 'addedGang', tile: RED });
    expect(wAdded.findAllComponents(MahjongMeld)[0]!.findAll('.mj-tile').map((x) => x.attributes('aria-label'))).toEqual([
      '中',
      '中',
      '中',
    ]);
  });

  it('claim 红中碰/杠按钮渲染并 emit claim（tile 红中）', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'claim:1',
          claimsForMe: [
            { claim: 'gang', tile: RED },
            { claim: 'peng', tile: RED },
            { claim: 'pass' },
          ],
        }),
      }),
    });
    expect(w.find('.mj-tray__caption').text()).toBe('甲 打出 中 · 请响应');
    expect(w.findAll('.mj-tray__btn').map((b) => b.text())).toEqual(['杠', '碰', '过']);
    await w.findAll('.mj-tray__btn')[0]!.trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      { type: 'claim', claim: 'gang' },
      'claim:1',
    ]);
    await w.findAll('.mj-tray__btn')[1]!.trigger('click');
    expect(w.emitted('mahjong')?.[1]).toEqual([
      { type: 'claim', claim: 'peng' },
      'claim:1',
    ]);
  });
});

describe('S6 exchangeable 换三张红中选牌', () => {
  const RED: Tile = { s: 4, r: 1 };

  function hzExchangeRules(exchangeable: boolean, discardable = true): MahjongRulesConfig {
    const base = DEFAULT_CHENGDU_HZ_RULES;
    const hz = base.hz!;
    return {
      ...base,
      hz: {
        hongzhong: { ...hz.hongzhong, discardable, exchangeable },
        wildcard: { ...hz.wildcard },
        fan: { ...hz.fan },
        other: { ...hz.other },
      },
    };
  }

  function exchangeView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
    const hand = over.hand ?? [
      tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4), tile(0, 5), tile(0, 6), tile(0, 7),
      tile(1, 1), tile(1, 2), tile(1, 3), tile(2, 1), tile(2, 2), tile(2, 3),
    ];
    return view({
      variant: 'xzdd_hz',
      state: 'exchange',
      windowId: 'exchange',
      activeSeats: [0],
      hand,
      cardCounts: [hand.length, 13, 13, 13],
      ...over,
    });
  }

  function byLabel(w: Wrapper, label: string, index = 0) {
    const found = handAll(w).filter((x) => x.attributes('aria-label') === label);
    expect(found.length, `缺手牌 ${label}#${index}`).toBeGreaterThan(index);
    return found[index]!;
  }

  it('exchangeable=true：3 红可选中并确认 emit exchange；状态/副标题/道具同步', async () => {
    const hand = [
      tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4), tile(0, 5), tile(0, 6), tile(0, 7),
      tile(1, 1), tile(1, 2), tile(1, 3),
      { ...RED }, { ...RED }, { ...RED },
    ];
    const w = mount(MahjongBoard, {
      props: props({
        view: exchangeView({ hand, mahjongRules: hzExchangeRules(true) }),
      }),
    });
    expect(hubOf(w).props('statusText')).toBe('选3张（红中可补花）');
    expect(w.findComponent(MahjongDecisionTray).props('exchangeAllowRedDragon')).toBe(true);
    const reds = handAll(w).filter((x) => x.attributes('aria-label') === '中');
    expect(reds).toHaveLength(3);
    for (const red of reds) await red.trigger('click');
    expect(w.findAll('.mj-tile--selected')).toHaveLength(3);
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
    await w.find('.mj-tray__confirm').trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      { type: 'exchange', tiles: [RED, RED, RED] },
      'exchange',
    ]);
  });

  it('exchangeable=true：红中 + 同花色数牌可确认 emit', async () => {
    const hand = [
      tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4),
      tile(1, 1), tile(1, 2), tile(1, 3), tile(1, 4),
      tile(2, 1), tile(2, 2), tile(2, 3),
      { ...RED }, { ...RED },
    ];
    const w = mount(MahjongBoard, {
      props: props({ view: exchangeView({ hand, mahjongRules: hzExchangeRules(true) }) }),
    });
    await byLabel(w, '万1').trigger('click');
    await byLabel(w, '万2').trigger('click');
    await byLabel(w, '中').trigger('click');
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
    await w.find('.mj-tray__confirm').trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      { type: 'exchange', tiles: [tile(0, 1), tile(0, 2), RED] },
      'exchange',
    ]);
  });

  it('exchangeable=true：混合不同花色数牌已选 3/3 但不可确认', async () => {
    const w = mount(MahjongBoard, {
      props: props({ view: exchangeView({ mahjongRules: hzExchangeRules(true) }) }),
    });
    await byLabel(w, '万1').trigger('click');
    await byLabel(w, '筒1').trigger('click');
    await byLabel(w, '条1').trigger('click');
    expect(w.findAll('.mj-tile--selected')).toHaveLength(3);
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeDefined();
    await w.find('.mj-tray__confirm').trigger('click');
    expect(w.emitted('mahjong')).toBeUndefined();
  });

  it('exchangeable 选中后规则切到 false：确认按钮失效', async () => {
    const hand = [
      tile(0, 1), tile(0, 2), tile(0, 3),
      tile(1, 1), tile(1, 2), tile(1, 3), tile(1, 4), tile(1, 5), tile(1, 6), tile(1, 7),
      tile(2, 1), tile(2, 2), { ...RED },
    ];
    const w = mount(MahjongBoard, {
      props: props({
        view: exchangeView({ hand, mahjongRules: hzExchangeRules(true), version: 1 }),
      }),
    });
    await byLabel(w, '万1').trigger('click');
    await byLabel(w, '万2').trigger('click');
    await byLabel(w, '中').trigger('click');
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
    await w.setProps({
      view: exchangeView({ hand, mahjongRules: hzExchangeRules(false), version: 2 }),
    });
    await nextTick();
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeDefined();
    await w.find('.mj-tray__confirm').trigger('click');
    expect(w.emitted('mahjong')).toBeUndefined();
    // 已选红中仍可点击取消（规则切换后允许重新组同花 3 张）
    await byLabel(w, '中').trigger('click');
    expect(w.findAll('.mj-tile--selected')).toHaveLength(2);
    await byLabel(w, '万3').trigger('click');
    expect(w.findAll('.mj-tile--selected')).toHaveLength(3);
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
  });

  it('exchangeable=false：红中不可选中不 emit select；同花数牌仍可确认', async () => {
    const hand = [
      tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4),
      tile(1, 1), tile(1, 2), tile(1, 3), tile(1, 4), tile(1, 5), tile(1, 6), tile(1, 7), tile(1, 8),
      { ...RED },
    ];
    const w = mount(MahjongBoard, {
      props: props({ view: exchangeView({ hand, mahjongRules: hzExchangeRules(false) }) }),
    });
    expect(hubOf(w).props('statusText')).toBe('选同花3张');
    expect(w.findComponent(MahjongDecisionTray).props('exchangeAllowRedDragon')).toBe(false);
    await byLabel(w, '中').trigger('click');
    expect(w.emitted('select')).toBeUndefined();
    expect(w.findAll('.mj-tile--selected')).toHaveLength(0);
    await byLabel(w, '万1').trigger('click');
    await byLabel(w, '万2').trigger('click');
    await byLabel(w, '万3').trigger('click');
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
    await w.find('.mj-tray__confirm').trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      { type: 'exchange', tiles: [tile(0, 1), tile(0, 2), tile(0, 3)] },
      'exchange',
    ]);
  });

  it('exchangeable=false + discardable=false：红中不可选、红中+2同花不可确认', async () => {
    const hand = [tile(0, 1), tile(0, 2), tile(0, 3), { ...RED }];
    const w = mount(MahjongBoard, {
      props: props({
        view: exchangeView({ hand, mahjongRules: hzExchangeRules(false, false) }),
      }),
    });
    await byLabel(w, '万1').trigger('click');
    await byLabel(w, '万2').trigger('click');
    await byLabel(w, '中').trigger('click');
    expect(w.findAll('.mj-tile--selected')).toHaveLength(2);
    expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeDefined();
  });

  it('缺少 hz/hongzhong 或 preset 非 chengdu_hz 的旧视图：按同花行为，不抛错', async () => {
    const hand = [tile(0, 1), tile(0, 2), tile(0, 3), { ...RED }];
    const noHz = { ...DEFAULT_CHENGDU_HZ_RULES } as { hz?: unknown };
    delete noHz.hz;
    const wrongPreset = {
      ...DEFAULT_CHENGDU_RULES,
      hz: DEFAULT_CHENGDU_HZ_RULES.hz,
    } as MahjongRulesConfig;
    for (const mahjongRules of [noHz as unknown as MahjongRulesConfig, wrongPreset]) {
      const w = mount(MahjongBoard, {
        props: props({
          view: exchangeView({ hand, mahjongRules }),
        }),
      });
      await byLabel(w, '中').trigger('click');
      expect(w.emitted('select')).toBeUndefined();
      expect(w.findAll('.mj-tile--selected')).toHaveLength(0);
      await byLabel(w, '万1').trigger('click');
      await byLabel(w, '万2').trigger('click');
      await byLabel(w, '万3').trigger('click');
      expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
    }
  });

  it('普通 xzdd/xlch：同花 3 张可确认，混合花色不可确认', async () => {
    for (const variant of ['xzdd', 'xlch'] as const) {
      const hand = [
        tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4),
        tile(1, 1), tile(1, 2), tile(1, 3), tile(1, 4),
        tile(2, 1), tile(2, 2), tile(2, 3), tile(2, 4), tile(0, 5),
      ];
      const w = mount(MahjongBoard, {
        props: props({
          view: exchangeView({
            variant,
            hand,
            mahjongRules: DEFAULT_CHENGDU_RULES,
          }),
        }),
      });
      await byLabel(w, '万1').trigger('click');
      await byLabel(w, '筒1').trigger('click');
      await byLabel(w, '条1').trigger('click');
      expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeDefined();
      // 取消混合选择后选同花 3 张可确认
      await byLabel(w, '万1').trigger('click');
      await byLabel(w, '筒1').trigger('click');
      await byLabel(w, '条1').trigger('click');
      await byLabel(w, '万1').trigger('click');
      await byLabel(w, '万2').trigger('click');
      await byLabel(w, '万3').trigger('click');
      expect(w.find('.mj-tray__confirm').attributes('disabled')).toBeUndefined();
    }
  });
});

function ermjRules(over: Partial<typeof DEFAULT_ERMJ_RULES_CONFIG> = {}) {
  return parseMahjongRules({
    preset: 'ermj',
    ermj: {
      ...DEFAULT_ERMJ_RULES_CONFIG,
      gangScores: { ...DEFAULT_ERMJ_RULES_CONFIG.gangScores },
      ...over,
    },
  });
}

function twoErmjView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'ERMJ1',
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'ermj',
    version: 1,
    state: 'play',
    baseScore: 15,
    seat: 0,
    hand: [tile(0, 1)],
    cardCounts: [1, 13],
    trustees: [false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 1_700_000_030_000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 0,
    wallCount: 37,
    lackSuits: [null, null],
    melds: [[], []],
    discards: [[], []],
    isOut: [false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: ermjRules({
      allowChi: false,
      allowDiscardWin: false,
      passHuLock: true,
      minFanToHu: 88,
    }),
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}

function twoTdhView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return twoErmjView({
    variant: 'tdh',
    mahjongRules: DEFAULT_TUIDAOHU_RULES,
    ...over,
  });
}

function twoProps(over: Partial<Record<string, unknown>> = {}) {
  return props({
    view: twoErmjView(),
    mySeat: 0,
    seatNames: { 0: '乙', 1: '对手' },
    balances: [1000, 1000],
    ...over,
  });
}

describe('MahjongBoard 2P 统一（ermj / tdh 二人场）', () => {
  function chipOf(w: Wrapper, side: string) {
    return w.findAllComponents(MahjongSeatChip).find((c) => c.props('side') === side)!;
  }

  it('夹具按座数组长度为 2', () => {
    const v = twoErmjView();
    expect(v.playerCount).toBe(2);
    expect(v.cardCounts).toHaveLength(2);
    expect(v.trustees).toHaveLength(2);
    expect(v.lackSuits).toHaveLength(2);
    expect(v.melds).toHaveLength(2);
    expect(v.discards).toHaveLength(2);
    expect(v.isOut).toHaveLength(2);
    expect(v.hand).toHaveLength(v.cardCounts[v.seat]!);
  });

  it('二人麻将：仅 2 座 / 2 河 / 1 组对手牌背；规则摘要来自 ermj；称谓「对手」对照 4P「对家」', async () => {
    const w = mount(MahjongBoard, { props: twoProps() });
    expect(w.findAll('.mj__plate')).toHaveLength(2);
    expect(w.findAllComponents(MahjongRiver)).toHaveLength(2);
    expect(w.findAllComponents(MahjongHandBacks)).toHaveLength(1);
    expect(w.find('[data-plate="left"]').exists()).toBe(false);
    expect(w.find('[data-plate="right"]').exists()).toBe(false);
    const rulesBtn = w.find('.mj__bar-rules');
    expect(rulesBtn.attributes('aria-label')).toContain('二人麻将');
    expect(chipOf(w, 'top').props('relationLabel')).toBe('对手');
    await rulesBtn.trigger('click');
    expect(w.find('.mj__rules').text()).toContain('二人麻将');

    const w4 = mount(MahjongBoard, { props: props() });
    expect(chipOf(w4, 'top').props('relationLabel')).toBe('对家');
  });

  it('mySeat=1：topSeat=0，座位牌/河/牌背/指针归属 seat 0', () => {
    const v = twoErmjView({
      seat: 1,
      hand: [tile(0, 1)],
      cardCounts: [13, 1],
      discards: [[tile(0, 5)], []],
      currentPlayer: 0,
      activeSeats: [0],
    });
    const w = mount(MahjongBoard, { props: twoProps({ view: v, mySeat: 1 }) });
    expect(chipOf(w, 'top').props('name')).toBe('乙');
    expect(chipOf(w, 'top').props('balance')).toBe(1000);
    expect(chipOf(w, 'self').props('name')).toBe('我');
    expect(hubOf(w).props('pointerDir')).toBe('top');
    const topRiver = w
      .findAllComponents(MahjongRiver)
      .find((r) => r.classes().includes('mj-river--top'))!;
    expect(topRiver.props('discards')).toEqual([tile(0, 5)]);
    expect(w.findComponent(MahjongHandBacks).props('count')).toBe(13);
  });

  it('ermj 听牌：标签与长按弹层显示最高结构番；4P 对照只显示张数', async () => {
    const w = mount(MahjongBoard, {
      props: twoProps({
        view: twoErmjView({ tingTiles: [tile(0, 2), tile(0, 3)], maxFanForMe: 24 }),
      }),
    });
    expect(w.find('.mj__ting-label').text()).toBe('听 2 张 · 最高结构番 24 番');
    await handAll(w)[0]!.trigger('longpress');
    await nextTick();
    expect(w.find('.mj__hand-hint-popup__ting').text()).toBe('听 2 张 · 最高结构番 24 番');

    const noFan = mount(MahjongBoard, {
      props: twoProps({ view: twoErmjView({ tingTiles: [tile(0, 2), tile(0, 3)] }) }),
    });
    expect(noFan.find('.mj__ting-label').text()).toBe('听 2 张');

    for (const variant of ['tdh', 'sx', 'xzdd'] as const) {
      const w4 = mount(MahjongBoard, {
        props: props({
          view: view({
            variant,
            mahjongRules: variant === 'tdh' ? DEFAULT_TUIDAOHU_RULES : DEFAULT_CHENGDU_RULES,
            state: 'play',
            currentPlayer: 0,
            activeSeats: [0],
            tingTiles: [tile(0, 4), tile(0, 5)],
            maxFanForMe: 24,
          }),
        }),
      });
      expect(w4.find('.mj__ting-label').text(), variant).toBe('听 2 张');
    }
  });

  it('ermj ended：有胡 → 胡牌，无胡 → 流局；4P tdh 对照一致', () => {
    const won = mount(MahjongBoard, {
      props: twoProps({ view: twoErmjView({ state: 'ended', huInfos: [hu(0, 6)] }) }),
    });
    expect(hubOf(won).props('statusText')).toBe('胡牌');
    const drawn = mount(MahjongBoard, {
      props: twoProps({ view: twoErmjView({ state: 'ended', huInfos: [] }) }),
    });
    expect(hubOf(drawn).props('statusText')).toBe('流局');

    const t4Won = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'tdh',
          mahjongRules: DEFAULT_TUIDAOHU_RULES,
          state: 'ended',
          huInfos: [hu(0, 2)],
        }),
      }),
    });
    expect(hubOf(t4Won).props('statusText')).toBe('胡牌');
    const t4Drawn = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'tdh',
          mahjongRules: DEFAULT_TUIDAOHU_RULES,
          state: 'ended',
          huInfos: [],
        }),
      }),
    });
    expect(hubOf(t4Drawn).props('statusText')).toBe('流局');
  });

  it('ermj claim：吃候选含牌名、点来源河牌过滤/取消、点击 emit claim chi + tiles', async () => {
    const w = mount(MahjongBoard, {
      props: twoProps({
        view: twoErmjView({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'claim:1',
          discards: [[], [tile(0, 3)]],
          claimsForMe: [
            { claim: 'chi', tile: tile(0, 3), tiles: [tile(0, 1), tile(0, 2)] },
            { claim: 'chi', tile: tile(0, 6), tiles: [tile(0, 5), tile(0, 7)] },
            { claim: 'pass' },
          ],
        }),
      }),
    });
    const trayTexts = () => w.findAll('.mj-tray__btn').map((b) => b.text());
    expect(trayTexts()).toEqual(['吃 1万2万', '吃 5万7万', '过']);
    const source = w.find('.mj-river--top .mj-tile');
    expect(source.exists()).toBe(true);
    await source.trigger('click');
    expect(trayTexts()).toEqual(['吃 1万2万', '过']);
    await source.trigger('click');
    expect(trayTexts()).toEqual(['吃 1万2万', '吃 5万7万', '过']);
    await w.find('.mj-tray__btn--chi').trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([
      { type: 'claim', claim: 'chi', tiles: [tile(0, 1), tile(0, 2)] },
      'claim:1',
    ]);
  });

  it('只给 pass：决策带仅「过」', () => {
    const w = mount(MahjongBoard, {
      props: twoProps({
        view: twoErmjView({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'claim:1',
          claimsForMe: [{ claim: 'pass' }],
        }),
      }),
    });
    expect(w.findAll('.mj-tray__btn').map((b) => b.text())).toEqual(['过']);
    expect(w.text()).not.toContain('吃');
  });

  it('rob 窗口：抢杠胡文案来自对手', () => {
    const w = mount(MahjongBoard, {
      props: twoProps({
        view: twoErmjView({
          state: 'claim',
          currentPlayer: 1,
          activeSeats: [0],
          windowId: 'rob:1',
          claimsForMe: [{ claim: 'hu', tile: tile(0, 3) }],
        }),
      }),
    });
    expect(w.find('.mj-tray__caption').text()).toBe('抢杠胡 · 来自 对手 的杠牌');
  });

  it('play 自摸胡：操作条胡按钮 aria 带番数，点击 emit selfDrawHu', async () => {
    const w = mount(MahjongBoard, {
      props: twoProps({
        view: twoErmjView({
          state: 'play',
          currentPlayer: 0,
          activeSeats: [0],
          windowId: 'turn:1',
          claimsForMe: [{ claim: 'hu', tile: tile(0, 1), fan: 8 }],
        }),
      }),
    });
    const huBtn = w.find('.mj-play__slot-action--hu');
    expect(huBtn.exists()).toBe(true);
    expect(huBtn.text()).toBe('胡');
    expect(huBtn.attributes('aria-label')).toBe('胡·8番');
    await huBtn.trigger('click');
    expect(w.emitted('mahjong')?.[0]).toEqual([{ type: 'selfDrawHu' }, 'turn:1']);
  });

  it('推倒胡二人场：鬼牌指示/角标与规则摘要来自 tdh', () => {
    const ghostFlower = { s: 5, r: 1 } as Tile;
    const w = mount(MahjongBoard, {
      props: twoProps({
        view: twoTdhView({
          ghostIndicator: tile(0, 5),
          ghostTypes: [tileType(ghostFlower)],
          hand: [tile(0, 1), ghostFlower],
          cardCounts: [2, 13],
        }),
      }),
    });
    expect(w.find('.mj__ghost-indicator').text()).toContain('翻鬼：5万');
    expect(w.findAll('.mj-tile--ghost').length).toBeGreaterThanOrEqual(1);
    expect(w.find('.mj-tile__ghost-badge').text()).toBe('鬼');
    const rulesAria = w.find('.mj__bar-rules').attributes('aria-label') ?? '';
    expect(rulesAria).toContain('广东推倒胡');
    expect(rulesAria).not.toContain('二人麻将');
    expect(w.findAll('.mj__plate')).toHaveLength(2);
  });

  it('源码闸：鬼牌浮条不再居中、随 --mj-u 缩放且不拦截点击', () => {
    const block = /\.mj__ghost-indicator\s*\{([^}]*)\}/.exec(boardStyle)?.[1] ?? '';
    expect(block).toContain('top: calc(64px * var(--mj-u');
    expect(block).toContain('left: calc(14px * var(--mj-u');
    expect(block).toContain('pointer-events: none');
    expect(block).not.toContain('left: 50%');
    expect(block).not.toContain('translateX');
  });
});

describe('MahjongBoard：微乐风牌桌集成（单字角标 / 木框桌沿 / 点击座位开信息卡）', () => {
  function blockOf(selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(boardStyle);
    return (m?.[1] ?? '').replace(/\s+/g, ' ').trim();
  }

  it('角标单字色块：万/筒/条 单字 + 对应色类（筒=tong 蓝、条=tiao 绿）；无缺不渲染', () => {
    const w = mount(MahjongBoard, {
      props: props({ view: view({ lackSuits: [0, 1, 2, null] }) }),
    });
    const selfLack = w.find('[data-badge="self-lack"]');
    expect(selfLack.exists()).toBe(true);
    expect(selfLack.text()).toBe('万');
    expect(selfLack.classes()).toContain('mj__badge--wan');
    const rightLack = w.find('[data-badge="right-lack"]');
    expect(rightLack.exists()).toBe(true);
    expect(rightLack.text()).toBe('筒');
    expect(rightLack.classes()).toContain('mj__badge--tong');
    const topLack = w.find('[data-badge="top-lack"]');
    expect(topLack.exists()).toBe(true);
    expect(topLack.text()).toBe('条');
    expect(topLack.classes()).toContain('mj__badge--tiao');
    expect(w.find('[data-badge="left-lack"]').exists()).toBe(false);
  });

  it('座位 aria-label：昵称 + 关系 + 千分位金币 + 状态标签；无余额不出金币段', () => {
    const w = mount(MahjongBoard, {
      props: props({
        seatNames: { 1: '甲', 2: '乙', 3: '丙' },
        balances: [12600, 4200, 15500, 8800],
      }),
    });
    const topAria = w.find('[data-plate="top"]').attributes('aria-label') ?? '';
    expect(topAria).toContain('乙');
    expect(topAria).toContain('对家');
    expect(topAria).toContain('金币 15,500');
    expect(topAria).toContain('缺条');
    const selfAria = w.find('[data-plate="self"]').attributes('aria-label') ?? '';
    expect(selfAria).toContain('我');
    expect(selfAria).toContain('金币 12,600');
    expect(selfAria).toContain('庄');
    expect(selfAria).toContain('缺万');
    expect(selfAria).not.toContain('对家');
    const noBal = mount(MahjongBoard, {
      props: props({ balances: [null, null, null, null] }),
    });
    expect(noBal.find('[data-plate="top"]').attributes('aria-label') ?? '').not.toContain('金币');
  });

  it('点击座位牌：信息卡按锚点定位、emit seat-info；点遮罩 / 关闭按钮关闭', async () => {
    const w = mount(MahjongBoard, { props: props() });
    expect(w.find('.mj-info').exists()).toBe(false);
    expect(w.find('.mj__info-mask').exists()).toBe(false);
    await w.find('[data-plate="top"]').trigger('click');
    expect(w.find('.mj-info').exists()).toBe(true);
    expect(w.emitted('seat-info')).toEqual([[2]]);
    expect(w.find('.mj__info-mask').exists()).toBe(true);
    const slot = w.find('.mj-info-slot');
    expect(slot.exists()).toBe(true);
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    const anchor = mahjongSeatInfoAnchor(
      layout.seatPlates.top,
      'top',
      SEAT_INFO_CARD_W * layout.u,
      SEAT_INFO_CARD_H * layout.u,
      1334,
      750,
    );
    const style = slot.attributes('style') ?? '';
    expect(style).toContain(`left: ${anchor.left}px`);
    expect(style).toContain(`top: ${anchor.top}px`);
    expect(style).toContain(`width: ${anchor.width}px`);
    expect(style).toContain(`height: ${anchor.height}px`);
    // 点遮罩关闭
    await w.find('.mj__info-mask').trigger('click');
    expect(w.find('.mj-info').exists()).toBe(false);
    expect(w.find('.mj__info-mask').exists()).toBe(false);
    // 重新打开后点关闭按钮
    await w.find('[data-plate="top"]').trigger('click');
    expect(w.find('.mj-info').exists()).toBe(true);
    expect(w.emitted('seat-info')).toEqual([[2], [2]]);
    await w.find('.mj-info__close').trigger('click');
    expect(w.find('.mj-info').exists()).toBe(false);
    expect(w.find('.mj__info-mask').exists()).toBe(false);
  });

  it('信息卡内容：昵称 / 关系（自家=我）/ 金币 / 状态标签；无 id 战绩区 — 且无重试', async () => {
    const w = mount(MahjongBoard, {
      props: props({
        seatNames: { 1: '甲', 2: '乙', 3: '丙' },
        balances: [12600, 4200, 15500, 8800],
      }),
    });
    await w.find('[data-plate="top"]').trigger('click');
    const card = w.find('.mj-info');
    expect(card.find('.mj-info__name').text()).toBe('乙');
    expect(card.find('.mj-info__relation').text()).toBe('对家');
    expect(card.find('.mj-info__coin-value').text()).toBe('15,500');
    expect(card.findAll('.mj-info__tag').map((t) => t.text())).toContain('缺条');
    // 无 seatStats / 无 seatIds：战绩区 — 且无重试
    expect(card.findAll('.mj-info__stat-value').map((n) => n.text())).toEqual(['—', '—', '—']);
    expect(card.find('.mj-info__retry').exists()).toBe(false);
    await w.find('.mj-info__close').trigger('click');
    // 自家卡片：关系标签为「我」
    await w.find('[data-plate="self"]').trigger('click');
    expect(w.find('.mj-info__name').text()).toBe('我');
    expect(w.find('.mj-info__relation').text()).toBe('我');
    expect(w.find('.mj-info__coin-value').text()).toBe('12,600');
  });

  it('信息卡战绩：ok → 对局数/胜率/最高番；error 且有 id → 重试再次 emit seat-info', async () => {
    const ok = mount(MahjongBoard, {
      props: props({
        seatNames: { 1: '甲', 2: '乙', 3: '丙' },
        balances: [12600, 4200, 15500, 8800],
        seatStats: { 2: { status: 'ok', games: 12, wins: 5, maxFan: 4 } },
      }),
    });
    await ok.find('[data-plate="top"]').trigger('click');
    expect(ok.findAll('.mj-info__stat-value').map((n) => n.text())).toEqual(['12', '42%', '4']);
    expect(ok.find('.mj-info__retry').exists()).toBe(false);

    // error 但无名册 id：不显示重试，战绩区 —
    const noId = mount(MahjongBoard, {
      props: props({ seatStats: { 2: { status: 'error' } } }),
    });
    await noId.find('[data-plate="top"]').trigger('click');
    expect(noId.findAll('.mj-info__stat-value').map((n) => n.text())).toEqual(['—', '—', '—']);
    expect(noId.find('.mj-info__retry').exists()).toBe(false);

    // error 且有 id：重试按钮再次 emit seat-info
    const err = mount(MahjongBoard, {
      props: props({
        seatIds: { 2: 'u-2' },
        seatStats: { 2: { status: 'error' } },
      }),
    });
    await err.find('[data-plate="top"]').trigger('click');
    expect(err.emitted('seat-info')).toEqual([[2]]);
    const retry = err.find('.mj-info__retry');
    expect(retry.exists()).toBe(true);
    await retry.trigger('click');
    expect(err.emitted('seat-info')).toEqual([[2], [2]]);
  });

  it('结算揭示 / 换房：已开信息卡自动关闭；settlementRevealed 时点击座位不打开也不 emit', async () => {
    const w = mount(MahjongBoard, { props: props() });
    await w.find('[data-plate="top"]').trigger('click');
    expect(w.find('.mj-info').exists()).toBe(true);
    await w.setProps({ settlementRevealed: true });
    expect(w.find('.mj-info').exists()).toBe(false);
    expect(w.find('.mj__info-mask').exists()).toBe(false);
    await w.find('[data-plate="top"]').trigger('click');
    expect(w.find('.mj-info').exists()).toBe(false);
    expect(w.emitted('seat-info')).toEqual([[2]]);

    const room = mount(MahjongBoard, { props: props() });
    await room.find('[data-plate="top"]').trigger('click');
    expect(room.find('.mj-info').exists()).toBe(true);
    await room.setProps({ view: view({ roomCode: 'MJ2' }) });
    expect(room.find('.mj-info').exists()).toBe(false);
    expect(room.find('.mj__info-mask').exists()).toBe(false);
  });

  it('源码闸：木框桌沿 inset box-shadow + 色块角标 + 遮罩 z13 / 卡片 z14 + 无 playerId/robot', () => {
    const felt = blockOf('.mj__felt');
    expect(felt).toContain('inset: 0');
    expect(felt).toContain(
      'box-shadow: inset 0 0 0 calc(12px * var(--mj-u, 1)) $ftl-color-mj-wood',
    );
    expect(felt).toContain(
      'inset 0 0 calc(24px * var(--mj-u, 1)) rgba($ftl-color-mj-wood-deep, 0.45)',
    );
    const line = blockOf('.mj__felt-line');
    expect(line).toContain('inset: calc(12px * var(--mj-u, 1))');

    const mask = blockOf('.mj__info-mask');
    expect(mask).toContain('position: absolute');
    expect(mask).toContain('inset: 0');
    expect(mask).toContain('z-index: 13');
    expect(mask).toContain('background: transparent');
    expect(blockOf('.mj-info-slot')).toContain('z-index: 14');

    const badge = blockOf('.mj__badge');
    expect(badge).toContain('display: flex');
    expect(badge).toContain('align-items: center');
    expect(badge).toContain('justify-content: center');
    expect(badge).toContain('z-index: 3');
    expect(badge).toContain('line-height: 1');
    expect(badge).toContain('white-space: nowrap');
    expect(badge).toContain('pointer-events: none');
    expect(badge).not.toContain('$ftl-hairline');
    expect(badge).toContain('font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs, 1))');
    expect(badge).toContain('border-radius: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1))');

    const wan = blockOf('.mj__badge--wan');
    expect(wan).toContain('background: $ftl-gf-vermilion');
    expect(wan).toContain('color: $ftl-gf-ivory');
    const tiao = blockOf('.mj__badge--tiao');
    expect(tiao).toContain('background: $ftl-gf-jade');
    expect(tiao).toContain('color: $ftl-gf-ivory');
    const tong = blockOf('.mj__badge--tong');
    expect(tong).toContain('background: $ftl-gf-azure-deep');
    expect(tong).toContain('color: $ftl-gf-ivory');
    const dealer = blockOf('.mj__badge--dealer');
    expect(dealer).toContain('background: $ftl-gf-gold');
    expect(dealer).toContain('color: $ftl-gf-ink-on-gold');
    const trustee = blockOf('.mj__badge--trustee');
    expect(trustee).toContain('background: $ftl-gf-azure-deep');
    expect(trustee).toContain('color: $ftl-gf-ivory');
    const hu = blockOf('.mj__badge--hu');
    expect(hu).toContain('background: $ftl-gf-gold');
    expect(hu).toContain('color: $ftl-gf-ink-on-gold');
    const ting = blockOf('.mj__badge--ting');
    expect(ting).toContain('background: $ftl-gf-jade');
    expect(ting).toContain('color: $ftl-gf-ivory');
    expect(blockOf('.mj__badge--status')).toContain(
      'font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1))',
    );

    // 信息卡/牌桌均不展示玩家 ID、无 robot 文案、不豁免布局检查
    expect(boardCode).not.toContain('robot');
    expect(boardCode).not.toContain('mj-info__id');
    expect(boardCode).toContain('MahjongSeatInfoCard');
    expect(boardCode).toContain('mahjongSeatInfoAnchor');
  });
});
