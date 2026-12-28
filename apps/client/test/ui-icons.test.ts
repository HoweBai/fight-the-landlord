/**
 * UI 图标素材机械闸（2026-12-23，P0–P2）。
 *
 * 判据：
 *  ① 59 张 PNG 存在、PNG 魔数、8-bit RGBA（IHDR colorType 6）、宽高精确匹配逐文件尺寸表、体积 > 128B；
 *  ② 目录精确集合 == 清单（防孤儿/漏生成）：主包 `static/ui/` 的图标前缀文件 = 34 张；
 *     牌桌 `pages/table/static/ui/icons/` 整个目录 = 25 张；
 *  ③ `ui-icons.json` 清单 ↔ `ui-icons.ts` 映射表并集一致；`LEVEL_EMBLEM_FILES` 全部在清单内；
 *  ④ 番型映射：真实服务端 payload 形态（`平胡+1` / `清一色×4` / `根（每组）+2` / `杠上开花×2` /
 *     `十三幺×10` 等）经归一化 + 别名命中；未知项返回 ''（fail-safe）；映射键漂移检查；
 *  ⑤ 路径 helper 正负对照（有图/无图/缺键）。
 *
 * ⚠️ `GAME_MODES` / `GAME_FAMILIES` 的 icon 与清单一致性在本文件下半部的 Task 2 / Task 3 用例断言。
 * ⚠️ 读盘复用 `helpers/source-scan.ts` 的 `SRC_ROOT`（jsdom 下 `import.meta.url` 不是 file://）。
 */
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAHJONG_FAN_INFO } from '@fight-the-landlord/protocol';
import { SRC_ROOT } from './helpers/source-scan';
import { GAME_FAMILIES, GAME_MODES } from '../src/gameModes';
import {
  FAN_ICON_ALIASES,
  FAN_ICON_FILES,
  HINT_ICON_FILES,
  HU_TYPE_ICON_FILES,
  LEVEL_EMBLEM_FILES,
  MORE_MENU_ICON_FILES,
  coinIconSrc,
  fanIconSrc,
  familyIconSrc,
  hintIconSrc,
  huTypeIconSrc,
  levelEmblemSrc,
  modeIconSrc,
  moreMenuIconSrc,
  sessionIconSrc,
} from '../src/game/ui-icons';

const MAIN_DIR = join(SRC_ROOT, 'static', 'ui');
const TABLE_ICONS_DIR = join(SRC_ROOT, 'pages', 'table', 'static', 'ui', 'icons');
const SETTLE_PREFIX = '/pages/table/static/ui/icons/';
const ALPHA_OVERLAY_EXEMPT = new Set(['texture-panel.png', 'texture-paper.png']);
const MAIN_ICON_RE = /^(?:mode-.*|family-.*|level-emblem-.*|coin|session-.*|icon-.*|empty-.*|wallet-.*|texture-.*)\.png$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface IconManifest {
  main: string[];
  tableIcons: string[];
}

const manifest = JSON.parse(
  readFileSync(join(SRC_ROOT, 'game', 'ui-icons.json'), 'utf8'),
) as IconManifest;

/** 最小 PNG 解码（8-bit RGBA、非隔行；支持 filter 0–4），用于透明底检查。 */
function decodeRgba(buf: Buffer): { width: number; height: number; data: Buffer } | null {
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idats: Buffer[] = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === 'IDAT') {
      idats.push(data);
    }
    off += 12 + len;
  }
  if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) return null;
  const raw = inflateSync(Buffer.concat(idats));
  const bpp = 4;
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? out[y * stride + x - bpp]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp]! : 0;
      let v = row[x]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += Math.floor((a + b) / 2);
      else if (filter === 4) v += paeth(a, b, c);
      out[y * stride + x] = v & 0xff;
    }
  }
  return { width, height, data: out };
}

/** 图标校验器（正例与负对照共用同一判据）：魔数 / 位深 / RGBA / 精确尺寸 / 体积 / 透明四角。 */
function iconProblems(fileName: string, buf: Buffer): string[] {
  const problems: string[] = [];
  if (buf.length < 26) return ['文件过短'];
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) problems.push('PNG 魔数不匹配');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  if (bitDepth !== 8) problems.push(`位深必须为 8（实际 ${bitDepth}）`);
  if (colorType !== 6) problems.push(`必须为 RGBA（colorType 6，实际 ${colorType}）`);
  const size = expectedSize(fileName);
  if (width !== size || height !== size) {
    problems.push(`尺寸必须为 ${size}×${size}（实际 ${width}×${height}）`);
  }
  if (buf.length <= 128) problems.push(`体积异常（${buf.length}B）`);
  if (problems.length === 0) {
    const decoded = decodeRgba(buf);
    if (decoded === null) {
      problems.push('PNG 无法按 8-bit RGBA 解码');
    } else if (!ALPHA_OVERLAY_EXEMPT.has(fileName)) {
      for (const [cx, cy] of [
        [0, 0],
        [decoded.width - 1, 0],
        [0, decoded.height - 1],
        [decoded.width - 1, decoded.height - 1],
      ] as const) {
        const alpha = decoded.data[(cy * decoded.width + cx) * 4 + 3];
        if (alpha !== 0) problems.push(`四角必须透明（(${cx},${cy}) alpha=${alpha}）`);
      }
    }
  }
  return problems;
}

const SIZE_BY_FILE: Readonly<Record<string, number>> = {
  'session-free.png': 56,
  'icon-hourglass.png': 56,
  'icon-sparkle.png': 56,
  'icon-close.png': 56,
  'icon-info.png': 40,
  'icon-lock.png': 48,
  'icon-offline.png': 96,
  'icon-check.png': 48,
  'icon-warn.png': 48,
  'empty-state.png': 192,
  'wallet-recharge.png': 64,
  'wallet-withdraw.png': 64,
  'texture-panel.png': 128,
  'texture-paper.png': 128,
  'icon-rules.png': 56,
  'icon-history.png': 56,
  'icon-counter.png': 56,
  'icon-gift.png': 56,
  'icon-settings.png': 56,
};

function expectedSize(file: string): number {
  const exact = SIZE_BY_FILE[file];
  if (exact !== undefined) return exact;
  if (file.startsWith('mode-') || file.startsWith('level-emblem-')) return 80;
  if (file.startsWith('family-') || file === 'coin.png') return 64;
  if (file.startsWith('more-') || file.startsWith('settle-')) return 56;
  throw new Error(`未知图标文件名：${file}`);
}

describe('①+② 图标文件与目录精确集合', () => {
  it('清单非空、无重复、文件名合法，且与目录精确集合一致', () => {
    expect(manifest.main.length, '主包清单数').toBe(34);
    expect(manifest.tableIcons.length, '牌桌清单数').toBe(25);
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

  it('59 张 PNG：魔数 / 8-bit RGBA / 逐文件尺寸 / 体积 / 字节互异', () => {
    const all = [
      ...manifest.main.map((f) => join(MAIN_DIR, f)),
      ...manifest.tableIcons.map((f) => join(TABLE_ICONS_DIR, f)),
    ];
    expect(all).toHaveLength(59);
    const seen = new Map<string, string>();
    for (const file of all) {
      const buf = readFileSync(file);
      const base = file.split(/[\\/]/).pop()!;
      const problems = iconProblems(base, buf);
      expect(problems, `${base}: ${problems.join('；')}`).toEqual([]);
      expect(statSync(file).size, `${base} 体积异常`).toBeGreaterThan(128);
      const hash = createHash('sha256').update(buf).digest('hex');
      expect(seen.has(hash), `${base} 与 ${seen.get(hash)} 字节完全相同`).toBe(false);
      seen.set(hash, base);
    }
  });

  it('判别力正/负对照：坏魔数 / 错尺寸 / 非 RGBA / 不透明四角必须被检查器报出', () => {
    const sample = readFileSync(join(MAIN_DIR, 'mode-ddz.png'));
    expect(iconProblems('mode-ddz.png', sample)).toEqual([]);

    const badMagic = Buffer.from(sample);
    badMagic[0] = 0x00;
    expect(iconProblems('mode-ddz.png', badMagic)).toContain('PNG 魔数不匹配');

    const badWidth = Buffer.from(sample);
    badWidth.writeUInt32BE(79, 16);
    expect(iconProblems('mode-ddz.png', badWidth).join('；')).toContain('尺寸必须为 80×80');
    expect(
      iconProblems('family-poker.png', sample).join('；'),
      '同一张 80×80 图按 64×64 文件名校验必须报错',
    ).toContain('尺寸必须为 64×64');

    const rgbOnly = Buffer.from(sample);
    rgbOnly[25] = 2;
    expect(iconProblems('mode-ddz.png', rgbOnly).join('；')).toContain('colorType 6');

    // 不透明四角：把解码逻辑用作像素改写自证（改一张不透明角图）
    const opaque = Buffer.from(sample);
    const decoded = decodeRgba(opaque)!;
    expect(decoded.data[3], '正例左上角 alpha=0').toBe(0);
    decoded.data[3] = 255;
    // 重新编码一张左上角不透明的 PNG（filter 0），验证透明底判据真的能报出
    const stride = decoded.width * 4 + 1;
    const raw = Buffer.alloc(stride * decoded.height);
    for (let y = 0; y < decoded.height; y += 1) {
      decoded.data.copy(raw, y * stride + 1, y * decoded.width * 4, (y + 1) * decoded.width * 4);
    }
    const idat = deflateSync(raw);
    const crcTable = (() => {
      const t = new Uint32Array(256);
      for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
      }
      return t;
    })();
    const crc32 = (b: Buffer): number => {
      let c = 0xffffffff;
      for (let i = 0; i < b.length; i += 1) c = crcTable[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer): Buffer => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(td));
      return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.from(sample.subarray(8, 8 + 4 + 4 + 13 + 4)); // 保留原 IHDR chunk
    const png = Buffer.concat([
      PNG_MAGIC,
      ihdr,
      chunk('IDAT', idat),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(iconProblems('mode-ddz.png', png).join('；')).toContain('四角必须透明');
  });
});

describe('③ 清单 ↔ 映射表', () => {
  it('ui-icons.json 与 ui-icons.ts 的表一致（牌桌侧全量相等；主包 emblem 全在清单内）', () => {
    const tableMapped = new Set<string>([
      ...Object.values(MORE_MENU_ICON_FILES),
      ...Object.values(FAN_ICON_FILES),
      ...Object.values(HU_TYPE_ICON_FILES),
      ...Object.values(HINT_ICON_FILES),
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
  it('9 条玩法 icon 显式、唯一、连字符命名且都在主包清单内', () => {
    expect(GAME_MODES.map((m) => m.icon)).toEqual([
      'mode-ddz.png',
      'mode-xzdd.png',
      'mode-xlch.png',
      'mode-xzdd-hz.png',
      'mode-xlch-hz.png',
      'mode-tdh.png',
      'mode-sx.png',
      'mode-ermj.png',
      'mode-pdk.png',
    ]);
    expect(new Set(GAME_MODES.map((m) => m.icon)).size).toBe(9);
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
    // 2026-12-24 新增 10 个番型图标（均在 protocol MAHJONG_FAN_INFO 内）
    expect(fanIconSrc('带幺九+2')).toBe(`${SETTLE_PREFIX}settle-daiyaojiu.png`);
    expect(fanIconSrc('清对+2')).toBe(`${SETTLE_PREFIX}settle-qingdui.png`);
    expect(fanIconSrc('将对+4')).toBe(`${SETTLE_PREFIX}settle-jiangdui.png`);
    expect(fanIconSrc('金钩钓+4')).toBe(`${SETTLE_PREFIX}settle-jingoudiao.png`);
    expect(fanIconSrc('杠上炮+1')).toBe(`${SETTLE_PREFIX}settle-gangshangpao.png`);
    expect(fanIconSrc('断幺九+1')).toBe(`${SETTLE_PREFIX}settle-duanyaojiu.png`);
    expect(fanIconSrc('每杠+1')).toBe(`${SETTLE_PREFIX}settle-meigang.png`);
    expect(fanIconSrc('十八罗汉+64')).toBe(`${SETTLE_PREFIX}settle-shibaluohan.png`);
    expect(fanIconSrc('天胡+32')).toBe(`${SETTLE_PREFIX}settle-tianhu.png`);
    expect(fanIconSrc('地胡+8')).toBe(`${SETTLE_PREFIX}settle-dihu.png`);
  });

  it('未知/空串/原型链键 fail-safe 返回空串（不抛错、不拼坏路径）', () => {
    expect(fanIconSrc('鸡胡×1')).toBe('');
    expect(fanIconSrc('点数×3')).toBe('');
    expect(fanIconSrc('')).toBe('');
    expect(fanIconSrc('   ')).toBe('');
    expect(fanIconSrc('toString')).toBe('');
    expect(fanIconSrc('__proto__')).toBe('');
    expect(huTypeIconSrc('未知类型')).toBe('');
    expect(huTypeIconSrc('toString')).toBe('');
    expect(huTypeIconSrc('constructor')).toBe('');
    expect(huTypeIconSrc('__proto__')).toBe('');
    expect(moreMenuIconSrc('toString' as never)).toBe('');
    expect(levelEmblemSrc(Number.NaN)).toBe('');
    expect(levelEmblemSrc(Number.POSITIVE_INFINITY)).toBe('');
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

  it('sessionIconSrc / hintIconSrc / coinIconSrc：合法键命中、未知/原型键返回空串', () => {
    expect(sessionIconSrc('random')).toBe('/static/ui/session-free.png');
    expect(sessionIconSrc('gold')).toBe('/static/ui/coin.png');
    expect(sessionIconSrc('toString')).toBe('');
    expect(sessionIconSrc('')).toBe('');
    expect(hintIconSrc('check')).toBe('/pages/table/static/ui/icons/icon-check.png');
    expect(hintIconSrc('warn')).toBe('/pages/table/static/ui/icons/icon-warn.png');
    expect(hintIconSrc('x')).toBe('');
    expect(hintIconSrc('toString')).toBe('');
    expect(coinIconSrc()).toBe('/static/ui/coin.png');
  });

  it('moreMenuIconSrc / levelEmblemSrc（按 tone 1..5 循环）', () => {
    expect(moreMenuIconSrc('bag' as never), '背包占位入口移除后 bag 不再是合法键').toBe('');
    expect(moreMenuIconSrc('rules')).toBe(`${SETTLE_PREFIX}more-rules.png`);
    expect(moreMenuIconSrc('settings')).toBe(`${SETTLE_PREFIX}more-settings.png`);
    expect(levelEmblemSrc(0)).toBe('/static/ui/level-emblem-1.png');
    expect(levelEmblemSrc(4)).toBe('/static/ui/level-emblem-5.png');
    expect(levelEmblemSrc(5), '5 档循环回 tone-1').toBe('/static/ui/level-emblem-1.png');
  });
});
