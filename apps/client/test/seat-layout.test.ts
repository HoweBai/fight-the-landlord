/**
 * Seat.vue 的 `layout` 档位（2026-12-14：跑得快 2 人 horizontal / 4 人 compact）。
 *
 * 判据：
 *  - 默认档（缺省 / `layout="default"`）保持既有 `.seat__stack > .seat__column + .seat__count-tile`；
 *  - `layout="horizontal"`（2 人顶座）与 `layout="compact"`（4 人三座）共用 `.seat__hero` 结构
 *    与 `.seat--hero` 根类；水平档保留 `.seat--horizontal`，紧凑档用 `.seat--compact`；
 *  - `mirror` 在 hero 档通过 `.seat--hero.seat--right` 镜像；`size="me"` 不挂 `seat--hero/--compact`；
 *  - 金币/底分互斥、托管徽标、报单预警、活跃态在两种档位都保留；
 *  - 源码级闸：共享样式前缀为 `.seat--opponent.seat--hero`、不再残留 `.seat--opponent.seat--horizontal`。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import Seat from '../src/components/Seat.vue';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import { avatarToneOf } from '../src/game/avatar';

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
    expect(wrapper.find('.seat--compact').exists()).toBe(false);
    expect(wrapper.find('.seat--hero').exists()).toBe(false);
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
    expect(wrapper.find('.seat--compact').exists()).toBe(false);
    expect(wrapper.find('.seat--hero').exists()).toBe(false);
  });

  it('默认档无余额但有底分 ⇒ 显示底分占位、不渲染金币位', () => {
    const wrapper = mountSeat({ balance: null, baseScore: 15 });

    expect(flat(wrapper.find('.seat__score-value').text())).toBe('底分 15');
    expect(wrapper.find('.seat__coin').exists()).toBe(false);
  });

  it('size=me 传 layout=horizontal/compact 不挂 hero 类（仅对手档生效）', () => {
    const horizontal = mountSeat({ size: 'me', layout: 'horizontal' });
    expect(horizontal.find('.seat--horizontal').exists()).toBe(false);
    expect(horizontal.find('.seat--hero').exists()).toBe(false);
    expect(horizontal.find('.seat__hero').exists()).toBe(false);

    const compact = mountSeat({ size: 'me', layout: 'compact' });
    expect(compact.find('.seat--compact').exists()).toBe(false);
    expect(compact.find('.seat--hero').exists()).toBe(false);
    expect(compact.find('.seat__hero').exists()).toBe(false);
  });

  it('水平档金币：头像槽 + 信息列 + 剩余牌数徽章', () => {
    const wrapper = mountSeat({
      layout: 'horizontal',
      balance: 12345,
      baseScore: 15,
    });

    expect(wrapper.find('.seat--horizontal').exists()).toBe(true);
    expect(wrapper.find('.seat--hero').exists()).toBe(true);
    expect(wrapper.find('.seat--compact').exists()).toBe(false);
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

  it('compact 档：紧凑 hero 结构（无 stack/column，无 horizontal 类）', () => {
    const wrapper = mountSeat({
      layout: 'compact',
      balance: 12345,
      baseScore: 15,
    });

    expect(wrapper.find('.seat--compact').exists()).toBe(true);
    expect(wrapper.find('.seat--hero').exists()).toBe(true);
    expect(wrapper.find('.seat--horizontal').exists()).toBe(false);
    expect(wrapper.find('.seat__hero').exists()).toBe(true);
    expect(wrapper.find('.seat__stack').exists()).toBe(false);
    expect(wrapper.find('.seat__column').exists()).toBe(false);
    expect(flat(wrapper.find('.seat__hero .seat__name').text())).toBe('甲');
    expect(flat(wrapper.find('.seat__hero .seat__count-tile').text())).toBe('16');
    expect(flat(wrapper.find('.seat__hero .seat__coin-value').text())).toBe('12345');
    expect(wrapper.find('.seat__score').exists()).toBe(false);
  });

  it('compact 档底分：balance=null 且 baseScore>0 ⇒ 底分占位、无金币', () => {
    const wrapper = mountSeat({ layout: 'compact', balance: null, baseScore: 15 });
    expect(flat(wrapper.find('.seat__hero .seat__score-value').text())).toBe('底分 15');
    expect(wrapper.find('.seat__coin').exists()).toBe(false);
  });

  it('compact 档托管 / 报单预警 / 活跃 / 长昵称', () => {
    const longName = '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸';
    const wrapper = mountSeat({
      layout: 'compact',
      name: longName,
      balance: null,
      trustee: true,
      cardCount: 1,
      isActive: true,
    });

    expect(flat(wrapper.find('.seat__hero .seat__trustee').text())).toBe('托管中');
    expect(wrapper.find('.seat__count-tile--warn').exists()).toBe(true);
    expect(wrapper.find('.seat--active').exists()).toBe(true);
    expect(flat(wrapper.find('.seat__hero .seat__name').text())).toBe(longName);
  });

  it('compact + mirror ⇒ 根保留 seat--right 镜像语义', () => {
    const wrapper = mountSeat({ layout: 'compact', mirror: true });
    expect(wrapper.find('.seat--compact').exists()).toBe(true);
    expect(wrapper.find('.seat--hero').exists()).toBe(true);
    expect(wrapper.find('.seat--right').exists()).toBe(true);
  });

  it('avatarMode=identity：对手/我都显首字 + tone 类（无 default.png）；默认 role 仍显角色图', () => {
    const opp = mountSeat({ avatarMode: 'identity', name: '就是' });
    expect(opp.find('.seat--identity').exists()).toBe(true);
    expect(opp.find('.seat__avatar-img').exists()).toBe(false);
    expect(flat(opp.find('.seat__avatar-initial').text())).toBe('就');
    expect(opp.classes()).toContain(`ftl-avatar-tone-${avatarToneOf('就是')}`);

    const me = mountSeat({ avatarMode: 'identity', size: 'me' });
    expect(me.find('.seat--identity').exists()).toBe(true);
    expect(me.find('.seat__avatar-img').exists(), '我：不再渲染 default.png 图片').toBe(false);
    expect(flat(me.find('.seat__avatar-initial').text())).toBe('甲');
    expect(me.classes()).toContain(`ftl-avatar-tone-${avatarToneOf('甲')}`);

    const role = mountSeat({});
    expect(role.find('.seat--identity').exists()).toBe(false);
    expect(role.find('.seat__avatar-img').exists()).toBe(true);
    expect(role.find('.seat__avatar-img').attributes('src')).toContain('av/');
  });

  it('identity 三分支（hero/horizontal、compact、part=all）均带 tone 类与首字；role 仍 av/ 图', () => {
    const hero = mountSeat({ layout: 'horizontal', avatarMode: 'identity', name: '乙' });
    expect(hero.find('.seat__hero .seat__avatar').exists()).toBe(true);
    expect(hero.classes()).toContain(`ftl-avatar-tone-${avatarToneOf('乙')}`);
    expect(flat(hero.find('.seat__avatar-initial').text())).toBe('乙');
    expect(hero.find('.seat__avatar-img').exists()).toBe(false);

    const compact = mountSeat({ layout: 'compact', avatarMode: 'identity', name: '丙' });
    expect(compact.classes()).toContain(`ftl-avatar-tone-${avatarToneOf('丙')}`);
    expect(compact.find('.seat__avatar-img').exists()).toBe(false);

    const all = mountSeat({ part: 'all', avatarMode: 'identity', name: '丁' });
    expect(all.classes()).toContain(`ftl-avatar-tone-${avatarToneOf('丁')}`);
    expect(all.find('.seat__avatar-img').exists()).toBe(false);

    const role = mountSeat({ layout: 'compact', name: '戊' });
    expect(role.find('.seat__avatar-img').attributes('src')).toContain('av/');
  });

  it('源码级：Seat hero 共享前缀/compact 尺寸/镜像/托管镜像规则存在', () => {
    const seat = collectSourceFiles().find((f) => f.path === 'src/components/Seat.vue');
    expect(seat, '源码扫描器必须真的读到 Seat.vue').toBeDefined();
    const code = stripComments(seat!.content);
    expect(code).toMatch(/\.seat--opponent\.seat--hero\b/);
    expect(code).not.toMatch(/\.seat--opponent\.seat--horizontal\b/);
    expect(code).toMatch(/\.seat--opponent\.seat--compact \.seat__avatar-slot[\s\S]*?width:\s*80px/);
    expect(code).toMatch(/\.seat--opponent\.seat--compact \.seat__hero-meta\s*\{[^}]*min-width:\s*120px[^}]*max-width:\s*160px/);
    expect(code).toMatch(/\.seat--opponent\.seat--hero\.seat--right \.seat__hero\s*\{[^}]*flex-direction:\s*row-reverse/);
    expect(code).toMatch(/\.seat--opponent\.seat--hero\.seat--right \.seat__trustee\s*\{[^}]*align-self:\s*flex-end/);
  });
});
