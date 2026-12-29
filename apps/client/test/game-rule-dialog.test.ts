/**
 * Task 4：共享玩法规则弹层组件（GameRuleDialog.vue）。
 *
 * 判据：
 *  ① `prefix` 决定锚点类前缀（lobby → `.lobby__rule-*`，game → `.game__rule-*`），
 *     保留既有 `.lobby__rule-*` 契约；
 *  ② 遮罩裸 click 关闭、面板点击不关闭、关闭按钮 emit close 恰一次；
 *  ③ 无效 modeKey 不渲染（防死弹层）；
 *  ④ 组件位于 src/components/** 且渲染 `class="btn"` ⇒ 样式自持：剥注释后的 `<style>` 必须
 *     含 `@include ftl-btn` 与 `.rule-close` 的小号/透明底声明（不依赖父页 scoped 样式）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_ERMJ_RULES_CONFIG,
  DEFAULT_ERMJ_RULES_INPUT,
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_DDZ_RULES,
  DEFAULT_PDK_RULES,
  DEFAULT_SHANXI_RULES_INPUT,
  DEFAULT_TUIDAOHU_RULES,
  mahjongRulesClientView,
  parseMahjongRulesSnapshot,
  type DdzHandRulesConfig,
  type DdzRulesConfig,
  type GameView,
  type MahjongPlayerView,
  type MahjongRulesConfig,
  type PdkPlayerView,
  type PdkRulesConfig,
  type RoomInfo,
  type SxRulesInput,
  type ClientGameConfig,
} from '@fight-the-landlord/protocol';
import GameRuleDialog from '../src/components/GameRuleDialog.vue';
import { playerViewFixture } from './helpers/fake-socket';
import { useGameStore } from '../src/stores/game';
import { FAILSAFE_CLIENT_CONFIG } from '../src/composables/useClientConfig';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

let pinia: ReturnType<typeof createPinia>;
const wrappers: VueWrapper[] = [];

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
});

function mountDialog(props: {
  modeKey?: string;
  prefix: 'lobby' | 'game' | 'table';
  room?: RoomInfo;
  view?: GameView;
}) {
  const wrapper = mount(GameRuleDialog, { props, global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return wrapper;
}

function roomFixture(over: Partial<RoomInfo> = {}): RoomInfo {
  return {
    code: 'ROOM01',
    mode: 'practice',
    status: 'waiting',
    playerCount: 1,
    maxPlayers: 3,
    baseScore: 15,
    gameType: 'doudizhu',
    ...over,
  };
}

function gameCfg(extra: Partial<ClientGameConfig> = {}): ClientGameConfig {
  return {
    enabled: true,
    supportedPlayerCounts: [3, 2, 4],
    defaultPlayerCount: 3,
    baseScoreLevels: [{ name: '场', baseScore: 15 }],
    ...extra,
  };
}

function storeWithGames(opts: {
  ddzRules?: DdzRulesConfig;
  ddzHandRules?: DdzHandRulesConfig;
  pdkRules?: PdkRulesConfig;
  mahjongRulesByVariant?: Record<string, ReturnType<typeof mahjongRulesClientView>>;
  exchangeThreeSelectable?: boolean;
  ddzPlayerCounts?: number[];
} = {}) {
  const store = useGameStore();
  const views = opts.mahjongRulesByVariant ?? {};
  const xzdd = views.xzdd ?? mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
  store.setClientConfig({
    ...FAILSAFE_CLIENT_CONFIG,
    games: {
      doudizhu: gameCfg({
        supportedPlayerCounts: opts.ddzPlayerCounts ?? [3, 2],
        ...(opts.ddzRules ? { ddzRules: opts.ddzRules } : {}),
        ...(opts.ddzHandRules ? { ddzHandRules: opts.ddzHandRules } : {}),
      }),
      paodekuai: gameCfg({
        supportedPlayerCounts: [2, 3, 4],
        ...(opts.pdkRules ? { pdkRules: opts.pdkRules } : {}),
      }),
      mahjong: gameCfg({
        supportedPlayerCounts: [4],
        defaultPlayerCount: 4,
        variants: {
          xzdd: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '场', baseScore: 15 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: false,
            ...(opts.exchangeThreeSelectable ? { exchangeThreeSelectable: true } : {}),
            mahjongRules: xzdd,
          },
        },
      } as ClientGameConfig),
    },
    mahjongRules: xzdd,
    mahjongRulesByVariant: { xzdd, ...views },
  });
  return store;
}

function pdkView(rules: PdkRulesConfig, over: Record<string, unknown> = {}): PdkPlayerView {
  return {
    roomCode: 'ROOM01',
    gameType: 'paodekuai',
    playerCount: 3,
    version: 1,
    state: 'playing',
    baseScore: 15,
    seat: 0,
    hand: [],
    cardCounts: [0, 0, 0],
    trustees: [false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 0,
    canPass: false,
    bombCount: 0,
    pdkRules: rules,
    ...over,
  } as PdkPlayerView;
}

function mjView(
  variant: MahjongPlayerView['variant'],
  rules: MahjongRulesConfig | undefined,
  over: Record<string, unknown> = {},
): MahjongPlayerView {
  return {
    roomCode: 'ROOM01',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 15,
    seat: 0,
    hand: [],
    cardCounts: [0, 0, 0, 0],
    trustees: [false, false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 0,
    ...(variant === undefined ? {} : { variant }),
    dealerSeat: 0,
    wallCount: 0,
    lackSuits: [null, null, null, null],
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    isOut: [false, false, false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: rules,
    revealedHands: [],
    ...over,
  } as unknown as MahjongPlayerView;
}

function customDdz(): { ddzRules: DdzRulesConfig; ddzHandRules: DdzHandRulesConfig } {
  return {
    ddzRules: {
      ...DEFAULT_DDZ_RULES,
      bombMultiplierEnabled: false,
      springMultiplierEnabled: false,
      multiplierCap: 8,
    },
    ddzHandRules: {
      ...DEFAULT_DDZ_HAND_RULES,
      trioWithSingleEnabled: false,
      straightMinLength: 4,
    },
  };
}

function customSxRules(): SxRulesInput {
  return {
    ...DEFAULT_SHANXI_RULES_INPUT,
    sx: {
      ...DEFAULT_SHANXI_RULES_INPUT.sx,
      tingMode: 'required',
      lackMode: 'requireOne',
    },
  };
}

describe('Task 4：共享规则弹层组件', () => {
  it('prefix=lobby：锚点/标题/正文正确；遮罩与关闭按钮 emit close，面板点击不关闭', async () => {
    const wrapper = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
    expect(wrapper.find('.lobby__rule-dialog').exists()).toBe(true);
    expect(wrapper.find('.lobby__rule-title').text()).toContain('斗地主 玩法介绍');
    expect(wrapper.find('.lobby__rule-body').text()).toContain('王炸');

    await wrapper.find('.lobby__rule-dialog').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);

    await wrapper.find('.rule-panel').trigger('click');
    expect(wrapper.emitted('close'), '面板内点击不关闭').toHaveLength(1);

    const closeBtn = wrapper.find('.lobby__rule-close');
    expect(closeBtn.text().trim()).toBe('关闭');
    expect(closeBtn.find('.rule-close-icon').attributes('src')).toBe('/static/ui/icon-close.png');
    await closeBtn.trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('prefix=game + 麻将变体：使用 game 锚点并显示对应变体规则', () => {
    const wrapper = mountDialog({ modeKey: 'mahjong:xlch', prefix: 'game' });
    expect(wrapper.find('.game__rule-dialog').exists()).toBe(true);
    expect(wrapper.find('.lobby__rule-dialog').exists()).toBe(false);
    expect(wrapper.find('.game__rule-title').text()).toContain('四川麻将·血流成河 玩法介绍');
    expect(wrapper.find('.game__rule-body').text()).toContain('胡牌后不离场');
  });

  it('红中变体：静态回退显示 112 张/红中与血战或血流；动态读取 hz 配置状态', () => {
    const xzddStatic = mountDialog({ modeKey: 'mahjong:xzdd_hz', prefix: 'lobby' });
    const xzddStaticText = xzddStatic.find('.lobby__rule-body').text();
    expect(xzddStaticText).toContain('112 张');
    expect(xzddStaticText).toContain('红中');
    expect(xzddStaticText).toContain('血战到底');

    const xlchStatic = mountDialog({ modeKey: 'mahjong:xlch_hz', prefix: 'lobby' });
    const xlchStaticText = xlchStatic.find('.lobby__rule-body').text();
    expect(xlchStaticText).toContain('112 张');
    expect(xlchStaticText).toContain('红中');
    expect(xlchStaticText).toContain('血流成河');

    const store = useGameStore();
    const baseView = mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES);
    store.setMahjongRules('xzdd_hz', baseView);
    const off = mountDialog({ modeKey: 'mahjong:xzdd_hz', prefix: 'lobby' });
    const offText = off.find('.lobby__rule-body').text();
    expect(offText).toContain('红中规则');
    expect(offText).toContain('112 张');
    expect(offText).toContain('带红中：不可参与换三张');
    expect(offText).not.toContain('带红中：可参与换三张');

    const onView = {
      ...baseView,
      hz: {
        ...baseView.hz!,
        hongzhong: { ...baseView.hz!.hongzhong, exchangeable: true },
      },
    };
    store.setMahjongRules('xzdd_hz', onView);
    const on = mountDialog({ modeKey: 'mahjong:xzdd_hz', prefix: 'lobby' });
    const onText = on.find('.lobby__rule-body').text();
    expect(onText).toContain('带红中：可参与换三张');
    expect(onText).not.toContain('带红中：不可参与换三张');
  });


  it('换三张大厅选项：规则弹层按当前选择覆盖显示（开/关）', async () => {
    const store = useGameStore();
    const rules = mahjongRulesClientView({
      ...DEFAULT_CHENGDU_HZ_RULES,
      preset: 'chengdu' as never,
    });
    const chengdu = { ...rules };
    store.setMahjongRules('xzdd', chengdu);
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: {
          enabled: true,
          supportedPlayerCounts: [4],
          defaultPlayerCount: 4,
          baseScoreLevels: [{ name: '场', baseScore: 15 }],
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          entryMultiplier: 10,
          mahjongRules: chengdu,
          variants: {
            xzdd: {
              enabled: true,
              entryMultiplier: 10,
              baseScoreLevels: [{ name: '场', baseScore: 15 }],
              freeRoomEnabled: true,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              exchangeThreeSelectable: true,
              mahjongRules: chengdu,
            },
          },
        },
      },
      mahjongRules: chengdu,
      mahjongRulesByVariant: { xzdd: chengdu },
    });
    store.setMahjongExchangeThree('xzdd', false);
    const wrapper = mountDialog({ modeKey: 'mahjong:xzdd', prefix: 'lobby' });
    const text = wrapper.find('.lobby__rule-body').text();
    expect(text).toContain('换三张：关');
    expect(text).not.toContain('换三张：开');
    store.setMahjongExchangeThree('xzdd', true);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.lobby__rule-body').text()).toContain('换三张：开');
  });
  it('无效 modeKey ⇒ 不渲染根节点', () => {
    const wrapper = mountDialog({ modeKey: 'nope', prefix: 'lobby' });
    expect(wrapper.find('.rule-dialog').exists()).toBe(false);
  });

  it('源码级：组件样式自持（@include ftl-btn + 小号透明关闭按钮），剥离注释后断言', () => {
    const component = collectSourceFiles().find(
      (f) => f.path === 'src/components/GameRuleDialog.vue',
    );
    expect(component, 'GameRuleDialog.vue 必须存在').toBeDefined();
    const code = stripComments(component!.content);
    const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(style).toMatch(/@include\s+ftl-btn\s*;/);
    const closeBlock = /\.rule-close\s*\{([^}]*)\}/.exec(style)?.[1] ?? '';
    expect(closeBlock, '.rule-close 规则块必须存在').not.toBe('');
    expect(closeBlock).toMatch(/min-height:\s*\$ftl-control-h-sm\s*;/);
    expect(closeBlock).toMatch(/background:\s*transparent\s*;/);
    expect(closeBlock).toMatch(/background-image:\s*none\s*;/);
    expect(closeBlock).toMatch(/color:\s*\$ftl-color-on-primary\s*;/);
  });
});

describe('好友房/本局规则快照展示（GameRuleDialog）', () => {
  const flat = (text: string) => text.replace(/\s+/g, ' ');

  it('全局配置：合法默认快照保持静态文案但标全局；非默认按全局配置动态展示', () => {
    const store = storeWithGames({
      ddzRules: { ...DEFAULT_DDZ_RULES },
      ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES },
      pdkRules: { ...DEFAULT_PDK_RULES },
    });
    const ddzDefault = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
    expect(ddzDefault.find('.lobby__rule-scope').text()).toBe('全局配置');
    expect(flat(ddzDefault.find('.lobby__rule-body').text())).toContain(
      '综合倍数 = 叫抢倍数 × 2^(局内炸弹数) × 春天倍数',
    );

    storeWithGames({
      ddzRules: { ...DEFAULT_DDZ_RULES, bombMultiplierEnabled: false },
      ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES, trioWithSingleEnabled: false },
      pdkRules: { ...DEFAULT_PDK_RULES, bareTrioEnabled: false },
    });
    const ddz = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
    expect(ddz.find('.lobby__rule-scope').text()).toBe('全局配置');
    const ddzText = flat(ddz.find('.lobby__rule-body').text());
    expect(ddzText).toContain('综合倍数 = 叫抢倍数，炸弹不翻倍，春天/反春翻倍，不封顶');
    expect(ddzText).toContain('三带一：关闭；三带二：允许');
    expect(ddzText).not.toContain('禁用三带一');

    const pdk = mountDialog({ modeKey: 'paodekuai', prefix: 'game' });
    expect(pdk.find('.game__rule-scope').text()).toBe('全局配置');
    const pdkText = flat(pdk.find('.game__rule-body').text());
    expect(pdkText).toContain('裸三张：关闭；三带二：关闭');
    expect(pdkText).toContain('倍数构成：炸弹翻倍；关牌翻倍；春天翻倍；封顶 64 倍');
    void store;
  });

  it('无全局配置 → 静态文案 + 通用规则说明（含 table 前缀锚点）', () => {
    const w = mountDialog({ modeKey: 'doudizhu', prefix: 'table' });
    expect(w.find('.table__rule-dialog').exists()).toBe(true);
    expect(w.find('.table__rule-title').text()).toContain('斗地主 玩法介绍');
    expect(w.find('.table__rule-scope').text()).toBe('通用规则说明');
    expect(w.find('.table__rule-body').text()).toContain('王炸');
  });

  it('view 快照：tdh 2 人按 view.playerCount 显示二人场（非 room/默认 4）', () => {
    storeWithGames({ mahjongRulesByVariant: { tdh: mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES) } });
    const mjView = {
      roomCode: 'ROOM01',
      gameType: 'mahjong',
      playerCount: 2,
      variant: 'tdh',
      mahjongRules: mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES),
      version: 1, state: 'play', baseScore: 1, seat: 0, hand: [], cardCounts: [13, 13],
      trustees: [false, false], currentPlayer: 0, recentActions: [], turnDeadlineAt: 0,
      activeSeats: [0], tingSeats: [], dealerSeat: 0, wallCount: 10, lackSuits: [null, null],
      melds: [[], []], discards: [[], []], isOut: [false, false], huInfos: [],
      claimsForMe: [], revealedHands: [], windowId: 'turn:1',
    } as unknown as GameView;
    const w = mountDialog({ modeKey: 'mahjong:tdh', prefix: 'game', view: mjView });
    expect(flat(w.find('.game__rule-body').text())).toContain('二人场：买马 4 张 · 鬼牌 花牌');
  });

  it('room 快照：斗地主 3/2 人计分+牌型展示弹层文案（非 notes 文案）', () => {
    const custom = customDdz();
    const three = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'game',
      room: roomFixture({ ...custom }),
    });
    expect(three.find('.game__rule-scope').text()).toBe('本房规则');
    const text = flat(three.find('.game__rule-body').text());
    expect(text).toContain('综合倍数 = 叫抢倍数，炸弹不翻倍，春天/反春不翻倍，封顶 8 倍');
    expect(text).toContain('三带一：关闭；三带二：允许');
    expect(text).toContain('顺子：4 张及以上');
    expect(text).not.toContain('禁用三带一');

    const two = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'game',
      room: roomFixture({ maxPlayers: 2, ...custom }),
    });
    expect(two.find('.game__rule-scope').text()).toBe('本房规则');
    expect(flat(two.find('.game__rule-body').text())).toContain('封顶 8 倍');
  });

  it('room 快照：跑得快开关按快照展示', () => {
    const pdkRules: PdkRulesConfig = {
      ...DEFAULT_PDK_RULES,
      bareTrioEnabled: false,
      trioWithPairEnabled: true,
      fourWithTwoEnabled: false,
      baobenEnabled: false,
      multiplierCap: 128,
    };
    const w = mountDialog({
      modeKey: 'paodekuai',
      prefix: 'game',
      room: roomFixture({ gameType: 'paodekuai', maxPlayers: 3, pdkRules }),
    });
    expect(w.find('.game__rule-scope').text()).toBe('本房规则');
    const text = flat(w.find('.game__rule-body').text());
    expect(text).toContain('裸三张：关闭；三带二：开启');
    expect(text).toContain('四带二：关闭；两张带牌：随四带二关闭');
    expect(text).toContain('倍数构成：炸弹翻倍；关牌翻倍；春天翻倍；封顶 128 倍');
    expect(text).toContain('保本：关闭（输家剩 1 张照常支付）');
  });

  it('room 快照麻将：tdh / 成都 / 红中 / sx，且不套大厅换三张选项', () => {
    const tdh: MahjongRulesConfig = {
      ...DEFAULT_TUIDAOHU_RULES,
      tdh: { ...DEFAULT_TUIDAOHU_RULES.tdh!, allowChi: false, drawWallLeft: 9 },
    };
    const tdhW = mountDialog({
      modeKey: 'mahjong:tdh',
      prefix: 'game',
      room: roomFixture({ gameType: 'mahjong', variant: 'tdh', maxPlayers: 4, mahjongRules: tdh }),
    });
    expect(tdhW.find('.game__rule-scope').text()).toBe('本房规则');
    const tdhText = flat(tdhW.find('.game__rule-body').text());
    expect(tdhText).toContain('推倒胡设置');
    expect(tdhText).toContain('吃牌：不允许');
    expect(tdhText).toContain('牌墙剩余 ≤ 9 张时黄庄');

    // 2026-12-30：room 快照缺省 → 全局回落；人数按 maxPlayers=2 取二人场规则（读 twoPlayer）
    storeWithGames({ mahjongRulesByVariant: { tdh: mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES) } });
    const tdh2W = mountDialog({
      modeKey: 'mahjong:tdh',
      prefix: 'game',
      room: roomFixture({ gameType: 'mahjong', variant: 'tdh', maxPlayers: 2 }),
    });
    expect(tdh2W.find('.game__rule-scope').text()).toBe('全局配置');
    const tdh2Text = flat(tdh2W.find('.game__rule-body').text());
    expect(tdh2Text).toContain('二人场：买马 4 张 · 鬼牌 花牌');

    // 4 人 room 不出现二人场行
    const tdh4W = mountDialog({
      modeKey: 'mahjong:tdh',
      prefix: 'game',
      room: roomFixture({ gameType: 'mahjong', variant: 'tdh', maxPlayers: 4 }),
    });
    expect(flat(tdh4W.find('.game__rule-body').text())).not.toContain('二人场');

    const store = storeWithGames({ exchangeThreeSelectable: true });
    store.setMahjongExchangeThree('xzdd', true);
    const xzddOff: MahjongRulesConfig = {
      ...DEFAULT_CHENGDU_RULES,
      exchangeThreeEnabled: false,
      fanCap: 5,
    };
    const xzddW = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({ gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4, mahjongRules: xzddOff }),
    });
    const xzddText = flat(xzddW.find('.game__rule-body').text());
    expect(xzddText).toContain('换三张：关');
    expect(xzddText).toContain('封顶 5 番');
    expect(xzddText).not.toContain('换三张：开');

    store.setMahjongExchangeThree('xzdd', false);
    const xzddOn: MahjongRulesConfig = {
      ...DEFAULT_CHENGDU_RULES,
      exchangeThreeEnabled: true,
    };
    const xzddOnW = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({ gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4, mahjongRules: xzddOn }),
    });
    const xzddOnText = flat(xzddOnW.find('.game__rule-body').text());
    expect(xzddOnText).toContain('换三张：开');
    expect(xzddOnText).not.toContain('换三张：关');

    const hz: MahjongRulesConfig = {
      ...DEFAULT_CHENGDU_HZ_RULES,
      hz: {
        ...DEFAULT_CHENGDU_HZ_RULES.hz!,
        hongzhong: { ...DEFAULT_CHENGDU_HZ_RULES.hz!.hongzhong, exchangeable: true },
      },
    };
    const hzW = mountDialog({
      modeKey: 'mahjong:xzdd_hz',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd_hz',
        maxPlayers: 4,
        mahjongRules: hz,
      }),
    });
    expect(flat(hzW.find('.game__rule-body').text())).toContain('带红中：可参与换三张');

    const sxW = mountDialog({
      modeKey: 'mahjong:sx',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'sx',
        maxPlayers: 4,
        sxRules: customSxRules(),
      }),
    });
    expect(sxW.find('.game__rule-scope').text()).toBe('本房规则');
    const sxText = flat(sxW.find('.game__rule-body').text());
    expect(sxText).toContain('山西麻将设置');
    expect(sxText).toContain('报听：必须报听（上架）');
    expect(sxText).toContain('缺门：必须缺一门');
  });

  it('旧房麻将无快照：按 profile 覆盖且不套大厅选择；错 variant profile 忽略', () => {
    const globalView = mahjongRulesClientView({
      ...DEFAULT_CHENGDU_RULES,
      exchangeThreeEnabled: true,
      fanCap: 5,
    });
    const store = storeWithGames({
      mahjongRulesByVariant: { xzdd: globalView },
      exchangeThreeSelectable: true,
    });
    store.setMahjongExchangeThree('xzdd', true);
    const profileOff = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        profileId: 'xzdd_exchange_off',
      }),
    });
    expect(profileOff.find('.game__rule-scope').text()).toBe('全局配置');
    const offText = flat(profileOff.find('.game__rule-body').text());
    expect(offText).toContain('换三张：关');
    expect(offText).toContain('封顶 5 番');
    expect(offText).not.toContain('换三张：开');

    // 无 profile 的旧房也不套大厅选择（全局视图 exchangeThree=true，大厅选择=false）
    store.setMahjongExchangeThree('xzdd', false);
    const noProfile = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({ gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4 }),
    });
    expect(flat(noProfile.find('.game__rule-body').text())).toContain('换三张：开');

    // 错 variant profile 被忽略，仍按全局视图
    const wrongProfile = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        profileId: 'xlch_exchange_off',
      }),
    });
    expect(flat(wrongProfile.find('.game__rule-body').text())).toContain('换三张：开');
  });

  it('旧房麻将无快照/坏快照：null、{}、sx 缺 sx 不被 parser 补默认误判为本房规则', () => {
    const globalView = mahjongRulesClientView({
      ...DEFAULT_CHENGDU_RULES,
      fanCap: 5,
      exchangeThreeEnabled: true,
    });
    storeWithGames({ mahjongRulesByVariant: { xzdd: globalView } });
    for (const mahjongRules of [null, {}] as unknown[]) {
      const w = mountDialog({
        modeKey: 'mahjong:xzdd',
        prefix: 'game',
        room: roomFixture({
          gameType: 'mahjong',
          variant: 'xzdd',
          maxPlayers: 4,
          mahjongRules: mahjongRules as never,
        }),
      });
      expect(w.find('.game__rule-scope').text()).not.toBe('本房规则');
      const text = flat(w.find('.game__rule-body').text());
      expect(text).toContain('封顶 5 番');
      expect(text).not.toContain('undefined');
    }

    const sxBad = mountDialog({
      modeKey: 'mahjong:sx',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'sx',
        maxPlayers: 4,
        // 只有 preset，缺 sx（parser 会补默认，必须在 helper 处拦截）
        sxRules: { preset: 'shanxi' } as never,
      }),
    });
    expect(sxBad.find('.game__rule-scope').text()).not.toBe('本房规则');
  });

  it('跨玩法快照字段忽略：pdk 房带 ddzRules 不展示斗地主规则', () => {
    const custom = customDdz();
    const w = mountDialog({
      modeKey: 'paodekuai',
      prefix: 'game',
      room: roomFixture({
        gameType: 'paodekuai',
        maxPlayers: 3,
        ...custom,
      }),
    });
    expect(w.find('.game__rule-scope').text()).not.toBe('本房规则');
    expect(flat(w.find('.game__rule-body').text())).not.toContain('炸弹不翻倍');
  });

  it('view 快照优先：ddz/pdk/mahjong 用区分性值覆盖 room 与全局', () => {
    const custom = customDdz();
    storeWithGames({
      ddzRules: { ...DEFAULT_DDZ_RULES, multiplierCap: 32 },
      pdkRules: { ...DEFAULT_PDK_RULES, multiplierCap: 64 - 1 },
      mahjongRulesByVariant: {
        xzdd: mahjongRulesClientView({ ...DEFAULT_CHENGDU_RULES, fanCap: 7 }),
      },
    });
    const ddzView = playerViewFixture({
      roomCode: 'ROOM01',
      ddzRules: { ...DEFAULT_DDZ_RULES, multiplierCap: 8 },
    });
    const ddzW = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'table',
      view: ddzView,
      room: roomFixture({ ...custom, ddzRules: { ...DEFAULT_DDZ_RULES, multiplierCap: 16 } }),
    });
    expect(ddzW.find('.table__rule-scope').text()).toBe('本局规则');
    const ddzText = flat(ddzW.find('.table__rule-body').text());
    expect(ddzText).toContain('封顶 8 倍');
    expect(ddzText).not.toContain('封顶 16 倍');
    expect(ddzText).not.toContain('封顶 32 倍');

    const pdkW = mountDialog({
      modeKey: 'paodekuai',
      prefix: 'table',
      view: pdkView({ ...DEFAULT_PDK_RULES, multiplierCap: 99 }),
      room: roomFixture({
        gameType: 'paodekuai',
        maxPlayers: 3,
        pdkRules: { ...DEFAULT_PDK_RULES, multiplierCap: 88 },
      }),
    });
    expect(pdkW.find('.table__rule-scope').text()).toBe('本局规则');
    const pdkText = flat(pdkW.find('.table__rule-body').text());
    expect(pdkText).toContain('封顶 99 倍');
    expect(pdkText).not.toContain('封顶 88 倍');

    const mjW = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'table',
      view: mjView('xzdd', { ...DEFAULT_CHENGDU_RULES, fanCap: 4 }),
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        mahjongRules: { ...DEFAULT_CHENGDU_RULES, fanCap: 5 },
      }),
    });
    expect(mjW.find('.table__rule-scope').text()).toBe('本局规则');
    const mjText = flat(mjW.find('.table__rule-body').text());
    expect(mjText).toContain('封顶 4 番');
    expect(mjText).not.toContain('封顶 5 番');
    expect(mjText).not.toContain('封顶 7 番');
  });

  it('阻断-1：view 存在但无 ddz/麻将快照 → 回落全局/静态，绝不读取 room', () => {
    const custom = customDdz();
    storeWithGames({
      ddzRules: { ...DEFAULT_DDZ_RULES, multiplierCap: 32 },
      mahjongRulesByVariant: {
        xzdd: mahjongRulesClientView({ ...DEFAULT_CHENGDU_RULES, fanCap: 7 }),
      },
    });
    const ddzView = playerViewFixture({ roomCode: 'ROOM01' });
    const w = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'table',
      view: ddzView,
      room: roomFixture({ ...custom, ddzRules: { ...DEFAULT_DDZ_RULES, multiplierCap: 16 } }),
    });
    expect(w.find('.table__rule-scope').text()).toBe('全局配置');
    const text = flat(w.find('.table__rule-body').text());
    expect(text).toContain('封顶 32 倍');
    expect(text).not.toContain('封顶 16 倍');
    expect(text).not.toContain('本房规则');

    const mjW = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'table',
      view: mjView('xzdd', undefined),
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        mahjongRules: { ...DEFAULT_CHENGDU_RULES, fanCap: 5 },
      }),
    });
    expect(mjW.find('.table__rule-scope').text()).toBe('全局配置');
    const mjText = flat(mjW.find('.table__rule-body').text());
    expect(mjText).toContain('封顶 7 番');
    expect(mjText).not.toContain('封顶 5 番');
    expect(mjText).not.toContain('本房规则');

    // view 合法默认快照仍标本局
    const defaultViewW = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'table',
      view: playerViewFixture({ roomCode: 'ROOM01', ddzRules: { ...DEFAULT_DDZ_RULES } }),
      room: roomFixture({ ...custom }),
    });
    expect(defaultViewW.find('.table__rule-scope').text()).toBe('本局规则');
    expect(flat(defaultViewW.find('.table__rule-body').text())).toContain(
      '综合倍数 = 叫抢倍数 × 2^(局内炸弹数) × 春天倍数',
    );
  });

  it('坏形状/非法 view 与 room 守卫：不抛错、不读 room、回落 modeKey/不渲染', () => {
    const custom = customDdz();
    // 非法 gameType view + room 自定义 → 不读 room，回落 modeKey 静态
    const badGameType = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'table',
      view: { ...playerViewFixture({ roomCode: 'ROOM01' }), gameType: 'nope' } as never,
      room: roomFixture({ ...custom }),
    });
    expect(badGameType.find('.table__rule-scope').text()).toBe('通用规则说明');
    expect(flat(badGameType.find('.table__rule-body').text())).not.toContain('炸弹不翻倍');

    // 缺 gameType 的 pdk 视图（带 canPass）→ resolveGameType 抛错但被捕获
    const badPdk = mountDialog({
      modeKey: 'paodekuai',
      prefix: 'table',
      view: {
        roomCode: 'ROOM01',
        canPass: false,
        pdkRules: { ...DEFAULT_PDK_RULES, multiplierCap: 99 },
      } as never,
      room: roomFixture({
        gameType: 'paodekuai',
        maxPlayers: 3,
        pdkRules: { ...DEFAULT_PDK_RULES, multiplierCap: 88 },
      }),
    });
    expect(badPdk.find('.table__rule-scope').text()).toBe('通用规则说明');
    const badPdkText = flat(badPdk.find('.table__rule-body').text());
    expect(badPdkText).not.toContain('封顶 99 倍');
    expect(badPdkText).not.toContain('封顶 88 倍');

    // 非法 variant → xzdd
    const badVariant = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd_bad' as never,
        maxPlayers: 4,
      }),
    });
    expect(badVariant.find('.game__rule-title').text()).toContain('四川麻将·血战到底');

    // room 非 RoomInfo 形状：[] / {data:[]} / {code:123} 被忽略 → 回落 modeKey 静态
    for (const badRoom of [[], { data: [] }, { code: 123 }] as unknown[]) {
      const w = mountDialog({
        modeKey: 'doudizhu',
        prefix: 'game',
        room: badRoom as never,
      });
      expect(w.find('.game__rule-scope').text()).toBe('通用规则说明');
    }

    // {} view 按旧 ddz 上下文（无快照回落静态），且不读 room
    const emptyView = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'table',
      view: {} as never,
      room: roomFixture({ ...custom }),
    });
    expect(emptyView.find('.table__rule-scope').text()).toBe('通用规则说明');
    expect(flat(emptyView.find('.table__rule-body').text())).not.toContain('炸弹不翻倍');

    // 无 modeKey 且无有效来源 → 不渲染
    const none = mountDialog({ prefix: 'lobby' });
    expect(none.find('.rule-dialog').exists()).toBe(false);
  });

  it('错 preset / 非 sx 缺 preset 的麻将快照不标为本房规则', () => {
    storeWithGames({
      mahjongRulesByVariant: {
        xzdd: mahjongRulesClientView({ ...DEFAULT_CHENGDU_RULES, fanCap: 7 }),
      },
    });
    const wrongPreset = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        mahjongRules: { ...DEFAULT_CHENGDU_HZ_RULES } as never,
      }),
    });
    expect(wrongPreset.find('.game__rule-scope').text()).toBe('全局配置');
    expect(flat(wrongPreset.find('.game__rule-body').text())).toContain('封顶 7 番');

    const missingPreset = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        mahjongRules: { ...DEFAULT_CHENGDU_RULES, preset: undefined } as never,
      }),
    });
    expect(missingPreset.find('.game__rule-scope').text()).not.toBe('本房规则');
  });

  it('room.gameType/variant 缺省：旧房按斗地主/ xzdd 解析且不崩溃', () => {
    const noGameType = mountDialog({
      modeKey: 'doudizhu',
      prefix: 'game',
      room: roomFixture({ ...customDdz(), gameType: undefined }),
    });
    expect(noGameType.find('.game__rule-title').text()).toContain('斗地主 玩法介绍');
    expect(noGameType.find('.game__rule-scope').text()).toBe('本房规则');

    storeWithGames();
    const noVariant = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: undefined,
        maxPlayers: 4,
        mahjongRules: { ...DEFAULT_CHENGDU_RULES, fanCap: 4 },
      }),
    });
    expect(noVariant.find('.game__rule-title').text()).toContain('四川麻将·血战到底');
    expect(noVariant.find('.game__rule-scope').text()).toBe('本房规则');
  });
});

describe('代码审查补充：非法 view 不套大厅换三张 / view 麻将与 sx / 稀疏快照守卫', () => {
  const flat = (text: string) => text.replace(/\s+/g, ' ');

  it('麻将：view 快照时不套大厅换三张选项（反向值）', () => {
    const globalView = mahjongRulesClientView({
      ...DEFAULT_CHENGDU_RULES,
      exchangeThreeEnabled: true,
      fanCap: 7,
    });
    const store = storeWithGames({
      mahjongRulesByVariant: { xzdd: globalView },
      exchangeThreeSelectable: true,
    });
    store.setMahjongExchangeThree('xzdd', true);
    const w = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'table',
      view: mjView('xzdd', { ...DEFAULT_CHENGDU_RULES, exchangeThreeEnabled: false, fanCap: 4 }),
    });
    expect(w.find('.table__rule-scope').text()).toBe('本局规则');
    const text = flat(w.find('.table__rule-body').text());
    expect(text).toContain('换三张：关');
    expect(text).toContain('封顶 4 番');
    expect(text).not.toContain('换三张：开');
    expect(text).not.toContain('封顶 7 番');
  });

  it('非法 view + 大厅换三张开：不套大厅选择，回落全局视图', () => {
    const globalView = mahjongRulesClientView({
      ...DEFAULT_CHENGDU_RULES,
      exchangeThreeEnabled: false,
      fanCap: 5,
    });
    const store = storeWithGames({
      mahjongRulesByVariant: { xzdd: globalView },
      exchangeThreeSelectable: true,
    });
    store.setMahjongExchangeThree('xzdd', true);
    const w = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'table',
      view: { gameType: 'nope' } as never,
    });
    expect(w.find('.table__rule-scope').text()).toBe('全局配置');
    const text = flat(w.find('.table__rule-body').text());
    expect(text).toContain('换三张：关');
    expect(text).toContain('封顶 5 番');
    expect(text).not.toContain('换三张：开');
  });

  it('view sx 快照：按本局快照展示', () => {
    const sxFull = parseMahjongRulesSnapshot(customSxRules());
    const w = mountDialog({
      modeKey: 'mahjong:sx',
      prefix: 'table',
      view: mjView('sx', sxFull),
    });
    expect(w.find('.table__rule-title').text()).toContain('山西麻将');
    expect(w.find('.table__rule-scope').text()).toBe('本局规则');
    const text = flat(w.find('.table__rule-body').text());
    expect(text).toContain('山西麻将设置');
    expect(text).toContain('报听：必须报听（上架）');
  });

  it('稀疏快照（只有 preset / sx 空对象）不被 parser 补默认误判为本房规则', () => {
    const globalView = mahjongRulesClientView({
      ...DEFAULT_CHENGDU_RULES,
      fanCap: 7,
    });
    storeWithGames({ mahjongRulesByVariant: { xzdd: globalView } });
    const minimalChengdu = mountDialog({
      modeKey: 'mahjong:xzdd',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        mahjongRules: { preset: 'chengdu' } as never,
      }),
    });
    expect(minimalChengdu.find('.game__rule-scope').text()).toBe('全局配置');
    expect(flat(minimalChengdu.find('.game__rule-body').text())).toContain('封顶 7 番');

    const minimalSx = mountDialog({
      modeKey: 'mahjong:sx',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'sx',
        maxPlayers: 4,
        sxRules: { preset: 'shanxi', sx: {} } as never,
      }),
    });
    expect(minimalSx.find('.game__rule-scope').text()).not.toBe('本房规则');

    const minimalSxView = mountDialog({
      modeKey: 'mahjong:sx',
      prefix: 'table',
      view: mjView('sx', { preset: 'shanxi', sx: {} } as never),
    });
    expect(minimalSxView.find('.table__rule-scope').text()).not.toBe('本局规则');
  });
});

describe('2026-12-26 规则弹层：加宽 + 章节导航', () => {
  it('章节导航：默认第一段可见，点击切换只显示目标 section，全文仍在 DOM', async () => {
    const wrapper = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
    const navItems = wrapper.findAll('.rule-nav-item');
    const sections = wrapper.findAll('.rule-section');
    expect(navItems.length).toBe(sections.length);
    expect(navItems.length).toBeGreaterThan(1);
    expect(navItems.map((n) => n.text().trim())).toEqual(
      wrapper.findAll('.rule-section-title').map((t) => t.text().trim()),
    );
    expect(navItems[0]!.classes()).toContain('rule-nav-item--active');
    expect((sections[0]!.element as HTMLElement).style.display).not.toBe('none');
    expect((sections[1]!.element as HTMLElement).style.display).toBe('none');

    await navItems[1]!.trigger('click');
    expect(wrapper.findAll('.rule-nav-item')[1]!.classes()).toContain('rule-nav-item--active');
    expect((wrapper.findAll('.rule-section')[0]!.element as HTMLElement).style.display).toBe('none');
    expect((wrapper.findAll('.rule-section')[1]!.element as HTMLElement).style.display).not.toBe('none');
    expect(wrapper.find('.rule-body').text(), '非当前段文本仍在 DOM').toContain('王炸');
  });

  it('切换 modeKey 后章节复位到第一段，不越界', async () => {
    const wrapper = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
    const navItems = wrapper.findAll('.rule-nav-item');
    await navItems[navItems.length - 1]!.trigger('click');
    await wrapper.setProps({ modeKey: 'paodekuai' });
    await nextTick();
    const first = wrapper.findAll('.rule-section')[0]!;
    expect((first.element as HTMLElement).style.display).not.toBe('none');
    expect(wrapper.findAll('.rule-nav-item')[0]!.classes()).toContain('rule-nav-item--active');
    expect(wrapper.find('.rule-body').text()).toContain('超时与托管');
  });

  it('章节导航键盘可达：Enter/Space 切换章节，ARIA 关联 tab 与 panel', async () => {
    const wrapper = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
    const navItems = wrapper.findAll('.rule-nav-item');
    expect(navItems[0]!.attributes('tabindex')).toBe('0');
    expect(navItems[1]!.attributes('aria-controls')).toBe(
      wrapper.findAll('.rule-section')[1]!.attributes('id'),
    );
    expect(wrapper.findAll('.rule-section')[1]!.attributes('aria-labelledby')).toBe(
      navItems[1]!.attributes('id'),
    );

    await navItems[1]!.trigger('keydown', { key: 'Enter' });
    expect((wrapper.findAll('.rule-section')[1]!.element as HTMLElement).style.display).not.toBe(
      'none',
    );
    expect((wrapper.findAll('.rule-section')[0]!.element as HTMLElement).style.display).toBe('none');

    const navAfter = wrapper.findAll('.rule-nav-item');
    await navAfter[2]!.trigger('keydown', { key: ' ' });
    expect((wrapper.findAll('.rule-section')[2]!.element as HTMLElement).style.display).not.toBe(
      'none',
    );
    expect((wrapper.findAll('.rule-section')[1]!.element as HTMLElement).style.display).toBe('none');
  });

  it('源码级：加宽面板、flex 内容区与双写锚点', () => {
    const component = collectSourceFiles().find(
      (f) => f.path === 'src/components/GameRuleDialog.vue',
    )!;
    const code = stripComments(component.content);
    const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(style).toMatch(/\.rule-panel\s*\{[^}]*width:\s*1040px/);
    expect(style).toMatch(/\.rule-panel\s*\{[^}]*max-width:\s*88%/);
    expect(style).toMatch(/\.rule-panel\s*\{[^}]*max-height:\s*86%/);
    expect(style).toMatch(/\.rule-content\s*\{[^}]*min-height:\s*0/);
    expect(style).toMatch(/\.rule-nav\s*\{[^}]*min-height:\s*0/);
    expect(code).toContain('v-show="si === activeIndex"');
    expect(code).toContain('${prefix}__rule-nav');
  });
});


describe('二人麻将 ermj 规则弹层两形态快照', () => {
  const flat = (text: string) => text.replace(/\s+/g, ' ');
  it('room 快照：ermjRules 4 键生效（minFanToHu=2 / allowChi=false）', () => {
    storeWithGames({});
    const ermjRules = {
      ...DEFAULT_ERMJ_RULES_INPUT,
      ermj: {
        ...DEFAULT_ERMJ_RULES_INPUT.ermj,
        minFanToHu: 2,
        allowChi: false,
      },
    };
    const w = mountDialog({
      modeKey: 'mahjong:ermj',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'ermj',
        maxPlayers: 2,
        ermjRules,
      }),
    });
    expect(w.find('.game__rule-scope').text()).toBe('本房规则');
    const text = flat(w.find('.game__rule-body').text());
    expect(text).toContain('二人麻将设置');
    expect(text).toContain('吃牌：不允许');
    expect(text).toContain('起胡番：2 番');
  });

  it('view 快照：完整 ermj 配置按本局展示；稀疏坏快照不误判', () => {
    storeWithGames({});
    const full = parseMahjongRulesSnapshot({
      preset: 'ermj',
      rulesVersion: 1,
      claimWindowMs: 5000,
      ermj: { ...DEFAULT_ERMJ_RULES_CONFIG },
    });
    const viewW = mountDialog({
      modeKey: 'mahjong:ermj',
      prefix: 'table',
      view: mjView('ermj', full, {
        playerCount: 2,
        cardCounts: [0, 0],
        trustees: [false, false],
        lackSuits: [null, null],
        melds: [[], []],
        discards: [[], []],
        isOut: [false, false],
      }),
    });
    expect(viewW.find('.table__rule-scope').text()).toBe('本局规则');
    const text = flat(viewW.find('.table__rule-body').text());
    expect(text).toContain('二人麻将设置');
    expect(text).toContain('起胡番：无门槛');
    expect(text).toContain('吃牌：允许（仅万）');

    const badW = mountDialog({
      modeKey: 'mahjong:ermj',
      prefix: 'game',
      room: roomFixture({
        gameType: 'mahjong',
        variant: 'ermj',
        maxPlayers: 2,
        ermjRules: { preset: 'ermj' } as never,
      }),
    });
    expect(badW.find('.game__rule-scope').text()).not.toBe('本房规则');
  });
});
