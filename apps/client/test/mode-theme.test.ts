/**
 * Task 1：玩法主题标识（GameMode.theme + 主题色令牌 + 大厅玩法徽章）。
 *
 * 判据：
 *  ① 数据层：6 个玩法的 theme 与 GAME_MODES 顺序逐一对应、两两不同；icon 仍为 undefined；
 *  ② 渲染层：6 张玩法卡各自恰有一个 `lobby__mode--<theme>` 主题类、图标徽章带
 *     `lobby__mode-icon--<theme>`、首字兜底文案不变；
 *  ③ 源码级（剥注释后的 <style>）：uni.scss 定义 6 个互不相同的 `$ftl-color-mode-*` 令牌；
 *     lobby 样式消费全部 6 个令牌，主题徽章用复合选择器（位于 fallback 之后，防被
 *     `$ftl-color-primary` 背景覆盖），并带正/负对照证明检查器真的会报错。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import LobbyPage from '../src/pages/lobby/lobby.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { GAME_MODES } from '../src/gameModes';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import { FakeSocket } from './helpers/fake-socket';

const THEMES = ['ddz', 'xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'pdk'] as const;
const ICONS = ['斗', '血', '流', '中', '红', '推', '晋', '跑'] as const;

/** 6 张玩法卡全部可见的客户端配置（每个非 xzdd 麻将变体必须 enabled + 非空档位表）。 */
const ALL_MODES_CONFIG = {
  code: 0,
  data: {
    baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
    friendRoomEnabled: true,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    reliefEnabled: false,
    entryMultiplier: 10,
    version: 5,
    games: {
      doudizhu: {
        enabled: true,
        supportedPlayerCounts: [3],
        defaultPlayerCount: 3,
        baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
      },
      paodekuai: {
        enabled: true,
        supportedPlayerCounts: [3],
        defaultPlayerCount: 3,
        baseScoreLevels: [{ name: '快跑场', baseScore: 80 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
      },
      mahjong: {
        enabled: true,
        supportedPlayerCounts: [4],
        defaultPlayerCount: 4,
        baseScoreLevels: [{ name: '麻将场', baseScore: 10 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        variants: {
          xzdd: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '血战场', baseScore: 15 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
          xlch: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '血流场', baseScore: 10 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
          xzdd_hz: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '红中血战场', baseScore: 15 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
          xlch_hz: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '红中血流场', baseScore: 10 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
          tdh: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '推倒胡场', baseScore: 15 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
          sx: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '山西场', baseScore: 15 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
        },
      },
    },
  },
};

/** 源码检查器（正/负对照共用）：返回缺失项；空数组 = 通过。 */
function themeSourceProblems(scss: string, style: string): string[] {
  const problems: string[] = [];
  for (const theme of THEMES) {
    if (!new RegExp(`^\\$ftl-color-mode-${theme}:\\s*#[0-9a-fA-F]{3,8};`, 'm').test(scss)) {
      problems.push(`missing token $ftl-color-mode-${theme}`);
    }
    if (!style.includes(`$ftl-color-mode-${theme}`)) {
      problems.push(`style does not consume $ftl-color-mode-${theme}`);
    }
    if (
      !new RegExp(
        `\\.lobby__mode-icon--fallback\\.lobby__mode-icon--${theme}\\s*\\{[^}]*\\$ftl-color-mode-${theme}`,
      ).test(style)
    ) {
      problems.push(`missing compound icon rule for ${theme}`);
    }
    if (!new RegExp(`\\.lobby__mode--${theme}\\s*\\{[^}]*\\$ftl-color-mode-${theme}`).test(style)) {
      problems.push(`missing card theme rule for ${theme}`);
    }
  }
  return problems;
}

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Task 1：玩法主题标识', () => {
  it('GAME_MODES 的 theme/iconChar 与顺序逐一对应、两两不同；icon 仍为 undefined', () => {
    expect(GAME_MODES.map((m) => (m as { theme?: string }).theme)).toEqual([...THEMES]);
    expect(new Set(GAME_MODES.map((m) => (m as { theme?: string }).theme)).size).toBe(8);
    expect(GAME_MODES.map((m) => m.iconChar)).toEqual([...ICONS]);
    for (const m of GAME_MODES) {
      expect(m.icon, `${m.name} 的 icon 仍为显式 undefined`).toBeUndefined();
    }
  });

  it('大厅 8 张卡各自恰有一个主题类，图标徽章带主题类与显式 iconChar', async () => {
    useAuthStore().navigate('lobby');
    startGameSession(() => new FakeSocket());
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify(
            url.includes('/config')
              ? ALL_MODES_CONFIG
              : url.includes('/wallet/balance')
                ? { code: 0, data: { balance: 100000 } }
                : { code: 0, data: [] },
          ),
      })),
    );
    const wrapper = mount(LobbyPage, { global: { plugins: [pinia] } });
    try {
      await flushPromises();
      const cards = wrapper.findAll('.lobby__mode');
      expect(cards).toHaveLength(8);
      expect(useGameStore().clientConfigVersion).toBe(5);
      cards.forEach((card, i) => {
        const theme = THEMES[i]!;
        const themeClasses = card
          .classes()
          .filter((c) => c.startsWith('lobby__mode--') && !c.endsWith('--active'));
        expect(themeClasses, `第 ${i + 1} 张卡的主题类`).toEqual([`lobby__mode--${theme}`]);
        expect(card.find(`.lobby__mode-icon--${theme}`).exists()).toBe(true);
        const name = card.find('.lobby__mode-name').text().replace(/\s+/g, ' ').trim();
        expect(name, '全名文本节点保持完整').toBe(GAME_MODES[i]!.name);
        expect(card.find('.lobby__mode-icon-char').text().trim()).toBe(ICONS[i]);
      });
    } finally {
      wrapper.unmount();
    }
  });

  it('源码级：6 个主题令牌互不相同，lobby 样式消费全部令牌且图标规则为复合选择器', () => {
    const sources = collectSourceFiles();
    const scss = stripComments(sources.find((f) => f.path === 'src/uni.scss')!.content);
    const lobby = stripComments(sources.find((f) => f.path === 'src/pages/lobby/lobby.vue')!.content);
    const style = [...lobby.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');

    const values = THEMES.map(
      (t) => new RegExp(`^\\$ftl-color-mode-${t}:\\s*(#[0-9a-fA-F]{3,8});`, 'm').exec(scss)?.[1],
    );
    expect(values.every((v) => typeof v === 'string'), '8 个主题令牌都定义了').toBe(true);
    expect(new Set(values).size, '8 个主题色值必须互不相同').toBe(8);

    expect(themeSourceProblems(scss, style)).toEqual([]);
  });

  it('正/负对照：缺映射的合成源码必须被检查器报出', () => {
    const sources = collectSourceFiles();
    const scss = stripComments(sources.find((f) => f.path === 'src/uni.scss')!.content);
    const lobby = stripComments(sources.find((f) => f.path === 'src/pages/lobby/lobby.vue')!.content);
    const style = [...lobby.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(themeSourceProblems('', '')).toHaveLength(8 * 4);
    const broken = style.replace('.lobby__mode-icon--fallback.lobby__mode-icon--ddz', '.lobby__mode-icon--ddz');
    expect(themeSourceProblems(scss, broken)).toContain('missing compound icon rule for ddz');
  });
});
