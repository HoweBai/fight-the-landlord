/**
 * 山西麻将规则表单描述表 ⇄ 协议的行为级等价门禁（2026-12-24）。
 * 从 admin/app.js 提取纯字面量 `SX_RULES_FORM`，把字段/边界/默认值喂给真
 * `parseMahjongRules`；协议改范围/增删键/改默认，本闸必红。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractJsLiteral } from '@fight-the-landlord/test-utils';
import {
  DEFAULT_SHANXI_RULES,
  DEFAULT_SX_RULES,
  MAHJONG_SX_FAN_KEYS,
  MAHJONG_SX_MULTIPLIER_KEYS,
  parseMahjongRules,
} from './index';

function findRepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 12; i += 1) {
    const anchor = join(dir, 'packages', 'protocol', 'package.json');
    if (
      existsSync(anchor) &&
      statSync(anchor).isFile() &&
      readFileSync(anchor, 'utf-8').includes('"name": "@fight-the-landlord/protocol"')
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('找不到仓库根（锚 = packages/protocol/package.json）——绝不静默空测');
}

interface SxField {
  path: string;
  type: 'bool' | 'enum' | 'int';
  label: string;
  options?: Array<[string, string]>;
  min?: number;
  max?: number;
  unit?: string;
  note?: string;
}
interface SxGroup {
  id: string;
  title: string;
  note?: string;
  table?: string;
  fields?: SxField[];
}
interface SxForm {
  legacyTop: string[];
  defaults: Record<string, unknown> & { sx: Record<string, unknown> };
  groups: SxGroup[];
  tables: Record<string, { min: number; max: number; keys: string[] }>;
  fanLabels: Record<string, string>;
  fanNotes: Record<string, { desc: string }>;
}

const REPO = findRepoRoot();
const FORM = extractJsLiteral(
  readFileSync(join(REPO, 'admin', 'app.js'), 'utf-8'),
  'SX_RULES_FORM',
) as SxForm;

const FIELDS = FORM.groups.flatMap((g) => g.fields ?? []);
const BOOL_FIELDS = FIELDS.filter((f) => f.type === 'bool');
const INT_FIELDS = FIELDS.filter((f) => f.type === 'int');
const ENUM_FIELDS = FIELDS.filter((f) => f.type === 'enum');

const EXPECTED_FAN_LABELS: Record<string, string> = {
  pingHu: '平胡',
  pengPengHu: '碰碰胡',
  qiDui: '七对',
  qingYiSe: '清一色',
  haoHuaQiDui: '豪华七对',
  yiTiaoLong: '一条龙',
  qingLong: '龙套龙',
  ziYiSe: '字一色',
  shiSanYao: '十三幺',
};

function sxPayload(over: Record<string, unknown> = {}) {
  return { preset: 'shanxi', sx: { ...over } };
}

function getPath(source: unknown, path: string): unknown {
  let cur: unknown = source;
  for (const seg of path.split('.')) {
    if (typeof cur !== 'object' || cur === null || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

describe('SX_RULES_FORM ⇄ protocol', () => {
  it('描述表可被提取且 6 组标题覆盖各分区', () => {
    expect(FORM).toBeTruthy();
    expect(FORM.groups.length).toBe(6);
    const titles = FORM.groups.map((g) => g.title).join('|');
    for (const keyword of ['模式', '开关', '节奏', '杠分', '点数', '牌型']) {
      expect(titles, `缺分组语义：${keyword}`).toContain(keyword);
    }
    expect(Object.keys(FORM.tables)).toEqual(['sx.fanTable']);
  });

  it('字段 path 无重复，bool 路径集 = 协议 sx 布尔键', () => {
    const paths = FIELDS.map((f) => f.path);
    expect(new Set(paths).size).toBe(paths.length);
    const boolKeys = Object.entries(DEFAULT_SX_RULES)
      .filter(([, v]) => typeof v === 'boolean')
      .map(([k]) => k)
      .sort();
    expect(BOOL_FIELDS.map((f) => f.path).sort()).toEqual(boolKeys.map((k) => `sx.${k}`).sort());
  });

  it('enum 路径集 = 五个枚举键，每个选项被真解析器接受、非法值被拒', () => {
    expect(ENUM_FIELDS.map((f) => f.path).sort()).toEqual(
      [
        'sx.tingMode',
        'sx.lackMode',
        'sx.jiangMode',
        'sx.scoringMode',
        'sx.baopaiMode',
      ].sort(),
    );
    for (const f of ENUM_FIELDS) {
      expect(f.options?.length, `${f.path} 缺 options`).toBeGreaterThan(0);
      for (const [value] of f.options ?? []) {
        const over: Record<string, unknown> = { [f.path.slice(3)]: value };
        if (f.path === 'sx.baopaiMode' && value === 'notReadyPaysAll') over.tingMode = 'required';
        expect(() => parseMahjongRules(sxPayload(over)), `${f.path}=${value}`).not.toThrow();
      }
      expect(
        () => parseMahjongRules(sxPayload({ [f.path.slice(3)]: '__invalid__' })),
        `${f.path} 非法值应被拒`,
      ).toThrow();
    }
  });

  it('int 路径集 = claimWindowMs + 流局/杠分/倍率/点位字段', () => {
    const expected = [
      'claimWindowMs',
      'sx.drawWallStacks',
      'sx.drawWallStacksPerGang',
      'sx.dealerMultiplier',
      'sx.pointMinSelfDraw',
      'sx.pointMinDiscardWin',
      'sx.pointSelfDrawMultiplier',
      ...Object.keys(DEFAULT_SX_RULES.gangScores).map((k) => `sx.gangScores.${k}`),
      ...MAHJONG_SX_MULTIPLIER_KEYS.map((k) => `sx.multipliers.${k}`),
    ];
    expect(INT_FIELDS.map((f) => f.path).sort()).toEqual(expected.sort());
  });

  it('每个 int 字段 min/max 被真解析器接受，min-1/max+1 与非整数被拒', () => {
    for (const f of INT_FIELDS) {
      expect(typeof f.min, `${f.path} 缺 min`).toBe('number');
      expect(typeof f.max, `${f.path} 缺 max`).toBe('number');
      const build = (v: unknown) => {
        if (f.path === 'claimWindowMs') return { preset: 'shanxi', claimWindowMs: v };
        const rest = f.path.slice(3);
        const segs = rest.split('.');
        if (segs.length === 1) return sxPayload({ [rest]: v });
        return sxPayload({ [segs[0]!]: { [segs[1]!]: v } });
      };
      expect(() => parseMahjongRules(build(f.min)), `${f.path} min`).not.toThrow();
      expect(() => parseMahjongRules(build(f.max)), `${f.path} max`).not.toThrow();
      expect(() => parseMahjongRules(build((f.min as number) - 1)), `${f.path} min-1`).toThrow();
      expect(() => parseMahjongRules(build((f.max as number) + 1)), `${f.path} max+1`).toThrow();
      expect(() => parseMahjongRules(build((f.min as number) + 0.5)), `${f.path} 非整数`).toThrow();
    }
  });

  it('牌型表键集/边界与协议一致', () => {
    const table = FORM.tables['sx.fanTable']!;
    expect([...table.keys].sort()).toEqual([...MAHJONG_SX_FAN_KEYS].sort());
    expect(table.min).toBe(0);
    expect(table.max).toBe(64);
    const first = table.keys[0]!;
    for (const [value, ok] of [
      [0, true],
      [64, true],
      [65, false],
      [-1, false],
      [1.5, false],
    ] as const) {
      const fn = () => parseMahjongRules({ preset: 'shanxi', sx: { fanTable: { [first]: value } } });
      if (ok) expect(fn).not.toThrow();
      else expect(fn).toThrow();
    }
  });

  it('fanLabels 覆盖全部牌型键且与期望中文名逐键一致', () => {
    expect(Object.keys(FORM.fanLabels).sort()).toEqual([...MAHJONG_SX_FAN_KEYS].sort());
    for (const key of MAHJONG_SX_FAN_KEYS) {
      expect(FORM.fanLabels[key], key).toBe(EXPECTED_FAN_LABELS[key]);
    }
  });

  it('fanNotes 覆盖全部牌型键且 desc 非空、不重复', () => {
    expect(Object.keys(FORM.fanNotes).sort()).toEqual([...MAHJONG_SX_FAN_KEYS].sort());
    const descs = MAHJONG_SX_FAN_KEYS.map((k) => FORM.fanNotes[k]?.desc ?? '');
    for (const key of MAHJONG_SX_FAN_KEYS) {
      expect(typeof FORM.fanNotes[key]?.desc, key).toBe('string');
      expect(FORM.fanNotes[key]!.desc.trim().length, key).toBeGreaterThan(0);
    }
    expect(new Set(descs).size).toBe(MAHJONG_SX_FAN_KEYS.length);
  });

  it('legacyTop = 归一化山西默认对象的四川旧字段集合', () => {
    const expected = Object.keys(DEFAULT_SHANXI_RULES)
      .filter((k) => !['preset', 'rulesVersion', 'claimWindowMs', 'sx'].includes(k))
      .sort();
    expect([...FORM.legacyTop].sort()).toEqual(expected);
  });

  it('defaults.sx 键集与协议默认全等、每个字段默认值存在，且真解析往返等于默认口径', () => {
    expect(Object.keys(FORM.defaults.sx).sort()).toEqual(Object.keys(DEFAULT_SX_RULES).sort());
    for (const f of FIELDS) {
      expect(getPath(FORM.defaults, f.path), `${f.path} 缺默认值`).not.toBeUndefined();
    }
    expect(FORM.defaults.preset).toBe('shanxi');
    expect(FORM.defaults.rulesVersion).toBe(1);
    expect(FORM.defaults.claimWindowMs).toBe(5000);
    expect(parseMahjongRules(FORM.defaults)).toEqual(
      JSON.parse(JSON.stringify(DEFAULT_SHANXI_RULES)),
    );
  });
});
