/**
 * 人数选择 UI 人本化：标签 + 320px 分段控件 + 动态说明 + aria。
 * 判据见 spec docs/superpowers/specs/2026-12-19-player-count-ux-design.md。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import GamePage from '../src/pages/game/game.vue';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import { installUniStub } from './helpers/uni-stub';
import { FakeSocket } from './helpers/fake-socket';

let pinia: ReturnType<typeof createPinia>;
let wrappers: VueWrapper[] = [];

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();

function ok(body: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
}

function configFor(
  game: 'doudizhu' | 'paodekuai',
  counts: number[],
): ClientConfigState {
  const levels = [{ name: '休闲场', baseScore: 15 }];
  return {
    baseScoreLevels: levels,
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
    games: {
      [game]: {
        enabled: true,
        supportedPlayerCounts: counts,
        defaultPlayerCount: 3,
        baseScoreLevels: levels,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
      },
    },
  } as ClientConfigState;
}

function setup(game: 'doudizhu' | 'paodekuai', counts: number[]) {
  const store = useGameStore();
  store.setActiveMode(game);
  store.setClientConfig(configFor(game, counts));
  store.setSelectedBaseScore(15);
  return store;
}

async function mountGame(): Promise<VueWrapper> {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      ok(
        url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
      ),
    ),
  );
  startGameSession(() => new FakeSocket());
  const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  installUniStub();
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

/** 剥注释后的 <style> 顶层规则块（扁平选择器精确匹配）。 */
function styleRules(): Array<{ selector: string; body: string }> {
  const src = collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue')!;
  const code = stripComments(src.content);
  const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
    .map((m) => m[1]!)
    .join('\n');
  const rules: Array<{ selector: string; body: string }> = [];
  let depth = 0;
  let headerStart = 0;
  let bodyStart = 0;
  let header = '';
  for (let i = 0; i < style.length; i += 1) {
    const ch = style[i]!;
    if (ch === '{') {
      if (depth === 0) {
        header = style.slice(headerStart, i).trim();
        bodyStart = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        rules.push({ selector: header, body: style.slice(bodyStart, i) });
        headerStart = i + 1;
      }
    }
  }
  return rules;
}

describe('人数选择 UI', () => {
  it('斗地主：标签 + [3,2] 顺序 + 默认选中 + 切换文案与 aria', async () => {
    const store = setup('doudizhu', [2, 3]);
    const wrapper = await mountGame();

    const group = wrapper.find('.game__players');
    expect(group.exists()).toBe(true);
    expect(group.attributes('role')).toBe('group');
    expect(group.attributes('aria-label')).toBe('对局人数');
    expect(flat(wrapper.find('.game__players-label').text())).toBe('人数');

    const options = wrapper.findAll('.game__player-option');
    expect(options.map((o) => flat(o.text()))).toEqual(['3 人', '2 人']);
    expect(options[0]!.attributes('aria-pressed')).toBe('true');
    expect(options[1]!.attributes('aria-pressed')).toBe('false');
    expect(flat(wrapper.find('.game__players-hint').text())).toContain('推荐 · 三人经典');
    expect(wrapper.find('.game__match .game__player-option').exists()).toBe(false);

    await options[1]!.trigger('click');
    expect(store.selectedPlayerCount).toBe(2);
    const after = wrapper.findAll('.game__player-option');
    expect(flat(wrapper.find('.game__player-option--active').text())).toBe('2 人');
    expect(after[1]!.attributes('aria-pressed')).toBe('true');
    expect(after[0]!.attributes('aria-pressed')).toBe('false');
    const hint = flat(wrapper.find('.game__players-hint').text());
    expect(hint).toContain('二人竞技版');
    expect(hint).not.toContain('机器人');
    expect(hint).toContain('不支持记牌器');
  });

  it('跑得快：[2,3,4] 原升序；说明随选择更新', async () => {
    const store = setup('paodekuai', [2, 3, 4]);
    const wrapper = await mountGame();

    const options = wrapper.findAll('.game__player-option');
    expect(options.map((o) => flat(o.text()))).toEqual(['2 人', '3 人', '4 人']);
    expect(flat(wrapper.find('.game__players-hint').text())).toBe('以 3 人开始对局');

    await options[2]!.trigger('click');
    expect(store.selectedPlayerCount).toBe(4);
    expect(flat(wrapper.find('.game__players-hint').text())).toBe('以 4 人开始对局');
  });

  it('陈旧 selected 防护：配置收窄后高亮/aria/文案一律跟随 effectivePlayerCount', async () => {
    const store = setup('paodekuai', [2, 3, 4]);
    store.setSelectedPlayerCount(4);
    const wrapper = await mountGame();
    expect(flat(wrapper.find('.game__player-option--active').text())).toBe('4 人');

    store.setClientConfig(configFor('paodekuai', [2, 3]));
    await nextTick();
    const options = wrapper.findAll('.game__player-option');
    expect(options.map((o) => flat(o.text()))).toEqual(['2 人', '3 人']);
    expect(flat(wrapper.find('.game__player-option--active').text())).toBe('3 人');
    expect(options[1]!.attributes('aria-pressed')).toBe('true');
    expect(flat(wrapper.find('.game__players-hint').text())).toBe('以 3 人开始对局');
  });

  it('只开 3 人 / 匹配中不渲染；取消匹配后恢复', async () => {
    setup('paodekuai', [2, 3]);
    const wrapper = await mountGame();
    expect(wrapper.find('.game__players').exists(), '正对照：多人数时存在').toBe(true);

    const store = useGameStore();
    store.setMatching(true);
    await nextTick();
    expect(wrapper.find('.game__players').exists(), '匹配中隐藏').toBe(false);
    store.setMatching(false);
    await nextTick();
    expect(wrapper.find('.game__players').exists(), '取消匹配后恢复').toBe(true);
    wrapper.unmount();
    wrappers.pop();

    setup('paodekuai', [3]);
    const single = await mountGame();
    expect(single.find('.game__players').exists(), '只开 3 人 ⇒ 不渲染').toBe(false);
  });

  it('源码级：选项字号/居中/触控高度/对比度与选中金语言', () => {
    const rules = styleRules();
    const body = (selector: string) =>
      rules.find((r) => r.selector === selector)?.body ?? '';
    const option = body('.game__player-option');
    expect(option).toMatch(/min-height:\s*\$ftl-control-h\s*;/);
    expect(option).toMatch(/display:\s*flex\s*;/);
    expect(option).toMatch(/justify-content:\s*center\s*;/);
    expect(option).toMatch(/font-size:\s*\$ftl-font-md\s*;/);
    expect(option).toMatch(/flex:\s*1\s+1\s+0\s*;/);
    expect(option).not.toContain('$ftl-color-text-muted');
    expect(option).not.toMatch(/font:\s*inherit/);
    expect(option).toMatch(/&::after\s*\{\s*border:\s*none\s*;/);
    const active = body('.game__player-option--active');
    expect(active).toContain('$ftl-color-gold-light');
    expect(active).toMatch(/border-color:\s*\$ftl-color-gold\s*;/);
    expect(active).toMatch(/background:\s*rgba\(\s*\$ftl-color-gold\s*,\s*0\.25\s*\)\s*;/);
    expect(active).toMatch(/font-weight:\s*700\s*;/);
    const label = body('.game__players-label');
    expect(label).toContain('$ftl-color-on-primary');
    expect(label).toMatch(/font-size:\s*\$ftl-font-sm\s*;/);
    const hint = body('.game__players-hint');
    expect(hint).toContain('$ftl-color-on-primary');
    expect(hint).toMatch(/font-size:\s*\$ftl-font-xs\s*;/);
    expect(hint).toMatch(/min-height:\s*\$ftl-font-xs\s*\*\s*1\.4\s*;/);
    expect(body('.game__players-tabs')).toMatch(/width:\s*100%/);
  });
});
