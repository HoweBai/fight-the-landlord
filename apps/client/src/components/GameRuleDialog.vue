<script setup lang="ts">
/**
 * 共享玩法规则介绍弹层（Task 4，从 lobby.vue 抽出）。
 *
 * 大厅（`prefix="lobby"`）与开始游戏页（`prefix="game"`）共用同一份实现与样式：
 *  - 锚点类双写：静态样式类 `rule-*` + 动态锚点类 `${prefix}__rule-*`（保留既有
 *    `.lobby__rule-*` 契约与测试锚点，game 页用 `.game__rule-*`）；
 *  - 数据：麻将按 `(id, variant)` 取 `buildMahjongRuleSummary(store.mahjongRulesByVariant[variant], variant)`
 *    （无规则视图回退对应变体静态文案）；其余玩法取 `description`；
 *  - 组件**无副作用**：麻将规则的轻量刷新由打开方（lobby/game 的 openRule）负责，
 *    这样「点开规则只多一次 /config」的既有判据不会被重复触发；
 *  - 遮罩关闭 = 裸 click + 面板 `@click.stop`（不 `.self`，uni-app H5 上 `.self` 恒真）；
 *  - 组件位于 `src/components/**` 且渲染 `class="btn"` ⇒ 关闭按钮样式**自持**：
 *    必须 `@include ftl-btn;` 并在本组件样式里覆盖小号/透明底/白字（父页 scoped `.btn`
 *    进不了子组件内部元素）。
 */
import { computed } from 'vue';
import {
  buildMahjongRuleSummary,
  DEFAULT_MAHJONG_VARIANT,
  GAME_META,
  type MahjongVariant,
} from '@fight-the-landlord/protocol';
import { useGameStore } from '../stores/game';
import { findModeByKey } from '../gameModes';

const props = defineProps<{
  modeKey: string;
  prefix: 'lobby' | 'game';
}>();
const emit = defineEmits<{ (e: 'close'): void }>();
const store = useGameStore();

/** 当前弹层要展示的卡片 —— 按复合键查，找不到 ⇒ undefined（无效键不渲染）。 */
const mode = computed(() => findModeByKey(props.modeKey));

/**
 * 把 description 纯字符串解析成结构化段数组（从 lobby 原样迁移）。
 *
 * 输入格式（gameModes.ts 的字符串约定）：
 *   【段标题】\n
 *   正文行…\n
 *   · 列表项…\n
 *   \n
 *   【下一段标题】\n
 *   …
 */
interface RuleLine {
  readonly type: 'text' | 'bullet';
  readonly content: string;
}
interface RuleSection {
  readonly title: string;
  readonly lines: RuleLine[];
}
const ruleSections = computed<readonly RuleSection[]>(() => {
  const current = mode.value;
  if (!current) return [];
  // 麻将：按后台配置 + **当前卡片的变体**动态生成介绍（两变体各读各的规则视图，
  // xzdd 缺省回落顶层单值，xlch 不得借用血战的番表）。无规则视图时
  // `buildMahjongRuleSummary(undefined, variant)` 回退对应变体的静态文案。
  const variant: MahjongVariant = current.variant ?? DEFAULT_MAHJONG_VARIANT;
  const baseRules = store.mahjongRulesByVariant[variant];
  const rules =
    current.id === GAME_META.mahjong.id &&
    baseRules !== undefined &&
    store.mahjongExchangeThreeSelectable(variant)
      ? { ...baseRules, exchangeThreeEnabled: store.mahjongExchangeThreeSelected(variant) }
      : baseRules;
  const desc =
    current.id === GAME_META.mahjong.id
      ? buildMahjongRuleSummary(rules, variant)
      : current.description;
  if (!desc) return [];

  const sections: RuleSection[] = [];
  // 按 \n\n 分段 —— gameModes.ts 里段之间都用双换行隔开
  const rawSections = desc.split(/\n\n+/);
  for (const raw of rawSections) {
    const lines = raw.split('\n').map((l) => l.trimEnd());
    if (lines.length === 0) continue;

    // 首行是【xxx】段标题，正则去括号
    const titleMatch = lines[0]?.match(/^【(.+?)】$/);
    if (!titleMatch) continue;

    const title = titleMatch[1]!;
    const bodyLines: RuleLine[] = [];
    for (const l of lines.slice(1)) {
      const trimmed = l.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('·')) {
        bodyLines.push({
          type: 'bullet',
          content: trimmed.replace(/^·\s*/, ''),
        });
      } else {
        bodyLines.push({ type: 'text', content: trimmed });
      }
    }
    sections.push({ title, lines: bodyLines });
  }
  return sections;
});
</script>

<template>
  <view
    v-if="mode"
    class="rule-dialog"
    :class="`${prefix}__rule-dialog`"
    @click="emit('close')"
  >
    <view class="rule-panel" :class="`${prefix}__rule-panel`" @click.stop>
      <view class="rule-head" :class="`${prefix}__rule-head`">
        <text class="rule-title" :class="`${prefix}__rule-title`">{{ mode.name }} 玩法介绍</text>
        <button
          type="button"
          class="btn btn--small rule-close"
          :class="`${prefix}__rule-close`"
          @click="emit('close')"
        >
          关闭
        </button>
      </view>
      <!--
        正文区：结构化渲染（运行时解析 description → section 列表）。
        overflow-y: auto 让长内容可滚；max-height 限死面板高度不溢出屏幕。
      -->
      <view class="rule-body" :class="`${prefix}__rule-body`">
        <view
          v-for="(section, si) in ruleSections"
          :key="si"
          class="rule-section"
          :class="`${prefix}__rule-section`"
        >
          <view class="rule-section-title" :class="`${prefix}__rule-section-title`">
            {{ section.title }}
          </view>
          <template v-for="(line, li) in section.lines" :key="li">
            <text
              v-if="line.type === 'text'"
              class="rule-line"
              :class="`${prefix}__rule-line`"
            >{{ line.content }}</text>
            <view v-else class="rule-bullet" :class="`${prefix}__rule-bullet`">
              <text class="rule-bullet-dot" :class="`${prefix}__rule-bullet-dot`">·</text>
              <text class="rule-bullet-text" :class="`${prefix}__rule-bullet-text`">{{ line.content }}</text>
            </view>
          </template>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
/**
 * 玩法规则介绍弹层（从 lobby 迁移）：与玩家菜单 / 救助弹层同一条遮罩+面板语言
 * （遮罩 `rgba(night-deep,.62)` / 面板 `rgba(night,.85)` + 发丝描边 + radius-lg）。
 * `.rule-dialog` 绝对定位 —— 定位上下文是父级舞台（`.lobby` 或 `.canvas`）。
 */
.rule-dialog {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba($ftl-color-night-deep, 0.62);
}
.rule-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-5;
  width: 640px;
  max-width: 90%;
  max-height: 80%;
  padding: $ftl-space-6;
  border: $ftl-hairline solid $ftl-color-night-deep;
  border-radius: $ftl-radius-lg;
  background: rgba($ftl-color-night, 0.85);
}
.rule-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: $ftl-space-5;
}
.rule-title {
  color: $ftl-color-on-primary;
  font-size: $ftl-font-lg;
  font-weight: 700;
  line-height: 1.2;
}
.rule-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-6;
  overflow-y: auto;
  padding-right: $ftl-space-2;
}
.rule-section {
  display: flex;
  flex-direction: column;
  gap: $ftl-space-3;
}
.rule-section-title {
  padding-left: $ftl-space-3;
  border-left: 4px solid $ftl-color-gold;
  color: $ftl-color-gold-light;
  font-size: $ftl-font-md;
  font-weight: 700;
  line-height: 1.3;
}
.rule-line {
  color: rgba($ftl-color-on-primary, 0.9);
  font-size: $ftl-font-sm;
  line-height: 1.7;
}
.rule-bullet {
  display: flex;
  gap: $ftl-space-2;
  align-items: flex-start;
}
.rule-bullet-dot {
  flex: 0 0 auto;
  margin-top: 2px;
  color: rgba($ftl-color-gold, 0.8);
  font-size: $ftl-font-md;
  line-height: 1.7;
}
.rule-bullet-text {
  color: rgba($ftl-color-on-primary, 0.9);
  font-size: $ftl-font-sm;
  line-height: 1.7;
}
/**
 * 关闭按钮样式自持：`@include ftl-btn` 提供骨架/干掉 uni-button ::after 细边；
 * 小号尺寸与次按钮语言（透明底 + night-soft 描边 + 白字）在此显式覆盖，
 * 不依赖父页 scoped `.btn` / `.btn--small`（它们进不了子组件内部元素）。
 */
.rule-close {
  @include ftl-btn;
  flex: 0 0 auto;
  margin: 0;
  min-height: $ftl-control-h-sm;
  padding: 0 $ftl-space-6;
  border-color: $ftl-color-night-soft;
  background: transparent;
  background-image: none;
  color: $ftl-color-on-primary;
  font-size: $ftl-font-sm;
  line-height: 1.2;
  backdrop-filter: blur(10px);
  transition: transform 0.1s, box-shadow 0.1s, border-color 0.15s;
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.2),
    inset 0 2px 0 rgba(255, 255, 255, 0.06);
}
.rule-close:hover {
  border-color: rgba(180, 190, 210, 0.7);
  color: rgba($ftl-color-on-primary, 0.85);
}
.rule-close:active {
  transform: translateY(2px);
  box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.3);
}
</style>
