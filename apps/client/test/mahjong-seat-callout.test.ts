import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { MahjongHuInfo, Tile } from '@fight-the-landlord/protocol';
import MahjongSeatCallout from '../src/components/table/mahjong/MahjongSeatCallout.vue';
import { stripComments } from './helpers/source-scan';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
function huInfo(seat: number, tilex: Tile = t(0, 5), fan = 1): MahjongHuInfo {
  return {
    seat,
    fromSeat: null,
    tile: tilex,
    fan,
    multiplier: 1,
    items: ['平胡'],
    selfDraw: true,
  };
}

const base = {
  slot: 'right' as 'top' | 'left' | 'right' | 'self',
  variant: 'stack' as 'stack' | 'row',
  active: null as { main: string; sub?: string } | null,
  seq: 0,
  huInfos: [] as MahjongHuInfo[],
  u: 1,
};

function mountCallout(over: Partial<typeof base> = {}) {
  return mount(MahjongSeatCallout, { props: { ...base, ...over } });
}

const src = readFileSync('src/components/table/mahjong/MahjongSeatCallout.vue', 'utf8');
const code = stripComments(src);
const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

describe('MahjongSeatCallout（v21：合并 HuBanner + 座位事件 + 胡牌张 chip）', () => {
  it('active 渲染事件大字 + sub；无 active 无 chips 时无事件/无 chip', () => {
    const w = mountCallout({ active: { main: '自摸', sub: '3 番' }, seq: 2 });
    expect(w.classes()).toContain('mj-callout--right');
    expect(w.attributes('data-callout')).toBe('right');
    const event = w.find('.mj-callout__event');
    expect(event.exists()).toBe(true);
    expect(event.classes()).toContain('anim-callout-pop');
    expect(w.find('.mj-callout__main').text()).toBe('自摸');
    expect(w.find('.mj-callout__sub').text()).toBe('3 番');
    expect(w.find('.mj-callout__chip').exists()).toBe(false);

    const plain = mountCallout({ active: null, huInfos: [] });
    expect(plain.find('.mj-callout__event').exists()).toBe(false);
    expect(plain.find('.mj-callout__chips').exists()).toBe(false);
    expect(plain.text()).toBe('');

    const noSub = mountCallout({ active: { main: '碰' } });
    expect(noSub.find('.mj-callout__main').text()).toBe('碰');
    expect(noSub.find('.mj-callout__sub').exists()).toBe(false);
  });

  it('胡牌常驻 chip：每座最多 3 条 + +N；显示 14×21 小牌面与「胡 5万」', () => {
    const infos = [
      huInfo(1, t(0, 5)),
      huInfo(1, t(1, 2)),
      huInfo(1, t(2, 3)),
      huInfo(1, t(0, 7)),
      huInfo(1, t(0, 8)),
    ];
    const w = mountCallout({ slot: 'self', huInfos: infos });
    const chips = w.findAll('.mj-callout__chip');
    expect(chips).toHaveLength(3);
    expect(chips[0]!.find('.mj-tile').attributes('src')).toContain('/my/wan-5.png');
    expect(chips[0]!.find('.mj-tile').attributes('style')).toContain('width: 14px');
    expect(chips[0]!.find('.mj-tile').attributes('style')).toContain('height: 21px');
    expect(chips[0]!.text()).toContain('胡 5万');
    expect(chips[1]!.text()).toContain('胡 2筒');
    expect(w.find('.mj-callout__more').text()).toBe('+2');
    const w3 = mountCallout({ slot: 'self', huInfos: infos.slice(0, 3) });
    expect(w3.findAll('.mj-callout__chip')).toHaveLength(3);
    expect(w3.find('.mj-callout__more').exists()).toBe(false);
  });

  it('active 事件与常驻胡牌张可同时存在', () => {
    const w = mountCallout({
      active: { main: '胡', sub: '2 番' },
      huInfos: [huInfo(1)],
    });
    expect(w.find('.mj-callout__event').exists()).toBe(true);
    expect(w.findAll('.mj-callout__chip')).toHaveLength(1);
  });

  it('动画结束：ftl-callout-pop* emit done；其它动画名忽略；无 active 不挂动画', () => {
    const w = mountCallout({ active: { main: '胡' }, seq: 1 });
    const el = w.find('.mj-callout__event').element;
    const wrong = new Event('animationend') as AnimationEvent;
    Object.defineProperty(wrong, 'animationName', { value: 'ftl-other' });
    el.dispatchEvent(wrong);
    expect(w.emitted('done')).toBeUndefined();
    const ok = new Event('animationend') as AnimationEvent;
    Object.defineProperty(ok, 'animationName', { value: 'ftl-callout-pop-abc' });
    el.dispatchEvent(ok);
    expect(w.emitted('done')).toHaveLength(1);
    expect(mountCallout({ active: null }).find('.anim-callout-pop').exists()).toBe(false);
  });

  it('u 缩放：缩略图尺寸随 u（14/21 → 20.16/30.24），不乘 soft', () => {
    const w = mountCallout({ huInfos: [huInfo(1)], u: 1.44 });
    const tile = w.find('.mj-callout__chip .mj-tile');
    expect(tile.attributes('style')).toContain('width: 20.16px');
    expect(tile.attributes('style')).toContain('height: 30.24px');
  });

  it('HUD soft：event 横向 row 与字号/padding 乘 soft；chips 保持 base 仅乘 u；border cream .3', () => {
    const rule = (selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(`(?:^|[\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(style);
      expect(m, `${selector} 规则必须存在`).not.toBeNull();
      return m![1]!.replace(/\s+/g, ' ');
    };
    const soft = 'calc(4px * var(--mj-u, 1) * var(--mj-hs-soft, 1))';
    const event = rule('.mj-callout__event');
    expect(event).toContain('flex-direction: row');
    expect(event).toContain('align-items: center');
    expect(event).toContain(`gap: ${soft}`);
    expect(event).toContain('var(--mj-hs-soft, 1)');
    const main = rule('.mj-callout__main');
    expect(main).toContain('calc(26px * var(--mj-u, 1) * var(--mj-hs-soft, 1))');
    const sub = rule('.mj-callout__sub');
    expect(sub).toContain('calc(13px * var(--mj-u, 1) * var(--mj-hs-soft, 1))');
    const chip = rule('.mj-callout__chip');
    expect(chip).not.toContain('--mj-hs-soft');
    expect(chip).toContain('rgba($ftl-color-mj-cream, .3)');
    const chipText = rule('.mj-callout__chip-text');
    expect(chipText).toContain('calc(12px * var(--mj-u, 1))');
    expect(chipText).not.toContain('--mj-hs-soft');
    expect(rule('.mj-callout__chips')).not.toContain('--mj-hs-soft');
    // 无 hud prop
    expect(code).not.toMatch(/\bhud\b/);
  });

  it('variant=row：根挂 mj-callout--row；默认/stack 不挂；row 单行 + chips nowrap + z-index 7 源码闸', () => {
    const row = mountCallout({
      slot: 'self',
      variant: 'row',
      active: { main: '自摸', sub: '1 番' },
      huInfos: [huInfo(0)],
    });
    expect(row.classes()).toContain('mj-callout--row');
    expect(row.classes()).toContain('mj-callout--self');
    expect(row.find('.mj-callout__main').text()).toBe('自摸');
    expect(row.find('.mj-callout__chip').exists()).toBe(true);

    const stack = mountCallout({ slot: 'right' });
    expect(stack.classes()).not.toContain('mj-callout--row');

    const rule = (selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(`(?:^|[\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(style);
      expect(m, `${selector} 规则必须存在`).not.toBeNull();
      return m![1]!.replace(/\s+/g, ' ');
    };
    const rowRule = rule('.mj-callout--row');
    expect(rowRule).toContain('flex-direction: row');
    expect(rowRule).toContain('flex-wrap: nowrap');
    expect(rowRule).toContain('white-space: nowrap');
    expect(rowRule).toContain('z-index: 7');
    expect(rowRule).toContain('calc(4px * var(--mj-u, 1) * var(--mj-hs-soft, 1))');
    expect(rule('.mj-callout--row .mj-callout__chips')).toContain('flex-wrap: nowrap');
    expect(rule('.mj-callout')).toContain('z-index: 5');
    // 覆盖顺序：row 规则必须在基础 .mj-callout 之后（同特异性，顺序决定 z-index 7 生效）
    const baseAt = style.search(/\.mj-callout\s*\{/);
    const rowAt = style.search(/\.mj-callout--row\s*\{/);
    expect(rowAt).toBeGreaterThan(baseAt);
  });

  it('源码闸：无计时器/裸 hex/裸 1px/infinite；样式走 --mj-u；导入 animations；无 dim', () => {
    expect(code).not.toMatch(/setTimeout|setInterval/);
    expect(code).not.toContain('infinite');
    expect(code).not.toMatch(/\bdim\b/);
    expect(code).toMatch(/@import\s+['"][^'"]*styles\/animations\.scss['"]/);
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
      const lh = /line-height:\s*([^;]+);/.exec(line);
      if (lh) expect(lh[1]!.trim(), `line-height 无单位：${line}`).toMatch(/^-?[\d.]+$/);
    }
    expect(style).toContain('var(--mj-u');
    expect(style).toMatch(/\.mj-callout\s*\{[^}]*z-index:\s*5/);
  });
});
