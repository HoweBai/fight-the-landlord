import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import MahjongSeatInfoCard from '../src/components/table/mahjong/MahjongSeatInfoCard.vue';
import type { SeatStatsState } from '../src/game/seat-stats';
import { avatarToneOf } from '../src/game/avatar';
import { stripComments } from './helpers/source-scan';

const base = {
  name: '枫叶',
  balance: 12600 as number | null,
  relationLabel: '下家',
  statusTags: ['庄'] as string[],
  stats: undefined as SeatStatsState | undefined,
  hasPlayerId: false,
};

function mountCard(over: Partial<typeof base> & Record<string, unknown> = {}) {
  return mount(MahjongSeatInfoCard, { props: { ...base, ...over } });
}

const statValues = (w: ReturnType<typeof mountCard>): string[] =>
  w.findAll('.mj-info__stat-value').map((n) => n.text());

const src = readFileSync('src/components/table/mahjong/MahjongSeatInfoCard.vue', 'utf8');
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

describe('MahjongSeatInfoCard（微乐风玩家信息卡，哑组件）', () => {
  it('渲染昵称、头像图 / 首字回落；无 ID 节点且文本不含 seat 掩码 / UUID 形状', async () => {
    const w = mountCard({ avatar: 'preset_06' });
    expect(w.find('.mj-info').exists()).toBe(true);
    expect(w.find('.mj-info__name').text()).toBe('枫叶');

    const avatar = w.find('.mj-info__avatar');
    expect(avatar.exists()).toBe(true);
    expect(avatar.classes()).toContain(`ftl-avatar-tone-${avatarToneOf('枫叶')}`);
    expect(w.find('.mj-info__avatar-char').text()).toBe('枫');
    const img = w.find('.mj-info__avatar-img');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toContain('/static/avatars/preset_06.png');

    // 图片失败 → 隐藏图片，首字回落仍在
    await img.trigger('error');
    expect(w.find('.mj-info__avatar-img').exists()).toBe(false);
    expect(w.find('.mj-info__avatar-char').text()).toBe('枫');
    // 换头像后重置失败态，重新尝试渲染图片
    await w.setProps({ avatar: 'preset_07' });
    expect(w.find('.mj-info__avatar-img').exists()).toBe(true);

    // 空 / 非法预设 → 仅首字回落
    expect(mountCard({ avatar: '' }).find('.mj-info__avatar-img').exists()).toBe(false);
    expect(mountCard({ avatar: 'http://x' }).find('.mj-info__avatar-img').exists()).toBe(false);
    expect(mountCard().find('.mj-info__avatar-char').text()).toBe('枫');

    // 无 ID 行（真人 / 机器人一律不显示）：既无节点，也无 seat-N / UUID 形状文本
    for (const card of [mountCard(), mountCard({ hasPlayerId: true, avatar: 'preset_01' })]) {
      expect(card.find('.mj-info__id').exists()).toBe(false);
      expect(card.text()).not.toMatch(/seat-\d|[0-9a-f]{8}-[0-9a-f]{4}-/);
    }
  });

  it('金币：balance 12600 → 12,600 完整千分位；null 不渲染金币行', () => {
    const w = mountCard({ balance: 12600 });
    expect(w.find('.mj-info__coin').exists()).toBe(true);
    expect(w.find('.mj-info__coin-value').text()).toBe('12,600');
    expect(mountCard({ balance: 0 }).find('.mj-info__coin-value').text()).toBe('0');
    expect(mountCard({ balance: 1234567 }).find('.mj-info__coin-value').text()).toBe('1,234,567');

    const none = mountCard({ balance: null });
    expect(none.find('.mj-info__coin').exists()).toBe(false);
    expect(none.find('.mj-info__coin-value').exists()).toBe(false);
  });

  it('关系标签与 statusTags 全部渲染；空 statusTags 不渲染标签', () => {
    const tags = ['庄', '缺万', '托管中', '胡×2', '听'];
    const w = mountCard({ relationLabel: '对家', statusTags: tags });
    expect(w.find('.mj-info__relation').text()).toBe('对家');
    expect(w.findAll('.mj-info__tag').map((t) => t.text())).toEqual(tags);

    const empty = mountCard({ statusTags: [] });
    expect(empty.findAll('.mj-info__tag')).toHaveLength(0);
    expect(empty.find('.mj-info__relation').text()).toBe('下家');
  });

  it('战绩：stats undefined 且 hasPlayerId false → 三格 — 且无重试', () => {
    const w = mountCard({ stats: undefined, hasPlayerId: false });
    expect(statValues(w)).toEqual(['—', '—', '—']);
    expect(w.find('.mj-info__retry').exists()).toBe(false);
  });

  it('战绩：stats undefined 且 hasPlayerId true → 三格 …', () => {
    const w = mountCard({ stats: undefined, hasPlayerId: true });
    expect(statValues(w)).toEqual(['…', '…', '…']);
    expect(w.find('.mj-info__retry').exists()).toBe(false);
  });

  it('战绩：loading → 三格 …', () => {
    const w = mountCard({ stats: { status: 'loading' }, hasPlayerId: true });
    expect(statValues(w)).toEqual(['…', '…', '…']);
    expect(w.find('.mj-info__retry').exists()).toBe(false);
  });

  it('战绩：ok 12/5/4 → 对局数 12、胜率 42%、最高番 4（三格标签齐全）', () => {
    const w = mountCard({
      stats: { status: 'ok', games: 12, wins: 5, maxFan: 4 },
      hasPlayerId: true,
      relationLabel: '对家',
      statusTags: ['庄', '听'],
    });
    const stats = w.findAll('.mj-info__stat');
    expect(stats).toHaveLength(3);
    expect(stats.map((s) => s.find('.mj-info__stat-label').text())).toEqual([
      '对局数',
      '胜率',
      '最高番',
    ]);
    expect(statValues(w)).toEqual(['12', '42%', '4']);
    expect(w.find('.mj-info__retry').exists()).toBe(false);
  });

  it('战绩：ok 0/0/null → 0 / — / —（不含 NaN）', () => {
    const w = mountCard({
      stats: { status: 'ok', games: 0, wins: 0, maxFan: null },
      hasPlayerId: true,
    });
    expect(statValues(w)).toEqual(['0', '—', '—']);
    expect(w.text()).not.toContain('NaN');
  });

  it('战绩：error 且 hasPlayerId true → 三格 — + 重试按钮存在，点击 emit retry', async () => {
    const w = mountCard({ stats: { status: 'error' }, hasPlayerId: true });
    expect(statValues(w)).toEqual(['—', '—', '—']);
    const retry = w.find('.mj-info__retry');
    expect(retry.exists()).toBe(true);
    expect(retry.element.tagName).toBe('BUTTON');
    expect(retry.attributes('type')).toBe('button');
    expect(retry.text()).toBe('重试');
    await retry.trigger('click');
    expect(w.emitted('retry')).toHaveLength(1);
  });

  it('战绩：error 但 hasPlayerId false → 三格 — 且无重试按钮', () => {
    const w = mountCard({ stats: { status: 'error' }, hasPlayerId: false });
    expect(statValues(w)).toEqual(['—', '—', '—']);
    expect(w.find('.mj-info__retry').exists()).toBe(false);
  });

  it('关闭按钮：type=button / aria-label=关闭 / 文案 ×，点击 emit close', async () => {
    const w = mountCard();
    const close = w.find('.mj-info__close');
    expect(close.exists()).toBe(true);
    expect(close.element.tagName).toBe('BUTTON');
    expect(close.attributes('type')).toBe('button');
    expect(close.attributes('aria-label')).toBe('关闭');
    expect(close.text()).toBe('×');
    await close.trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
    expect(w.emitted('retry')).toBeUndefined();
  });

  it('样式契约：根 100% × 100% / 漆底金边 / 圆角 14 / 内边距 12 / overflow hidden；头像 64', () => {
    expect(countOf(style, 'var(--mj-u')).toBeGreaterThan(0);
    expect(style, '尺寸需乘 --mj-hs').toContain('var(--mj-hs');

    const root = ruleBody(style, '.mj-info');
    expect(root).toContain('box-sizing: border-box');
    expect(root).toContain('width: 100%');
    expect(root).toContain('height: 100%');
    expect(root).toContain('background: rgba($ftl-color-mj-lacquer, 0.96)');
    expect(root).toContain('border: $ftl-hairline solid $ftl-color-mj-gold');
    expect(root).toContain(`border-radius: ${scaled(14)}`);
    expect(root).toContain(`padding: ${scaled(12)}`);
    expect(root).toContain('overflow: hidden');
    expect(root).toContain('color: $ftl-color-mj-cream');

    const avatarRule = ruleBody(style, '.mj-info__avatar');
    expect(countOf(avatarRule, scaled(64)), '头像盒宽高均为 64 设计像素').toBe(2);
    expect(avatarRule).toContain('overflow: hidden');
    expect(ruleBody(style, '.mj-info__avatar-char')).toContain(`font-size: ${scaled(24)}`);

    const name = ruleBody(style, '.mj-info__name');
    expect(name).toContain('color: $ftl-color-mj-sheen');
    expect(name).toContain('white-space: nowrap');
    expect(name).toContain('overflow: hidden');
    expect(name).toContain('text-overflow: ellipsis');

    const relation = ruleBody(style, '.mj-info__relation');
    expect(relation).toContain('color: $ftl-color-mj-cream');
    const tag = ruleBody(style, '.mj-info__tag');
    expect(tag).toContain('color: $ftl-color-mj-gold-light');
    const coinValue = ruleBody(style, '.mj-info__coin-value');
    expect(coinValue).toContain('color: $ftl-color-mj-gold-light');
    expect(coinValue).toContain('font-variant-numeric: tabular-nums');

    const statValue = ruleBody(style, '.mj-info__stat-value');
    expect(statValue).toContain('color: $ftl-color-mj-gold-light');
    expect(statValue).toContain('font-variant-numeric: tabular-nums');
    const statLabel = ruleBody(style, '.mj-info__stat-label');
    expect(statLabel).toContain('color: $ftl-color-mj-sheen');
  });

  it('源码闸：无 1px / 裸 hex / animation / 定时器；无 ID 行；设计 px 全部走 --mj-u', () => {
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
      const lh = /line-height:\s*([^;]+);/.exec(line);
      if (lh) expect(lh[1]!.trim(), `line-height 无单位：${line}`).toMatch(/^-?[\d.]+$/);
      if (/\d+px\b/.test(line)) {
        expect(line, `设计尺寸必须走 --mj-u：${line.trim()}`).toContain('var(--mj-u');
      }
    }
    expect(code).not.toContain('animation');
    expect(code).not.toMatch(/setTimeout|setInterval/);
    expect(code).not.toContain('mj-info__id');
    expect(code).not.toMatch(/seat-\d/);
    expect(code).not.toContain('$ftl-color-accent');
    // 哑组件：不读 store / 不发网络
    expect(code).not.toMatch(/from ['"][^'"]*stores?\//);
    expect(code).not.toMatch(/\bfetch\(|authedGet|uni\.request/);
  });
});
