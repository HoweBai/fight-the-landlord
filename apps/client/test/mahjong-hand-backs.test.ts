import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { Tile } from '@fight-the-landlord/protocol';
import MahjongHandBacks from '../src/components/table/mahjong/MahjongHandBacks.vue';
import { stripComments } from './helpers/source-scan';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

describe('MahjongHandBacks（v21：亮牌无 dim，亮牌仍在手牌位）', () => {
  it('top：13 张牌背横排，gap 生效', () => {
    const w = mount(MahjongHandBacks, {
      props: { count: 13, direction: 'top', tileW: 30.53, tileH: 46, gap: 2 },
    });
    expect(w.findAll('.mj-tile')).toHaveLength(13);
    expect(w.classes()).toContain('mj-backs--top');
    expect(w.attributes('style')).toContain('gap: 2px');
    expect(
      w.findAll('image').every((i) => (i.attributes('src') ?? '').endsWith('/back.png')),
    ).toBe(true);
  });

  it('left：竖排 count13 pitch22 分组；第 2 张 effStep-45.71 ≈ -26.38，组首 i=4 ≈ -18.38', () => {
    const w = mount(MahjongHandBacks, {
      props: { count: 13, direction: 'left', tileW: 30.34, tileH: 45.71, pitch: 22 },
    });
    const tiles = w.findAll('.mj-tile');
    expect(tiles).toHaveLength(13);
    expect(w.classes()).toContain('mj-backs--vertical');
    expect(tiles[0]!.attributes('style') ?? '').not.toContain('margin-top');
    const eff = (12 * 22 - Math.floor(12 / 3) * 8) / 12;
    const m = /margin-top:\s*(-?[\d.]+)px/.exec(tiles[1]!.attributes('style') ?? '');
    expect(m, 'margin-top 必须存在').not.toBeNull();
    expect(Number(m![1])).toBeCloseTo(eff - 45.71, 3);
    expect(Number(m![1])).toBeCloseTo(-26.38, 1);
    const third = /margin-top:\s*(-?[\d.]+)px/.exec(tiles[2]!.attributes('style') ?? '');
    expect(Number(third![1])).toBeCloseTo(eff - 45.71, 3);
    const groupFirst = /margin-top:\s*(-?[\d.]+)px/.exec(tiles[3]!.attributes('style') ?? '');
    expect(Number(groupFirst![1])).toBeCloseTo(eff - 45.71 + 8, 3);
    expect(Number(groupFirst![1])).toBeCloseTo(-18.38, 1);
  });

  it('1..14 张分组：第一张无 margin、总高 ≤ 原高（pitch22/h45.71）', () => {
    const tileH = 45.71;
    const pitch = 22;
    for (let count = 1; count <= 14; count++) {
      const w = mount(MahjongHandBacks, {
        props: { count, direction: 'left', tileW: 30.34, tileH, pitch },
      });
      const tiles = w.findAll('.mj-tile');
      expect(tiles).toHaveLength(count);
      expect(tiles[0]!.attributes('style') ?? '', `count=${count}`).not.toContain('margin-top');
      let total = tileH;
      let boundaries = 0;
      const n = count - 1;
      const raw = n > 0 ? (n * pitch - Math.floor(n / 3) * 8) / n : pitch;
      const eff = raw >= 4 ? raw : pitch;
      for (let i = 2; i <= count; i++) {
        const attr = tiles[i - 1]!.attributes('style') ?? '';
        const m = /margin-top:\s*(-?[\d.]+)px/.exec(attr);
        expect(m, `count=${count} i=${i}`).not.toBeNull();
        const expected = eff - tileH + ((i - 1) % 3 === 0 ? 8 : 0);
        if ((i - 1) % 3 === 0) boundaries++;
        expect(Number(m![1]), `count=${count} i=${i}`).toBeCloseTo(expected, 2);
        total += Number(m![1]);
      }
      const original = tileH + n * (pitch - tileH);
      expect(total, `count=${count} 总高不得超原高`).toBeLessThanOrEqual(original + 0.01);
      expect(boundaries, `count=${count} 组缝数`).toBe(Math.floor(n / 3));
    }
  });

  it('pitch<8（0/4/6）与横排不分组，保持旧 margin/0', () => {
    for (const pitch of [0, 4, 6]) {
      const w = mount(MahjongHandBacks, {
        props: { count: 13, direction: 'left', tileW: 30.34, tileH: 45.71, pitch },
      });
      const tiles = w.findAll('.mj-tile');
      expect(tiles[0]!.attributes('style') ?? '', `pitch=${pitch}`).not.toContain('margin-top');
      if (pitch === 0) {
        expect(tiles[1]!.attributes('style') ?? '').not.toContain('margin-top');
      } else {
        const second = /margin-top:\s*(-?[\d.]+)px/.exec(tiles[1]!.attributes('style') ?? '');
        const fourth = /margin-top:\s*(-?[\d.]+)px/.exec(tiles[3]!.attributes('style') ?? '');
        expect(Number(second![1]), `pitch=${pitch}`).toBeCloseTo(pitch - 45.71, 5);
        expect(Number(fourth![1]), `pitch=${pitch}`).toBeCloseTo(pitch - 45.71, 5);
      }
    }
    const horizontal = mount(MahjongHandBacks, {
      props: { count: 13, direction: 'top', tileW: 30.53, tileH: 46, gap: 2, pitch: 22 },
    });
    for (const t of horizontal.findAll('.mj-tile')) {
      expect(t.attributes('style') ?? '').not.toContain('margin-top');
    }
  });

  it('revealed：根带 mj-backs--revealed；不分组（竖排沿用旧 pitch 叠压）；底板无 border/padding', () => {
    const w = mount(MahjongHandBacks, {
      props: {
        count: 13,
        direction: 'left',
        tileW: 30.34,
        tileH: 45.71,
        pitch: 22,
        revealed: { tiles: [t(0, 1), t(0, 2), t(0, 3), t(0, 4)], huTile: t(0, 2) },
      },
    });
    expect(w.classes()).toContain('mj-backs--revealed');
    const tiles = w.findAll('.mj-tile');
    expect(tiles[0]!.attributes('style') ?? '').not.toContain('margin-top');
    const second = /margin-top:\s*(-?[\d.]+)px/.exec(tiles[1]!.attributes('style') ?? '');
    expect(Number(second![1])).toBeCloseTo(22 - 45.71, 5);
    const src = readFileSync('src/components/table/mahjong/MahjongHandBacks.vue', 'utf8');
    const style = [...stripComments(src).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    const rule = /\.mj-backs--revealed\s*\{([^}]*)\}/.exec(style);
    expect(rule, '.mj-backs--revealed 规则必须存在').not.toBeNull();
    const body = rule![1]!;
    expect(body).toContain('background');
    expect(body).toContain('box-shadow');
    expect(body).toContain('inset');
    expect(body).not.toContain('border:');
    expect(body).not.toContain('padding');
    expect(body).not.toMatch(/(?:^|[;\s])(?:width|height):/);
  });

  it('count 0 不渲染；count > 14 截到 14', () => {
    expect(
      mount(MahjongHandBacks, { props: { count: 0, direction: 'top', tileW: 36, tileH: 54 } })
        .findAll('.mj-tile'),
    ).toHaveLength(0);
    expect(
      mount(MahjongHandBacks, { props: { count: 99, direction: 'top', tileW: 36, tileH: 54 } })
        .findAll('.mj-tile'),
    ).toHaveLength(14);
  });

  it('revealed：渲染牌面而不是牌背，且无 dim/disabled/置灰类', () => {
    const w = mount(MahjongHandBacks, {
      props: {
        count: 13,
        direction: 'top',
        tileW: 30.53,
        tileH: 46,
        revealed: {
          tiles: [t(0, 1), t(1, 2)],
          huTile: t(1, 2),
        },
      },
    });
    const imgs = w.findAll('image');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]!.attributes('src')).toContain('/top/wan-1.png');
    expect(imgs[1]!.attributes('src')).toContain('/top/tong-2.png');
    expect(imgs.some((i) => (i.attributes('src') ?? '').endsWith('/back.png'))).toBe(false);
    for (const img of imgs) {
      expect(img.classes()).not.toContain('mj-tile--dim');
      expect(img.classes()).not.toContain('mj-tile--disabled');
    }
    expect(w.html()).not.toContain('dim');
  });

  it('revealed 竖排（左右家）沿用 pitch 叠压且无 dim', () => {
    const w = mount(MahjongHandBacks, {
      props: {
        count: 2,
        direction: 'left',
        tileW: 30.34,
        tileH: 45.71,
        pitch: 22,
        revealed: { tiles: [t(0, 1), t(0, 2)], huTile: t(0, 2) },
      },
    });
    const imgs = w.findAll('image');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]!.attributes('src')).toContain('/left/wan-1.png');
    expect(imgs[1]!.attributes('style') ?? '').toContain('margin-top:');
    for (const img of imgs) expect(img.classes()).not.toContain('mj-tile--dim');
  });

  it('revealNonce：新亮牌挂 anim-reveal-in + 40ms 错峰；seed(0) 不播', () => {
    const revealed = { tiles: [t(0, 1), t(0, 2)], huTile: t(0, 2) };
    const seed = mount(MahjongHandBacks, {
      props: { count: 2, direction: 'left', tileW: 30, tileH: 45, pitch: 22, revealed },
    });
    expect(seed.findAll('.anim-reveal-in')).toHaveLength(0);
    const fresh = mount(MahjongHandBacks, {
      props: {
        count: 2,
        direction: 'left',
        tileW: 30,
        tileH: 45,
        pitch: 22,
        revealed,
        revealNonce: 1,
      },
    });
    const imgs = fresh.findAll('.anim-reveal-in');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]!.attributes('style')).toContain('--ftl-delay: 0ms');
    expect(imgs[1]!.attributes('style')).toContain('--ftl-delay: 40ms');
  });

  it('dealNonce 非空：所有牌背带 anim-deal-in-side，错峰 20ms', () => {
    const w = mount(MahjongHandBacks, {
      props: { count: 3, direction: 'top', tileW: 36, tileH: 54, dealNonce: 7 },
    });
    const tiles = w.findAll('.mj-tile');
    expect(tiles).toHaveLength(3);
    expect(w.findAll('.anim-deal-in-side')).toHaveLength(3);
    expect(tiles[0]!.attributes('style')).toContain('--ftl-delay: 0ms');
    expect(tiles[1]!.attributes('style')).toContain('--ftl-delay: 20ms');
    expect(tiles[2]!.attributes('style')).toContain('--ftl-delay: 40ms');
  });

  it('dealNonce null（缺省）：牌背无发牌类', () => {
    const w = mount(MahjongHandBacks, {
      props: { count: 13, direction: 'top', tileW: 36, tileH: 54 },
    });
    expect(w.findAll('.anim-deal-in-side')).toHaveLength(0);
  });

  it('tail：第 14 张尾部牌背不带发牌类（13→14 摸牌不重播发牌）', async () => {
    const w = mount(MahjongHandBacks, {
      props: { count: 13, direction: 'left', tileW: 30, tileH: 45, pitch: 22, dealNonce: 7 },
    });
    expect(w.findAll('.anim-deal-in-side')).toHaveLength(13);
    await w.setProps({ count: 14, tail: true });
    const tiles = w.findAll('.mj-tile');
    expect(tiles).toHaveLength(14);
    expect(w.findAll('.anim-deal-in-side')).toHaveLength(13);
    expect(tiles[13]!.classes()).not.toContain('anim-deal-in-side');
  });

  it('发牌错峰与竖排 marginTop 合并（不是二选一）', () => {
    const w = mount(MahjongHandBacks, {
      props: { count: 3, direction: 'left', tileW: 30, tileH: 45, pitch: 22, dealNonce: 1 },
    });
    const tiles = w.findAll('.mj-tile');
    const second = tiles[1]!.attributes('style') ?? '';
    expect(second).toContain('margin-top: -23px');
    expect(second).toContain('--ftl-delay: 20ms');
  });

  it('tail=false：第 14 张仍带发牌类（对照）', () => {
    const w = mount(MahjongHandBacks, {
      props: { count: 14, direction: 'top', tileW: 36, tileH: 54, dealNonce: 7, tail: false },
    });
    expect(w.findAll('.anim-deal-in-side')).toHaveLength(14);
  });

  it('源码闸：不再使用 dim；动画类导入 animations.scss', () => {
    const src = readFileSync('src/components/table/mahjong/MahjongHandBacks.vue', 'utf8');
    const code = stripComments(src);
    expect(code).not.toMatch(/\bdim\b/);
    expect(code).not.toContain('mj-tile--dim');
    expect(code).toMatch(/['"]anim-[a-z]/);
    const style = src.slice(src.indexOf('<style'));
    expect(style).toMatch(/@import\s+['"][^'"]*styles\/animations\.scss['"]/);
  });

  it('revealedCols=2 竖排亮牌：列优先 2 列、无 margin-top、gap 传递、全局错峰', () => {
    const tiles = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5)];
    const w = mount(MahjongHandBacks, {
      props: {
        count: 5,
        direction: 'left',
        tileW: 56,
        tileH: 45.714,
        gap: 4,
        revealedCols: 2,
        revealed: { tiles, huTile: tiles[1]! },
        revealNonce: 2,
      },
    });
    expect(w.classes()).toContain('mj-backs--grid');
    expect(w.attributes('style') ?? '').toContain('gap: 4px');
    const cols = w.findAll('.mj-backs__col');
    expect(cols).toHaveLength(2);
    expect(cols[0]!.findAll('.mj-tile')).toHaveLength(3);
    expect(cols[1]!.findAll('.mj-tile')).toHaveLength(2);
    expect(cols[0]!.attributes('style') ?? '').toContain('gap: 4px');
    const all = w.findAll('.mj-tile');
    expect(all).toHaveLength(5);
    for (const img of all) expect(img.attributes('style') ?? '').not.toContain('margin-top');
    expect(all[0]!.attributes('src')).toContain('/left/wan-1.png');
    expect(all[5 - 1]!.attributes('src')).toContain('/left/wan-5.png');
    expect(all[3]!.attributes('src')).toContain('/left/wan-4.png');
    const delays = all.map((img) => /--ftl-delay:\s*(\d+)ms/.exec(img.attributes('style') ?? '')?.[1]);
    expect(delays).toEqual(['0', '40', '80', '120', '160']);
  });

  it('revealedCols=2 边界：1 张仍走网格且只渲染 1 个非空列；NaN/Infinity/1 回退旧路径', () => {
    const one = mount(MahjongHandBacks, {
      props: {
        count: 1,
        direction: 'right',
        tileW: 56,
        tileH: 45.714,
        gap: 4,
        revealedCols: 2,
        revealed: { tiles: [t(0, 1)], huTile: t(0, 1) },
      },
    });
    // 1 张时仍走 2 列网格：只渲染 1 个非空列、左对齐（不产生空列），不被旧路径居中
    expect(one.classes()).toContain('mj-backs--grid');
    expect(one.findAll('.mj-backs__col')).toHaveLength(1);
    expect(one.findAll('.mj-backs__col .mj-tile')).toHaveLength(1);
    expect(one.findAll('.mj-tile')).toHaveLength(1);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 1]) {
      const old = mount(MahjongHandBacks, {
        props: {
          count: 2,
          direction: 'left',
          tileW: 30,
          tileH: 45,
          pitch: 22,
          revealedCols: bad,
          revealed: { tiles: [t(0, 1), t(0, 2)], huTile: t(0, 2) },
        },
      });
      expect(old.classes(), String(bad)).not.toContain('mj-backs--grid');
      expect(old.find('.mj-backs__col').exists()).toBe(false);
      expect(old.findAll('.mj-tile')[1]!.attributes('style') ?? '').toContain('margin-top');
    }
  });

  it('源码闸：.mj-backs--grid 规则在 .mj-backs--vertical 之后（row/flex-start）；列规则 flex column', () => {
    const src = readFileSync('src/components/table/mahjong/MahjongHandBacks.vue', 'utf8');
    const style = [...stripComments(src).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    const flat = style.replace(/\s+/g, ' ');
    const vIdx = flat.indexOf('.mj-backs--vertical {');
    const gIdx = flat.indexOf('.mj-backs--grid {');
    expect(vIdx).toBeGreaterThanOrEqual(0);
    expect(gIdx).toBeGreaterThan(vIdx);
    const gridBody = /\.mj-backs--grid \{([^}]*)\}/.exec(flat)?.[1] ?? '';
    for (const needle of ['flex-direction: row', 'flex-wrap: nowrap', 'align-items: flex-start', 'justify-content: flex-start']) {
      expect(gridBody, needle).toContain(needle);
    }
    const colBody = /\.mj-backs__col \{([^}]*)\}/.exec(flat)?.[1] ?? '';
    expect(colBody).toContain('display: flex');
    expect(colBody).toContain('flex-direction: column');
  });
});
