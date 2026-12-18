/**
 * Task 6：好友房弹层双栏布局、山西规则分组折叠与重置。
 *
 * 判据：
 *  ① 双栏结构：左「创建房间」/ 右「加入房间」+ 房间列表；创建按钮为主按钮；
 *  ② 山西高级数值默认折叠，toggle 展开/收起且值不丢；
 *  ③ 创建 payload 仍带全部 sxRules 字段（高级区需先展开再编辑）；
 *  ④ 重置恢复**后台全局规则**（夹具值明显不同于 DEFAULT_SX_RULES，防恒真）；
 *  ⑤ 非 sx 不渲染规则表单/重置/折叠；
 *  ⑥ 源码级布局声明 + 正负对照，既有锚点保留。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import {
  mahjongRulesClientView,
  parseMahjongRules,
  type RoomInfo,
} from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import { FakeSocket } from './helpers/fake-socket';

let pinia: ReturnType<typeof createPinia>;
let wrappers: VueWrapper[] = [];

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function ok(body: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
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

function sxViewNonDefault() {
  return mahjongRulesClientView(
    parseMahjongRules({
      preset: 'shanxi',
      sx: {
        tingMode: 'required',
        lackMode: 'requireOne',
        drawWallStacks: 5,
        gangScores: { melded: 2, added: 3, concealed: 4 },
      },
    }),
  );
}

function sxConfig(): ClientConfigState {
  const rules = sxViewNonDefault();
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

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubFetch(): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/card-counter/status')) {
        return ok({ code: 0, data: { credits: 0, passExpiresAt: null } });
      }
      if (init?.method === 'POST' && url.includes('/join')) {
        return ok({ code: 0, data: roomFixture('SXNEW1') });
      }
      if (init?.method === 'POST') {
        return ok({ code: 0, data: roomFixture('SXNEW1') });
      }
      return ok({ code: 0, data: [] });
    }),
  );
  return calls;
}

function setupStore(mode: { id: 'mahjong'; variant: 'sx' | 'xzdd' }) {
  const store = useGameStore();
  store.setClientConfig(sxConfig());
  store.setActiveMode('mahjong', mode.variant);
  store.setSelectedBaseScore(15);
  return store;
}

function mountGame(): VueWrapper {
  startGameSession(() => new FakeSocket());
  const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return wrapper;
}

async function openFriends(wrapper: VueWrapper): Promise<void> {
  const open = wrapper.findAll('button').find((b) => flat(b.text()) === '好友房');
  expect(open, '好友房入口按钮必须存在').toBeDefined();
  await open!.trigger('click');
  await flushPromises();
}

function inputValue(wrapper: VueWrapper, field: string): string {
  const el = wrapper.find(`[data-field="${field}"]`).element as HTMLInputElement | HTMLSelectElement;
  return el.value;
}

/** 源码布局检查器（正/负对照共用）。剥注释后的 <style> 里取精确选择器规则块。 */
function ruleBlock(style: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(style)?.[1] ?? '';
}

function layoutProblems(style: string): string[] {
  const problems: string[] = [];
  const body = ruleBlock(style, '.game__friends-body');
  if (!/grid-template-columns:\s*minmax\(\s*0\s*,\s*1\.2fr\s*\)\s*minmax\(\s*0\s*,\s*1fr\s*\)/.test(body)) {
    problems.push('friends-body grid columns');
  }
  if (!/flex-wrap:\s*wrap/.test(ruleBlock(style, '.game__meta'))) {
    problems.push('rooms meta wrap');
  }
  if (
    !/grid-template-columns:\s*minmax\(\s*0\s*,\s*1fr\s*\)/.test(
      ruleBlock(style, '.game__sx-grid.game__sx-grid--advanced'),
    )
  ) {
    problems.push('advanced single column');
  }
  if (!/width:\s*100%/.test(ruleBlock(style, '.game__create-actions'))) {
    problems.push('create-actions full width');
  }
  const panel = ruleBlock(style, '.game__friends-panel');
  if (!/width:\s*1120px/.test(panel) || !/max-width:\s*100%/.test(panel)) {
    problems.push('friends-panel width');
  }
  const matching = ruleBlock(style, '.game__friends-open--matching');
  if (!/visibility:\s*hidden/.test(matching) || /display:\s*none/.test(matching)) {
    problems.push('friends-open matching visibility anchor');
  }
  return problems;
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  localStorage.clear();
  clientConfig.token = '';
  wrappers = [];
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
  stopGameSession();
  clearSession();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Task 6：好友房弹层结构整理', () => {
  it('双栏结构：左创建房间（主按钮）/ 右加入房间与房间列表', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    expect(wrapper.find('.game__friends-body').exists()).toBe(true);
    const createCol = wrapper.find('.game__create-col');
    const joinCol = wrapper.find('.game__join-col');
    expect(createCol.exists()).toBe(true);
    expect(joinCol.exists()).toBe(true);
    expect(flat(createCol.text())).toContain('创建房间');
    expect(flat(joinCol.text())).toContain('加入房间');
    expect(createCol.find('.game__create').exists()).toBe(true);
    expect(joinCol.find('.game__join').exists()).toBe(true);
    expect(joinCol.find('.game__rooms').exists()).toBe(true);

    const create = createCol.find('.game__create-room');
    expect(create.exists(), '创建按钮在左栏').toBe(true);
    expect(create.element.tagName).toBe('BUTTON');
    expect(create.classes()).toContain('btn');
    expect(create.classes()).toContain('btn--primary');
  });

  it('高级数值默认折叠；toggle 展开/收起且值保留', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    expect(wrapper.find('[data-field="gangScores.melded"]').exists()).toBe(false);
    const toggle = wrapper.find('.game__sx-advanced-toggle');
    expect(flat(toggle.text())).toBe('展开高级数值');
    expect(toggle.attributes('aria-expanded')).toBe('false');

    await toggle.trigger('click');
    expect(wrapper.find('[data-field="gangScores.melded"]').exists()).toBe(true);
    expect(flat(toggle.text())).toBe('收起高级数值');
    expect(toggle.attributes('aria-expanded')).toBe('true');

    await wrapper.find('[data-field="gangScores.melded"]').setValue('4');
    await toggle.trigger('click');
    expect(wrapper.find('[data-field="gangScores.melded"]').exists()).toBe(false);
    await toggle.trigger('click');
    expect(inputValue(wrapper, 'gangScores.melded')).toBe('4');
  });

  it('创建房间 payload 带基础与高级字段（先展开高级区编辑），不含 fanTable/claimWindowMs', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    const calls = stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    await wrapper.find('.game__sx-advanced-toggle').trigger('click');
    await wrapper.find('[data-field="lackMode"]').setValue('none');
    await wrapper.find('[data-field="gangScores.melded"]').setValue('4');
    await wrapper.find('[data-field="multipliers.selfDraw"]').setValue('3');

    const create = wrapper.find('.game__create-room');
    await create.trigger('click');
    await flushPromises();

    const post = calls.find((c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'));
    expect(post).toBeDefined();
    const payload = JSON.parse(String(post!.init?.body)) as { sxRules?: Record<string, unknown> };
    expect(payload.sxRules).toMatchObject({
      tingMode: 'required',
      lackMode: 'none',
      drawWallStacks: 5,
      gangScores: { melded: 4, added: 3, concealed: 4 },
      multipliers: { selfDraw: 3 },
    });
    expect(payload.sxRules).not.toHaveProperty('fanTable');
    expect(payload.sxRules).not.toHaveProperty('claimWindowMs');
  });

  it('重置恢复后台全局规则（非 DEFAULT_SX_RULES），含包牌联动与未重置负对照', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    // 初值来自全局规则夹具
    expect(inputValue(wrapper, 'tingMode')).toBe('required');
    expect(inputValue(wrapper, 'lackMode')).toBe('requireOne');
    expect(inputValue(wrapper, 'drawWallStacks')).toBe('5');

    // 编辑：包牌 → 关报听（清包牌）→ 改缺门/留墩/高级
    await wrapper.find('[data-field="baopaiMode"]').setValue('notReadyPaysAll');
    await wrapper.find('[data-field="tingMode"]').setValue('none');
    await nextTick();
    expect(inputValue(wrapper, 'baopaiMode'), '关报听 ⇒ 包牌清空').toBe('none');
    await wrapper.find('[data-field="lackMode"]').setValue('none');
    await wrapper.find('[data-field="drawWallStacks"]').setValue('9');
    await wrapper.find('.game__sx-advanced-toggle').trigger('click');
    await wrapper.find('[data-field="gangScores.melded"]').setValue('5');

    // 负对照：未重置前保留编辑值
    expect(inputValue(wrapper, 'tingMode')).toBe('none');
    expect(inputValue(wrapper, 'lackMode')).toBe('none');
    expect(inputValue(wrapper, 'drawWallStacks')).toBe('9');
    expect(inputValue(wrapper, 'gangScores.melded')).toBe('5');

    const reset = wrapper.find('.game__sx-reset');
    expect(reset.exists(), '重置按钮存在').toBe(true);
    await reset.trigger('click');
    await flushPromises();
    await nextTick();

    expect(inputValue(wrapper, 'tingMode')).toBe('required');
    expect(inputValue(wrapper, 'lackMode')).toBe('requireOne');
    expect(inputValue(wrapper, 'drawWallStacks')).toBe('5');
    expect(inputValue(wrapper, 'gangScores.melded')).toBe('2');
    expect(inputValue(wrapper, 'baopaiMode')).toBe('none');
  });

  it('非 sx 玩法（xzdd）不渲染山西规则表单 / 重置 / 折叠按钮', async () => {
    setupStore({ id: 'mahjong', variant: 'xzdd' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    expect(wrapper.find('.game__sx-rules').exists()).toBe(false);
    expect(wrapper.find('.game__sx-reset').exists()).toBe(false);
    expect(wrapper.find('.game__sx-advanced-toggle').exists()).toBe(false);
  });

  it('源码级布局声明（剥注释 <style>）+ 正负对照', () => {
    const game = collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue')!;
    const code = stripComments(game.content);
    const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(layoutProblems(style)).toEqual([]);

    const broken = style.replace(/(\.game__meta\s*\{[^}]*?)flex-wrap:\s*wrap;/, '$1');
    expect(layoutProblems(broken)).toContain('rooms meta wrap');
    const noWidth = style.replace(/width:\s*1120px;/, 'width: 640px;');
    expect(layoutProblems(noWidth)).toContain('friends-panel width');
  });
});
