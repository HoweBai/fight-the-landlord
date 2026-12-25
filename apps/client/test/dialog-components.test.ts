/** T3 新弹层：确认 / 设置 / 舞台 day 模式。 */
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import GameConfirmDialog from '../src/components/GameConfirmDialog.vue';
import SettingsDialog from '../src/components/SettingsDialog.vue';
import LegalDocumentDialog from '../src/components/LegalDocumentDialog.vue';
import LandscapeStage from '../src/components/LandscapeStage.vue';

describe('GameConfirmDialog', () => {
  it('标题/正文/按钮与 confirm/cancel 事件；遮罩点击取消、面板点击不取消', async () => {
    const w = mount(GameConfirmDialog, { props: { title: '退出本局', message: '确定退出？', confirmText: '退出', danger: true } });
    expect(w.text()).toContain('退出本局');
    expect(w.find('.confirm__btn--danger').exists()).toBe(true);
    await w.find('.confirm__panel').trigger('click');
    expect(w.emitted('cancel')).toBeUndefined();
    await w.find('.confirm__btn--primary').trigger('click');
    expect(w.emitted('confirm')).toHaveLength(1);
    await w.find('.confirm').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
  });
});

describe('SettingsDialog', () => {
  it('开关/音量/协议入口 emit 语义正确', async () => {
    const w = mount(SettingsDialog, { props: { musicOn: true, sfxOn: false, hapticsOn: true, volume: 0.5 } });
    const switches = w.findAll('.settings__switch');
    expect(switches).toHaveLength(3);
    await switches[0]!.trigger('click');
    expect(w.emitted('music')).toEqual([[false]]);
    await switches[1]!.trigger('click');
    expect(w.emitted('sfx')).toEqual([[true]]);
    await switches[2]!.trigger('click');
    expect(w.emitted('haptics')).toEqual([[false]]);
    const steps = w.findAll('.settings__step');
    await steps[0]!.trigger('click');
    expect(w.emitted('volume')).toEqual([[0.25]]);
    await steps[1]!.trigger('click');
    expect(w.emitted('volume')).toEqual([[0.25], [0.75]]);
    const links = w.findAll('.settings__link');
    await links[0]!.trigger('click');
    expect(w.emitted('openLegal')).toEqual([['terms']]);
    await links[1]!.trigger('click');
    expect(w.emitted('openLegal')).toEqual([['terms'], ['privacy']]);
    await w.find('.settings').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
  });
});

describe('LegalDocumentDialog', () => {
  it('按 doc 渲染对应标题与章节；关闭 emit', async () => {
    const w = mount(LegalDocumentDialog, { props: { doc: 'privacy' } });
    expect(w.find('.legal__title').text()).toBe('隐私政策');
    expect(w.findAll('.legal__section').length).toBeGreaterThan(2);
    await w.find('.legal__close').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
  });
});

describe('LandscapeStage tone', () => {
  it('day 模式加 stage--day 类（默认即 day）；显式 night 不加', () => {
    const byDefault = mount(LandscapeStage);
    expect(byDefault.find('.stage').classes()).toContain('stage--day');
    const night = mount(LandscapeStage, { props: { tone: 'night' } });
    expect(night.find('.stage').classes()).not.toContain('stage--day');
  });
});
