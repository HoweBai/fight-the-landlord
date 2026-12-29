import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_RULES,
  DEFAULT_ERMJ_RULES_CONFIG,
  mahjongRulesClientView,
  parseMahjongRules,
  type MahjongPlayerView,
  type MahjongSettlementResult,
} from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import MahjongBoard from '../src/components/table/mahjong/MahjongBoard.vue';
import MahjongSettlement from '../src/components/MahjongSettlement.vue';
import { normalizeClientConfig } from '../src/composables/useClientConfig';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { FakeSocket } from './helpers/fake-socket';

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();
const LEVELS = [{ name: '场', baseScore: 15 }];

function ok(body: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
}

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

function ermjConfig(over: Partial<ClientConfigState> = {}): ClientConfigState {
  const xzddView = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
  const ermjView = mahjongRulesClientView(
    ermjRules({ minFanToHu: 12, allowChi: false, fanCap: 8 }),
  );
  return {
    baseScoreLevels: LEVELS,
    friendRoomEnabled: true,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    reliefEnabled: false,
    reliefAdpid: '',
    entryMultiplier: 10,
    rechargeEnabled: false,
    withdrawEnabled: false,
    coinPerYuan: null,
    rechargePackages: [],
    withdrawMinCoins: null,
    withdrawMaxCoinsPerOrder: null,
    withdrawDailyMaxCoins: null,
    withdrawReAuthEnabled: false,
    version: 5,
    mahjongRules: xzddView,
    mahjongRulesByVariant: { xzdd: xzddView, ermj: ermjView },
    games: {
      mahjong: {
        enabled: true,
        supportedPlayerCounts: [2, 4],
        defaultPlayerCount: 4,
        baseScoreLevels: LEVELS,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        mahjongRules: xzddView,
        variants: {
          xzdd: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: LEVELS,
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
            mahjongRules: xzddView,
          },
          ermj: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: LEVELS,
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
            mahjongRules: ermjView,
          },
        },
      },
    },
    ...over,
  } as ClientConfigState;
}

function roomFixture() {
  return {
    code: 'ERMJNEW',
    mode: 'practice',
    status: 'waiting',
    playerCount: 1,
    maxPlayers: 2,
    baseScore: 15,
    gameType: 'mahjong',
    variant: 'ermj',
    ermjRules: {
      preset: 'ermj',
      rulesVersion: 1,
      claimWindowMs: 5000,
      ermj: { ...DEFAULT_ERMJ_RULES_CONFIG },
    },
  };
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

describe('二人麻将好友房规则表单（game.vue）', () => {
  let pinia: ReturnType<typeof createPinia>;
  let wrapper: VueWrapper | null = null;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
    clientConfig.token = '';
  });

  afterEach(() => {
    stopGameSession();
    clearSession();
    wrapper?.unmount();
    wrapper = null;
    vi.unstubAllGlobals();
  });

  function mountGame(config: ClientConfigState = ermjConfig()) {
    const calls: FetchCall[] = [];
    const store = useGameStore();
    store.setClientConfig(config);
    store.setActiveMode('mahjong', 'ermj');
    store.setSelectedBaseScore(15);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        return ok(
          init?.method === 'POST'
            ? { code: 0, data: roomFixture() }
            : url.includes('/card-counter/status')
              ? { code: 0, data: { credits: 0, passExpiresAt: null } }
              : { code: 0, data: [] },
        );
      }),
    );
    startGameSession(() => new FakeSocket());
    wrapper = mount(GamePage, { global: { plugins: [pinia] } });
    return { calls };
  }

  async function openFriends(): Promise<void> {
    const btn = wrapper!.findAll('button').find((b) => flat(b.text()) === '好友房');
    await btn!.trigger('click');
    await flushPromises();
  }

  async function clickCreate(): Promise<void> {
    const btn = wrapper!.findAll('button').find((b) => flat(b.text()) === '创建房间');
    await btn!.trigger('click');
    await flushPromises();
  }

  function posts(calls: FetchCall[]): FetchCall[] {
    return calls.filter((c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'));
  }

  it('渲染 3 组控件、初值取全局视图、不渲染成都/推倒胡/红中表单', async () => {
    mountGame();
    await flushPromises();
    await openFriends();
    const form = wrapper!.find('.game__ermj-rules');
    expect(form.exists()).toBe(true);
    expect(wrapper!.find('.game__mahjong-rules').exists()).toBe(false);
    expect(wrapper!.find('.game__sx-rules').exists()).toBe(false);
    const titles = form.findAll('.game__rule-group-title').map((t) => flat(t.text()));
    expect(titles).toEqual(['胡牌', '行牌', '杠与流局']);
    for (const field of [
      'allowDiscardWin',
      'allowRobKong',
      'passHuLock',
      'minFanToHu',
      'fanCap',
      'allowChi',
      'drawWallLeft',
      'claimWindowMs',
      'gangPayEnabled',
      'refundGangOnDraw',
      'gangScores.melded',
      'gangScores.added',
      'gangScores.concealed',
    ]) {
      expect(form.find(`[data-field="${field}"]`).exists(), field).toBe(true);
    }
    expect(
      (form.find('[data-field="minFanToHu"]').element as HTMLInputElement).value,
    ).toBe('12');
    expect((form.find('[data-field="fanCap"]').element as HTMLInputElement).value).toBe('8');
    expect((form.find('[data-field="claimWindowMs"]').element as HTMLInputElement).value).toBe(
      '5000',
    );
    expect(form.find('[data-field="claimWindowMs"]').attributes('disabled')).toBeDefined();
    expect(form.find('[data-field="allowChi"]').attributes('aria-checked')).toBe('false');
  });

  it('重置恢复全局基线；改动提交 ermjRules（variant/playerCount=2，不发通用 mahjongRules）', async () => {
    const { calls } = mountGame();
    await flushPromises();
    await openFriends();
    const form = wrapper!.find('.game__ermj-rules');
    await form.find('[data-field="minFanToHu"]').setValue('20');
    await form.find('[data-field="fanCap"]').setValue('30');
    await form.find('[data-field="gangScores.melded"]').setValue('4');
    await form.find('[data-field="allowChi"]').trigger('click');
    await form.find('[data-field="gangPayEnabled"]').trigger('click');
    await flushPromises();

    await form.find('.game__rule-reset').trigger('click');
    await flushPromises();
    expect(
      (form.find('[data-field="minFanToHu"]').element as HTMLInputElement).value,
    ).toBe('12');
    expect((form.find('[data-field="fanCap"]').element as HTMLInputElement).value).toBe('8');
    expect(
      (form.find('[data-field="gangScores.melded"]').element as HTMLInputElement).value,
    ).toBe('1');
    expect(form.find('[data-field="allowChi"]').attributes('aria-checked')).toBe('false');
    expect(form.find('[data-field="gangPayEnabled"]').attributes('aria-checked')).toBe('false');

    await form.find('[data-field="minFanToHu"]').setValue('20');
    await form.find('[data-field="fanCap"]').setValue('30');
    await form.find('[data-field="gangScores.melded"]').setValue('4');
    await form.find('[data-field="allowChi"]').trigger('click');
    await form.find('[data-field="gangPayEnabled"]').trigger('click');
    await flushPromises();
    await clickCreate();
    const list = posts(calls);
    expect(list).toHaveLength(1);
    const body = JSON.parse(String(list[0]!.init!.body)) as Record<string, unknown>;
    expect(body.gameType).toBe('mahjong');
    expect(body.variant).toBe('ermj');
    expect(body.playerCount).toBe(2);
    expect(body.ermjRules).toEqual({
      allowDiscardWin: true,
      allowRobKong: true,
      allowChi: true,
      minFanToHu: 20,
      fanCap: 30,
      drawWallLeft: 0,
      passHuLock: false,
      gangPayEnabled: true,
      gangScores: { melded: 4, added: 1, concealed: 2 },
      refundGangOnDraw: false,
    });
    expect(body).not.toHaveProperty('mahjongRules');
    expect(body).not.toHaveProperty('sxRules');
    expect(body).not.toHaveProperty('profileId');
  });

  it('人数交集为空（ermj 开启但服务端 supportedPlayerCounts=[4]）：入口按钮禁用且不显示 0 人', async () => {
    const cfg = ermjConfig();
    cfg.games!.mahjong!.supportedPlayerCounts = [4];
    const { calls } = mountGame(cfg);
    const store = useGameStore();
    expect(store.activePlayerCounts).toEqual([]);
    expect(store.effectivePlayerCount).toBe(0);
    await flushPromises();
    expect(flat(wrapper!.find('.game__hero-tag').text())).toBe('—');
    const start = wrapper!.findAll('button').find((b) => flat(b.text()) === '开始游戏')!;
    expect(start.attributes('disabled')).toBeDefined();
    await start.trigger('click');
    await flushPromises();
    await openFriends();
    const create = wrapper!.find('.game__create-room');
    expect(create.attributes('disabled')).toBeDefined();
    await create.trigger('click');
    await flushPromises();
    expect(posts(calls)).toHaveLength(0);
  });

  it('范围校验：minFanToHu=201 / gangScores.added=11 本地报错且不发请求', async () => {
    const { calls } = mountGame();
    await flushPromises();
    await openFriends();
    const form = wrapper!.find('.game__ermj-rules');
    await form.find('[data-field="minFanToHu"]').setValue('201');
    await clickCreate();
    expect(posts(calls)).toHaveLength(0);
    await form.find('[data-field="minFanToHu"]').setValue('0');
    await form.find('[data-field="gangScores.added"]').setValue('11');
    await clickCreate();
    expect(posts(calls)).toHaveLength(0);
  });
});

function ermjView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'ERMJ1',
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'ermj',
    version: 1,
    state: 'play',
    baseScore: 15,
    seat: 0,
    hand: [{ s: 0, r: 1 }],
    cardCounts: [1, 0],
    trustees: [false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 0,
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
    windowId: 'w1',
    ...over,
  };
}

function mountBoard(view: MahjongPlayerView) {
  return mount(MahjongBoard, {
    props: {
      view,
      mySeat: 0,
      seconds: 10,
      busy: false,
      interactive: true,
      settlementArrived: false,
      settlementRevealed: false,
      waitingForDeal: false,
      roomCode: 'ERMJ1',
      seatNames: { 0: '我', 1: '对手' },
      balances: [1000, 1000],
      levelName: '场',
    },
    global: { plugins: [createPinia()] },
  });
}

describe('二人麻将 2 人牌桌按钮显隐（由服务端 claimsForMe 派生）', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('规则关吃/禁点炮/过水锁/高门槛且服务端只给 pass：无吃/胡/碰/杠按钮', () => {
    const w = mountBoard(
      ermjView({
        state: 'claim',
        currentPlayer: 1,
        activeSeats: [0],
        windowId: 'claim:1',
        claimsForMe: [{ claim: 'pass' }],
      }),
    );
    const labels = w.findAll('.mj-tray__btn').map((b) => flat(b.text()));
    expect(labels).toEqual(['过']);
    expect(labels).not.toContain('吃');
    expect(labels).not.toContain('胡');
    expect(labels).not.toContain('碰');
    expect(labels).not.toContain('杠');
  });

  it('吃候选（显式 tiles）点击 emit claim chi + tiles；自摸胡 emit selfDrawHu', async () => {
    const chiTiles = [
      { s: 0 as const, r: 1 },
      { s: 0 as const, r: 2 },
    ];
    const chiW = mountBoard(
      ermjView({
        state: 'claim',
        currentPlayer: 1,
        activeSeats: [0],
        windowId: 'claim:1',
        discards: [[], [{ s: 0, r: 3 }]],
        claimsForMe: [
          { claim: 'chi', tile: { s: 0, r: 3 }, tiles: chiTiles },
          { claim: 'pass' },
        ],
      }),
    );
    expect(chiW.findAll('.mj-tray__btn').map((b) => flat(b.text()))).toEqual([
      '吃 1万2万',
      '过',
    ]);
    await chiW.findAll('.mj-tray__btn')[0]!.trigger('click');
    expect(chiW.emitted('mahjong')?.[0]).toEqual([
      { type: 'claim', claim: 'chi', tiles: chiTiles },
      'claim:1',
    ]);

    const huW = mountBoard(
      ermjView({
        state: 'play',
        currentPlayer: 0,
        activeSeats: [0],
        windowId: 'turn:1',
        claimsForMe: [{ claim: 'hu', tile: { s: 0, r: 1 }, fan: 8 }],
      }),
    );
    const huBtn = huW.find('.mj-play__slot-action--hu');
    expect(flat(huBtn.text())).toBe('胡');
    expect(huBtn.attributes('aria-label')).toBe('胡·8番');
    await huBtn.trigger('click');
    expect(huW.emitted('mahjong')?.[0]).toEqual([{ type: 'selfDrawHu' }, 'turn:1']);
  });
});

function ermjSettlement(over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult {
  return {
    roomCode: 'ERMJ1',
    gameType: 'mahjong',
    playerCount: 2,
    baseScore: 15,
    variant: 'ermj',
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 90 },
      { seat: 1, delta: -90 },
    ],
    fanDetails: [{ seat: 0, fan: 6, multiplier: 6, items: ['混一色×6'] }],
    events: [
      {
        kind: 'hu',
        seq: 1,
        seat: 0,
        fromSeat: null,
        fan: 6,
        multiplier: 6,
        payers: [{ seat: 1, amount: 90 }],
        items: ['混一色×6'],
      },
    ],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'win',
    writtenOff: [],
    revealedHands: [],
    meldsBySeat: [
      { seat: 0, melds: [] },
      { seat: 1, melds: [] },
    ],
    lackSuits: [null, null],
    rulesPreset: 'ermj',
    ...over,
  };
}

describe('二人麻将结算面板', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('2 行错峰 0/35ms；摘要含二人麻将+底分；win 文案胡牌；items 渲染', () => {
    const w = mount(MahjongSettlement, {
      props: { settlement: ermjSettlement() },
      global: { plugins: [createPinia()] },
    });
    const rows = w.findAll('.mj-settlement__row');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.attributes('style')).toContain('--ftl-delay: 0ms');
    expect(rows[1]!.attributes('style')).toContain('--ftl-delay: 35ms');
    const text = flat(w.text());
    expect(text).toContain('二人麻将');
    expect(text).toContain('底分 15');
    expect(text).toContain('胡牌');
    expect(text).toContain('混一色×6');
  });

  it('items 为空时 fanText 回退「N 番」', () => {
    const w = mount(MahjongSettlement, {
      props: {
        settlement: ermjSettlement({
          fanDetails: [{ seat: 0, fan: 6, multiplier: 6, items: [] }],
          events: [
            {
              kind: 'hu',
              seq: 1,
              seat: 0,
              fromSeat: null,
              fan: 6,
              multiplier: 6,
              payers: [{ seat: 1, amount: 90 }],
              items: [],
            },
          ],
        }),
      },
      global: { plugins: [createPinia()] },
    });
    expect(flat(w.text())).toContain('6 番');
  });

  it('wallEmpty：endText 流局（黄庄），无胡行', () => {
    const w = mount(MahjongSettlement, {
      props: {
        settlement: ermjSettlement({
          winnerSeats: [],
          scoreChanges: [
            { seat: 0, delta: 0 },
            { seat: 1, delta: 0 },
          ],
          fanDetails: [],
          events: [],
          liuju: true,
          endReason: 'wallEmpty',
        }),
      },
      global: { plugins: [createPinia()] },
    });
    const text = flat(w.text());
    expect(text).toContain('二人麻将');
    expect(text).toContain('流局（黄庄）');
    expect(w.findAll('.mj-settlement__row')).toHaveLength(2);
  });
});

describe('useClientConfig：ermj 规则视图校验与坏形状回落', () => {
  it('合法 ermj 透传；坏/缺失 ermj 子对象回落 DEFAULT_ERMJ_RULES_CONFIG', () => {
    const validView = mahjongRulesClientView(ermjRules({ minFanToHu: 5 }));
    const raw = (view: unknown) => ({
      games: { mahjong: { variants: { ermj: { mahjongRules: view } } } },
    });
    const okCfg = normalizeClientConfig(raw(validView) as never);
    expect(okCfg.mahjongRulesByVariant?.ermj?.ermj?.minFanToHu).toBe(5);

    const badRange = {
      ...validView,
      ermj: { ...validView.ermj!, minFanToHu: 999 },
    };
    const badCfg = normalizeClientConfig(raw(badRange) as never);
    expect(badCfg.mahjongRulesByVariant?.ermj?.ermj).toEqual(DEFAULT_ERMJ_RULES_CONFIG);
    expect(badCfg.mahjongRulesByVariant?.ermj?.ermj?.gangScores).toEqual(
      DEFAULT_ERMJ_RULES_CONFIG.gangScores,
    );

    const { ermj: _missing, ...withoutErmj } = validView;
    const missingCfg = normalizeClientConfig(raw(withoutErmj) as never);
    expect(missingCfg.mahjongRulesByVariant?.ermj?.ermj).toEqual(DEFAULT_ERMJ_RULES_CONFIG);

    const badBool = {
      ...validView,
      ermj: { ...validView.ermj!, allowChi: 'yes' },
    };
    const badBoolCfg = normalizeClientConfig(raw(badBool) as never);
    expect(badBoolCfg.mahjongRulesByVariant?.ermj?.ermj).toEqual(DEFAULT_ERMJ_RULES_CONFIG);
  });
});
