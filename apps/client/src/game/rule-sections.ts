/**
 * 玩法规则描述的纯解析器（仅展示层）。
 *
 * 文本约定（玩法描述的单一格式）：
 *   【段标题】
 *   正文行…
 *   · 列表项…
 *   - 明细行（紧跟上一条列表项，渲染为该列表项的缩进明细）
 *
 * 规则：
 *  - 段之间用空行（`\n\n+`）分隔；首行不是 `【标题】` 的段整段忽略（与旧行为一致）；
 *  - `·` 行 → bullet（去掉 `·` 前缀）；
 *  - `- ` 行 → 挂到前一条 bullet 的 details；前面没有 bullet 时容错为普通 text；
 *  - 其他非空行 → text。
 *
 * 纯函数、无副作用：组件只负责渲染返回的结构。
 */

export interface RuleText {
  readonly type: 'text';
  readonly content: string;
}

export interface RuleBullet {
  readonly type: 'bullet';
  readonly content: string;
  readonly details: readonly string[];
}

export type RuleLine = RuleText | RuleBullet;

export interface RuleSection {
  readonly title: string;
  readonly lines: readonly RuleLine[];
}

function parseLines(rawLines: readonly string[]): RuleLine[] {
  const lines: RuleLine[] = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('·')) {
      lines.push({
        type: 'bullet',
        content: trimmed.replace(/^·\s*/, ''),
        details: [],
      });
      continue;
    }
    if (/^-\s/.test(trimmed)) {
      const detail = trimmed.replace(/^-\s*/, '');
      const last = lines[lines.length - 1];
      if (last && last.type === 'bullet') {
        lines[lines.length - 1] = {
          ...last,
          details: [...last.details, detail],
        };
      } else {
        lines.push({ type: 'text', content: detail });
      }
      continue;
    }
    lines.push({ type: 'text', content: trimmed });
  }
  return lines;
}

export function parseRuleDescription(description: string): RuleSection[] {
  if (!description) return [];
  const sections: RuleSection[] = [];
  for (const raw of description.split(/\n\n+/)) {
    const lines = raw.split('\n').map((l) => l.trimEnd());
    if (lines.length === 0) continue;
    const titleMatch = lines[0]?.match(/^【(.+?)】$/);
    if (!titleMatch) continue;
    sections.push({
      title: titleMatch[1]!,
      lines: parseLines(lines.slice(1)),
    });
  }
  return sections;
}
