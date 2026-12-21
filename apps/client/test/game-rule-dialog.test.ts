/**
 * Task 4：共享玩法规则弹层组件（GameRuleDialog.vue）。
 *
 * 判据：
 *  ① `prefix` 决定锚点类前缀（lobby → `.lobby__rule-*`，game → `.game__rule-*`），
 *     保留既有 `.lobby__rule-*` 契约；
 *  ② 遮罩裸 click 关闭、面板点击不关闭、关闭按钮 emit close 恰一次；
 *  ③ 无效 modeKey 不渲染（防死弹层）；
 *  ④ 组件位于 src/components/** 且渲染 `class="btn"` ⇒ 样式自持：剥注释后的 `<style>` 必须
 *     含 `@include ftl-btn` 与 `.rule-close` 的小号/透明底声明（不依赖父页 scoped 样式）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  mahjongRulesClientView,
} from '@fight-the-landlord/protocol';
import GameRuleDialog from '../src/components/GameRuleDialog.vue';
import { useGameStore } from '../src/stores/game';
import { FAILSAFE_CLIENT_CONFIG } from '../src/composables/useClientConfig';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

let pinia: ReturnType<typeof createPinia>;
const wrappers: VueWrapper[] = [];

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
});

function mountDialog(props: { modeKey: string; prefix: 'lobby' | 'game' }) {
  const wrapper = mount(GameRuleDialog, { props, global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return wrapper;
}

describe('Task 4：共享规则弹层组件', () => {
  it('prefix=lobby：锚点/标题/正文正确；遮罩与关闭按钮 emit close，面板点击不关闭', async () => {
    const wrapper = mountDialog({ modeKey: 'doudizhu', prefix: 'lobby' });
    expect(wrapper.find('.lobby__rule-dialog').exists()).toBe(true);
    expect(wrapper.find('.lobby__rule-title').text()).toContain('斗地主 玩法介绍');
    expect(wrapper.find('.lobby__rule-body').text()).toContain('王炸');

    await wrapper.find('.lobby__rule-dialog').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);

    await wrapper.find('.rule-panel').trigger('click');
    expect(wrapper.emitted('close'), '面板内点击不关闭').toHaveLength(1);

    await wrapper.find('.lobby__rule-close').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('prefix=game + 麻将变体：使用 game 锚点并显示对应变体规则', () => {
    const wrapper = mountDialog({ modeKey: 'mahjong:xlch', prefix: 'game' });
    expect(wrapper.find('.game__rule-dialog').exists()).toBe(true);
    expect(wrapper.find('.lobby__rule-dialog').exists()).toBe(false);
    expect(wrapper.find('.game__rule-title').text()).toContain('四川麻将·血流成河 玩法介绍');
    expect(wrapper.find('.game__rule-body').text()).toContain('胡牌后不离场');
  });

  it('红中变体：静态回退显示 112 张/红中与血战或血流；动态读取 hz 配置状态', () => {
    const xzddStatic = mountDialog({ modeKey: 'mahjong:xzdd_hz', prefix: 'lobby' });
    const xzddStaticText = xzddStatic.find('.lobby__rule-body').text();
    expect(xzddStaticText).toContain('112 张');
    expect(xzddStaticText).toContain('红中');
    expect(xzddStaticText).toContain('血战到底');

    const xlchStatic = mountDialog({ modeKey: 'mahjong:xlch_hz', prefix: 'lobby' });
    const xlchStaticText = xlchStatic.find('.lobby__rule-body').text();
    expect(xlchStaticText).toContain('112 张');
    expect(xlchStaticText).toContain('红中');
    expect(xlchStaticText).toContain('血流成河');

    const store = useGameStore();
    const baseView = mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES);
    store.setMahjongRules('xzdd_hz', baseView);
    const off = mountDialog({ modeKey: 'mahjong:xzdd_hz', prefix: 'lobby' });
    const offText = off.find('.lobby__rule-body').text();
    expect(offText).toContain('红中规则');
    expect(offText).toContain('112 张');
    expect(offText).toContain('带红中：不可参与换三张');
    expect(offText).not.toContain('带红中：可参与换三张');

    const onView = {
      ...baseView,
      hz: {
        ...baseView.hz!,
        hongzhong: { ...baseView.hz!.hongzhong, exchangeable: true },
      },
    };
    store.setMahjongRules('xzdd_hz', onView);
    const on = mountDialog({ modeKey: 'mahjong:xzdd_hz', prefix: 'lobby' });
    const onText = on.find('.lobby__rule-body').text();
    expect(onText).toContain('带红中：可参与换三张');
    expect(onText).not.toContain('带红中：不可参与换三张');
  });


  it('换三张大厅选项：规则弹层按当前选择覆盖显示（开/关）', async () => {
    const store = useGameStore();
    const rules = mahjongRulesClientView({
      ...DEFAULT_CHENGDU_HZ_RULES,
      preset: 'chengdu' as never,
    });
    const chengdu = { ...rules };
    store.setMahjongRules('xzdd', chengdu);
    store.setClientConfig({
      ...FAILSAFE_CLIENT_CONFIG,
      games: {
        mahjong: {
          enabled: true,
          supportedPlayerCounts: [4],
          defaultPlayerCount: 4,
          baseScoreLevels: [{ name: '场', baseScore: 15 }],
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          entryMultiplier: 10,
          mahjongRules: chengdu,
          variants: {
            xzdd: {
              enabled: true,
              entryMultiplier: 10,
              baseScoreLevels: [{ name: '场', baseScore: 15 }],
              freeRoomEnabled: true,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              exchangeThreeSelectable: true,
              mahjongRules: chengdu,
            },
          },
        },
      },
      mahjongRules: chengdu,
      mahjongRulesByVariant: { xzdd: chengdu },
    });
    store.setMahjongExchangeThree('xzdd', false);
    const wrapper = mountDialog({ modeKey: 'mahjong:xzdd', prefix: 'lobby' });
    const text = wrapper.find('.lobby__rule-body').text();
    expect(text).toContain('换三张：关');
    expect(text).not.toContain('换三张：开');
    store.setMahjongExchangeThree('xzdd', true);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.lobby__rule-body').text()).toContain('换三张：开');
  });
  it('无效 modeKey ⇒ 不渲染根节点', () => {
    const wrapper = mountDialog({ modeKey: 'nope', prefix: 'lobby' });
    expect(wrapper.find('.rule-dialog').exists()).toBe(false);
  });

  it('源码级：组件样式自持（@include ftl-btn + 小号透明关闭按钮），剥离注释后断言', () => {
    const component = collectSourceFiles().find(
      (f) => f.path === 'src/components/GameRuleDialog.vue',
    );
    expect(component, 'GameRuleDialog.vue 必须存在').toBeDefined();
    const code = stripComments(component!.content);
    const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(style).toMatch(/@include\s+ftl-btn\s*;/);
    const closeBlock = /\.rule-close\s*\{([^}]*)\}/.exec(style)?.[1] ?? '';
    expect(closeBlock, '.rule-close 规则块必须存在').not.toBe('');
    expect(closeBlock).toMatch(/min-height:\s*\$ftl-control-h-sm\s*;/);
    expect(closeBlock).toMatch(/background:\s*transparent\s*;/);
    expect(closeBlock).toMatch(/background-image:\s*none\s*;/);
    expect(closeBlock).toMatch(/color:\s*\$ftl-color-on-primary\s*;/);
  });
});
