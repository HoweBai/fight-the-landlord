/**
 * 广东推倒胡规则表单描述表 ⇄ 协议 的**行为级等价门禁**（2026-12-17，方案 A）。
 *
 * 与四川门禁同款：从 admin/app.js 提取纯字面量 `TDH_RULES_FORM`，把字段/边界/默认值
 * 喂给**真** `parseMahjongRules`。协议改范围/增删键/改默认，本闸必红。
 * 提取失败/为空 ⇒ 直接失败（不允许静默空测）。
 *
 * 中文期望名与 shared `TDH_FAN_LABELS` 一致；这里以字面量固定，避免给 protocol 新增依赖。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractJsLiteral } from '@fight-the-landlord/test-utils';
import {
  DEFAULT_TDH_RULES,
  DEFAULT_TUIDAOHU_RULES,
  MAHJONG_TDH_FAN_KEYS,
  MAHJONG_TDH_MULTIPLIER_KEYS,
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

interface TdhField {
  path: string;
  type: 'bool' | 'int';
  label: string;
  min?: number;
  max?: number;
  unit?: string;
  note?: string;
}
interface TdhGroup {
  id: string;
  title: string;
  note?: string;
  table?: string;
  fields?: TdhField[];
}
interface TdhForm {
  legacyTop: string[];
  defaults: { rulesVersion: number; claimWindowMs: number; tdh: Record<string, unknown> };
  groups: TdhGroup[];
  tables: Record<string, { min: number; max: number; keys: string[] }>;
  fanLabels: Record<string, string>;
  fanNotes: Record<string, { desc: string }>;
}

const REPO = findRepoRoot();
const FORM = extractJsLiteral(
  readFileSync(join(REPO, 'admin', 'app.js'), 'utf-8'),
  'TDH_RULES_FORM',
) as TdhForm;

const FIELDS = FORM.groups.flatMap((g) => g.fields ?? []);
const BOOL_FIELDS = FIELDS.filter((f) => f.type === 'bool');
const INT_FIELDS = FIELDS.filter((f) => f.type === 'int');

const EXPECTED_FAN_LABELS: Record<string, string> = {
  jiHu: '鸡胡',
  pengPengHu: '碰碰胡',
  qiDui: '七对',
  hunYiSe: '混一色',
  qingYiSe: '清一色',
  haoHuaQiDui: '豪华七对',
  hunPeng: '混碰',
  hunYaoJiu: '混幺九',
  xiaoSanYuan: '小三元',
  xiaoSiXi: '小四喜',
  qingPeng: '清碰',
  qingQiDui: '清七对',
  ziYiSe: '字一色',
  qingYaoJiu: '清幺九',
  daSanYuan: '大三元',
  daSiXi: '大四喜',
  shiSanYao: '十三幺',
};

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const segs = path.split('.');
  let cur = target;
  for (let i = 0; i < segs.length - 1; i += 1) {
    const seg = segs[i]!;
    if (typeof cur[seg] !== 'object' || cur[seg] === null || Array.isArray(cur[seg])) cur[seg] = {};
    cur = cur[seg] as Record<string, unknown>;
  }
  cur[segs[segs.length - 1]!] = value;
}

function getPath(source: unknown, path: string): unknown {
  let cur: unknown = source;
  for (const seg of path.split('.')) {
    if (typeof cur !== 'object' || cur === null || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

describe('TDH_RULES_FORM ⇄ protocol', () => {
  it('描述表可被提取且 8 组标题覆盖各分区', () => {
    expect(FORM).toBeTruthy();
    expect(FORM.groups.length).toBe(8);
    const titles = FORM.groups.map((g) => g.title).join('|');
    for (const keyword of ['开关', '节奏', '杠分', '倍率', '牌型', '鬼牌', '买马', '二人场']) {
      expect(titles, `缺分组语义：${keyword}`).toContain(keyword);
    }
    expect(Object.keys(FORM.tables)).toEqual(['tdh.fanTable']);
  });

  it('字段 path 无重复，bool 路径集 = 协议 tdh 布尔键', () => {
    const paths = FIELDS.map((f) => f.path);
    expect(new Set(paths).size).toBe(paths.length);
    const boolKeys = Object.entries(DEFAULT_TDH_RULES)
      .filter(([, v]) => typeof v === 'boolean')
      .map(([k]) => k)
      .sort();
    const topBoolFields = BOOL_FIELDS.filter((f) => f.path.split('.').length === 2)
      .map((f) => f.path.slice(4))
      .sort();
    expect(topBoolFields).toEqual(boolKeys.sort());
    const allBoolPaths = BOOL_FIELDS.map((f) => f.path);
    for (const p of ['tdh.twoPlayer.ghost.discardable', 'tdh.twoPlayer.ghost.fullGhostsHu', 'tdh.twoPlayer.refundGangOnDraw']) {
      expect(allBoolPaths).toContain(p);
    }
  });

  it('int 路径集 = claimWindowMs + drawWallLeft + gangScores.* + multipliers.*', () => {
    const expected = [
      'claimWindowMs',
      'tdh.drawWallLeft',
      'tdh.twoPlayer.ghost.noGhostMultiplier',
      'tdh.twoPlayer.ghost.manGuiFan',
      'tdh.twoPlayer.drawWallLeft',
      'tdh.twoPlayer.maCount',
      ...Object.keys(DEFAULT_TDH_RULES.gangScores).map((k) => `tdh.gangScores.${k}`),
      ...MAHJONG_TDH_MULTIPLIER_KEYS.map((k) => `tdh.multipliers.${k}`),
    ];
    expect(INT_FIELDS.map((f) => f.path).sort()).toEqual(expected.sort());
    const gangKeys = INT_FIELDS.filter((f) => f.path.startsWith('tdh.gangScores.'))
      .map((f) => f.path.slice('tdh.gangScores.'.length))
      .sort();
    expect(gangKeys).toEqual(Object.keys(DEFAULT_TDH_RULES.gangScores).sort());
    const mulKeys = INT_FIELDS.filter((f) => f.path.startsWith('tdh.multipliers.'))
      .map((f) => f.path.slice('tdh.multipliers.'.length))
      .sort();
    expect(mulKeys).toEqual([...MAHJONG_TDH_MULTIPLIER_KEYS].sort());
  });

  it('每个 int 字段 min/max 被真解析器接受，min-1/max+1 与非整数被拒', () => {
    expect(INT_FIELDS.length).toBe(17);
    for (const f of INT_FIELDS) {
      expect(typeof f.min, `${f.path} 缺 min`).toBe('number');
      expect(typeof f.max, `${f.path} 缺 max`).toBe('number');
      const build = (v: unknown) => {
        const payload: Record<string, unknown> = { preset: 'tuidaohu' };
        setPath(payload, f.path, v);
        return payload;
      };
      expect(() => parseMahjongRules(build(f.min)), `${f.path} min`).not.toThrow();
      expect(() => parseMahjongRules(build(f.max)), `${f.path} max`).not.toThrow();
      expect(() => parseMahjongRules(build((f.min as number) - 1)), `${f.path} min-1`).toThrow();
      expect(() => parseMahjongRules(build((f.max as number) + 1)), `${f.path} max+1`).toThrow();
      expect(() => parseMahjongRules(build((f.min as number) + 0.5)), `${f.path} 非整数`).toThrow();
    }
  });

  it('牌型表键集/边界与协议一致', () => {
    const table = FORM.tables['tdh.fanTable']!;
    expect([...table.keys].sort()).toEqual([...MAHJONG_TDH_FAN_KEYS].sort());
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
      const fn = () => parseMahjongRules({ preset: 'tuidaohu', tdh: { fanTable: { [first]: value } } });
      if (ok) expect(fn).not.toThrow();
      else expect(fn).toThrow();
    }
  });

  it('fanLabels 覆盖全部牌型键且与期望中文名逐键一致', () => {
    expect(Object.keys(FORM.fanLabels).sort()).toEqual([...MAHJONG_TDH_FAN_KEYS].sort());
    for (const key of MAHJONG_TDH_FAN_KEYS) {
      expect(FORM.fanLabels[key], key).toBe(EXPECTED_FAN_LABELS[key]);
    }
  });

  it('fanNotes 覆盖全部牌型键且 desc 非空、不重复', () => {
    expect(Object.keys(FORM.fanNotes).sort()).toEqual([...MAHJONG_TDH_FAN_KEYS].sort());
    const descs = MAHJONG_TDH_FAN_KEYS.map((k) => FORM.fanNotes[k]?.desc ?? '');
    for (const key of MAHJONG_TDH_FAN_KEYS) {
      expect(typeof FORM.fanNotes[key]?.desc, key).toBe('string');
      expect(FORM.fanNotes[key]!.desc.trim().length, key).toBeGreaterThan(0);
    }
    expect(new Set(descs).size).toBe(MAHJONG_TDH_FAN_KEYS.length);
  });

  it('legacyTop = 归一化推倒胡默认对象的四川旧字段集合', () => {
    const expected = Object.keys(DEFAULT_TUIDAOHU_RULES)
      .filter((k) => !['preset', 'rulesVersion', 'claimWindowMs', 'tdh'].includes(k))
      .sort();
    expect([...FORM.legacyTop].sort()).toEqual(expected);
  });

  it('按描述表 defaults 组装的完整对象经真解析器往返等于默认口径', () => {
    const payload: Record<string, unknown> = {
      preset: 'tuidaohu',
      rulesVersion: FORM.defaults.rulesVersion,
    };
    for (const f of FIELDS) {
      const value = getPath(FORM.defaults, f.path);
      expect(value, `defaults 缺 ${f.path}`).not.toBeUndefined();
      setPath(payload, f.path, value);
    }
    const table = FORM.tables['tdh.fanTable']!;
    const fanDefaults = getPath(FORM.defaults, 'tdh.fanTable') as Record<string, unknown>;
    expect(fanDefaults).toBeTruthy();
    for (const key of table.keys) {
      expect(fanDefaults[key], `defaults 缺 fanTable.${key}`).not.toBeUndefined();
    }
    const tdh = payload.tdh as Record<string, unknown>;
    tdh.fanTable = Object.fromEntries(table.keys.map((k) => [k, fanDefaults[k]]));

    const parsed = parseMahjongRules(payload);
    expect(parsed.tdh).toEqual(DEFAULT_TUIDAOHU_RULES.tdh);
    expect(parsed.claimWindowMs).toBe(DEFAULT_TUIDAOHU_RULES.claimWindowMs);
    expect(parsed.rulesVersion).toBe(FORM.defaults.rulesVersion);
  });
});
