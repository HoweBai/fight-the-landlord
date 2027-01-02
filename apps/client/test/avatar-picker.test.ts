import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import AvatarPicker from '../src/components/AvatarPicker.vue';
import { AVATAR_PRESETS } from '../src/game/avatar-presets';

describe('AvatarPicker（64 宫格头像选择弹层）', () => {
  it('open=false 不渲染根；open=true 渲染 64 格，当前头像高亮', () => {
    expect(mount(AvatarPicker, { props: { open: false } }).find('.avatar-picker').exists()).toBe(false);

    const w = mount(AvatarPicker, { props: { open: true, current: 'preset_05' } });
    const items = w.findAll('.avatar-picker__item');
    expect(items).toHaveLength(64);
    expect(w.find('.avatar-picker__item--active').exists()).toBe(true);
    expect(w.find('.avatar-picker__item--active').attributes('aria-label')).toBe('头像 5');
    expect(items[0]!.find('image').attributes('src')).toContain('/static/avatars/preset_01.png');
    expect(items[63]!.find('image').attributes('src')).toContain('/static/avatars/preset_64.png');
  });

  it('点击 item emit select(id)；点遮罩 emit close；点面板不 emit close；busy 时都禁', async () => {
    const w = mount(AvatarPicker, { props: { open: true, current: '' } });
    await w.findAll('.avatar-picker__item')[2]!.trigger('click');
    expect(w.emitted('select')?.[0]).toEqual([AVATAR_PRESETS[2]]);

    await w.find('.avatar-picker__panel').trigger('click');
    expect(w.emitted('close')).toBeUndefined();

    await w.find('.avatar-picker').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);

    const busy = mount(AvatarPicker, { props: { open: true, busy: true } });
    await busy.findAll('.avatar-picker__item')[0]!.trigger('click');
    await busy.find('.avatar-picker__close').trigger('click');
    await busy.find('.avatar-picker').trigger('click');
    expect(busy.emitted('select')).toBeUndefined();
    expect(busy.emitted('close')).toBeUndefined();
  });

  it('关闭按钮 emit close；note 显示；任意时刻单根元素', async () => {
    const w = mount(AvatarPicker, { props: { open: true, note: '头像无效', title: '更换头像' } });
    expect(w.find('.avatar-picker__note').text()).toBe('头像无效');
    expect(w.find('.avatar-picker__title').text()).toBe('更换头像');
    await w.find('.avatar-picker__close').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
  });
});
