<script setup lang="ts">
/**
 * 共享玩法规则介绍弹层（Task 4，从 lobby.vue 抽出）。
 *
 * 大厅（`prefix="lobby"`）、开始游戏页（`prefix="game"`）与牌桌（`prefix="table"`）
 * 共用同一份实现与样式：
 *  - 锚点类双写：静态样式类 `rule-*` + 动态锚点类 `${prefix}__rule-*`（保留既有
 *    `.lobby__rule-*` 契约与测试锚点，game 页用 `.game__rule-*`，牌桌用 `.table__rule-*`）；
 *  - 数据（2026-12-23）：可选 `view`/`room` 快照优先（view 存在时只读 view，绝不读 room）；
 *    无快照回落全局配置/静态文案。麻将按 `(id, variant)` 走 `buildMahjongRuleSummary`；斗地主/跑得快
 *    经纯展示 helper 按快照改写可配置段落（默认等值保持静态原文）；
 *  - 组件**无副作用**：麻将规则的轻量刷新由打开方（lobby/game 的 openRule）负责，
 *    这样「点开规则只多一次 /config」的既有判据不会被重复触发；
 *  - 遮罩关闭 = 裸 click + 面板 `@click.stop`（不 `.self`，uni-app H5 上 `.self` 恒真）；
 *  - 组件位于 `src/components/**` 且渲染 `class="btn"` ⇒ 关闭按钮样式**自持**：
 *    必须 `@include ftl-btn;` 并在本组件样式里覆盖小号/透明底/白字（父页 scoped `.btn`
 *    进不了子组件内部元素）。
 */
import { computed, ref, watch } from 'vue';
import {
  buildMahjongRuleSummary,
  DEFAULT_MAHJONG_VARIANT,
  GAME_META,
  isDdzHandRulesConfig,
  isDdzRulesConfig,
  isGameType,
  isHongzhongVariant,
  isPdkRulesConfig,
  mahjongProfileById,
  mahjongRulesClientView,
  MAHJONG_VARIANTS,
  parseMahjongRoomRulesSnapshot,
  parseMahjongRulesSnapshot,
  resolveGameType,
  type DdzHandRulesConfig,
  type DdzRulesConfig,
  type GameType,
  type GameView,
  type MahjongRulesClientView,
  type MahjongVariant,
  type PdkRulesConfig,
  type RoomInfo,
} from '@fight-the-landlord/protocol';
import { useGameStore } from '../stores/game';
import { findModeByKey, modeKeyOf } from '../gameModes';
import { applyDdzRuleSnapshot, applyPdkRuleSnapshot } from '../game/rule-display';
import { parseRuleDescription, type RuleSection } from '../game/rule-sections';

const props = defineProps<{
  modeKey?: string;
  prefix: 'lobby' | 'game' | 'table';
  room?: RoomInfo;
  view?: GameView;
}>();
const emit = defineEmits<{ (e: 'close'): void }>();
const store = useGameStore();

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isRoomInfoLike(v: unknown): v is RoomInfo {
  return isObject(v) && typeof v.code === 'string';
}

function normalizeVariant(v: unknown): MahjongVariant {
  return typeof v === 'string' && (MAHJONG_VARIANTS as readonly string[]).includes(v)
    ? (v as MahjongVariant)
    : DEFAULT_MAHJONG_VARIANT;
}

interface RuleContext {
  readonly kind: 'view' | 'room';
  readonly gameType: GameType;
  readonly variant: MahjongVariant;
  readonly raw: Record<string, unknown>;
}

/**
 * 来源上下文。`hasViewProp` 为真时来源已被 view 占用：即使 view 解析失败也只回落
 * modeKey/全局/静态，绝不读取 `room`（滚动升级下旧 game-service 未应用房间快照）。
 */
const hasViewProp = computed(() => props.view !== undefined && props.view !== null);
const context = computed<RuleContext | null>(() => {
  if (hasViewProp.value) {
    const raw = props.view as unknown;
    if (!isObject(raw)) return null;
    try {
      const gameType = resolveGameType(raw as unknown as GameView);
      const variant =
        gameType === GAME_META.mahjong.id
          ? normalizeVariant(raw.variant)
          : DEFAULT_MAHJONG_VARIANT;
      return { kind: 'view', gameType, variant, raw };
    } catch {
      return null;
    }
  }
  const rawRoom = props.room as unknown;
  if (!isRoomInfoLike(rawRoom)) return null;
  const raw = rawRoom as unknown as Record<string, unknown>;
  const gt = raw.gameType;
  const gameType: GameType = isGameType(gt) ? gt : GAME_META.doudizhu.id;
  const variant =
    gameType === GAME_META.mahjong.id
      ? normalizeVariant(raw.variant)
      : DEFAULT_MAHJONG_VARIANT;
  return { kind: 'room', gameType, variant, raw };
});

/** 当前弹层要展示的卡片 —— 快照来源优先，回落 modeKey；都无效 ⇒ undefined（不渲染）。 */
const mode = computed(() => {
  const ctx = context.value;
  if (ctx) {
    const resolved = findModeByKey(modeKeyOf({ id: ctx.gameType, variant: ctx.variant }));
    if (resolved) return resolved;
  }
  return typeof props.modeKey === 'string' && props.modeKey.length > 0
    ? findModeByKey(props.modeKey)
    : undefined;
});

/**
 * 完整麻将快照的顶层必需键（防空对象/只有 preset 的稀疏形状被 parser 补默认后误判为快照）。
 * 真实 room/view 快照均由 protocol strict parser 产出为完整 `MahjongRulesConfig`。
 */
const MAHJONG_SNAPSHOT_REQUIRED_KEYS = [
  'preset',
  'rulesVersion',
  'claimWindowMs',
  'exchangeWindowMs',
  'lackWindowMs',
  'scoringPolicy',
  'fanBase',
  'fanCap',
  'fanTable',
  'additiveFanTable',
  'rootIncludesKong',
  'selfDrawMode',
  'minFanToHu',
  'exchangeThreeEnabled',
  'exchangeDirection',
  'lastFourForcedHu',
  'passHuMode',
  'directGangMode',
  'gangTransfer',
  'refundOnDraw',
  'huazhuMode',
  'huazhuPayees',
  'chajiaoEnabled',
  'chajiaoAllSameState',
  'optionalFans',
] as const;

function isMahjongSnapshotShape(raw: Record<string, unknown>, variant: MahjongVariant): boolean {
  if (variant === 'ermj') {
    return (
      raw.preset === 'ermj' &&
      isObject(raw.ermj) &&
      'rulesVersion' in raw &&
      'claimWindowMs' in raw
    );
  }
  if (variant === 'sx') {
    // 房间 sxRules 是 SxRulesInput（4 键），视图 mahjongRules 是完整配置；两者都含 preset/sx 与窗口键
    return (
      raw.preset === 'shanxi' &&
      isObject(raw.sx) &&
      'rulesVersion' in raw &&
      'claimWindowMs' in raw
    );
  }
  for (const key of MAHJONG_SNAPSHOT_REQUIRED_KEYS) {
    if (!(key in raw) || raw[key] === undefined) return false;
  }
  if (
    !isObject(raw.fanTable) ||
    !isObject(raw.additiveFanTable) ||
    !isObject(raw.optionalFans)
  ) {
    return false;
  }
  if (raw.preset !== 'chengdu' && raw.preset !== 'sbr' && raw.preset !== 'tuidaohu' && raw.preset !== 'chengdu_hz') {
    return false;
  }
  if (variant === 'tdh') return isObject(raw.tdh);
  if (isHongzhongVariant(variant)) return isObject(raw.hz);
  return true;
}

function parseMahjongForDisplay(
  raw: unknown,
  variant: MahjongVariant,
): MahjongRulesClientView | null {
  if (!isObject(raw) || !isMahjongSnapshotShape(raw, variant)) return null;
  try {
    if (variant === 'ermj') {
      const parsed = parseMahjongRulesSnapshot(raw);
      if (parsed.preset !== 'ermj' || !parsed.ermj) return null;
      return mahjongRulesClientView(parsed);
    }
    if (variant === 'sx') {
      if (raw.preset !== 'shanxi' || !isObject(raw.sx)) return null;
      const parsed = parseMahjongRulesSnapshot(raw);
      if (parsed.preset !== 'shanxi' || !parsed.sx) return null;
      return mahjongRulesClientView(parsed);
    }
    if (typeof raw.preset !== 'string') return null;
    const parsed = parseMahjongRoomRulesSnapshot(variant, raw);
    return mahjongRulesClientView(parsed);
  } catch {
    return null;
  }
}

function pickDdzSnapshot(raw: Record<string, unknown>): {
  ddzRules: DdzRulesConfig | null;
  ddzHandRules: DdzHandRulesConfig | null;
} {
  return {
    ddzRules: isDdzRulesConfig(raw.ddzRules) ? raw.ddzRules : null,
    ddzHandRules: isDdzHandRulesConfig(raw.ddzHandRules) ? raw.ddzHandRules : null,
  };
}

function pickPdkSnapshot(raw: Record<string, unknown>): PdkRulesConfig | null {
  return isPdkRulesConfig(raw.pdkRules) ? raw.pdkRules : null;
}

type RuleScope = 'view' | 'room' | 'global' | 'static';
const SCOPE_LABEL: Record<RuleScope, string> = {
  view: '本局规则',
  room: '本房规则',
  global: '全局配置',
  static: '通用规则说明',
};

const resolved = computed<{
  scope: RuleScope;
  description: string;
}>(() => {
  const current = mode.value;
  if (!current) return { scope: 'static', description: '' };
  const ctx = context.value;
  const gameType: GameType = ctx?.gameType ?? (current.id as GameType);
  const variant: MahjongVariant =
    ctx?.variant ?? current.variant ?? DEFAULT_MAHJONG_VARIANT;

  let scope: RuleScope = 'static';
  let mahjongView: MahjongRulesClientView | null = null;
  let ddzRules: DdzRulesConfig | null = null;
  let ddzHandRules: DdzHandRulesConfig | null = null;
  let pdkRules: PdkRulesConfig | null = null;

  if (ctx?.kind === 'view') {
    if (gameType === GAME_META.mahjong.id) {
      mahjongView = parseMahjongForDisplay(ctx.raw.mahjongRules, variant);
      if (mahjongView) scope = 'view';
    } else if (gameType === GAME_META.doudizhu.id) {
      const picked = pickDdzSnapshot(ctx.raw);
      if (picked.ddzRules || picked.ddzHandRules) {
        ddzRules = picked.ddzRules;
        ddzHandRules = picked.ddzHandRules;
        scope = 'view';
      }
    } else if (gameType === GAME_META.paodekuai.id) {
      pdkRules = pickPdkSnapshot(ctx.raw);
      if (pdkRules) scope = 'view';
    }
  } else if (ctx?.kind === 'room') {
    if (gameType === GAME_META.mahjong.id) {
      const raw =
        variant === 'sx'
          ? ctx.raw.sxRules
          : variant === 'ermj'
            ? ctx.raw.ermjRules
            : ctx.raw.mahjongRules;
      mahjongView = parseMahjongForDisplay(raw, variant);
      if (mahjongView) scope = 'room';
    } else if (gameType === GAME_META.doudizhu.id) {
      const picked = pickDdzSnapshot(ctx.raw);
      if (picked.ddzRules || picked.ddzHandRules) {
        ddzRules = picked.ddzRules;
        ddzHandRules = picked.ddzHandRules;
        scope = 'room';
      }
    } else if (gameType === GAME_META.paodekuai.id) {
      pdkRules = pickPdkSnapshot(ctx.raw);
      if (pdkRules) scope = 'room';
    }
  }

  // 全局配置回落（view 存在但无快照时也不会读取 room，ctx.kind === 'view' 时不走 room 分支）
  if (scope !== 'view' && scope !== 'room') {
    if (gameType === GAME_META.mahjong.id) {
      const base = store.mahjongRulesByVariant[variant];
      if (base) {
        let rules = base;
        if (ctx?.kind === 'room') {
          const profileId =
            typeof ctx.raw.profileId === 'string' ? ctx.raw.profileId : null;
          const profile = profileId ? mahjongProfileById(profileId) : null;
          if (
            profile &&
            profile.baseVariant === variant &&
            profile.options.exchangeThree !== undefined
          ) {
            rules = { ...base, exchangeThreeEnabled: profile.options.exchangeThree };
          }
        } else if (!ctx && !hasViewProp.value) {
          if (store.mahjongExchangeThreeSelectable(variant)) {
            rules = {
              ...base,
              exchangeThreeEnabled: store.mahjongExchangeThreeSelected(variant),
            };
          }
        }
        mahjongView = rules;
        scope = 'global';
      }
    } else if (gameType === GAME_META.doudizhu.id) {
      const r = store.games.doudizhu?.ddzRules;
      const h = store.games.doudizhu?.ddzHandRules;
      if (isDdzRulesConfig(r) || isDdzHandRulesConfig(h)) {
        ddzRules = isDdzRulesConfig(r) ? r : null;
        ddzHandRules = isDdzHandRulesConfig(h) ? h : null;
        scope = 'global';
      }
    } else if (gameType === GAME_META.paodekuai.id) {
      const r = store.games.paodekuai?.pdkRules;
      if (isPdkRulesConfig(r)) {
        pdkRules = r;
        scope = 'global';
      }
    }
  }

  const baseDescription = current.description ?? '';
  let description: string;
  if (gameType === GAME_META.mahjong.id) {
    const pc =
      ctx?.kind === 'view'
        ? ctx.raw.playerCount === 2
          ? 2
          : 4
        : ctx?.kind === 'room'
          ? ctx.raw.maxPlayers === 2
            ? 2
            : 4
          : 4;
    description = buildMahjongRuleSummary(mahjongView ?? undefined, variant, pc);
  } else if (gameType === GAME_META.doudizhu.id) {
    description = applyDdzRuleSnapshot(baseDescription, ddzRules, ddzHandRules);
  } else {
    description = applyPdkRuleSnapshot(baseDescription, pdkRules);
  }
  return { scope, description };
});

const scopeLabel = computed(() => SCOPE_LABEL[resolved.value.scope]);

/** description 结构化段（格式与解析规则见 `game/rule-sections.ts`）。 */
const ruleSections = computed<readonly RuleSection[]>(() => {
  if (!mode.value) return [];
  return parseRuleDescription(resolved.value.description);
});

/** 当前选中的规则章节（左目录点击切换；越界由 activeIndex 收敛）。 */
const activeSection = ref(0);
const activeIndex = computed(() =>
  Math.min(activeSection.value, Math.max(0, ruleSections.value.length - 1)),
);
function selectSection(index: number): void {
  activeSection.value = index;
}
/** 章节导航键盘操作（uni-button 无原生键盘行为）：Enter/Space 选中，方向键/Home/End 切换。 */
function onNavKeydown(event: KeyboardEvent, index: number): void {
  const len = ruleSections.value.length;
  if (len === 0) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    selectSection(index);
    return;
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    event.preventDefault();
    selectSection((index - 1 + len) % len);
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    event.preventDefault();
    selectSection((index + 1) % len);
    return;
  }
  if (event.key === 'Home') {
    event.preventDefault();
    selectSection(0);
    return;
  }
  if (event.key === 'End') {
    event.preventDefault();
    selectSection(len - 1);
  }
}
// 切玩法（含麻将规则异步刷新）后回到第一段。
watch(
  () => (mode.value ? modeKeyOf(mode.value) : ''),
  () => {
    activeSection.value = 0;
  },
);
// sections 数量收缩时收敛到最后一个存在的章节，避免空白。
watch(
  () => ruleSections.value.length,
  (len) => {
    if (activeSection.value >= len) activeSection.value = Math.max(0, len - 1);
  },
);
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
        <view class="rule-heading">
          <text class="rule-title" :class="`${prefix}__rule-title`">{{ mode.name }} 玩法介绍</text>
          <text class="rule-scope" :class="`${prefix}__rule-scope`">{{ scopeLabel }}</text>
        </view>
        <button
          type="button"
          class="btn btn--small rule-close"
          :class="`${prefix}__rule-close`"
          @click="emit('close')"
        >
          <image
            class="rule-close-icon"
            src="/static/ui/icon-close.png"
            mode="aspectFit"
            aria-hidden="true"
          />
          关闭
        </button>
      </view>
      <!--
        正文区：左侧章节导航 + 右侧单段阅读。
        ⚠️ 全部 section 必须留在 `.rule-body` DOM 内（v-show 只切可见性）——
        既有测试按 `.xx__rule-body.text()` 读取全量规则文本。
      -->
      <view class="rule-content" :class="`${prefix}__rule-content`">
        <view class="rule-nav" :class="`${prefix}__rule-nav`" role="tablist" aria-label="规则章节">
          <button
            v-for="(section, si) in ruleSections"
            :key="si"
            :id="`${prefix}-rule-tab-${si}`"
            type="button"
            class="rule-nav-item"
            :class="[
              `${prefix}__rule-nav-item`,
              { 'rule-nav-item--active': si === activeIndex },
            ]"
            tabindex="0"
            role="tab"
            :aria-controls="`${prefix}-rule-panel-${si}`"
            :aria-selected="si === activeIndex ? 'true' : 'false'"
            @click="selectSection(si)"
            @keydown="onNavKeydown($event, si)"
          >{{ section.title }}</button>
        </view>
        <view class="rule-body" :class="`${prefix}__rule-body`" :key="activeIndex">
          <view
            v-for="(section, si) in ruleSections"
            :key="si"
            :id="`${prefix}-rule-panel-${si}`"
            v-show="si === activeIndex"
            class="rule-section"
            :class="`${prefix}__rule-section`"
            role="tabpanel"
            :aria-labelledby="`${prefix}-rule-tab-${si}`"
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
                <view class="rule-bullet-body" :class="`${prefix}__rule-bullet-body`">
                  <text class="rule-bullet-text" :class="`${prefix}__rule-bullet-text`">{{ line.content }}</text>
                  <view
                    v-for="(detail, di) in line.details"
                    :key="di"
                    class="rule-detail"
                    :class="`${prefix}__rule-detail`"
                  >
                    <text class="rule-detail-text" :class="`${prefix}__rule-detail-text`">{{ detail }}</text>
                  </view>
                </view>
              </view>
            </template>
          </view>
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
  /* 放在 LandscapeStage #overlay（父级 pointer-events:none）时仍可点击/关闭 */
  pointer-events: auto;
}
/* 牌桌 overlay 槽内需高于同槽 NoticeStack（z-index 15）；lobby/game 保持原 10 */
.table__rule-dialog {
  z-index: 16;
}
.rule-scope {
  display: block;
  color: rgba($ftl-color-gold-light, 0.95);
  font-size: $ftl-font-xs;
  line-height: 1.4;
}
.rule-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-5;
  width: 1040px;
  max-width: 88%;
  max-height: 86%;
  padding: $ftl-space-7;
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
.rule-heading {
  display: flex;
  flex-direction: column;
  gap: $ftl-space-2;
  min-width: 0;
}
.rule-title {
  color: $ftl-color-on-primary;
  font-size: $ftl-font-lg;
  font-weight: 700;
  line-height: 1.2;
}
.rule-content {
  display: flex;
  flex: 1 1 auto;
  align-items: stretch;
  gap: $ftl-space-6;
  min-height: 0;
}
.rule-nav {
  display: flex;
  flex: 0 0 220px;
  flex-direction: column;
  gap: $ftl-space-3;
  min-height: 0;
  overflow-y: auto;
  padding-right: $ftl-space-2;
}
.rule-nav-item {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  width: 100%;
  margin: 0;
  padding: $ftl-space-4 $ftl-space-5;
  border: $ftl-hairline solid transparent;
  border-radius: $ftl-radius-md;
  background: transparent;
  background-image: none;
  color: $ftl-gf-ink-soft;
  font-size: $ftl-font-sm;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s, color 0.12s;
}
.rule-nav-item::after {
  border: none;
}
.rule-nav-item--active {
  border-color: $ftl-gf-gold-light;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink;
  font-weight: 700;
}
.rule-body {
  flex: 1 1 auto;
  min-width: 0;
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
  gap: $ftl-space-4;
  padding: $ftl-space-6;
  border: $ftl-hairline solid rgba($ftl-gf-outline, 0.35);
  border-radius: $ftl-radius-md;
  background: rgba($ftl-gf-paper-deep, 0.55);
}
.rule-section-title {
  padding-left: $ftl-space-3;
  border-left: 4px solid $ftl-color-gold;
  color: $ftl-color-gold-light;
  font-size: $ftl-font-lg;
  font-weight: 700;
  line-height: 1.3;
}
.rule-line {
  color: rgba($ftl-color-on-primary, 0.9);
  font-size: $ftl-font-md;
  line-height: 1.8;
}
.rule-bullet {
  display: flex;
  gap: $ftl-space-3;
  align-items: flex-start;
}
.rule-bullet-dot {
  flex: 0 0 auto;
  margin-top: 2px;
  color: rgba($ftl-color-gold, 0.8);
  font-size: $ftl-font-md;
  line-height: 1.8;
}
.rule-bullet-text {
  color: rgba($ftl-color-on-primary, 0.9);
  font-size: $ftl-font-md;
  line-height: 1.8;
}
.rule-bullet-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: $ftl-space-2;
  min-width: 0;
}
.rule-detail {
  padding-left: $ftl-space-6;
  border-left: 2px solid rgba($ftl-gf-gold, 0.35);
}
.rule-detail-text {
  color: rgba($ftl-color-on-primary, 0.72);
  font-size: $ftl-font-sm;
  line-height: 1.6;
}
/**
 * 关闭按钮样式自持：`@include ftl-btn` 提供骨架/干掉 uni-button ::after 细边；
 * 小号尺寸与次按钮语言（透明底 + night-soft 描边 + 白字）在此显式覆盖，
 * 不依赖父页 scoped `.btn` / `.btn--small`（它们进不了子组件内部元素）。
 */
.rule-close {
  @include ftl-btn;
  flex: 0 0 auto;
  gap: $ftl-space-3;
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
.rule-close-icon {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
}
.rule-close:hover {
  border-color: $ftl-gf-gold-light;
  color: $ftl-gf-ink;
}
.rule-close:active {
  transform: translateY(2px);
  box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.3);
}
/* —— 2026-12-25 新中式弹层覆盖 —— */
.rule-panel {
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-lg;
  background: $ftl-gf-paper;
  color: $ftl-gf-ink;
  box-shadow: $ftl-gf-shadow-card;
}
.rule-title { color: $ftl-gf-ink; }
.rule-body { color: $ftl-gf-ink-soft; }
.rule-section-title { color: $ftl-gf-gold-light; }
.rule-line, .rule-bullet-text { color: $ftl-gf-ink-soft; }
.rule-detail-text { color: rgba($ftl-gf-ink-soft, 0.78); }
.rule-scope { color: $ftl-gf-gold-light; }
.rule-close { border-color: $ftl-gf-outline; color: $ftl-gf-ink; }
</style>
