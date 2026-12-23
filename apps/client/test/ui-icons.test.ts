/**
 * UI 图标素材机械闸（2026-12-23，P0–P2）。
 *
 * 判据：
 *  ① 29 张 PNG 存在、PNG 魔数、8-bit RGBA（IHDR colorType 6）、宽高精确匹配 2× 设计尺寸、体积 > 512B；
 *  ② 目录精确集合 == 清单（防孤儿/漏生成）：主包 `static/ui/` 的图标前缀文件 = 15 张；
 *     牌桌 `pages/table/static/ui/icons/` 整个目录 = 14 张；
 *  ③ `ui-icons.json` 清单 ↔ `ui-icons.ts` 映射表并集一致；`LEVEL_EMBLEM_FILES` 全部在清单内；
 *  ④ 番型映射：真实服务端 payload 形态（`平胡+1` / `清一色×4` / `根（每组）+2` / `杠上开花×2` /
 *     `十三幺×10` 等）经归一化 + 别名命中；未知项返回 ''（fail-safe）；映射键漂移检查；
 *  ⑤ 路径 helper 正负对照（有图/无图/缺键）。
 *
 * ⚠️ `GAME_MODES` / `GAME_FAMILIES` 的 icon 与清单一致性在 Task 2 / Task 3 的测试里断言
 *    （Task 1 提交时数据层尚未改动）。
 * ⚠️ 读盘复用 `helpers/source-scan.ts` 的 `SRC_ROOT`（jsdom 下 `import.meta.url` 不是 file://）。
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAHJONG_FAN_INFO } from '@fight-the-landlord/protocol';
import { SRC_ROOT } from './helpers/source-scan';
import { GAME_FAMILIES, GAME_MODES } from '../src/gameModes';
import {
  FAN_ICON_ALIASES,
  FAN_ICON_FILES,
  HU_TYPE_ICON_FILES,
  LEVEL_EMBLEM_FILES,
  MORE_MENU_ICON_FILES,
  fanIconSrc,
  familyIconSrc,
  huTypeIconSrc,
  levelEmblemSrc,
  modeIconSrc,
  moreMenuIconSrc,
} from '../src/game/ui-icons';

const MAIN_DIR = join(SRC_ROOT, 'static', 'ui');
const TABLE_ICONS_DIR = join(SRC_ROOT, 'pages', 'table', 'static', 'ui', 'icons');
const SETTLE_PREFIX = '/pages/table/static/ui/icons/';
const MAIN_ICON_RE = /^(?:mode|family|level-emblem)-[a-z0-9-]+\.png$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface IconManifest {
  main: string[];
  tableIcons: string[];
}

const manifest = JSON.parse(
  readFileSync(join(SRC_ROOT, 'game', 'ui-icons.json'), 'utf8'),
) as IconManifest;

/** PNG 检查器（正/负对照共用）：返回问题列表 + 解析出的 IHDR 信息。 */
function inspectPng(buf: Buffer): {
  problems: string[];
  info: { width: number; height: number; colorType: number } | null;
} {
  const problems: string[] = [];
  if (buf.length < 26) return { problems: ['文件过短'], info: null };
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) problems.push('PNG 魔数不匹配');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  if (bitDepth !== 8) problems.push(`位深必须为 8（实际 ${bitDepth}）`);
  if (colorType !== 6) problems.push(`必须为 RGBA（colorType 6，实际 ${colorType}）`);
  return { problems, info: { width, height, colorType } };
}

function expectedSize(file: string): number {
  if (file.startsWith('mode-') || file.startsWith('level-emblem-')) return 80;
  if (file.startsWith('family-')) return 64;
  if (file.startsWith('more-') || file.startsWith('settle-')) return 56;
  throw new Error(`未知图标文件名：${file}`);
}

describe('①+② 图标文件与目录精确集合', () => {
  it('清单非空、无重复、文件名合法，且与目录精确集合一致', () => {
    expect(manifest.main.length, '主包图标数').toBe(15);
    expect(manifest.tableIcons.length, '牌桌图标数').toBe(14);
    for (const list of [manifest.main, manifest.tableIcons]) {
      expect(new Set(list).size, '清单内不得重复').toBe(list.length);
      for (const f of list) {
        expect(f, `非法文件名 ${f}`).toMatch(/^[a-z0-9-]+\.png$/);
      }
    }

    const diskMain = readdirSync(MAIN_DIR)
      .filter((f) => MAIN_ICON_RE.test(f))
      .sort();
    expect(diskMain, 'static/ui/ 下图标前缀文件集合必须与清单精确一致').toEqual(
      [...manifest.main].sort(),
    );

    const diskTable = readdirSync(TABLE_ICONS_DIR)
      .filter((f) => f.endsWith('.png'))
      .sort();
    expect(diskTable, 'pages/table/static/ui/icons/ 目录集合必须与清单精确一致').toEqual(
      [...manifest.tableIcons].sort(),
    );
  });

  it('29 张 PNG：魔数 / 8-bit RGBA / 精确尺寸 / 体积 / 字节互异', () => {
    const all = [
      ...manifest.main.map((f) => join(MAIN_DIR, f)),
      ...manifest.tableIcons.map((f) => join(TABLE_ICONS_DIR, f)),
    ];
    expect(all).toHaveLength(29);
    const seen = new Map<string, string>();
    for (const file of all) {
      const buf = readFileSync(file);
      const base = file.split(/[\\/]/).pop()!;
      const { problems, info } = inspectPng(buf);
      expect(problems, `${base}: ${problems.join('；')}`).toEqual([]);
      const size = expectedSize(base);
      expect(
        { w: info!.width, h: info!.height },
        `${base} 尺寸必须为 2× 设计尺寸`,
      ).toEqual({ w: size, h: size });
      expect(statSync(file).size, `${base} 体积异常`).toBeGreaterThan(512);
      const hash = createHash('sha256').update(buf).digest('hex');
      expect(seen.has(hash), `${base} 与 ${seen.get(hash)} 字节完全相同`).toBe(false);
      seen.set(hash, base);
    }
  });

  it('判别力正/负对照：坏魔数 / 错尺寸 / 非 RGBA 必须被检查器报出', () => {
    const sample = readFileSync(join(MAIN_DIR, 'mode-ddz.png'));
    expect(inspectPng(sample).problems).toEqual([]);
    expect(inspectPng(sample).info).toMatchObject({ width: 80, height: 80, colorType: 6 });

    const badMagic = Buffer.from(sample);
    badMagic[0] = 0x00;
    expect(inspectPng(badMagic).problems).toContain('PNG 魔数不匹配');

    const badWidth = Buffer.from(sample);
    badWidth.writeUInt32BE(79, 16);
    expect(inspectPng(badWidth).info?.width).toBe(79);

    const rgbOnly = Buffer.from(sample);
    rgbOnly[25] = 2;
    expect(inspectPng(rgbOnly).problems.join()).toContain('colorType 6');
  });
});

describe('③ 清单 ↔ 映射表', () => {
  it('ui-icons.json 与 ui-icons.ts 的表一致（牌桌侧全量相等；主包 emblem 全在清单内）', () => {
    const tableMapped = new Set<string>([
      ...Object.values(MORE_MENU_ICON_FILES),
      ...Object.values(FAN_ICON_FILES),
      ...Object.values(HU_TYPE_ICON_FILES),
    ]);
    expect([...tableMapped].sort(), '牌桌映射并集必须等于 tableIcons 清单').toEqual(
      [...manifest.tableIcons].sort(),
    );
    for (const f of LEVEL_EMBLEM_FILES) {
      expect(manifest.main, `${f} 必须在主包清单内`).toContain(f);
    }
    expect([...LEVEL_EMBLEM_FILES].sort()).toEqual([
      'level-emblem-1.png',
      'level-emblem-2.png',
      'level-emblem-3.png',
      'level-emblem-4.png',
      'level-emblem-5.png',
    ]);
  });
});

describe('Task 2：GAME_MODES 图标与清单一致', () => {
  it('8 条玩法 icon 显式、唯一、连字符命名且都在主包清单内', () => {
    expect(GAME_MODES.map((m) => m.icon)).toEqual([
      'mode-ddz.png',
      'mode-xzdd.png',
      'mode-xlch.png',
      'mode-xzdd-hz.png',
      'mode-xlch-hz.png',
      'mode-tdh.png',
      'mode-sx.png',
      'mode-pdk.png',
    ]);
    expect(new Set(GAME_MODES.map((m) => m.icon)).size).toBe(8);
    for (const m of GAME_MODES) {
      expect(m.icon, `${m.name} 的 icon 必须在主包清单内`).toMatch(/^mode-[a-z0-9-]+\.png$/);
      expect(manifest.main, `${m.icon} 必须在 main 清单内`).toContain(m.icon);
    }
  });
});

describe('Task 3：GAME_FAMILIES 图标与清单一致', () => {
  it('分类页签 icon 顺序固定为 扑克/麻将 且都在主包清单内', () => {
    expect(GAME_FAMILIES.map((f) => f.icon)).toEqual(['family-poker.png', 'family-mahjong.png']);
    for (const icon of GAME_FAMILIES.map((f) => f.icon)) {
      expect(manifest.main, `${icon} 必须在 main 清单内`).toContain(icon);
    }
  });
});

describe('④ 番型 / 胡牌类型图标映射（真实 payload 形态）', () => {
  it('归一化 + 别名：+N / ×N 后缀与常见标签都命中完整 URL', () => {
    expect(fanIconSrc('平胡+1')).toBe(`${SETTLE_PREFIX}settle-pinghu.png`);
    expect(fanIconSrc('清一色+4')).toBe(`${SETTLE_PREFIX}settle-qingyise.png`);
    expect(fanIconSrc('清一色×4')).toBe(`${SETTLE_PREFIX}settle-qingyise.png`);
    expect(fanIconSrc('根+1')).toBe(`${SETTLE_PREFIX}settle-gen.png`);
    expect(fanIconSrc('根（每组）+2')).toBe(`${SETTLE_PREFIX}settle-gen.png`);
    expect(fanIconSrc('杠上花+1')).toBe(`${SETTLE_PREFIX}settle-gangshangkaihua.png`);
    expect(fanIconSrc('杠上开花×2')).toBe(`${SETTLE_PREFIX}settle-gangshangkaihua.png`);
    expect(fanIconSrc('海底+1')).toBe(`${SETTLE_PREFIX}settle-haidilaoyue.png`);
    expect(fanIconSrc('海底捞月+1')).toBe(`${SETTLE_PREFIX}settle-haidilaoyue.png`);
    expect(fanIconSrc('自摸×2')).toBe(`${SETTLE_PREFIX}settle-zimo.png`);
    expect(fanIconSrc('碰碰胡+2')).toBe(`${SETTLE_PREFIX}settle-duiduihu.png`);
    expect(fanIconSrc('龙七对+4')).toBe(`${SETTLE_PREFIX}settle-qidui.png`);
    expect(fanIconSrc('十三幺×10')).toBe(`${SETTLE_PREFIX}settle-shisanyao.png`);
    expect(fanIconSrc('抢杠胡×1')).toBe(`${SETTLE_PREFIX}settle-qiangganghu.png`);
    expect(fanIconSrc('平胡'), '裸名同样命中').toBe(`${SETTLE_PREFIX}settle-pinghu.png`);
  });

  it('未知/空串 fail-safe 返回空串（不抛错、不拼坏路径）', () => {
    expect(fanIconSrc('鸡胡×1')).toBe('');
    expect(fanIconSrc('点数×3')).toBe('');
    expect(fanIconSrc('')).toBe('');
    expect(fanIconSrc('   ')).toBe('');
    expect(huTypeIconSrc('未知类型')).toBe('');
  });

  it('胡牌类型：自摸 / 点炮 / 抢杠胡', () => {
    expect(huTypeIconSrc('自摸')).toBe(`${SETTLE_PREFIX}settle-zimo.png`);
    expect(huTypeIconSrc('点炮')).toBe(`${SETTLE_PREFIX}settle-dianpao.png`);
    expect(huTypeIconSrc('抢杠胡')).toBe(`${SETTLE_PREFIX}settle-qiangganghu.png`);
  });

  it('漂移检查：映射键 ∈ protocol label ∪ 显式白名单；别名值必须落在 FAN_ICON_FILES 键内', () => {
    const labels = new Set(Object.values(MAHJONG_FAN_INFO).map((v) => v.label));
    // `十三幺` 等仅见于 shared 的 SX/TDH 标签（client 不能 import shared）⇒ 显式白名单登记。
    const whitelist = new Set([
      '海底捞月',
      '杠上开花',
      '碰碰胡',
      '龙七对',
      '清七对',
      '清龙七对',
      '双龙七对',
      '三龙七对',
      '十三幺',
    ]);
    const stray = [
      ...Object.keys(FAN_ICON_FILES),
      ...Object.keys(FAN_ICON_ALIASES),
    ].filter((k) => !labels.has(k) && !whitelist.has(k));
    expect(stray, `映射键既不来自 protocol label 也不在白名单：${stray.join(', ')}`).toEqual([]);
    const badAliases = Object.values(FAN_ICON_ALIASES).filter((t) => !(t in FAN_ICON_FILES));
    expect(badAliases, `别名指向不存在的规范化基名：${badAliases.join(', ')}`).toEqual([]);
  });
});

describe('⑤ 路径 helper', () => {
  it('modeIconSrc / familyIconSrc：有图返回 URL，无图返回空串（兜底分支判据）', () => {
    expect(modeIconSrc({ icon: 'mode-ddz.png' })).toBe('/static/ui/mode-ddz.png');
    expect(modeIconSrc({ icon: undefined })).toBe('');
    expect(modeIconSrc({})).toBe('');
    expect(familyIconSrc({ icon: 'family-poker.png' })).toBe('/static/ui/family-poker.png');
    expect(familyIconSrc({ icon: undefined })).toBe('');
  });

  it('moreMenuIconSrc / levelEmblemSrc（按 tone 1..5 循环）', () => {
    expect(moreMenuIconSrc('bag')).toBe(`${SETTLE_PREFIX}more-bag.png`);
    expect(moreMenuIconSrc('rules')).toBe(`${SETTLE_PREFIX}more-rules.png`);
    expect(moreMenuIconSrc('settings')).toBe(`${SETTLE_PREFIX}more-settings.png`);
    expect(levelEmblemSrc(0)).toBe('/static/ui/level-emblem-1.png');
    expect(levelEmblemSrc(4)).toBe('/static/ui/level-emblem-5.png');
    expect(levelEmblemSrc(5), '5 档循环回 tone-1').toBe('/static/ui/level-emblem-1.png');
  });
});
