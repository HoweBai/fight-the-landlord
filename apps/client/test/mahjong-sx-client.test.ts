import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_SHANXI_RULES_INPUT,
  DEFAULT_SX_RULES,
  mahjongRulesClientView,
  parseMahjongRules,
  type MahjongSettlementResult,
  type RoomInfo,
  type SxRulesInput,
} from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import MahjongSettlement from '../src/components/MahjongSettlement.vue';

async function chooseOption(
  wrapper: { find: (sel: string) => any },
  field: string,
  value: string,
): Promise<void> {
  const root = wrapper.find(`[data-field="${field}"]`);
  expect(root.exists(), `field ${field}`).toBe(true);
  expect(root.find('[data-option]').exists(), `${field} 闭合态不得渲染选项`).toBe(false);
  await root.find('.rule-select__trigger').trigger('click');
  const option = root.find(`[data-option="${value}"]`);
  expect(option.exists(), `${field} 选项 ${value}`).toBe(true);
  await option.trigger('click');
  await flushPromises();
}
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { clientConfig } from '../src/config';
import { clearSession } from '../src/net/storage';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { FakeSocket } from './helpers/fake-socket';
import type { SocketFactory } from '../src/net/transport';

function sxRulesView() {
  return mahjongRulesClientView(
    parseMahjongRules({ preset: 'shanxi', sx: { tingMode: 'required' } }),
  );
}

function sxClientConfig(): ClientConfigState {
  const rules = sxRulesView();
  const levels = [{ name: '山西场', baseScore: 15 }];
  const variant = (entryMultiplier: number, enabled: boolean, mahjongRules?: unknown) => ({
    enabled,
    entryMultiplier,
    baseScoreLevels: levels,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
    ...(mahjongRules ? { mahjongRules } : {}),
  });
  return {
    baseScoreLevels: [],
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
    mahjongRulesByVariant: { sx: rules },
    games: {
      mahjong: {
        enabled: true,
        supportedPlayerCounts: [4],
        defaultPlayerCount: 4,
        baseScoreLevels: levels,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        variants: {
          xzdd: variant(10, true),
          xlch: variant(10, false),
          tdh: variant(10, false),
          sx: variant(10, true, rules),
        },
      },
    },
  } as ClientConfigState;
}

function roomFixture(code: string, over: Partial<RoomInfo> = {}): RoomInfo {
  return {
    code,
    mode: 'practice',
    status: 'waiting',
    playerCount: 1,
    maxPlayers: 4,
    baseScore: 15,
    gameType: 'mahjong',
    variant: 'sx',
    ...over,
  };
}

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

describe('客户端山西麻将：建房规则表单与载荷', () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
    clientConfig.token = '';
  });

  afterEach(() => {
    stopGameSession();
    clearSession();
    vi.unstubAllGlobals();
  });

  it('sx 好友房显示山西规则表单，创建房间随 sxRules 提交（不含 fanTable/claimWindowMs）', async () => {
    const store = useGameStore();
    store.setClientConfig(sxClientConfig());
    store.setActiveMode('mahjong', 'sx');
    store.setSelectedBaseScore(15);

    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        let body: unknown = { code: 0, data: [] };
        if (url.includes('/card-counter/status')) body = { code: 0, data: { credits: 0, passExpiresAt: null } };
        else if (init?.method === 'POST' && url.includes('/join')) {
          body = { code: 0, data: roomFixture('SXNEW1') };
        } else if (init?.method === 'POST') {
          body = { code: 0, data: roomFixture('SXNEW1', { sxRules: DEFAULT_SHANXI_RULES_INPUT }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      }),
    );
    const sockets: FakeSocket[] = [];
    const factory: SocketFactory = () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    };
    startGameSession(factory);
    const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
    await flushPromises();

    const open = wrapper.findAll('button').find((b) => flat(b.text()) === '好友房');
    await open!.trigger('click');
    await flushPromises();

    expect(wrapper.find('.game__sx-rules').exists()).toBe(true);
    const tingSelect = wrapper.find('[data-field="tingMode"]');
    expect(tingSelect.attributes('data-value')).toBe('required');
    await chooseOption(wrapper, 'lackMode', 'requireOne');
    await chooseOption(wrapper, 'scoringMode', 'point');
    await wrapper.find('[data-field="drawWallStacks"]').setValue('5');
    const allowCard = wrapper.find('[data-field="allowDiscardWin"]');
    expect(allowCard.attributes('role')).toBe('checkbox');
    expect(allowCard.attributes('aria-checked')).toBe('true');
    await allowCard.trigger('click');
    expect(allowCard.attributes('aria-checked')).toBe('false');

    const create = wrapper.findAll('button').find((b) => flat(b.text()) === '创建房间');
    await create!.trigger('click');
    await flushPromises();

    const post = calls.find((c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'));
    expect(post).toBeDefined();
    const payload = JSON.parse(String(post!.init?.body)) as {
      sxRules?: Record<string, unknown>;
      variant?: string;
    };
    expect(payload.variant).toBe('sx');
    expect(payload.sxRules).toMatchObject({
      tingMode: 'required',
      lackMode: 'requireOne',
      jiangMode: 'any',
      allowDiscardWin: false,
      allowMultiWin: false,
      allowRobKong: true,
      scoringMode: 'point',
      baopaiMode: 'none',
      refundGangOnDraw: false,
      drawWallStacks: 5,
      drawWallStacksPerGang: 1,
      dealerMultiplier: 1,
      gangScores: { melded: 1, added: 1, concealed: 2 },
      multipliers: { selfDraw: 2, winAfterKong: 2, robbingKong: 2, haiDi: 2 },
      pointMinSelfDraw: 3,
      pointMinDiscardWin: 6,
      pointSelfDrawMultiplier: 2,
    });
    expect(payload.sxRules).not.toHaveProperty('fanTable');
    expect(payload.sxRules).not.toHaveProperty('claimWindowMs');
    expect(payload.sxRules).not.toHaveProperty('preset');
    wrapper.unmount();
  });

  it('关闭报听 ⇒ 包牌禁用并清空；非 sx 变体不显示该表单', async () => {
    const store = useGameStore();
    store.setClientConfig(sxClientConfig());
    store.setActiveMode('mahjong', 'sx');
    store.setSelectedBaseScore(15);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        let body: unknown = { code: 0, data: [] };
        if (url.includes('/card-counter/status')) body = { code: 0, data: { credits: 0, passExpiresAt: null } };
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      }),
    );
    startGameSession(() => new FakeSocket());
    const sx = mount(GamePage, { global: { plugins: [pinia] } });
    await flushPromises();
    await sx.findAll('button').find((b) => flat(b.text()) === '好友房')!.trigger('click');
    await flushPromises();
    await chooseOption(sx, 'tingMode', 'required');
    await chooseOption(sx, 'baopaiMode', 'notReadyPaysAll');
    await chooseOption(sx, 'tingMode', 'none');
    await flushPromises();
    const baopai = sx.find('[data-field="baopaiMode"]');
    expect(baopai.attributes('data-value')).toBe('none');
    expect(baopai.attributes('aria-disabled')).toBe('true');
    expect(baopai.find('.rule-select__trigger').attributes('disabled')).toBeDefined();
    sx.unmount();

    store.setActiveVariant('xzdd');
    const xzdd = mount(GamePage, { global: { plugins: [pinia] } });
    await flushPromises();
    await xzdd.findAll('button').find((b) => flat(b.text()) === '好友房')!.trigger('click');
    await flushPromises();
    expect(xzdd.find('.game__sx-rules').exists()).toBe(false);
    xzdd.unmount();
  });

  it('房间列表显示 sx 自定义规则摘要', async () => {
    const store = useGameStore();
    store.setClientConfig(sxClientConfig());
    store.setActiveMode('mahjong', 'sx');
    store.setSelectedBaseScore(15);
    const custom: SxRulesInput = {
      ...DEFAULT_SHANXI_RULES_INPUT,
      sx: { ...DEFAULT_SX_RULES, tingMode: 'required', lackMode: 'requireOne', scoringMode: 'point' },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        let body: unknown = { code: 0, data: [] };
        if (url.includes('/card-counter/status')) body = { code: 0, data: { credits: 0, passExpiresAt: null } };
        else if (url.includes('/rooms')) body = { code: 0, data: [roomFixture('SXROOM', { sxRules: custom })] };
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      }),
    );
    startGameSession(() => new FakeSocket());
    const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
    await flushPromises();
    await wrapper.findAll('button').find((b) => flat(b.text()) === '好友房')!.trigger('click');
    await flushPromises();
    expect(flat(wrapper.text())).toContain('山西规则：报听 · 缺一门 · 乱将 · 扣点');
    wrapper.unmount();
  });
});

describe('客户端山西麻将：结算展示', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  function sxSettlement(over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult {
    return {
      roomCode: 'SX1',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 10,
      variant: 'sx',
      winnerSeats: [0],
      scoreChanges: [
        { seat: 0, delta: 60 },
        { seat: 1, delta: -20 },
        { seat: 2, delta: -20 },
        { seat: 3, delta: -20 },
      ],
      fanDetails: [{ seat: 0, fan: 3, multiplier: 6, items: ['点数×3', '自摸×2'] }],
      events: [
        {
          kind: 'hu',
          seq: 1,
          seat: 0,
          fromSeat: null,
          fan: 3,
          multiplier: 6,
          payers: [
            { seat: 1, amount: 20 },
            { seat: 2, amount: 20 },
            { seat: 3, amount: 20 },
          ],
          items: ['点数×3', '自摸×2'],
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
      meldsBySeat: [],
      lackSuits: [null, null, null, null],
      rulesPreset: 'shanxi',
      ...over,
    };
  }

  it('山西麻将标题/胡牌/牌型点数/规则摘要不拼原始 shanxi', () => {
    const w = mount(MahjongSettlement, { props: { settlement: sxSettlement() } });
    const text = flat(w.text());
    expect(text).toContain('山西麻将');
    expect(text).toContain('胡牌');
    expect(text).toContain('牌型/点数');
    expect(text).toContain('点数×3');
    expect(text).not.toContain('shanxi');
    expect(text).not.toContain('番型');
  });

  it('流局（黄庄）与流局退杠事件文案', async () => {
    const w = mount(MahjongSettlement, {
      props: {
        settlement: sxSettlement({
          endReason: 'wallEmpty',
          liuju: true,
          winnerSeats: [],
          scoreChanges: [0, 1, 2, 3].map((seat) => ({ seat, delta: 0 })),
          fanDetails: [],
          events: [
            {
              kind: 'refund',
              seq: 1,
              ref: 1,
              fromSeat: 0,
              toSeats: [{ seat: 1, amount: 20 }, { seat: 2, amount: 20 }, { seat: 3, amount: 20 }],
              reason: 'drawRefund',
            },
          ],
        }),
      },
    });
    expect(flat(w.text())).toContain('流局（黄庄）');
    await w.find('.mj-settlement__events-toggle').trigger('click');
    await flushPromises();
    expect(flat(w.text())).toContain('流局退杠');
  });
});
