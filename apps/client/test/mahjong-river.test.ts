import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { tileType, type Tile } from '@fight-the-landlord/protocol';
import MahjongRiver from '../src/components/table/mahjong/MahjongRiver.vue';
import { stripComments } from './helpers/source-scan';

const wan1: Tile = { s: 0, r: 1 };
const wan2: Tile = { s: 0, r: 2 };
const tong1: Tile = { s: 1, r: 1 };

function tileAt(i: number): Tile {
  return { s: (Math.floor(i / 9) % 3) as 0 | 1 | 2, r: (i % 9) + 1 };
}
function makeDiscards(n: number): Tile[] {
  return Array.from({ length: n }, (_, i) => tileAt(i));
}

function props(over: Record<string, unknown> = {}) {
  return {
    discards: [wan1, wan2, tong1],
    direction: 'my' as const,
    tileW: 37.168,
    tileH: 56,
    gap: 2,
    cols: 10,
    rows: 2,
    interactive: false,
    windowStart: 0,
    windowCount: 3,
    latestIndex: 2,
    badgeCount: 0,
    badgeRect: null,
    filterTileType: null,
    claimSourceIndex: null,
    ...over,
  };
}

const src = readFileSync('src/components/table/mahjong/MahjongRiver.vue', 'utf8');
const style = stripComments([...src.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n'));

describe('MahjongRiver（v21：只画弃牌网格 + 徽标 + claim）', () => {
  it('弃牌按窗口顺序渲染，最后一张高亮带落桌动画', () => {
    const w = mount(MahjongRiver, { props: props() });
    const tiles = w.findAll('.mj-tile');
    expect(tiles).toHaveLength(3);
    expect(tiles[2]!.classes()).toContain('mj-river__tile--latest');
    expect(tiles[2]!.classes()).toContain('anim-discard-land');
    expect(tiles[1]!.classes()).not.toContain('anim-discard-land');
    // D6：最新弃牌不再内联 drop-shadow/filter
    expect(tiles[2]!.attributes('style') ?? '').not.toContain('filter');
    expect(tiles[2]!.attributes('style') ?? '').not.toContain('drop-shadow');
    const grid = w.find('.mj-river__grid');
    const s = grid.attributes('style') ?? '';
    expect(s).toContain('grid-template-columns: repeat(10, 37.168px)');
    expect(s).toContain('grid-auto-rows: 56px');
    expect(s).toContain('gap: 2px');
  });

  it('latest CSS：cream 细描边、无 filter/drop-shadow；保留落桌动画导入', () => {
    const latest = /\.mj-river__tile--latest\s*\{([^}]*)\}/.exec(style);
    expect(latest).not.toBeNull();
    const body = latest![1]!;
    expect(body).toContain('$ftl-hairline solid $ftl-color-mj-cream');
    expect(body).toContain('outline-offset: 0');
    expect(body).not.toContain('filter');
    expect(body).not.toContain('drop-shadow');
    expect(stripComments(src)).not.toContain('latestFilterStyle');
    expect(stripComments(src)).toContain('anim-discard-land');
  });

  it('固定网格 CSS：根 relative 铺满，网格 absolute inset 0 顶左起点', () => {
    const root = /\.mj-river\s*\{([^}]*)\}/.exec(style);
    expect(root).not.toBeNull();
    expect(root![1]).toContain('position: relative');
    expect(root![1]).toContain('width: 100%');
    expect(root![1]).toContain('height: 100%');
    const grid = /\.mj-river__grid\s*\{([^}]*)\}/.exec(style);
    expect(grid).not.toBeNull();
    expect(grid![1]).toContain('position: absolute');
    expect(grid![1]).toContain('inset: 0');
    expect(grid![1]).toContain('display: grid');
    expect(grid![1]).toContain('align-content: center');
    expect(grid![1]).toContain('justify-content: start');
    expect(style).not.toContain('--badged');
  });

  it('点击弃牌 emit discard-click {tile,index}（index 为窗口相对下标）', async () => {
    const w = mount(MahjongRiver, { props: props({ interactive: true }) });
    await w.findAll('.mj-tile')[0]!.trigger('click');
    expect(w.emitted('discard-click')?.[0]).toEqual([{ tile: wan1, index: 0 }]);
  });

  it('interactive=false 时点击不 emit', async () => {
    const w = mount(MahjongRiver, { props: props() });
    await w.findAll('.mj-tile')[0]!.trigger('click');
    expect(w.emitted('discard-click')).toBeUndefined();
  });

  it('filterTileType 命中给 outline 类（claimSourceIndex 缺席时回退）', () => {
    const w = mount(MahjongRiver, { props: props({ filterTileType: tileType(wan1) }) });
    const tiles = w.findAll('.mj-tile');
    expect(tiles[0]!.classes()).toContain('mj-river__tile--filtered');
    expect(tiles[1]!.classes()).not.toContain('mj-river__tile--filtered');
  });

  it('19 张窗口 + +10 徽标：只渲染窗口切片，徽标中心 = badgeRect 中心（局部坐标）', () => {
    const discards = makeDiscards(29);
    const badgeRect = { left: 350, top: 58, width: 37.168, height: 56 };
    const w = mount(MahjongRiver, {
      props: props({
        discards,
        windowStart: 10,
        windowCount: 19,
        latestIndex: 18,
        badgeCount: 10,
        badgeRect,
      }),
    });
    const tiles = w.findAll('.mj-tile');
    expect(tiles).toHaveLength(19);
    // 首张 = 绝对下标 10（筒2），尾张 = 28（万2）
    expect(tiles[0]!.attributes('aria-label')).toBe('筒2');
    expect(tiles[18]!.attributes('aria-label')).toBe('万2');
    expect(tiles[18]!.classes()).toContain('mj-river__tile--latest');
    const badge = w.find('.mj-river__badge');
    expect(badge.exists()).toBe(true);
    expect(badge.text()).toBe('+10');
    const bs = badge.attributes('style') ?? '';
    expect(bs).toContain(`left: ${badgeRect.left + badgeRect.width / 2}px`);
    expect(bs).toContain(`top: ${badgeRect.top + badgeRect.height / 2}px`);
    expect(bs).toContain('translate(-50%, -50%)');
  });

  it('无徽标（badgeCount=0/badgeRect=null）不渲染徽标', () => {
    const w = mount(MahjongRiver, { props: props({ badgeCount: 0, badgeRect: null }) });
    expect(w.find('.mj-river__badge').exists()).toBe(false);
  });

  it('claimSourceIndex=2：只描边窗口第 3 张，点其它牌不 emit', async () => {
    const w = mount(MahjongRiver, {
      props: props({ interactive: true, claimSourceIndex: 2 }),
    });
    const tiles = w.findAll('.mj-tile');
    expect(tiles[2]!.classes()).toContain('mj-river__tile--filtered');
    expect(tiles[0]!.classes()).not.toContain('mj-river__tile--filtered');
    await tiles[0]!.trigger('click');
    expect(w.emitted('discard-click')).toBeUndefined();
    await tiles[2]!.trigger('click');
    expect(w.emitted('discard-click')?.[0]).toEqual([{ tile: tong1, index: 2 }]);
  });

  it('方向类名', () => {
    for (const direction of ['my', 'top', 'left', 'right'] as const) {
      const w = mount(MahjongRiver, { props: props({ direction }) });
      expect(w.classes()).toContain(`mj-river--${direction}`);
      // top/left/right 的牌面方向原样透传
      expect(w.find('.mj-tile').classes()).toContain(`mj-tile--dir-${direction}`);
    }
  });

  it('源码闸：不再渲染副露/亮牌（props 删除），无 meld/revealed/meldAxis 残留', () => {
    const code = stripComments(src);
    expect(code).not.toContain("'meld-pop-done'");
    expect(code).not.toContain('meldRect');
    expect(code).not.toContain('meldAxis');
    expect(code).not.toContain('revealed');
    expect(code).not.toContain('MahjongMeld');
    expect(code).not.toContain('revealNonce');
    // 模板中只有弃牌网格 + 徽标
    expect(code).toContain('mj-river__badge');
  });
});
