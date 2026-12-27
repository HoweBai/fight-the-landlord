import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import RuleSelect from '../src/components/RuleSelect.vue';
import { stripComments } from './helpers/source-scan';

const OPTIONS = [
  { value: 'none', label: '不转移' },
  { value: 'toEachWinner', label: '给每个赢家' },
  { value: 'split', label: '平分' },
] as const;

const base = {
  modelValue: 'none',
  options: OPTIONS,
};
const wrappers: VueWrapper[] = [];
function mountSelect(props: Record<string, unknown> = {}) {
  const w = mount(RuleSelect, { props: { ...base, ...props }, attachTo: document.body });
  wrappers.push(w);
  return w;
}

const src = readFileSync('src/components/RuleSelect.vue', 'utf8');
const code = stripComments(src);
const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

/** 源码闸（正/负对照共用）：返回问题列表。 */
function ruleSelectProblems(css: string, sourceCode: string): string[] {
  const problems: string[] = [];
  const flat = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(?:^|[\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
    return m ? m[1]!.replace(/\s+/g, ' ') : '';
  };
  const trigger = flat('.rule-select__trigger');
  if (!trigger) problems.push('missing trigger rule');
  else {
    if (!trigger.includes('box-sizing: border-box')) problems.push('trigger box-sizing');
    if (!trigger.includes('height: 44px')) problems.push('trigger height');
    if (!trigger.includes('font-size: $ftl-font-sm')) problems.push('trigger font');
    if (!trigger.includes('border: $ftl-hairline solid $ftl-color-border-control')) {
      problems.push('trigger border');
    }
    if (!trigger.includes('&::after { border: none;')) problems.push('trigger ::after');
  }
  const option = flat('.rule-select__option');
  if (!option) problems.push('missing option rule');
  else if (!option.includes('&::after { border: none;')) problems.push('option ::after');
  if (/(?:^|[^\d])1px\b/.test(css)) problems.push('bare 1px');
  if (/#[0-9a-fA-F]{3,8}\b/.test(css)) problems.push('bare hex');
  if (/position:\s*(?:absolute|fixed)/.test(css)) problems.push('absolute/fixed positioning');
  if (/\banimation\b|@keyframes/.test(css)) problems.push('animation');
  if (/setTimeout|setInterval/.test(sourceCode)) problems.push('timer');
  if (/<select\b/.test(sourceCode)) problems.push('native select');
  for (const lh of css.matchAll(/line-height:\s*([^;]+);/g)) {
    if (!/^-?[\d.]+$/.test(lh[1]!.trim())) problems.push(`line-height unit: ${lh[1]}`);
  }
  return problems;
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
});

describe('RuleSelect（好友房规则下拉）', () => {
  it('渲染当前 label、data 属性与 aria；闭合态不渲染选项', () => {
    const w = mountSelect({ field: 'gangTransfer' });
    expect(w.find('.rule-select__value').text()).toBe('不转移');
    expect(w.attributes('data-field')).toBe('gangTransfer');
    expect(w.attributes('data-value')).toBe('none');
    expect(w.attributes('aria-disabled')).toBe('false');
    const trigger = w.find('.rule-select__trigger');
    expect(trigger.attributes('role')).toBe('combobox');
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(trigger.attributes('aria-haspopup')).toBe('listbox');
    expect(w.find('.rule-select__menu').exists()).toBe(false);
    expect(w.find('[data-option]').exists()).toBe(false);
  });

  it('modelValue 不在 options 中时显示原始值兜底', () => {
    const w = mountSelect({ modelValue: 'legacy-mode' });
    expect(w.find('.rule-select__value').text()).toBe('legacy-mode');
  });

  it('点击 trigger 展开；点选项 emit 新值并收起；同值仅收起不 emit', async () => {
    const w = mountSelect();
    await w.find('.rule-select__trigger').trigger('click');
    expect(w.find('.rule-select__trigger').attributes('aria-expanded')).toBe('true');
    const options = w.findAll('.rule-select__option');
    expect(options.map((o) => o.text())).toEqual(['不转移', '给每个赢家', '平分']);
    expect(options[0]!.attributes('aria-selected')).toBe('true');
    expect(options[1]!.attributes('aria-selected')).toBe('false');
    await w.find('[data-option="split"]').trigger('click');
    expect(w.emitted('update:modelValue')).toEqual([['split']]);
    expect(w.find('.rule-select__menu').exists()).toBe(false);
    expect(w.find('.rule-select__trigger').attributes('aria-expanded')).toBe('false');

    const same = mountSelect();
    await same.find('.rule-select__trigger').trigger('click');
    await same.find('[data-option="none"]').trigger('click');
    expect(same.emitted('update:modelValue')).toBeUndefined();
    expect(same.find('.rule-select__menu').exists()).toBe(false);
  });

  it('键盘 Enter/Space 切换；Escape 关闭', async () => {
    const w = mountSelect();
    await w.find('.rule-select__trigger').trigger('keydown.enter');
    expect(w.find('.rule-select__menu').exists()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    expect(w.find('.rule-select__menu').exists()).toBe(false);
    await w.find('.rule-select__trigger').trigger('keydown.space');
    expect(w.find('.rule-select__menu').exists()).toBe(true);
  });

  it('disabled：aria-disabled/trigger disabled、点击不展开；disabled 变 true 关闭已展开菜单', async () => {
    const w = mountSelect({ disabled: true });
    expect(w.attributes('aria-disabled')).toBe('true');
    expect(w.find('.rule-select__trigger').attributes('disabled')).toBeDefined();
    await w.find('.rule-select__trigger').trigger('click');
    expect(w.find('.rule-select__menu').exists()).toBe(false);
    expect(w.emitted('update:modelValue')).toBeUndefined();

    const opened = mountSelect();
    await opened.find('.rule-select__trigger').trigger('click');
    expect(opened.find('.rule-select__menu').exists()).toBe(true);
    await opened.setProps({ disabled: true });
    await nextTick();
    expect(opened.find('.rule-select__menu').exists()).toBe(false);
  });

  it('外部点击关闭；多个下拉同时只开一个（含键盘打开）；卸载移除监听', async () => {
    const a = mountSelect({ field: 'a' });
    const b = mountSelect({ field: 'b' });
    await a.find('.rule-select__trigger').trigger('click');
    expect(a.find('.rule-select__menu').exists()).toBe(true);
    // 点另一个触发器的文字(节点不在 a 内) → activeClose 单开
    await b.find('.rule-select__trigger').trigger('keydown.enter');
    expect(b.find('.rule-select__menu').exists()).toBe(true);
    expect(a.find('.rule-select__menu').exists()).toBe(false);
    // capture 外部点击关闭
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextTick();
    expect(b.find('.rule-select__menu').exists()).toBe(false);

    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const c = mountSelect();
    await c.find('.rule-select__trigger').trigger('click');
    const clickAdd = addSpy.mock.calls.find((call) => call[0] === 'click');
    expect(clickAdd, '打开时必须注册 document capture click').toBeDefined();
    expect(clickAdd![2]).toBe(true);
    c.unmount();
    wrappers.pop();
    const clickRemove = removeSpy.mock.calls.find((call) => call[0] === 'click');
    expect(clickRemove, '卸载/关闭时移除同一 handler').toBeDefined();
    expect(clickRemove![1]).toBe(clickAdd![1]);
    expect(clickRemove![2]).toBe(true);
  });

  it('源码闸：token/尺寸/无原生 select/无裸 1px/hex/无动画定时器/无绝对定位；负对照可判别', () => {
    expect(ruleSelectProblems(style, code)).toEqual([]);
    expect(ruleSelectProblems(style.replace('height: 44px;', 'height: 30px;'), code)).toContain(
      'trigger height',
    );
    expect(ruleSelectProblems(style.replace('position: relative;', ''), code + '')).toEqual([]);
    expect(
      ruleSelectProblems(style + '\n.rule-select__menu { position: absolute; }', code),
    ).toContain('absolute/fixed positioning');
    expect(ruleSelectProblems(style + '\n.x { color: #fff; }', code)).toContain('bare hex');
    expect(ruleSelectProblems(style + '\n.x { border: 1px solid $ftl-color-text; }', code)).toContain(
      'bare 1px',
    );
    expect(ruleSelectProblems(style, code + '<select />')).toContain('native select');
    expect(ruleSelectProblems(style + '\n@keyframes x { from {} }', code)).toContain('animation');
    expect(ruleSelectProblems(style, code + 'setTimeout(fn, 1)')).toContain('timer');
    expect(code).not.toContain('v-html');
  });
});
