/**
 * 红中麻将规则表单描述表 ⇄ 协议 的**行为级等价门禁**（2026-12-20，方案 A）。
 *
 * 从 admin/app.js 提取纯字面量 `HZ_RULES_FORM` / `MAHJONG_RULES_FORM`，用真
 * `parseHzRules` / `parseMahjongRules` 验证字段集合、默认值、枚举、依赖与复用前提。
 * 提取失败/为空 ⇒ 直接失败（不允许静默空测）。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractJsLiteral } from '@fight-the-landlord/test-utils';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_HZ_RULES,
  HZ_RULE_DEPENDENCIES,
  parseHzRules as parseHzImpl,
  parseMahjongRules as parseMahjongRulesImpl,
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

interface FormField {
  path: string;
  label: string;
  type: 'bool' | 'int' | 'enum';
  options?: Array<[string | number, string]>;
  min?: number;
  max?: number;
  valueType?: 'number';
  note?: string;
  requires?: string[];
}

interface FormGroup {
  id: string;
  title: string;
  note?: string;
  table?: string;
  fields?: FormField[];
}

interface MahjongForm {
  groups: FormGroup[];
  tables: Record<string, { keys: string[]; min: number; max: number }>;
}

interface HzForm {
  defaults: Record<string, unknown>;
  topNotes: Record<string, string>;
  groups: FormGroup[];
}

const REPO = findRepoRoot();
const APP = readFileSync(join(REPO, 'admin', 'app.js'), 'utf-8');
const FORM = extractJsLiteral(APP, 'HZ_RULES_FORM') as HzForm;
const MJ_FORM = extractJsLiteral(APP, 'MAHJONG_RULES_FORM') as MahjongForm;

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function getPath(source: unknown, path: string): unknown {
  let cur: unknown = source;
  for (const seg of path.split('.')) {
    if (!isPlainObj(cur) || !(seg in cur)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const segs = path.split('.');
  let cur = target;
  for (let i = 0; i < segs.length - 1; i += 1) {
    const seg = segs[i]!;
    if (!isPlainObj(cur[seg])) cur[seg] = {};
    cur = cur[seg] as Record<string, unknown>;
  }
  cur[segs[segs.length - 1]!] = value;
}

function flattenLeaves(obj: unknown, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!isPlainObj(obj)) return out;
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObj(value)) Object.assign(out, flattenLeaves(value, path));
    else out[path] = value;
  }
  return out;
}

const HZ_FIELDS = FORM.groups.flatMap((g) => g.fields ?? []);
const HZ_LEAVES = flattenLeaves(DEFAULT_HZ_RULES);
const HZ_PATHS = HZ_FIELDS.map((f) => f.path);
const HZ_RELATIVE_PATHS = HZ_PATHS.map((p) => p.replace(/^hz\./, ''));
const TOP_FIELDS = MJ_FORM.groups.flatMap((g) => g.fields ?? []);
const TOP_SCALAR_KEYS = Object.keys(DEFAULT_CHENGDU_HZ_RULES).filter(
  (k) =>
    !['preset', 'rulesVersion', 'fanTable', 'additiveFanTable', 'optionalFans', 'hz'].includes(k),
);

describe('HZ_RULES_FORM ⇄ protocol', () => {
  it('描述表可被提取，四组标题/顺序与字段 path 完整', () => {
    expect(FORM).toBeTruthy();
    expect(FORM.groups.map((g) => g.id)).toEqual([
      'hzHongzhong',
      'hzWildcard',
      'hzFan',
      'hzOther',
    ]);
    expect(FORM.groups.map((g) => g.title)).toEqual([
      '红中相关',
      '癞子相关',
      '番型相关',
      '其余规则',
    ]);
    expect(new Set(HZ_PATHS).size).toBe(HZ_PATHS.length);
    expect(HZ_FIELDS).toHaveLength(15);
    expect(FORM.groups[0]?.note).toContain('红中/癞子/番型');
    expect(FORM.groups[0]?.note).not.toContain('当前阶段配置仅落库');
  });

  it('hz 字段集合 = DEFAULT_HZ_RULES 全部叶路径；bool/enum 类型对齐', () => {
    expect([...HZ_RELATIVE_PATHS].sort()).toEqual(Object.keys(HZ_LEAVES).sort());
    const boolFields = HZ_FIELDS.filter((f) => f.type === 'bool').map((f) => f.path);
    const expectedBools = Object.entries(HZ_LEAVES)
      .filter(([, v]) => typeof v === 'boolean')
      .map(([k]) => `hz.${k}`)
      .sort();
    expect([...boolFields].sort()).toEqual(expectedBools);
    expect(HZ_FIELDS.filter((f) => f.type === 'enum').map((f) => f.path)).toEqual([
      'hz.fan.goldenWaitMode',
    ]);
  });

  it('每个字段带中文 label 与说明，且默认措辞与 defaults 一致', () => {
    for (const field of HZ_FIELDS) {
      expect(field.label.trim().length, field.path).toBeGreaterThan(0);
      expect(field.label, `${field.path} 缺中文 label`).toMatch(/[\u4e00-\u9fff]/);
      expect((field.note ?? '').trim().length, `${field.path} 缺 note`).toBeGreaterThan(0);
      const def = getPath(FORM.defaults, field.path);
      if (field.type === 'bool') {
        expect(field.note, `${field.path} 默认措辞`).toContain(def === true ? '默认开' : '默认关');
      } else if (field.type === 'enum') {
        expect(field.note, `${field.path} 默认措辞`).toContain(`默认 ${String(def)}`);
      }
    }
  });

  it('defaults 逐字段/逐表与协议默认一致，整对象真解析往返相等', () => {
    expect(FORM.defaults.preset).toBe('chengdu_hz');
    expect(FORM.defaults.rulesVersion).toBe(1);
    for (const field of HZ_FIELDS) {
      const value = getPath(FORM.defaults, field.path);
      expect(value, `defaults 缺 ${field.path}`).not.toBeUndefined();
      expect(value, field.path).toEqual(getPath(DEFAULT_CHENGDU_HZ_RULES, field.path));
    }
    for (const field of TOP_FIELDS) {
      const value = getPath(FORM.defaults, field.path);
      expect(value, `defaults 缺顶层 ${field.path}`).not.toBeUndefined();
      expect(value, field.path).toEqual(
        (DEFAULT_CHENGDU_HZ_RULES as unknown as Record<string, unknown>)[field.path],
      );
    }
    expect(FORM.defaults.hz).toEqual(DEFAULT_HZ_RULES);
    expect(FORM.defaults.fanTable).toEqual(DEFAULT_CHENGDU_RULES.fanTable);
    expect(FORM.defaults.additiveFanTable).toEqual({});
    expect(FORM.defaults.optionalFans).toEqual(DEFAULT_CHENGDU_RULES.optionalFans);
    expect(parseMahjongRulesOf(FORM.defaults)).toEqual(
      JSON.parse(JSON.stringify(DEFAULT_CHENGDU_HZ_RULES)),
    );
  });

  it('顶层 20 字段复用 MAHJONG_RULES_FORM，且每个字段都有说明来源与默认覆盖', () => {
    expect([...TOP_FIELDS.map((f) => f.path)].sort()).toEqual([...TOP_SCALAR_KEYS].sort());
    const missingNote = TOP_FIELDS.filter((f) => !(f.note ?? '').trim()).map((f) => f.path);
    expect(Object.keys(FORM.topNotes).sort()).toEqual([...missingNote].sort());
    for (const field of TOP_FIELDS) {
      const source = (field.note ?? '').trim() || (FORM.topNotes[field.path] ?? '').trim();
      expect(source.length, `${field.path} 缺说明`).toBeGreaterThan(0);
      expect(getPath(FORM.defaults, field.path), `${field.path} 缺默认`).not.toBeUndefined();
    }
  });

  it('requires 与 HZ_RULE_DEPENDENCIES 一致，目标存在且为 bool，真解析正反例成立', () => {
    const formDeps = HZ_FIELDS.filter((f) => (f.requires ?? []).length > 0).map((f) => ({
      path: f.path.replace(/^hz\./, ''),
      requires: (f.requires ?? []).map((p) => {
        expect(p.startsWith('hz.'), `${f.path} requires 缺少 hz. 前缀：${p}`).toBe(true);
        return p.replace(/^hz\./, '');
      }),
    }));
    const sortByPath = <T extends { path: string }>(list: T[]): T[] =>
      [...list].sort((a, b) => a.path.localeCompare(b.path));
    expect(sortByPath(formDeps)).toEqual(
      sortByPath(
        HZ_RULE_DEPENDENCIES.map((d) => ({ path: d.path, requires: [...d.requires] })),
      ),
    );
    const boolPaths = new Set(HZ_FIELDS.filter((f) => f.type === 'bool').map((f) => f.path));
    for (const field of HZ_FIELDS) {
      for (const req of field.requires ?? []) {
        expect(boolPaths.has(req), `requires 目标不是 bool 字段：${req}`).toBe(true);
      }
    }
    for (const dep of HZ_RULE_DEPENDENCIES) {
      const okInput = JSON.parse(JSON.stringify(DEFAULT_HZ_RULES)) as Record<string, unknown>;
      setPath(okInput, dep.path, true);
      for (const req of dep.requires) setPath(okInput, req, true);
      expect(() => parseHzOf(okInput), `${dep.path} 合法应通过`).not.toThrow();

      for (const req of dep.requires) {
        const badInput = JSON.parse(JSON.stringify(DEFAULT_HZ_RULES)) as Record<string, unknown>;
        setPath(badInput, dep.path, true);
        for (const other of dep.requires) setPath(badInput, other, true);
        setPath(badInput, req, false);
        expect(() => parseHzOf(badInput), `${dep.path}=true 缺 ${req} 应拒绝`).toThrow();
      }
    }
  });

  it('goldenWaitMode 枚举选项被真解析器接受、非法值被拒', () => {
    const field = HZ_FIELDS.find((f) => f.path === 'hz.fan.goldenWaitMode');
    expect(field?.type).toBe('enum');
    expect((field?.options ?? []).map(([value]) => value)).toEqual([
      'off',
      'natural',
      'effective',
    ]);
    for (const [value] of field?.options ?? []) {
      expect(() => parseHzOf({ fan: { goldenWaitMode: value } })).not.toThrow();
    }
    expect(() => parseHzOf({ fan: { goldenWaitMode: '__invalid__' } })).toThrow();
  });
});

function parseMahjongRulesOf(input: unknown) {
  return parseMahjongRulesImpl(input);
}
function parseHzOf(input: unknown) {
  return parseHzImpl(input);
}
