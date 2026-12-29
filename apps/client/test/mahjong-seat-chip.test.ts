import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import MahjongSeatChip from '../src/components/table/mahjong/MahjongSeatChip.vue';
import { stripComments } from './helpers/source-scan';
import { avatarToneOf } from '../src/game/avatar';

const base = {
  name: '枫叶',
  balance: 15500,
};

function mountChip(props: Record<string, unknown> = {}) {
  return mount(MahjongSeatChip, { props: { ...base, ...props } });
}

const src = readFileSync('src/components/table/mahjong/MahjongSeatChip.vue', 'utf8');
const code = stripComments(src);
const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|[\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  expect(m, `${selector} 规则必须存在`).not.toBeNull();
  return m![1]!;
}

describe('MahjongSeatChip（v21：统一 116×48 胶囊）', () => {
  it('只渲染头像 + 昵称 + 分数（无角标节点 / 无 delta / 无张数）', () => {
    const w = mountChip({ isDealer: true, lackSuit: 0, pendingDelta: 12, huCount: 2 });
    expect(w.find('.mj-chip').exists()).toBe(true);
    expect(w.find('.mj-chip__corner').exists()).toBe(false);
    expect(w.find('.mj-chip__delta').exists()).toBe(false);
    expect(w.find('.mj-chip__self-sub').exists()).toBe(false);
    expect(w.find('.mj-chip__avatar-box').exists()).toBe(true);
    expect(w.find('.mj-chip__avatar').exists()).toBe(true);
    expect(w.find('.mj-chip__avatar image').exists(), '不再使用 default.png 图片').toBe(false);
    expect(w.find('.mj-chip__avatar').classes()).toContain(
      `ftl-avatar-tone-${avatarToneOf('枫叶')}`,
    );
    expect(w.find('.mj-chip__avatar-char').text()).toBe('枫');
    expect(w.find('.mj-chip__name').text()).toBe('枫叶');
    expect(w.find('.mj-chip__score').text()).toBe('15,500');
    expect(w.text()).not.toContain('13');
    expect(w.text()).not.toContain('+12');
    // 无变体类（统一胶囊）
    for (const v of ['corner-tl', 'corner-tr', 'corner-top', 'self']) {
      expect(w.find('.mj-chip').classes()).not.toContain(`mj-chip--${v}`);
    }
  });

  it('分数千分位 en-US：0 / 负数 / null 隐藏 / 7 位完整', () => {
    expect(mountChip({ balance: 0 }).find('.mj-chip__score').text()).toBe('0');
    expect(mountChip({ balance: -1200 }).find('.mj-chip__score').text()).toBe('-1,200');
    expect(mountChip({ balance: null }).find('.mj-chip__score').exists()).toBe(false);
    expect(mountChip({ balance: 1234567 }).find('.mj-chip__score').text()).toBe('1,234,567');
  });

  it('昵称单行省略号且不撑宽：nowrap / overflow hidden / ellipsis / min-width 0', () => {
    const name = ruleBody(style, '.mj-chip__name');
    expect(name).toContain('overflow: hidden');
    expect(name).toContain('text-overflow: ellipsis');
    expect(name).toContain('white-space: nowrap');
    expect(name).toContain('max-width: 100%');
    const info = ruleBody(style, '.mj-chip__info');
    expect(info).toContain('min-width: 0');
    const chip = ruleBody(style, '.mj-chip');
    expect(chip).toContain('overflow: hidden');
    expect(chip).toContain('min-width: 0');
    const w = mountChip({ name: '江南烟雨客' });
    expect(w.find('.mj-chip__name').text()).toBe('江南烟雨客');
    expect(w.find('.mj-chip__name').classes()).not.toContain('mj-chip__corner');
  });

  it('分数完整不截断：score 规则无 ellipsis / hidden / max-width 收缩', () => {
    const score = ruleBody(style, '.mj-chip__score');
    expect(score).not.toContain('text-overflow: ellipsis');
    expect(score).not.toContain('overflow: hidden');
    expect(score).toContain('white-space: nowrap');
    expect(score).toContain('font-variant-numeric: tabular-nums');
  });

  it('设计尺寸走 --mj-u：头像 30 / 昵称 15 600 / 分数 12', () => {
    const box = ruleBody(style, '.mj-chip__avatar-box');
    expect(box).toContain('30px * var(--mj-u, 1)');
    const name = ruleBody(style, '.mj-chip__name');
    expect(name).toContain('15px * var(--mj-u, 1)');
    expect(name).toMatch(/font-weight:\s*600/);
    const score = ruleBody(style, '.mj-chip__score');
    expect(score).toContain('12px * var(--mj-u, 1)');
  });

  it('保留语义样式类：activeLevel strong/line(weak)、winner、isOut、me', () => {
    const strong = mountChip({ activeLevel: 'strong' });
    expect(strong.classes()).toContain('mj-chip--active-strong');
    const line = mountChip({ activeLevel: 'line' });
    expect(line.classes()).toContain('mj-chip--active-line');
    const weak = mountChip({ activeLevel: 'weak' });
    expect(weak.classes()).toContain('mj-chip--active-line');
    const winner = mountChip({ winner: true });
    expect(winner.classes()).toContain('mj-chip--winner');
    const out = mountChip({ isOut: true });
    expect(out.classes()).toContain('mj-chip--out');
    const mine = mountChip({ isMe: true });
    expect(mine.classes()).toContain('mj-chip--me');
  });

  it('UI 修复：无余额隐藏分数、nameline 结构（无方位字）、side 主题类与 me/active/winner 分离', () => {
    const noScore = mountChip({ balance: null });
    expect(noScore.find('.mj-chip__score').exists()).toBe(false);
    expect(noScore.find('.mj-chip__nameline').exists()).toBe(true);
    expect(noScore.find('.mj-chip__name').text()).toBe('枫叶');
    const zero = mountChip({ balance: 0 });
    expect(zero.find('.mj-chip__score').text()).toBe('0');

    const themed = mountChip({
      side: 'left',
      relationLabel: '上家',
    });
    expect(themed.classes()).toContain('mj-chip--side-left');
    const line = themed.find('.mj-chip__nameline');
    expect(line.exists()).toBe(true);
    expect(line.find('.mj-chip__rel').exists()).toBe(false);
    expect(line.attributes('role')).toBe('group');
    expect(line.attributes('aria-label')).toBe('上家');
    expect(themed.find('.mj-chip__name').text()).toBe('枫叶');
    const plainLine = mountChip({}).find('.mj-chip__nameline');
    expect(plainLine.attributes('role')).toBeUndefined();
    expect(plainLine.attributes('aria-label')).toBeUndefined();
    expect(mountChip({}).classes().some((c) => c.startsWith('mj-chip--side-'))).toBe(false);

    const active = mountChip({ activeLevel: 'strong' });
    expect(active.classes()).toContain('mj-chip--active-strong');
    expect(active.classes()).not.toContain('mj-chip--winner');
    const winner = mountChip({ winner: true });
    expect(winner.classes()).toContain('mj-chip--winner');
    expect(winner.classes()).not.toContain('mj-chip--active-strong');
    // 尺寸走 --mj-u * --mj-hs
    for (const [sel, value] of [
      ['.mj-chip__avatar-box', '30px'],
      ['.mj-chip__name', '15px'],
      ['.mj-chip__score', '12px'],
    ] as Array<[string, string]>) {
      const body = ruleBody(style, sel);
      expect(body, sel).toMatch(new RegExp(`${value.replace('.', '\\.')}\\s*\\*\\s*var\\(--mj-u,\\s*1\\)\\s*\\*\\s*var\\(--mj-hs,\\s*1\\)`));
    }
    const chip = ruleBody(style, '.mj-chip');
    expect(chip).not.toContain('38px');
    const pad = /padding:\s*calc\(4px \* var\(--mj-u, 1\) \* var\(--mj-hs, 1\)\)\s*calc\(6px \* var\(--mj-u, 1\) \* var\(--mj-hs, 1\)\)\s*calc\(4px \* var\(--mj-u, 1\) \* var\(--mj-hs, 1\)\)\s*calc\(4px \* var\(--mj-u, 1\) \* var\(--mj-hs, 1\)\);/.exec(chip);
    expect(pad, `padding shorthand 必须为 4h 6h 4h 4h：${chip.trim()}`).not.toBeNull();
  });

  it('UI 修复：active-strong vs winner 样式分离 + 主题/me/active/winner CSS 顺序', () => {
    const active = ruleBody(style, '.mj-chip--active-strong');
    expect(active).toContain('border-color: $ftl-color-mj-highlight');
    expect(active).toMatch(/box-shadow:[\s\S]*0 0 0 \$ftl-hairline \$ftl-color-mj-highlight/);
    expect(active).toMatch(/0 0 16px rgba\(\$ftl-color-mj-highlight, 0\.85\)/);
    const winner = ruleBody(style, '.mj-chip--winner');
    expect(winner).toContain('border-color: $ftl-color-mj-gold');
    expect(winner).toMatch(/box-shadow:\s*inset 0 0 0 \$ftl-hairline rgba\(\$ftl-color-mj-gold/);
    expect(winner).not.toContain('16px');
    expect(winner).not.toMatch(/box-shadow:\s*0 0 0 \$ftl-hairline/);
    // CSS 顺序：四方位主题 < me < active-strong < winner（active/winner 边框覆盖主题，头像环保留）
    const idx = (sel: string) => style.indexOf(`\n${sel} {`);
    for (const side of ['self', 'right', 'top', 'left']) {
      expect(idx(`.mj-chip--side-${side}`), side).toBeGreaterThanOrEqual(0);
      expect(idx(`.mj-chip--side-${side}`)).toBeLessThan(idx('.mj-chip--me'));
    }
    expect(idx('.mj-chip--me')).toBeLessThan(idx('.mj-chip--active-strong'));
    expect(idx('.mj-chip--active-strong')).toBeLessThan(idx('.mj-chip--winner'));
  });

  it('去方位字：无 mj-chip__rel 节点/规则；源码无 relation prop（不误伤 relationLabel）', () => {
    expect(code).not.toContain('mj-chip__rel');
    expect(code).not.toMatch(/:relation=/);
    expect(code).not.toMatch(/\brelation\s*\??:/);
    expect(code).toContain('relationLabel');
    expect(code).toMatch(/:role="relationLabel \? 'group' : undefined"/);
  });

  it('源码闸：无 animation/infinite；无裸 1px / 裸 hex / 旧色；头像无 JS 内联 px', () => {
    expect(code).not.toContain('animation');
    expect(code).not.toContain('infinite');
    expect(code).not.toContain('$ftl-color-accent');
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
    }
    expect(code).not.toMatch(/style="[^"]*width:\s*\$\{avatar\}/);
    expect(code).not.toContain("'variant'");
  });

  it('预设头像：合法 avatar 渲染图片；@error 隐藏；非法不渲染；容器定位裁切', async () => {
    const w = mountChip({ avatar: 'preset_06' });
    const img = w.find('.mj-chip__avatar-img');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toContain('/static/avatars/preset_06.png');
    await img.trigger('error');
    expect(w.find('.mj-chip__avatar-img').exists()).toBe(false);
    expect(w.find('.mj-chip__avatar-char').text()).toBe('枫');

    expect(mountChip({ avatar: 'http://x' }).find('.mj-chip__avatar-img').exists()).toBe(false);
    const avatarRule = ruleBody(style, '.mj-chip__avatar');
    expect(avatarRule).toContain('position: relative');
    expect(avatarRule).toContain('overflow: hidden');
    const imgRule = ruleBody(style, '.mj-chip__avatar-img');
    expect(imgRule).toContain('position: absolute');
  });
});
