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

/** 设计尺寸统一缩放表达式：`calc(<n>px * var(--mj-u, 1) * var(--mj-hs, 1))`。 */
const scaled = (n: number) => `calc(${n}px * var(--mj-u, 1) * var(--mj-hs, 1))`;
const countOf = (haystack: string, needle: string) => haystack.split(needle).length - 1;

describe('MahjongSeatChip（微乐风：方形圆角头像 64×64 + 金币条 64×26）', () => {
  it('只渲染头像 + 金币条（无昵称 / 分数 / info 节点）', () => {
    const w = mountChip({ isDealer: true, lackSuit: 0, pendingDelta: 12, huCount: 2 });
    const root = w.find('.mj-chip');
    expect(root.exists()).toBe(true);
    expect(w.find('.mj-chip__avatar-box').exists()).toBe(true);
    expect(w.find('.mj-chip__avatar').exists()).toBe(true);
    expect(w.find('.mj-chip__avatar-char').text()).toBe('枫');
    expect(w.find('.mj-chip__coin').exists()).toBe(true);
    expect(w.find('.mj-chip__coin-dot').exists()).toBe(true);
    expect(w.find('.mj-chip__coin-value').text()).toBe('1.55万');
    // 旧信息区（昵称 / 分数 / nameline）全部删除
    expect(w.find('.mj-chip__info').exists()).toBe(false);
    expect(w.find('.mj-chip__name').exists()).toBe(false);
    expect(w.find('.mj-chip__score').exists()).toBe(false);
    expect(w.find('.mj-chip__nameline').exists()).toBe(false);
    // 牌桌常驻不再显示昵称
    expect(w.text()).not.toContain('枫叶');
    // 旧角标 / delta 节点也不在
    expect(w.find('.mj-chip__corner').exists()).toBe(false);
    expect(w.find('.mj-chip__delta').exists()).toBe(false);
  });

  it('无余额（balance: null）不渲染金币条，头像仍渲染', () => {
    const w = mountChip({ balance: null });
    expect(w.find('.mj-chip__avatar-box').exists()).toBe(true);
    expect(w.find('.mj-chip__coin').exists()).toBe(false);
    expect(w.find('.mj-chip__coin-dot').exists()).toBe(false);
    expect(w.find('.mj-chip__coin-value').exists()).toBe(false);
  });

  it('金币条使用紧凑金额格式（非千分位原值）', () => {
    expect(mountChip({ balance: 12345 }).find('.mj-chip__coin-value').text()).toBe('1.23万');
    expect(mountChip({ balance: 0 }).find('.mj-chip__coin-value').text()).toBe('0');
    expect(mountChip({ balance: 999 }).find('.mj-chip__coin-value').text()).toBe('999');
    expect(mountChip({ balance: 9999 }).find('.mj-chip__coin-value').text()).toBe('9,999');
    expect(mountChip({ balance: 10000 }).find('.mj-chip__coin-value').text()).toBe('1.00万');
    expect(mountChip({ balance: 1234567 }).find('.mj-chip__coin-value').text()).toBe('123万');
    expect(mountChip({ balance: 99999999 }).find('.mj-chip__coin-value').text()).toBe('1.00亿');
    expect(mountChip({ balance: -1200 }).find('.mj-chip__coin-value').text()).toBe('-1,200');
    expect(mountChip({ balance: -0 }).find('.mj-chip__coin-value').text()).toBe('0');
  });

  it('头像：合法预设渲染 <image>；@error 后隐藏并回落首字 + tone；非法/空不渲染图', async () => {
    const w = mountChip({ avatar: 'preset_06' });
    expect(w.find('.mj-chip__avatar').classes()).toContain(
      `ftl-avatar-tone-${avatarToneOf('枫叶')}`,
    );
    const img = w.find('.mj-chip__avatar-img');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toContain('/static/avatars/preset_06.png');
    await img.trigger('error');
    expect(w.find('.mj-chip__avatar-img').exists()).toBe(false);
    expect(w.find('.mj-chip__avatar-char').text()).toBe('枫');

    // 换头像后重置失败态，重新尝试渲染图片
    await w.setProps({ avatar: 'preset_07' });
    expect(w.find('.mj-chip__avatar-img').exists()).toBe(true);

    expect(mountChip({ avatar: '' }).find('.mj-chip__avatar-img').exists()).toBe(false);
    expect(mountChip({ avatar: 'http://x' }).find('.mj-chip__avatar-img').exists()).toBe(false);
  });

  it('可点击与无障碍：role=button / tabindex=0 / aria-label；click、Enter、Space 均 emit click', async () => {
    const w = mountChip({ ariaLabel: '枫叶，金币 15,500' });
    const root = w.find('.mj-chip');
    expect(root.attributes('role')).toBe('button');
    expect(root.attributes('tabindex')).toBe('0');
    expect(root.attributes('aria-label')).toBe('枫叶，金币 15,500');

    await root.trigger('click');
    expect(w.emitted('click')).toHaveLength(1);
    await root.trigger('keydown', { key: 'Enter' });
    expect(w.emitted('click')).toHaveLength(2);
    await root.trigger('keydown', { key: ' ' });
    expect(w.emitted('click')).toHaveLength(3);

    // 未传 ariaLabel 时回落昵称
    expect(mountChip().find('.mj-chip').attributes('aria-label')).toBe('枫叶');
  });

  it('语义样式类仍随 props 输出：me / out / active-strong / active-line / winner / side-*', () => {
    const strong = mountChip({ activeLevel: 'strong' });
    expect(strong.find('.mj-chip').classes()).toContain('mj-chip--active-strong');
    expect(strong.find('.mj-chip').classes()).not.toContain('mj-chip--winner');
    expect(mountChip({ activeLevel: 'line' }).find('.mj-chip').classes()).toContain(
      'mj-chip--active-line',
    );
    expect(mountChip({ activeLevel: 'weak' }).find('.mj-chip').classes()).toContain(
      'mj-chip--active-line',
    );
    const winner = mountChip({ winner: true });
    expect(winner.find('.mj-chip').classes()).toContain('mj-chip--winner');
    expect(winner.find('.mj-chip').classes()).not.toContain('mj-chip--active-strong');
    expect(mountChip({ isOut: true }).find('.mj-chip').classes()).toContain('mj-chip--out');
    expect(mountChip({ isMe: true }).find('.mj-chip').classes()).toContain('mj-chip--me');
    for (const side of ['self', 'right', 'top', 'left']) {
      expect(mountChip({ side }).find('.mj-chip').classes(), side).toContain(
        `mj-chip--side-${side}`,
      );
    }
    expect(
      mountChip()
        .find('.mj-chip')
        .classes()
        .some((c) => c.startsWith('mj-chip--side-')),
    ).toBe(false);
  });

  it('设计尺寸走 --mj-u 与 --mj-hs：头像 64 / 金币条 26 / 数字 13 / 圆点 11 / 字 24', () => {
    const box = ruleBody(style, '.mj-chip__avatar-box');
    expect(countOf(box, scaled(64)), '头像盒宽高均为 64 设计像素').toBe(2);
    expect(box).toContain(`border-radius: ${scaled(8)}`);
    const coin = ruleBody(style, '.mj-chip__coin');
    expect(coin).toContain(`width: ${scaled(64)}`);
    expect(coin).toContain(`height: ${scaled(26)}`);
    expect(coin).toContain(`gap: ${scaled(3)}`);
    expect(coin).toContain(`border-radius: ${scaled(8)}`);
    const value = ruleBody(style, '.mj-chip__coin-value');
    expect(value).toContain(`font-size: ${scaled(13)}`);
    const dot = ruleBody(style, '.mj-chip__coin-dot');
    expect(countOf(dot, scaled(11)), '金币圆点宽高均为 11 设计像素').toBe(2);
    const char = ruleBody(style, '.mj-chip__avatar-char');
    expect(char).toContain(`font-size: ${scaled(24)}`);
  });

  it('头像盒 / 金币条 / 圆点 / 数字的样式契约（令牌，无裸 hex / 1px）', () => {
    const chip = ruleBody(style, '.mj-chip');
    expect(chip).toContain('flex-direction: column');
    expect(chip).toContain('align-items: center');
    expect(chip).toContain('width: 100%');
    expect(chip).toContain('height: 100%');
    expect(chip).toContain('background: transparent');
    expect(chip).toMatch(/border:\s*0;/);

    const box = ruleBody(style, '.mj-chip__avatar-box');
    expect(box).toContain('width: ' + scaled(64));
    expect(box).toContain('height: ' + scaled(64));
    expect(box).toContain('border-radius: ' + scaled(8));
    expect(box).toContain('border: $ftl-hairline solid rgba($ftl-color-mj-border, 0.9)');
    expect(box).toContain('overflow: hidden');
    expect(box).toContain('box-sizing: border-box');
    expect(box).toContain('background: rgba($ftl-color-mj-hub-core, 0.6)');
    expect(ruleBody(style, '.mj-chip__avatar-box::after')).toContain(
      'box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-gold, 0.5)',
    );

    const avatar = ruleBody(style, '.mj-chip__avatar');
    expect(avatar).toContain('position: relative');
    expect(avatar).toContain('overflow: hidden');
    expect(ruleBody(style, '.mj-chip__avatar-img')).toContain('position: absolute');
    expect(ruleBody(style, '.mj-chip__avatar-char')).toMatch(/font-weight:\s*700/);

    const coin = ruleBody(style, '.mj-chip__coin');
    expect(coin).toContain('width: ' + scaled(64));
    expect(coin).toContain('height: ' + scaled(26));
    expect(coin).toContain('background: rgba($ftl-color-mj-lacquer, 0.86)');
    expect(coin).toContain('border: $ftl-hairline solid rgba($ftl-color-mj-border, 0.8)');
    expect(coin).toContain('border-radius: ' + scaled(8));
    expect(coin).toContain(`gap: ${scaled(3)}`);

    const dot = ruleBody(style, '.mj-chip__coin-dot');
    expect(dot).toContain('border-radius: 50%');
    expect(dot).toContain('linear-gradient');
    for (const token of [
      '$ftl-color-mj-gold-light',
      '$ftl-color-mj-gold',
      '$ftl-color-gold-deep',
    ]) {
      expect(dot, `金币圆点渐变必须使用 ${token}`).toContain(token);
    }

    const value = ruleBody(style, '.mj-chip__coin-value');
    expect(value).toContain('color: $ftl-color-mj-gold-light');
    expect(value).toContain('font-variant-numeric: tabular-nums');
    expect(value).toContain('line-height: 1.1');
    expect(value).toContain('white-space: nowrap');
    expect(value).toMatch(/font-weight:\s*700/);
  });

  it('状态样式落在头像盒：side 四色边 + 内环 / me / active-strong 外发光 / active-line / winner 金边；out 根 0.6', () => {
    const me = ruleBody(style, '.mj-chip--me .mj-chip__avatar-box');
    expect(me).toContain('background: rgba($ftl-color-mj-seat-self, 0.14)');
    expect(me).toContain('border-color: rgba($ftl-color-mj-seat-self, 0.75)');

    const out = ruleBody(style, '.mj-chip--out');
    expect(out).toContain('opacity: 0.6');

    const active = ruleBody(style, '.mj-chip--active-strong .mj-chip__avatar-box');
    expect(active).toContain('border-color: $ftl-color-mj-highlight');
    expect(active).toMatch(/box-shadow:[\s\S]*0 0 0 \$ftl-hairline \$ftl-color-mj-highlight/);
    expect(active).toContain('rgba($ftl-color-mj-highlight, 0.85)');

    const line = ruleBody(style, '.mj-chip--active-line .mj-chip__avatar-box');
    expect(line).toContain('border-color: $ftl-color-mj-gold');

    const winner = ruleBody(style, '.mj-chip--winner .mj-chip__avatar-box');
    expect(winner).toContain('border-color: $ftl-color-mj-gold');
    expect(winner).toMatch(/box-shadow:\s*inset 0 0 0 \$ftl-hairline rgba\(\$ftl-color-mj-gold/);
    expect(winner).not.toContain('rgba($ftl-color-mj-highlight');

    for (const side of ['self', 'right', 'top', 'left']) {
      const border = ruleBody(style, `.mj-chip--side-${side} .mj-chip__avatar-box`);
      expect(border, side).toContain(`border-color: rgba($ftl-color-mj-seat-${side}, 0.55)`);
      const ring = ruleBody(style, `.mj-chip--side-${side} .mj-chip__avatar-box::after`);
      expect(ring, side).toContain(
        `box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-${side}, 0.85)`,
      );
    }

    // CSS 顺序：四方位主题 < me < active-strong < winner（active/winner 边框覆盖主题，头像环保留）
    const idx = (sel: string) => style.indexOf(`\n${sel} {`);
    for (const side of ['self', 'right', 'top', 'left']) {
      expect(idx(`.mj-chip--side-${side} .mj-chip__avatar-box`), side).toBeGreaterThanOrEqual(0);
      expect(idx(`.mj-chip--side-${side} .mj-chip__avatar-box`)).toBeLessThan(
        idx('.mj-chip--me .mj-chip__avatar-box'),
      );
    }
    expect(idx('.mj-chip--me .mj-chip__avatar-box')).toBeLessThan(
      idx('.mj-chip--active-strong .mj-chip__avatar-box'),
    );
    expect(idx('.mj-chip--active-strong .mj-chip__avatar-box')).toBeLessThan(
      idx('.mj-chip--winner .mj-chip__avatar-box'),
    );
  });

  it('源码闸：旧 info 节点/样式清除；无 1px / 裸 hex / 旧色 / animation / infinite / 定时器', () => {
    for (const legacy of [
      'mj-chip__info',
      'mj-chip__name',
      'mj-chip__score',
      'mj-chip__nameline',
      'mj-chip__rel',
    ]) {
      expect(code, `不得残留 ${legacy}`).not.toContain(legacy);
    }
    expect(code).not.toContain('animation');
    expect(code).not.toContain('infinite');
    expect(code).not.toContain('setTimeout');
    expect(code).not.toContain('setInterval');
    expect(code).not.toContain('$ftl-color-accent');
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
    }
    expect(code).not.toMatch(/style="[^"]*width:\s*\$\{avatar\}/);
  });
});
