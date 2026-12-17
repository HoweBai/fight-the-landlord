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

const style = {
  position: 'absolute' as const,
  left: '1226px',
  top: '658px',
  width: '96px',
  height: '64px',
};
const slot1 = { ...style, top: '586px' };
const slot2 = { ...style, top: '514px' };

const base = {
  u: 1,
  hud: 1,
  discardStyle: style,
  slot1Style: slot1,
  slot2Style: slot2,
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

describe('MahjongPlayActions（v21：出牌常驻右下 + 胡/杠侧栏槽）', () => {
  it('出牌按钮始终渲染（无需胡杠选项）；未选/多选 disabled；选中 1 张可点 emit discard', async () => {
    const w = mountPlay({ selectedCount: 0 });
    const discard = w.find('.mj-play__discard');
    expect(discard.exists()).toBe(true);
    expect(discard.text()).toBe('出牌');
    expect(discard.attributes('style')).toContain('left: 1226px');
    expect(discard.attributes('style')).toContain('top: 658px');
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
    expect(slot.attributes('style')).toContain('top: 586px');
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
    expect(slot.attributes('style')).toContain('top: 514px');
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

  it('picker 几何模型：4 项 2 行高度落在 gang 槽左侧，底部不超过 hand.top - lift；不撞 calloutRight', () => {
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
      // item 2×40 + 行 gap6 + 上下 padding 2×6 + 上下 border $ftl-hairline 2×2（均 ×u×h，border 为 2px 固定）
      const pickerH = 80 * u * h + 6 * u * h + 12 * u * h + 4;
      const slot2 = layout.playSlots.second;
      const hand = layout.hand.rect;
      expect(slot2.top + pickerH, `${vw}x${vh} 不压手牌/抬升摸牌`).toBeLessThanOrEqual(
        hand.top - layout.hand.lift + 0.01,
      );
      const pickerW = 190 * u * h + 12 * u * h + 4;
      const pickerRight = slot2.left - 8 * u;
      expect(pickerRight - pickerW, `${vw}x${vh} 左界`).toBeGreaterThanOrEqual(0);
      expect(pickerRight, `${vw}x${vh} 右界`).toBeLessThanOrEqual(layout.designW);
      expect(
        slot2.top,
        `${vw}x${vh} 不撞 calloutRight 槽`,
      ).toBeGreaterThanOrEqual(layout.callouts.right.top + layout.callouts.right.height - 0.01);
    }
  });

  it('源码闸：无计时器/裸 hex/裸 1px；z-index 4；尺寸走 --mj-u；无 infinite；HUD/picker CSS 新表达式', () => {
    expect(code).not.toMatch(/setTimeout|setInterval/);
    expect(code).not.toContain('infinite');
    for (const line of css.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
    }
    expect(css).toContain('var(--mj-u');
    expect(css).toMatch(/\.mj-play\s*\{[^}]*z-index:\s*4/);
    expect(css).toMatch(/\.mj-play\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.mj-play__btn\s*\{[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.mj-play__btn\s*\{[^}]*min-height:\s*0/);
    const flat = (selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(`(?:^|[\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
      expect(m, `${selector} 规则必须存在`).not.toBeNull();
      return m![1]!.replace(/\s+/g, ' ');
    };
    const hs = 'var(--mj-hs, 1)';
    const btn = flat('.mj-play__btn');
    expect(btn).toContain(`font-size: calc(22px * var(--mj-u, 1) * ${hs})`);
    const sub = flat('.mj-play__sub');
    expect(sub).toContain(`font-size: calc(12px * var(--mj-u, 1) * ${hs})`);
    const picker = flat('.mj-play__gang-picker');
    expect(picker).toContain('right: calc(100% + 8px * var(--mj-u, 1))');
    expect(picker).toContain('top: 0');
    expect(picker).not.toContain('bottom:');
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
