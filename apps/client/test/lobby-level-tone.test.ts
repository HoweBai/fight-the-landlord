/**
 * Task 7：大厅档位卡色调与视觉层级。
 *
 * 判据：
 *  ① 6 个档位按序获得 tone-1..5、tone-1；每张卡恰有一个 tone 类，且含 `.lobby__level-tone` 子元素；
 *  ② 同一张卡可同时具备 tone + active + locked（金币场选中 + 余额不足）；
 *  ③ 源码级（剥注释 <style>，按深度配平精确提取规则块）：令牌互不相同并全部被消费、
 *     色条子元素绝对定位、`.lobby__level` 有定位/裁切、min-height 用新字号令牌、
 *     `.lobby__level-name` 独立于 `.lobby__mode-name`、选中态金色覆盖、既有横滚折行锚点保留；
 *     带正/负对照。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import LobbyPage from '../src/pages/lobby/lobby.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import { FakeSocket } from './helpers/fake-socket';

const SCORES = [15, 30, 45, 60, 75, 90];

const CONFIG = {
  code: 0,
  data: {
    baseScoreLevels: SCORES.map((baseScore, i) => ({ name: `档位${i + 1}`, baseScore })),
    friendRoomEnabled: false,
    freeRoomEnabled: true,
    goldRoomEnabled: true,
    reliefEnabled: false,
    entryMultiplier: 10,
    version: 5,
  },
};

let pinia: ReturnType<typeof createPinia>;
let wrapper: VueWrapper | null = null;

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  localStorage.clear();
  clientConfig.token = '';
  wrapper = null;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  stopGameSession();
  clearSession();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mountLobbyWithLevels(): Promise<VueWrapper> {
  startGameSession(() => new FakeSocket());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify(
          url.includes('/config')
            ? CONFIG
            : url.includes('/wallet/balance')
              ? { code: 0, data: { balance: 100000 } }
              : { code: 0, data: [] },
        ),
    })),
  );
  useAuthStore().navigate('lobby');
  wrapper = mount(LobbyPage, { global: { plugins: [pinia] } });
  await flushPromises();
  return wrapper;
}

/** 按花括号深度配平提取顶层规则块（剥注释后的 <style>）。 */
function topRules(style: string): Array<{ selector: string; body: string }> {
  const rules: Array<{ selector: string; body: string }> = [];
  let depth = 0;
  let headerStart = 0;
  let bodyStart = 0;
  let currentHeader = '';
  for (let i = 0; i < style.length; i += 1) {
    const ch = style[i]!;
    if (ch === '{') {
      if (depth === 0) {
        currentHeader = style.slice(headerStart, i).trim();
        bodyStart = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        rules.push({ selector: currentHeader, body: style.slice(bodyStart, i) });
        headerStart = i + 1;
      }
    }
  }
  return rules;
}

function styleOfGame(): { scss: string; style: string } {
  const sources = collectSourceFiles();
  const scss = stripComments(sources.find((f) => f.path === 'src/uni.scss')!.content);
  const lobby = stripComments(sources.find((f) => f.path === 'src/pages/lobby/lobby.vue')!.content);
  const style = [...lobby.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
    .map((m) => m[1]!)
    .join('\n');
  return { scss, style };
}

/** 源码检查器（正/负对照共用）：返回缺失项；空数组 = 通过。 */
function toneProblems(scss: string, style: string): string[] {
  const problems: string[] = [];
  const tokens = [1, 2, 3, 4, 5].map((n) => {
    const m = new RegExp(`^\\$ftl-color-level-tone-${n}:\\s*(#[0-9a-fA-F]{3,8});`, 'm').exec(scss);
    if (!m) problems.push(`missing token ${n}`);
    return m?.[1];
  });
  if (problems.length === 0 && new Set(tokens).size !== 5) problems.push('tone tokens not distinct');

  const rules = topRules(style);
  const rule = (selector: string) => rules.find((r) => r.selector === selector)?.body ?? '';
  if (!rules.some((r) => r.selector === '.lobby__level')) {
    problems.push('missing .lobby__level rule');
  }
  const level = rule('.lobby__level');
  if (!/position:\s*relative/.test(level)) problems.push('level position relative');
  if (!/overflow:\s*hidden/.test(level)) problems.push('level overflow hidden');
  const minHeight = /min-height:\s*([^;]+);/.exec(level)?.[1] ?? '';
  if (!minHeight.includes('$ftl-font-xl') || !minHeight.includes('$ftl-font-sm')) {
    problems.push('min-height uses new font tokens');
  }
  if (minHeight.includes('$ftl-font-lg') || minHeight.includes('$ftl-font-md')) {
    problems.push('min-height still uses old font tokens');
  }

  const toneBar = rule('.lobby__level-tone');
  if (!/position:\s*absolute/.test(toneBar) || !/height:\s*6px/.test(toneBar)) {
    problems.push('tone bar positioning/height');
  }
  for (let n = 1; n <= 5; n += 1) {
    const sel = `.lobby__level--tone-${n} .lobby__level-tone`;
    if (!rule(sel).includes(`$ftl-color-level-tone-${n}`)) {
      problems.push(`missing tone color rule ${n}`);
    }
    if (!style.includes(`$ftl-color-level-tone-${n}`)) {
      problems.push(`token ${n} not consumed`);
    }
  }

  const levelName = rule('.lobby__level-name');
  if (!levelName.includes('$ftl-font-xl')) problems.push('level name font xl');
  const modeName = rule('.lobby__mode-name');
  if (modeName.includes('$ftl-font-xl')) problems.push('mode name must not be enlarged');
  if (!rule('.lobby__level-base').includes('$ftl-font-sm')) problems.push('level base font sm');

  for (const activeSel of [
    '.lobby__level--active .lobby__level-name',
    '.lobby__level--active .lobby__level-base',
  ]) {
    if (!rule(activeSel).includes('$ftl-color-gold-light')) {
      problems.push(`active color ${activeSel}`);
    }
  }

  const list = rule('.lobby__level-list');
  if (!/flex-wrap:\s*wrap/.test(list) || /overflow-x:\s*auto/.test(list)) {
    problems.push('level-list wrap anchor');
  }
  return problems;
}

describe('Task 7：大厅档位卡色调与层级', () => {
  it('6 个档位按序获得 tone-1..5、tone-1；每卡恰一个 tone 类并含色条子元素', async () => {
    const w = await mountLobbyWithLevels();
    const cards = w.findAll('.lobby__level');
    expect(cards).toHaveLength(6);
    const expected = [1, 2, 3, 4, 5, 1];
    cards.forEach((card, i) => {
      const toneClasses = card.classes().filter((c) => /^lobby__level--tone-\d+$/.test(c));
      expect(toneClasses).toEqual([`lobby__level--tone-${expected[i]}`]);
      const bar = card.find('.lobby__level-tone');
      expect(bar.exists(), '色条子元素存在').toBe(true);
      expect(bar.attributes('aria-hidden')).toBe('true');
      const emblem = card.find('.lobby__level-emblem');
      expect(emblem.exists(), '档位徽标水印存在').toBe(true);
      expect(emblem.attributes('src'), '徽标按 tone 循环取图').toBe(
        `/static/ui/level-emblem-${expected[i]}.png`,
      );
      expect(emblem.attributes('aria-hidden')).toBe('true');
      expect(card.find('.lobby__level-base').text()).toContain(`底分 ${SCORES[i]}`);
    });
  });

  it('档位水印语境：免费场用 tone 宝石，金币场改用圆金币 coin.png（项8）', async () => {
    const w = await mountLobbyWithLevels();
    const store = useGameStore();
    store.setRoomMode('random');
    await nextTick();
    expect(
      w.findAll('.lobby__level-emblem').map((e) => e.attributes('src')),
      '免费场：按 tone 循环的宝石水印',
    ).toEqual([1, 2, 3, 4, 5, 1].map((n) => `/static/ui/level-emblem-${n}.png`));

    store.setRoomMode('gold');
    await nextTick();
    expect(
      w.findAll('.lobby__level-emblem').map((e) => e.attributes('src')),
      '金币场：全部档位用圆金币水印',
    ).toEqual(Array(6).fill('/static/ui/coin.png'));
  });

  it('同一张卡可同时具备 tone + active + locked（金币场选中 + 余额不足）', async () => {
    const w = await mountLobbyWithLevels();
    const store = useGameStore();
    store.setRoomMode('gold');
    store.setSelectedBaseScore(30);
    store.setWalletBalance(200); // 30 × 10 = 300 > 200 ⇒ 置灰
    await nextTick();

    const target = w.findAll('.lobby__level')[1]!;
    expect(target.classes()).toContain('lobby__level--tone-2');
    expect(target.classes()).toContain('lobby__level--active');
    expect(target.classes()).toContain('lobby__level--locked');
  });

  it('源码级：令牌/规则块/色条/字号层级/选中态/既有锚点全部满足', () => {
    const { scss, style } = styleOfGame();
    expect(toneProblems(scss, style)).toEqual([]);
  });

  it('源码级：徽标水印 isolation + 负 z-index + 40px + pointer-events none', () => {
    const { style } = styleOfGame();
    const rules = topRules(style);
    const rule = (selector: string) => rules.find((r) => r.selector === selector)?.body ?? '';
    expect(rule('.lobby__level')).toContain('isolation: isolate');
    const emblem = rule('.lobby__level-emblem');
    expect(emblem).toContain('position: absolute');
    expect(emblem).toContain('width: 40px');
    expect(emblem).toContain('height: 40px');
    expect(emblem).toContain('opacity: 0.22');
    expect(emblem).toContain('pointer-events: none');
    expect(emblem).toContain('z-index: -1');
  });

  it('档位徽标水印尺寸保持 40px（与主页一致），无 96px 覆盖', () => {
    const { style } = styleOfGame();
    const rules = topRules(style).filter((r) => r.selector === '.lobby__level-emblem');
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      if (/width:|height:/.test(r.body)) {
        expect(r.body, r.body).toContain('width: 40px');
        expect(r.body, r.body).toContain('height: 40px');
      }
    }
    expect(style).not.toMatch(/\.lobby__level-emblem\s*\{[^}]*width:\s*96px/);
    const last = rules[rules.length - 1]!;
    expect(last.body).toContain('opacity: 0.22');
  });

  it('正/负对照：把 min-height 改回旧字号、删掉 tone 规则必须被检查器报出', () => {
    const { scss, style } = styleOfGame();
    const oldMin = style.replace(/\$ftl-font-xl\s*\*\s*1\.2/, '$ftl-font-lg * 1.2');
    expect(toneProblems(scss, oldMin)).toContain('min-height uses new font tokens');
    expect(toneProblems(scss, oldMin)).toContain('min-height still uses old font tokens');
    const noTone = style.replace(/\.lobby__level--tone-3\s+\.lobby__level-tone\s*\{[^}]*\}/, '');
    expect(toneProblems(scss, noTone)).toContain('missing tone color rule 3');
  });
});
