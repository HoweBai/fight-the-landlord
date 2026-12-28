import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { MahjongPhase } from '@fight-the-landlord/protocol';
import MahjongHub from '../src/components/table/mahjong/MahjongHub.vue';
import { stripComments } from './helpers/source-scan';

const base = {
  wallCount: 42,
  seconds: 12,
  phase: 'play' as MahjongPhase,
  statusText: '等待出牌',
  endedText: '',
  flashKey: 0,
  pointerDir: null as 'top' | 'left' | 'right' | 'self' | null,
};
type Props = typeof base;

function mountHub(over: Partial<Props> = {}) {
  return mount(MahjongHub, { props: { ...base, ...over } });
}

const src = readFileSync('src/components/table/mahjong/MahjongHub.vue', 'utf8');
const code = stripComments(src);
const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|[\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  expect(m, `${selector} 规则必须存在`).not.toBeNull();
  return m![1]!;
}

describe('MahjongHub（v21：倒计时/牌墙/状态 + 单指针）', () => {
  it('结构：顺序 timer→status→wall→wall-label；倒计时/牌墙/状态/标签；无四扇形/方孔/旧槽', () => {
    const w = mountHub();
    expect(w.find('.mj-hub').exists()).toBe(true);
    expect(w.find('.mj-hub__timer').text()).toBe('12s');
    expect(w.find('.mj-hub__wall').text()).toBe('42');
    expect(w.find('.mj-hub__wall-label').text()).toBe('牌墙余牌');
    expect(w.find('.mj-hub__status').text()).toBe('等待出牌');
    const order = Array.from(w.find('.mj-hub__stack').element.children).map((el) =>
      (el.getAttribute('class') ?? '').split(' ')[0],
    );
    expect(order).toEqual([
      'mj-hub__timer',
      'mj-hub__status',
      'mj-hub__wall',
      'mj-hub__wall-label',
    ]);
    const noStatus = mountHub({ statusText: '' });
    expect(
      Array.from(noStatus.find('.mj-hub__stack').element.children).map((el) =>
        (el.getAttribute('class') ?? '').split(' ')[0],
      ),
    ).toEqual(['mj-hub__timer', 'mj-hub__wall', 'mj-hub__wall-label']);
    expect(w.find('.mj-hub__sector').exists()).toBe(false);
    expect(w.find('.mj-hub__slot').exists()).toBe(false);
    expect(w.find('.mj-hub__hole').exists()).toBe(false);
    expect(w.find('.mj-hub__diag').exists()).toBe(false);
    expect(code).not.toContain('sector');
    expect(code).not.toContain('mj-hub__hole');
  });

  it('倒计时：≤5s 且 >0 变红；0s 与 >5s 不变红；脉动仅 play 相位', () => {
    const s5play = mountHub({ seconds: 5, phase: 'play' });
    expect(s5play.find('.mj-hub__timer').classes()).toContain('mj-hub__timer--urgent');
    expect(s5play.find('.mj-hub__timer').classes()).toContain('anim-mj-urgent');
    const s5claim = mountHub({ seconds: 5, phase: 'claim' });
    expect(s5claim.find('.mj-hub__timer').classes()).toContain('mj-hub__timer--urgent');
    expect(s5claim.find('.mj-hub__timer').classes()).not.toContain('anim-mj-urgent');
    const s0 = mountHub({ seconds: 0, phase: 'play' });
    expect(s0.find('.mj-hub__timer').classes()).not.toContain('mj-hub__timer--urgent');
    expect(s0.find('.mj-hub__timer').classes()).not.toContain('anim-mj-urgent');
    expect(s0.find('.mj-hub__timer').text()).toBe('0s');
    const s6 = mountHub({ seconds: 6, phase: 'play' });
    expect(s6.find('.mj-hub__timer').classes()).not.toContain('mj-hub__timer--urgent');
    const neg = mountHub({ seconds: -3, phase: 'play' });
    expect(neg.find('.mj-hub__timer').text()).toBe('0s');
    expect(neg.find('.mj-hub__timer').classes()).not.toContain('mj-hub__timer--urgent');
  });

  it('状态：最多 6 字超长省略，恰 6 字完整；endedText 优先；空不渲染', () => {
    expect(mountHub({ statusText: '再点一次出牌' }).find('.mj-hub__status').text()).toBe(
      '再点一次出牌',
    );
    expect(mountHub({ statusText: '等待其他玩家出牌' }).find('.mj-hub__status').text()).toBe(
      '等待其他玩家…',
    );
    expect(
      mountHub({ statusText: '等待出牌', endedText: '牌墙摸完' }).find('.mj-hub__status').text(),
    ).toBe('牌墙摸完');
    expect(mountHub({ statusText: '' }).find('.mj-hub__status').exists()).toBe(false);
    const wall = mountHub({ wallCount: -5 });
    expect(wall.find('.mj-hub__wall').text()).toBe('0');
    const w = mountHub({ wallCount: 40.9 });
    expect(w.find('.mj-hub__wall').text()).toBe('40');
  });

  it('单指针：仅 pointerDir 非空时渲染，四方向各一个 class', () => {
    expect(mountHub({ pointerDir: null }).find('.mj-hub__pointer').exists()).toBe(false);
    for (const dir of ['top', 'left', 'right', 'self'] as const) {
      const w = mountHub({ pointerDir: dir });
      const ptr = w.find('.mj-hub__pointer');
      expect(ptr.exists(), dir).toBe(true);
      expect(ptr.classes(), dir).toContain(`mj-hub__pointer--${dir}`);
    }
  });

  it('胡牌金光：flashKey>0 渲染覆盖层；animationend(ftl-mj-hub-flash*) emit flash-done', async () => {
    const w = mountHub({ flashKey: 3 });
    const flash = w.find('.mj-hub__flash');
    expect(flash.exists()).toBe(true);
    expect(flash.classes()).toContain('anim-mj-hub-flash');
    const wrong = new Event('animationend') as AnimationEvent;
    Object.defineProperty(wrong, 'animationName', { value: 'ftl-other' });
    flash.element.dispatchEvent(wrong);
    expect(w.emitted('flash-done')).toBeUndefined();
    const ev = new Event('animationend') as AnimationEvent;
    Object.defineProperty(ev, 'animationName', { value: 'ftl-mj-hub-flash-abc' });
    flash.element.dispatchEvent(ev);
    expect(w.emitted('flash-done')).toHaveLength(1);
    await w.setProps({ flashKey: 0 });
    expect(w.find('.mj-hub__flash').exists()).toBe(false);
  });

  it('源码闸：Hub 全源码不含 --mj-u 子串；只用 --mj-hs-hub；无 negative pointer / infinite / 裸 1px / 裸 hex', () => {
    expect(src).not.toContain('--mj-u');
    expect(style).not.toContain('--mj-u');
    expect(style).not.toContain('infinite');
    expect(style).toContain('var(--mj-hs-hub, 1)');
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
      const lh = /line-height:\s*([^;]+);/.exec(line);
      if (lh) expect(lh[1]!.trim(), `line-height 必须无单位：${line}`).toMatch(/^-?[\d.]+$/);
    }
    const scale = 'var(--mj-hs-hub, 1)';
    const timer = ruleBody(style, '.mj-hub__timer');
    expect(timer.replace(/\s+/g, ' ')).toContain(`calc(13px * ${scale})`);
    const wall = ruleBody(style, '.mj-hub__wall');
    expect(wall.replace(/\s+/g, ' ')).toContain(`calc(30px * ${scale})`);
    expect(wall).toContain('font-weight: 800');
    const status = ruleBody(style, '.mj-hub__status');
    expect(status.replace(/\s+/g, ' ')).toContain(`calc(15px * ${scale})`);
    expect(status).toContain('font-weight: 700');
    expect(status).toContain('max-width: 100%');
    expect(status).toContain('text-overflow: ellipsis');
    expect(status).toContain('white-space: nowrap');
    expect(status.replace(/\s+/g, ' ')).toContain(`padding: 0 calc(4px * ${scale})`);
    expect(status).toContain('$ftl-hairline');
    const label = ruleBody(style, '.mj-hub__wall-label');
    expect(label.replace(/\s+/g, ' ')).toContain(`calc(11px * ${scale})`);
    const pointer = ruleBody(style, '.mj-hub__pointer');
    expect(pointer).toContain(scale);
    for (const dir of ['top', 'self', 'left', 'right']) {
      const body = ruleBody(style, `.mj-hub__pointer--${dir}`);
      expect(body, dir).toContain(scale);
      expect(body, `${dir} 不得有负偏移`).not.toMatch(/(?:top|bottom|left|right):\s*-/);
    }
    expect(code).toMatch(/@import\s+['"][^'"]*styles\/animations\.scss['"]/);
    expect(code).toContain('anim-mj-urgent');
  });
});
