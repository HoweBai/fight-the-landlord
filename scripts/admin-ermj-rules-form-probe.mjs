#!/usr/bin/env node
/**
 * 二人麻将规则结构化表单探针（2026-12-28）。
 * 校验 admin/app.js 的 ERMJ_RULES_FORM 与 protocol 解析器行为一致（默认值/范围/增删字段），
 * 并确认无 JSON 原值编辑器。运行：node scripts/admin-ermj-rules-form-probe.mjs（仓库根）。
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
const proto = require(join(ROOT, 'packages/protocol/dist/index.js'));
const app = readFileSync(join(ROOT, 'admin/app.js'), 'utf8');

const failures = [];
const ok = (cond, label) => {
  if (cond) console.log(`✓ ${label}`);
  else {
    failures.push(label);
    console.log(`✗ ${label}`);
  }
};

function extractLiteral(source, name, opener = '{', closer = '}') {
  const marker = `const ${name} = `;
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`missing ${name}`);
  const open = source.indexOf(opener, start + marker.length);
  let depth = 0;
  let quote = '';
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === opener) depth += 1;
    else if (ch === closer) {
      depth -= 1;
      if (depth === 0) return new Function(`return (${source.slice(open, i + 1)})`)();
    }
  }
  throw new Error(`unclosed ${name}`);
}

const FORM = extractLiteral(app, 'ERMJ_RULES_FORM');
const SUBTABS = extractLiteral(app, 'ERMJ_RULE_SUBTABS', '[', ']');
const fields = FORM.groups.flatMap((g) => g.fields ?? []);
ok(fields.length === 13, `ERMJ_RULES_FORM 13 控件（实测 ${fields.length}）`);
ok(SUBTABS.length === 3, `ERMJ_RULE_SUBTABS 3 子页签（实测 ${SUBTABS.length}）`);
ok(
  app.includes('function buildErmjRulesEditor(body, ctx, key)') &&
    !app.includes('function buildErmjRulesJsonEditor'),
  '结构化编辑器存在且无 JSON 编辑器',
);

const defaults = {
  preset: 'ermj',
  rulesVersion: 1,
  claimWindowMs: FORM.defaults.claimWindowMs,
  ermj: FORM.defaults.ermj,
};
let parsed;
try {
  parsed = proto.parseMahjongRules(defaults);
  ok(JSON.stringify(parsed.ermj) === JSON.stringify(proto.DEFAULT_ERMJ_RULES_INPUT.ermj), '默认值与协议一致');
} catch (err) {
  ok(false, `默认值解析失败：${String(err)}`);
}

function buildPayload(values) {
  const out = { preset: 'ermj', rulesVersion: 1, claimWindowMs: values.claimWindowMs, ermj: {} };
  for (const f of fields) {
    if (f.path === 'claimWindowMs') continue;
    const segs = f.path.slice(5).split('.');
    let cur = out.ermj;
    for (let i = 0; i < segs.length - 1; i += 1) {
      cur[segs[i]] = cur[segs[i]] ?? {};
      cur = cur[segs[i]];
    }
    cur[segs[segs.length - 1]] = values[f.path];
  }
  return out;
}
const base = { claimWindowMs: FORM.defaults.claimWindowMs };
for (const f of fields) {
  if (f.path === 'claimWindowMs') continue;
  let cur = FORM.defaults.ermj;
  for (const seg of f.path.slice(5).split('.')) cur = cur[seg];
  base[f.path] = cur;
}
for (const f of fields) {
  if (f.type === 'bool') continue;
  let okIn = true;
  try {
    proto.parseMahjongRules(buildPayload({ ...base, [f.path]: f.min }));
    proto.parseMahjongRules(buildPayload({ ...base, [f.path]: f.max }));
  } catch {
    okIn = false;
  }
  let okOut = false;
  try {
    proto.parseMahjongRules(buildPayload({ ...base, [f.path]: f.min - 1 }));
  } catch {
    okOut = true;
  }
  ok(okIn && okOut, `${f.path} 范围与协议解析等价 [${f.min}, ${f.max}]`);
}

if (failures.length > 0) {
  console.error(`ermj rules form probe: ${failures.length} FAILED`);
  process.exit(1);
}
console.log('ermj rules form probe: all checks passed');
