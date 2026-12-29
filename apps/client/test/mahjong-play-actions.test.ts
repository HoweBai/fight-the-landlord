import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { MahjongClaimOption, Tile } from '@fight-the-landlord/protocol';
import MahjongPlayActions from '../src/components/table/mahjong/MahjongPlayActions.vue';
import { layoutMetrics } from '../src/composables/useLandscapeCanvas';
import {
  mahjongHudScale,
  mahjongTableLayoutV21,
  type SeatLoadV21,
  type TableInputV21,
} from '../src/game/mahjong-layout-v21';
import { stripComments } from './helpers/source-scan';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

const barStyle = {
  position: 'absolute' as const,
  left: '387px',
  top: '454px',
  width: '560px',
  height: '122px',
};

const base = {
  u: 1,
  hud: 1,
  barStyle,
  busy: false,
  selectedCount: 0,
  huOption: null as MahjongClaimOption | null,
  gangOptions: [] as MahjongClaimOption[],
  tingOptions: [] as readonly Tile[],
  tingTile: null as Tile | null,
};
type Props = typeof base;

function mountPlay(over: Partial<Props> = {}) {
  return mount(MahjongPlayActions, { props: { ...base, ...over } });
}

const src = readFileSync('src/components/table/mahjong/MahjongPlayActions.vue', 'utf8');
const code = stripComments(src);
const css = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

describe('MahjongPlayActions（v21：居中半透明操作条）', () => {
  it('出牌按钮始终渲染（无需胡杠选项）；未选/多选 disabled；选中 1 张可点 emit discard', async () => {
    const w = mountPlay({ selectedCount: 0 });
    const root = w.find('.mj-play');
    expect(root.exists()).toBe(true);
    expect(root.attributes('style')).toContain('left: 387px');
    expect(root.attributes('style')).toContain('top: 454px');
    expect(root.attributes('style')).toContain('width: 560px');
    expect(root.attributes('style')).toContain('height: 122px');
    const discard = w.find('.mj-play__discard');
    expect(discard.exists()).toBe(true);
    expect(discard.text()).toBe('出牌');
    expect(discard.attributes('style')).toBeUndefined();
    expect(discard.attributes('disabled')).toBeDefined();
    await discard.trigger('click');
    expect(w.emitted('discard')).toBeUndefined();

    const multi = mountPlay({ selectedCount: 2 });
    expect(multi.find('.mj-play__discard').attributes('disabled')).toBeDefined();

    const ok = mountPlay({ selectedCount: 1 });
    expect(ok.find('.mj-play__discard').attributes('disabled')).toBeUndefined();
    await ok.find('.mj-play__discard').trigger('click');
    expect(ok.emitted('discard')).toHaveLength(1);
    expect(ok.find('.mj-play__slot').exists()).toBe(false);
  });

  it('busy：出牌/胡/杠全部禁用且不 emit', async () => {
    const hu: MahjongClaimOption = { claim: 'hu', tile: t(0, 5) };
    const gang: MahjongClaimOption = { claim: 'gang', tile: t(0, 1) };
    const w = mountPlay({ busy: true, selectedCount: 1, huOption: hu, gangOptions: [gang] });
    for (const btn of w.findAll('button')) {
      expect(btn.attributes('disabled')).toBeDefined();
    }
    await w.find('.mj-play__discard').trigger('click');
    await w.find('.mj-play__slot-action--hu').trigger('click');
    await w.find('.mj-play__slot-action--gang').trigger('click');
    expect(w.emitted('discard')).toBeUndefined();
    expect(w.emitted('hu')).toBeUndefined();
    expect(w.emitted('gang')).toBeUndefined();
  });

  it('胡槽：仅 huOption 存在时渲染，主按钮金样式，点击 emit hu(option)', async () => {
    const hu: MahjongClaimOption = { claim: 'hu', tile: t(0, 5), fan: 3 };
    const w = mountPlay({ huOption: hu, selectedCount: 1 });
    const slot = w.find('[data-slot="hu"]');
    expect(slot.exists()).toBe(true);
    expect(slot.attributes('style')).toBeUndefined();
    const btn = slot.find('.mj-play__slot-action--hu');
    expect(btn.text()).toBe('胡');
    expect(btn.classes()).toContain('mj-play__slot-action--primary');
    await btn.trigger('click');
    expect(w.emitted('hu')?.[0]).toEqual([hu]);
  });

  it('杠槽：单杠直接 emit gang(option)，无选择面板', async () => {
    const gang: MahjongClaimOption = { claim: 'gang', tile: t(0, 5) };
    const w = mountPlay({ gangOptions: [gang], selectedCount: 1 });
    const slot = w.find('[data-slot="gang"]');
    expect(slot.exists()).toBe(true);
    expect(slot.attributes('style')).toBeUndefined();
    expect(w.find('.mj-play__gang-picker').exists()).toBe(false);
    const btn = slot.find('.mj-play__slot-action--gang');
    expect(btn.text()).toBe('杠');
    await btn.trigger('click');
    expect(w.emitted('gang')?.[0]).toEqual([gang]);
  });

  it('多杠：点击展开牌面列表（20×30 牌面 + 牌名），点选 emit gang(opt) 并关闭；选项变化关闭', async () => {
    const g1: MahjongClaimOption = { claim: 'gang', tile: t(0, 1) };
    const g2: MahjongClaimOption = { claim: 'gang', tile: t(0, 5) };
    const w = mountPlay({ gangOptions: [g1, g2], selectedCount: 1 });
    const btn = w.find('.mj-play__slot-action--gang');
    expect(btn.text()).toContain('杠');
    expect(btn.text()).toContain('2');
    await btn.trigger('click');
    const picker = w.find('.mj-play__gang-picker');
    expect(picker.exists()).toBe(true);
    const items = picker.findAll('.mj-play__gang-item');
    expect(items).toHaveLength(2);
    expect(items[0]!.text()).toContain('1万');
    expect(items[1]!.text()).toContain('5万');
    expect(items[1]!.find('.mj-tile').attributes('style')).toContain('width: 20px');
    expect(items[1]!.find('.mj-tile').attributes('style')).toContain('height: 30px');
    await items[1]!.trigger('click');
    expect(w.emitted('gang')?.[0]).toEqual([g2]);
    expect(w.find('.mj-play__gang-picker').exists()).toBe(false);

    await btn.trigger('click');
    expect(w.find('.mj-play__gang-picker').exists()).toBe(true);
    await w.setProps({ gangOptions: [{ claim: 'gang', tile: t(0, 3) }] });
    expect(w.find('.mj-play__gang-picker').exists()).toBe(false);
  });

  it('DOM 顺序：胡/报听 → 杠 → 出牌（出牌固定最右）', () => {
    const withHu = mountPlay({
      huOption: { claim: 'hu', tile: t(0, 5) },
      gangOptions: [{ claim: 'gang', tile: t(0, 1) }],
      selectedCount: 1,
    });
    expect(withHu.findAll('.mj-play__btn').map((b) => b.text())).toEqual(['胡', '杠', '出牌']);

    const withTing = mountPlay({
      tingOptions: [t(0, 3)],
      gangOptions: [{ claim: 'gang', tile: t(0, 1) }],
      tingTile: t(0, 3),
      selectedCount: 1,
    });
    expect(withTing.findAll('.mj-play__btn').map((b) => b.text())).toEqual(['报听', '杠', '出牌']);

    const plain = mountPlay({ selectedCount: 1 });
    expect(plain.findAll('.mj-play__btn').map((b) => b.text())).toEqual(['出牌']);
  });

  it('无 pass 按钮（拒绝自摸/杠 = 直接出牌）', () => {
    const w = mountPlay({
      huOption: { claim: 'hu', tile: t(0, 5) },
      gangOptions: [{ claim: 'gang', tile: t(0, 1) }],
      selectedCount: 1,
    });
    expect(w.findAll('button').some((b) => b.text() === '过')).toBe(false);
  });

  it('u 缩放：缩略图与尺寸随 u（u=1.44 → 20×30 → 28.8×43.2）', () => {
    const w = mountPlay({
      u: 1.44,
      gangOptions: [
        { claim: 'gang', tile: t(0, 1) },
        { claim: 'gang', tile: t(0, 5) },
      ],
      selectedCount: 1,
    });
    return w.find('.mj-play__slot-action--gang').trigger('click').then(() => {
      const tile = w.find('.mj-play__gang-item .mj-tile');
      expect(tile.attributes('style')).toContain('width: 28.8px');
      expect(tile.attributes('style')).toContain('height: 43.2px');
    });
  });

  it('hud props：tile scaled = n*u*safeHud；非法 hud 回退 1；clamp 上限 1.4', async () => {
    const g1: MahjongClaimOption = { claim: 'gang', tile: t(0, 1) };
    const g2: MahjongClaimOption = { claim: 'gang', tile: t(0, 5) };
    const open = async (over: Partial<Props>) => {
      const w = mountPlay({ gangOptions: [g1, g2], selectedCount: 1, ...over });
      await w.find('.mj-play__slot-action--gang').trigger('click');
      return w.find('.mj-play__gang-item .mj-tile');
    };
    const d14 = await open({ hud: 1.4 });
    expect(d14.attributes('style')).toContain('width: 28px');
    expect(d14.attributes('style')).toContain('height: 42px');
    const combo = await open({ u: 1.44, hud: 1.4 });
    expect(combo.attributes('style')).toContain('width: 40.32px');
    expect(combo.attributes('style')).toContain('height: 60.48px');
    const clamped = await open({ hud: 99 });
    expect(clamped.attributes('style')).toContain('width: 28px');
    for (const bad of [
      Number.NaN,
      0,
      0.5,
      -1,
      '1.4' as unknown as number,
      Number.POSITIVE_INFINITY,
    ]) {
      const tile = await open({ hud: bad });
      expect(tile.attributes('style'), String(bad)).toContain('width: 20px');
      expect(tile.attributes('style'), String(bad)).toContain('height: 30px');
    }
  });

  it('picker 几何模型：向上弹出，顶不越画布、水平不越界；bar 与听牌带/自家浮条留 ≥4', () => {
    const seat = (): SeatLoadV21 => ({
      discards: 0,
      meldSizes: [],
      handCount: 13,
      drawnSlot: false,
    });
    const input: TableInputV21 = {
      top: seat(),
      left: seat(),
      right: seat(),
      self: seat(),
      tingCount: 0,
    };
    for (const [vw, vh] of [
      [1334, 750],
      [1280, 720],
      [1280, 590],
      [844, 390],
      [800, 450],
      [1024, 768],
      [2400, 1080],
    ] as Array<[number, number]>) {
      const m = layoutMetrics(vw, vh);
      const layout = mahjongTableLayoutV21(m.width, m.height, input, {
        hudScale: mahjongHudScale(m.scale),
      });
      const h = layout.hud;
      const u = layout.u;
      const bar = layout.playBar;
      const hand = layout.hand.rect;
      // item 2×40 + 行 gap6 + 上下 padding 2×6 + 上下 border hairline 2×2（border 为 4px 固定）
      const pickerH = 80 * u * h + 6 * u * h + 12 * u * h + 4;
      const pickerW = 190 * u * h + 12 * u * h + 4;
      // 真实按钮槽顶：面板垂直居中，按钮高 56uh
      const slotTop = bar.top + (bar.height - 56 * u * h) / 2;
      expect(slotTop - 8 * u - pickerH, `${vw}x${vh} 浮层顶不越画布`).toBeGreaterThanOrEqual(0);
      // 2 按钮行（杠+出牌）
      const row2 = 2 * 88 * u * h + 8 * u;
      const gangCx2 = bar.left + (bar.width - row2) / 2 + 44 * u * h;
      expect(gangCx2 - pickerW / 2, `${vw}x${vh} 2 键左界`).toBeGreaterThanOrEqual(0);
      expect(gangCx2 + pickerW / 2, `${vw}x${vh} 2 键右界`).toBeLessThanOrEqual(layout.designW);
      // 3 按钮行（胡+杠+出牌）
      const row3 = 3 * 88 * u * h + 16 * u;
      const gangCx3 = bar.left + (bar.width - row3) / 2 + (88 + 8 + 44) * u * h;
      expect(gangCx3 - pickerW / 2, `${vw}x${vh} 3 键左界`).toBeGreaterThanOrEqual(0);
      expect(gangCx3 + pickerW / 2, `${vw}x${vh} 3 键右界`).toBeLessThanOrEqual(layout.designW);
      // 与自家河/听牌带/自家浮条关系：bar 底距听牌带/浮条 ≥4
      expect(bar.top + bar.height, `${vw}x${vh} bar 底贴自家河底`).toBeCloseTo(
        layout.rivers.own.rect.top + layout.rivers.own.rect.height,
        2,
      );
      expect(bar.top + bar.height, `${vw}x${vh} 距听牌带 ≥4`).toBeLessThanOrEqual(
        layout.ting.bandTop - 4 + 0.01,
      );
      expect(bar.top + bar.height, `${vw}x${vh} 距自家浮条 ≥4`).toBeLessThanOrEqual(
        layout.callouts.self.top - 4 + 0.01,
      );
      expect(bar.top, `${vw}x${vh} 面板不压手牌`).toBeLessThan(hand.top);
    }
  });

  it('源码闸：面板 72% hub-core / 金边 .55 / radius 16u；按钮 88×56/21h；浮层向上居中且无 top/right；无裸 hex/1px/计时器', () => {
    expect(code).not.toMatch(/setTimeout|setInterval/);
    expect(code).not.toContain('infinite');
    for (const line of css.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
    }
    expect(css).toContain('var(--mj-u');
    const flat = (selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(`(?:^|[\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
      expect(m, `${selector} 规则必须存在`).not.toBeNull();
      return m![1]!.replace(/\s+/g, ' ');
    };
    const hs = 'var(--mj-hs, 1)';
    const root = flat('.mj-play');
    expect(root).toMatch(/background: rgba\(\$ftl-color-mj-hub-core, \.?0?\.72\)/);
    expect(root).toMatch(/border: \$ftl-hairline solid rgba\(\$ftl-color-mj-gold, \.?0?\.55\)/);
    expect(root).toContain('border-radius: calc(16px * var(--mj-u, 1))');
    expect(root).toContain('pointer-events: none');
    expect(root).toContain('overflow: visible');
    expect(root).toMatch(/z-index:\s*4/);
    const row = flat('.mj-play__row');
    expect(row).toContain('gap: calc(8px * var(--mj-u, 1))');
    expect(row).not.toContain('--mj-hs');
    const btn = flat('.mj-play__btn');
    expect(btn).toContain(`width: calc(88px * var(--mj-u, 1) * ${hs})`);
    expect(btn).toContain(`height: calc(56px * var(--mj-u, 1) * ${hs})`);
    expect(btn).toContain(`font-size: calc(21px * var(--mj-u, 1) * ${hs})`);
    expect(btn).toContain(`gap: calc(4px * var(--mj-u, 1) * ${hs})`);
    expect(btn).toContain('pointer-events: auto');
    expect(btn).toContain('min-height: 0');
    // 出牌是 flex 行直接子项：必须清掉 uni-button 默认 margin auto，否则整行不居中
    expect(btn).toContain('flex: 0 0 auto');
    expect(btn).toContain('margin: 0');
    const slot = flat('.mj-play__slot');
    expect(slot).toContain(`width: calc(88px * var(--mj-u, 1) * ${hs})`);
    expect(slot).toContain(`height: calc(56px * var(--mj-u, 1) * ${hs})`);
    const sub = flat('.mj-play__sub');
    expect(sub).toContain(`font-size: calc(12px * var(--mj-u, 1) * ${hs})`);
    const picker = flat('.mj-play__gang-picker');
    expect(picker).toContain('bottom: calc(100% + 8px * var(--mj-u, 1))');
    expect(picker).toContain('left: 50%');
    expect(picker).toContain('transform: translateX(-50%)');
    expect(picker).toContain('pointer-events: auto');
    expect(picker).not.toMatch(/(?:^|;)\s*top:/);
    expect(picker).not.toMatch(/(?:^|;)\s*right:/);
    expect(picker).toContain(`width: calc(190px * var(--mj-u, 1) * ${hs})`);
    expect(picker).toContain(`padding: calc(6px * var(--mj-u, 1) * ${hs})`);
    expect(picker).toContain(`gap: calc(6px * var(--mj-u, 1) * ${hs})`);
    const item = flat('.mj-play__gang-item');
    expect(item).toContain(`flex: 0 0 calc(50% - 3px * var(--mj-u, 1) * ${hs})`);
    expect(item).toContain(`min-height: calc(40px * var(--mj-u, 1) * ${hs})`);
    expect(item).toContain(`font-size: calc(13px * var(--mj-u, 1) * ${hs})`);
  });
});

describe('MahjongPlayActions：山西麻将报听槽（slot1 互斥胡）', () => {
  it('tingOptions 有值且无 huOption ⇒ data-slot="ting"；未选合法牌 disabled；选中后 emit ting(tile)', async () => {
    const tings: Tile[] = [t(0, 3), t(1, 8)];
    const none = mountPlay({ tingOptions: tings, tingTile: null });
    const slot = none.find('[data-slot="ting"]');
    expect(slot.exists()).toBe(true);
    const btn = slot.find('.mj-play__slot-action--ting');
    expect(btn.text()).toBe('报听');
    expect(btn.attributes('disabled')).toBeDefined();
    await btn.trigger('click');
    expect(none.emitted('ting')).toBeUndefined();

    const ready = mountPlay({ tingOptions: tings, tingTile: t(0, 3) });
    const btn2 = ready.find('[data-slot="ting"] .mj-play__slot-action--ting');
    expect(btn2.attributes('disabled')).toBeUndefined();
    await btn2.trigger('click');
    expect(ready.emitted('ting')?.[0]).toEqual([t(0, 3)]);
  });

  it('huOption 与 tingOptions 同时存在 ⇒ 胡优先，不渲染报听槽', () => {
    const w = mountPlay({
      huOption: { claim: 'hu', tile: t(0, 3) },
      tingOptions: [t(0, 3)],
      tingTile: t(0, 3),
    });
    expect(w.find('[data-slot="hu"]').exists()).toBe(true);
    expect(w.find('[data-slot="ting"]').exists()).toBe(false);
  });
});

describe('MahjongPlayActions：胡按钮 aria-label 保留番数', () => {
  it('带 fan 的胡选项 aria-label 为「胡·N番」；无 fan 为「胡」', () => {
    const withFan = mountPlay({ huOption: { claim: 'hu', tile: t(0, 3), fan: 8 } });
    expect(withFan.find('.mj-play__slot-action--hu').attributes('aria-label')).toBe('胡·8番');
    const noFan = mountPlay({ huOption: { claim: 'hu', tile: t(0, 3) } });
    expect(noFan.find('.mj-play__slot-action--hu').attributes('aria-label')).toBe('胡');
  });
});
