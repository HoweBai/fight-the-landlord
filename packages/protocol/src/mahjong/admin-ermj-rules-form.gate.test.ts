/**
 * 二人麻将规则表单描述表 ⇄ 协议的行为级等价门禁（2026-12-28）。
 * 从 admin/app.js 提取纯字面量 `ERMJ_RULES_FORM` / `ERMJ_RULE_SUBTABS`，喂给真
 * `parseMahjongRules`：字段/边界/默认值漂移本闸必红。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractJsLiteral } from '@fight-the-landlord/test-utils';
import {
  DEFAULT_ERMJ_RULES_INPUT,
  parseMahjongRules,
} from './index';

function findRepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 12; i += 1) {
    const anchor = join(dir, 'packages', 'protocol', 'package.json');
    if (existsSync(anchor) && statSync(anchor).isFile()) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('找不到仓库根');
}

interface Field {
  path: string;
  type: 'bool' | 'number';
  label: string;
  min?: number;
  max?: number;
}
interface Group {
  id: string;
  title: string;
  fields: Field[];
}
interface Form {
  legacyTop: string[];
  defaults: Record<string, unknown> & { ermj: Record<string, unknown> };
  groups: Group[];
}

const REPO = findRepoRoot();
const app = readFileSync(join(REPO, 'admin', 'app.js'), 'utf-8');
const FORM = extractJsLiteral(app, 'ERMJ_RULES_FORM') as Form;
function extractArray(name: string): unknown {
  const marker = `const ${name} =`;
  const start = app.indexOf(marker);
  const open = app.indexOf('[', start);
  let depth = 0;
  let quote = '';
  for (let i = open; i < app.length; i += 1) {
    const ch = app[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return new Function(`return (${app.slice(open, i + 1)})`)();
    }
  }
  throw new Error(`missing ${name}`);
}
const SUBTABS = extractArray('ERMJ_RULE_SUBTABS') as Array<{
  id: string;
  name: string;
  groups: string[];
}>;
const FIELDS = FORM.groups.flatMap((g) => g.fields);

const EXPECTED_PATHS = [
  'ermj.allowDiscardWin',
  'ermj.allowRobKong',
  'ermj.minFanToHu',
  'ermj.fanCap',
  'ermj.passHuLock',
  'ermj.allowChi',
  'ermj.drawWallLeft',
  'claimWindowMs',
  'ermj.gangPayEnabled',
  'ermj.gangScores.melded',
  'ermj.gangScores.added',
  'ermj.gangScores.concealed',
  'ermj.refundGangOnDraw',
].sort();

const RANGES: Record<string, [number, number]> = {
  'ermj.minFanToHu': [0, 200],
  'ermj.fanCap': [0, 999],
  'ermj.drawWallLeft': [0, 32],
  claimWindowMs: [1000, 60000],
  'ermj.gangScores.melded': [0, 10],
  'ermj.gangScores.added': [0, 10],
  'ermj.gangScores.concealed': [0, 10],
};

function payloadFromFields(values: Record<string, unknown>): unknown {
  const out: Record<string, unknown> = {
    preset: 'ermj',
    rulesVersion: 1,
    claimWindowMs: values.claimWindowMs,
    ermj: {},
  };
  for (const f of FIELDS) {
    if (f.path === 'claimWindowMs') continue;
    const segs = f.path.slice(5).split('.');
    let cur = out.ermj as Record<string, unknown>;
    for (let i = 0; i < segs.length - 1; i += 1) {
      cur[segs[i]!] = cur[segs[i]!] ?? {};
      cur = cur[segs[i]!] as Record<string, unknown>;
    }
    cur[segs[segs.length - 1]!] = values[f.path];
  }
  return out;
}

function defaultsOfFields(): Record<string, unknown> {
  const m: Record<string, unknown> = { claimWindowMs: FORM.defaults.claimWindowMs };
  for (const f of FIELDS) {
    if (f.path === 'claimWindowMs') continue;
    let cur: unknown = FORM.defaults.ermj;
    for (const seg of f.path.slice(5).split('.')) {
      cur = (cur as Record<string, unknown>)[seg];
    }
    m[f.path] = cur;
  }
  return m;
}

describe('ERMJ_RULES_FORM ⇄ protocol', () => {
  it('描述表：13 控件 / 3 子页签 / 分组全覆盖 / 无 JSON 编辑器', () => {
    expect(FIELDS).toHaveLength(13);
    expect(FIELDS.map((f) => f.path).sort()).toEqual(EXPECTED_PATHS);
    expect(FORM.groups.map((g) => g.id)).toEqual(['win', 'play', 'gang']);
    expect(SUBTABS.map((s) => s.groups).flat()).toEqual(['win', 'play', 'gang']);
    expect(SUBTABS.map((s) => s.name)).toEqual(['胡牌', '行牌', '杠与流局']);
    expect(app.includes('function buildErmjRulesEditor(body, ctx, key)')).toBe(true);
    expect(app.includes('function buildErmjRulesJsonEditor')).toBe(false);
  });

  it('默认值与协议 DEFAULT_ERMJ_RULES_INPUT 逐字段一致', () => {
    expect(FORM.defaults.preset).toBe('ermj');
    expect(FORM.defaults.rulesVersion).toBe(1);
    expect(FORM.defaults.claimWindowMs).toBe(DEFAULT_ERMJ_RULES_INPUT.claimWindowMs);
    expect(FORM.defaults.ermj).toEqual(DEFAULT_ERMJ_RULES_INPUT.ermj);
    expect(FIELDS.filter((f) => f.type === 'bool')).toHaveLength(6);
    expect(FIELDS.filter((f) => f.type === 'number')).toHaveLength(7);
  });

  it('字段类型/范围与协议解析等价：范围内可解析、越界被拒', () => {
    const base = defaultsOfFields();
    expect(parseMahjongRules(payloadFromFields(base))).toMatchObject({ preset: 'ermj' });
    for (const f of FIELDS) {
      if (f.type === 'bool') {
        expect(parseMahjongRules(payloadFromFields({ ...base, [f.path]: false }))).toBeTruthy();
        expect(parseMahjongRules(payloadFromFields({ ...base, [f.path]: true }))).toBeTruthy();
      } else {
        const [min, max] = RANGES[f.path]!;
        expect([f.min, f.max], f.path).toEqual([min, max]);
        expect(parseMahjongRules(payloadFromFields({ ...base, [f.path]: min }))).toBeTruthy();
        expect(parseMahjongRules(payloadFromFields({ ...base, [f.path]: max }))).toBeTruthy();
        expect(() => parseMahjongRules(payloadFromFields({ ...base, [f.path]: min - 1 }))).toThrow();
        expect(() => parseMahjongRules(payloadFromFields({ ...base, [f.path]: max + 1 }))).toThrow();
      }
    }
  });
});
