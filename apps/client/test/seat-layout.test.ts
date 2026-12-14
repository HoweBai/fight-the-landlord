/**
 * Seat.vue 的 `layout` 档位（2026-12-14 跑得快 2 人顶座）。
 *
 * 判据：
 *  - 默认档（缺省 / `layout="default"`）保持既有 `.seat__stack > .seat__column + .seat__count-tile`；
 *  - `layout="horizontal"` 渲染 `.seat--horizontal` + `.seat__hero`，头像槽 / 信息列 / 剩余牌数三件齐全；
 *  - 金币/底分互斥、托管徽标、报单预警、活跃态在水平档均保留。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import Seat from '../src/components/Seat.vue';

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();
const mounted: VueWrapper[] = [];

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

function mountSeat(over: Record<string, unknown> = {}) {
  const wrapper = mount(Seat, {
    props: {
      seat: 1,
      name: '甲',
      cardCount: 16,
      isLandlord: false,
      isActive: false,
      ...over,
    },
  });
  mounted.push(wrapper);
  return wrapper;
}

describe('Seat layout 档位', () => {
  it('默认档：缺省 layout 保持 .seat__stack 结构', () => {
    const wrapper = mountSeat({ balance: 12345, baseScore: 15 });

    expect(wrapper.find('.seat--horizontal').exists()).toBe(false);
    expect(wrapper.find('.seat__stack').exists()).toBe(true);
    expect(wrapper.find('.seat__column').exists()).toBe(true);
    expect(wrapper.find('.seat__hero').exists()).toBe(false);
    expect(flat(wrapper.find('.seat__name').text())).toBe('甲');
    expect(flat(wrapper.find('.seat__count-tile').text())).toBe('16');
    expect(flat(wrapper.find('.seat__coin-value').text())).toBe('12345');
    expect(wrapper.find('.seat__score').exists()).toBe(false);
  });

  it('default 档显式传入与缺省行为一致', () => {
    const wrapper = mountSeat({ layout: 'default', balance: 12345 });

    expect(wrapper.find('.seat__stack').exists()).toBe(true);
    expect(wrapper.find('.seat__hero').exists()).toBe(false);
    expect(wrapper.find('.seat--horizontal').exists()).toBe(false);
  });

  it('默认档无余额但有底分 ⇒ 显示底分占位、不渲染金币位', () => {
    const wrapper = mountSeat({ balance: null, baseScore: 15 });

    expect(flat(wrapper.find('.seat__score-value').text())).toBe('底分 15');
    expect(wrapper.find('.seat__coin').exists()).toBe(false);
  });

  it('size=me 传 layout=horizontal 不挂水平档类（仅对手档生效）', () => {
    const wrapper = mountSeat({ size: 'me', layout: 'horizontal' });

    expect(wrapper.find('.seat--horizontal').exists()).toBe(false);
    expect(wrapper.find('.seat__hero').exists()).toBe(false);
  });

  it('水平档金币：头像槽 + 信息列 + 剩余牌数徽章', () => {
    const wrapper = mountSeat({
      layout: 'horizontal',
      balance: 12345,
      baseScore: 15,
    });

    expect(wrapper.find('.seat--horizontal').exists()).toBe(true);
    expect(wrapper.find('.seat__hero').exists()).toBe(true);
    expect(wrapper.find('.seat__hero > .seat__avatar-slot').exists()).toBe(true);
    expect(
      flat(wrapper.find('.seat__hero > .seat__hero-meta .seat__name').text()),
    ).toBe('甲');
    expect(flat(wrapper.find('.seat--horizontal .seat__count-tile').text())).toBe('16');
    expect(flat(wrapper.find('.seat__hero .seat__coin-value').text())).toBe('12345');
    expect(wrapper.find('.seat__score').exists()).toBe(false);
    expect(wrapper.find('.seat__stack').exists()).toBe(false);
    expect(wrapper.find('.seat__column').exists()).toBe(false);
  });

  it('水平档底分：无 balance 时显示底分占位，不渲染金币位', () => {
    const wrapper = mountSeat({
      layout: 'horizontal',
      balance: null,
      baseScore: 15,
    });

    expect(flat(wrapper.find('.seat__hero .seat__score-value').text())).toBe('底分 15');
    expect(wrapper.find('.seat__coin').exists()).toBe(false);
  });

  it('水平档无余额且 baseScore=0 ⇒ 信息列只有昵称', () => {
    const wrapper = mountSeat({
      layout: 'horizontal',
      balance: null,
      baseScore: 0,
    });

    expect(wrapper.find('.seat__hero .seat__name').exists()).toBe(true);
    expect(wrapper.find('.seat__coin').exists()).toBe(false);
    expect(wrapper.find('.seat__score').exists()).toBe(false);
  });

  it('水平档托管 / 报单预警 / 活跃态保留', () => {
    const wrapper = mountSeat({
      layout: 'horizontal',
      balance: null,
      trustee: true,
      cardCount: 1,
      isActive: true,
    });

    expect(flat(wrapper.find('.seat__hero .seat__trustee').text())).toBe('托管中');
    expect(wrapper.find('.seat__count-tile--warn').exists()).toBe(true);
    expect(wrapper.find('.seat--active').exists()).toBe(true);
  });
});
