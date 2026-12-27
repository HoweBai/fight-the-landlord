import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import RuleCheckbox from '../src/components/RuleCheckbox.vue';
import { stripComments } from './helpers/source-scan';

const base = { modelValue: false };
function mountCheck(props: Record<string, unknown> = {}) {
  return mount(RuleCheckbox, { props: { ...base, ...props } });
}
const src = readFileSync('src/components/RuleCheckbox.vue', 'utf8');
const code = stripComments(src);
const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

describe('RuleCheckbox（好友房规则勾选项）', () => {
  it('默认：role=checkbox / aria 状态 / tabindex / data-field / slot 文案', () => {
    const w = mount(RuleCheckbox, { props: { ...base, field: 'foo' }, slots: { default: '炸弹翻倍' } });
    expect(w.attributes('role')).toBe('checkbox');
    expect(w.attributes('aria-checked')).toBe('false');
    expect(w.attributes('aria-disabled')).toBe('false');
    expect(w.attributes('tabindex')).toBe('0');
    expect(w.attributes('data-field')).toBe('foo');
    expect(w.text()).toBe('炸弹翻倍');
    expect(w.classes()).not.toContain('rule-check--on');
    expect(w.find('.rule-check__tick').exists()).toBe(false);
    expect(mountCheck().attributes('data-field')).toBeUndefined();
  });

  it('modelValue=true：aria-checked=true、on 类、显示对勾', () => {
    const w = mountCheck({ modelValue: true });
    expect(w.attributes('aria-checked')).toBe('true');
    expect(w.classes()).toContain('rule-check--on');
    expect(w.find('.rule-check__tick').exists()).toBe(true);
  });

  it('click 与 Enter/Space 切换：emit update:modelValue 取反', async () => {
    const w = mountCheck();
    await w.trigger('click');
    expect(w.emitted('update:modelValue')).toEqual([[true]]);
    const on = mountCheck({ modelValue: true });
    await on.trigger('click');
    expect(on.emitted('update:modelValue')).toEqual([[false]]);
    const kb = mountCheck();
    await kb.trigger('keydown.enter');
    await kb.trigger('keydown.space');
    expect(kb.emitted('update:modelValue')).toEqual([[true], [true]]);
  });

  it('disabled：aria-disabled=true、tabindex=-1、click/键盘不 emit', async () => {
    const w = mountCheck({ disabled: true });
    expect(w.attributes('aria-disabled')).toBe('true');
    expect(w.attributes('tabindex')).toBe('-1');
    expect(w.classes()).toContain('rule-check--disabled');
    await w.trigger('click');
    await w.trigger('keydown.enter');
    await w.trigger('keydown.space');
    expect(w.emitted('update:modelValue')).toBeUndefined();
  });

  it('源码闸：非 input 控件、无 appearance/裸 1px/裸 hex/计时器；24px 框与 44px 行高', () => {
    expect(code).not.toMatch(/<input\b/);
    expect(code).not.toContain('appearance');
    expect(code).not.toMatch(/setTimeout|setInterval/);
    expect(code).toContain('role="checkbox"');
    expect(code).toContain('aria-checked');
    expect(code).toContain('aria-disabled');
    expect(code).toMatch(/@keydown\.enter/);
    expect(code).toMatch(/@keydown\.space/);
    expect(style).toContain('min-height: 44px');
    expect(style).toContain('width: 24px');
    expect(style).toContain('height: 24px');
    expect(style).toMatch(/\$ftl-color-gold(?![-\w])/);
    expect(style).toMatch(/border:\s*\$ftl-hairline solid \$ftl-color-gold;/);
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
    }
    const lhAll = [...style.matchAll(/line-height:\s*([^;]+);/g)];
    expect(lhAll.length).toBeGreaterThan(0);
    for (const m of lhAll) expect(m[1]!.trim()).toMatch(/^-?[\d.]+$/);
  });
});
