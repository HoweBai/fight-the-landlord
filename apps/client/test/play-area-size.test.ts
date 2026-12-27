/**
 * PlayArea 牌面尺寸档（2026-12-14 跑得快 4 人局；2026-12-27 起 4 人恢复 play4 四家共用档）。
 *
 * 判据：
 *  - 默认（不传 / 显式 mid）保持 `card--mid`，既有调用零变化；
 *  - `size="small"` 透传给 Hand/Card ⇒ `card--small`；
 *  - `size="play4"` 透传给 Hand/Card ⇒ `card--play4`（4 人四家出牌统一档）；
 *  - `cards: null` 根照渲染但无牌。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import PlayArea from '../src/components/PlayArea.vue';
import { makeCards } from './helpers/fake-socket';

const mounted: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

function mountArea(
  cards: ReturnType<typeof makeCards> | null = makeCards(3, 4, 5),
  size?: 'mid' | 'small' | 'play4',
) {
  const wrapper = mount(PlayArea, {
    props: size === undefined ? { cards } : { cards, size },
  });
  mounted.push(wrapper);
  return wrapper;
}

describe('PlayArea size 档', () => {
  it('默认档：card--mid，无 card--small', () => {
    const wrapper = mountArea();
    expect(wrapper.find('.table__play-area').exists()).toBe(true);
    expect(wrapper.findAll('.card')).toHaveLength(3);
    expect(wrapper.find('.card--mid').exists()).toBe(true);
    expect(wrapper.find('.card--small').exists()).toBe(false);
    expect(wrapper.find('.card--play4').exists()).toBe(false);
  });

  it('显式 size="mid" 与默认一致', () => {
    const wrapper = mountArea(makeCards(3, 4), 'mid');
    expect(wrapper.findAll('.card--mid')).toHaveLength(2);
    expect(wrapper.find('.card--small').exists()).toBe(false);
  });

  it('size="small"：card--small，无 card--mid', () => {
    const wrapper = mountArea(makeCards(3, 4, 5), 'small');
    expect(wrapper.findAll('.card--small')).toHaveLength(3);
    expect(wrapper.find('.card--mid').exists()).toBe(false);
  });

  it('size="play4"：card--play4，无 card--mid / card--small', () => {
    const wrapper = mountArea(makeCards(3, 4, 5), 'play4');
    expect(wrapper.findAll('.card--play4')).toHaveLength(3);
    expect(wrapper.find('.card--mid').exists()).toBe(false);
    expect(wrapper.find('.card--small').exists()).toBe(false);
  });

  it('cards=null：根仍渲染，无牌', () => {
    const wrapper = mountArea(null, 'small');
    expect(wrapper.find('.table__play-area').exists()).toBe(true);
    expect(wrapper.find('.card').exists()).toBe(false);
  });
});
