<script setup lang="ts">
/**
 * 麻将玩家信息卡（哑组件，微乐风资料卡）：
 * 顶部 64×64 方形圆角头像 + 昵称 + 关闭；金币行（有余额才显示完整千分位原值）；
 * 关系 + 本局状态标签；底部三格战绩（对局数 / 胜率 / 最高番）。
 * 战绩状态：ok → formatter；loading 或（未请求且有 id）→「…」；其余（无 id / error）→「—」；
 * 重试按钮只在 error 且有 id 时出现。
 * 不显示玩家 ID（真人与 robot 一律不显示，避免可区分）；无动画 / 无计时器 / 不读 store / 不发网络。
 */
import { computed, ref, watch } from 'vue';
import { avatarCharOf, avatarToneOf } from '../../../game/avatar';
import { avatarPresetSrc } from '../../../game/avatar-presets';
import {
  formatMaxFan,
  formatStatsGames,
  formatWinRate,
  type SeatStatsState,
} from '../../../game/seat-stats';

const props = withDefaults(
  defineProps<{
    name: string;
    avatar?: string;
    balance: number | null;
    relationLabel: string;
    statusTags: string[];
    stats?: SeatStatsState;
    hasPlayerId: boolean;
  }>(),
  {
    avatar: '',
    stats: undefined,
  },
);

const emit = defineEmits<{ (e: 'close'): void; (e: 'retry'): void }>();

const PENDING = '…';
const EMPTY = '—';

const avatarSrc = computed(() => avatarPresetSrc(props.avatar));
const imgFailed = ref(false);
watch(
  () => props.avatar,
  () => {
    imgFailed.value = false;
  },
);

const coinText = computed(() =>
  props.balance === null ? '' : props.balance.toLocaleString('en-US'),
);

/** 战绩三格（对局数 / 胜率 / 最高番）的展示文本。 */
const statValues = computed<[string, string, string]>(() => {
  const s = props.stats;
  if (s?.status === 'ok') {
    return [formatStatsGames(s.games), formatWinRate(s.games, s.wins), formatMaxFan(s.maxFan)];
  }
  if (s?.status === 'loading' || (s === undefined && props.hasPlayerId)) {
    return [PENDING, PENDING, PENDING];
  }
  return [EMPTY, EMPTY, EMPTY];
});
</script>

<template>
  <view class="mj-info">
    <view class="mj-info__head">
      <view class="mj-info__avatar" :class="`ftl-avatar-tone-${avatarToneOf(name)}`">
        <text class="mj-info__avatar-char">{{ avatarCharOf(name) }}</text>
        <image
          v-if="avatarSrc && !imgFailed"
          class="mj-info__avatar-img"
          :src="avatarSrc"
          mode="aspectFill"
          @error="imgFailed = true"
        />
      </view>
      <text class="mj-info__name">{{ name }}</text>
      <button
        type="button"
        class="mj-info__close"
        aria-label="关闭"
        @click.stop="emit('close')"
      >×</button>
    </view>

    <view v-if="balance !== null" class="mj-info__coin">
      <view class="mj-info__coin-dot" aria-hidden="true" />
      <text class="mj-info__coin-value">{{ coinText }}</text>
    </view>

    <view class="mj-info__meta">
      <text class="mj-info__relation">{{ relationLabel }}</text>
      <view v-if="statusTags.length > 0" class="mj-info__tags">
        <text v-for="(tag, i) in statusTags" :key="`tag-${i}`" class="mj-info__tag">{{ tag }}</text>
      </view>
    </view>

    <view class="mj-info__stats">
      <view class="mj-info__stat">
        <text class="mj-info__stat-label">对局数</text>
        <text class="mj-info__stat-value">{{ statValues[0] }}</text>
      </view>
      <view class="mj-info__stat">
        <text class="mj-info__stat-label">胜率</text>
        <text class="mj-info__stat-value">{{ statValues[1] }}</text>
      </view>
      <view class="mj-info__stat">
        <text class="mj-info__stat-label">最高番</text>
        <text class="mj-info__stat-value">{{ statValues[2] }}</text>
      </view>
    </view>

    <button
      v-if="stats?.status === 'error' && hasPlayerId"
      type="button"
      class="mj-info__retry"
      @click.stop="emit('retry')"
    >重试</button>
  </view>
</template>

<style scoped lang="scss">
.mj-info {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: calc(5px * var(--mj-u, 1) * var(--mj-hs, 1));
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  background: rgba($ftl-color-mj-lacquer, 0.96);
  border: $ftl-hairline solid $ftl-color-mj-gold;
  border-radius: calc(14px * var(--mj-u, 1) * var(--mj-hs, 1));
  color: $ftl-color-mj-cream;
  text-align: left;
}
.mj-info__head {
  box-sizing: border-box;
  display: flex;
  flex: 0 0 auto;
  flex-direction: row;
  align-items: center;
  gap: calc(8px * var(--mj-u, 1) * var(--mj-hs, 1));
  min-width: 0;
}
.mj-info__avatar {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: calc(64px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(64px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  background: var(--ftl-avatar-bg, rgba($ftl-color-mj-hub-core, 0.6));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, 0.55);
  border-radius: calc(8px * var(--mj-u, 1) * var(--mj-hs, 1));
}
.mj-info__avatar-img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}
.mj-info__avatar-char {
  color: $ftl-color-mj-cream;
  font-size: calc(24px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1;
}
.mj-info__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: $ftl-color-mj-sheen;
  font-size: calc(18px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-info__close {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: calc(28px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(28px * var(--mj-u, 1) * var(--mj-hs, 1));
  margin: 0;
  padding: 0;
  appearance: none;
  background: rgba($ftl-color-mj-hub-core, 0.6);
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, 0.55);
  border-radius: 50%;
  color: $ftl-color-mj-gold-light;
  font-size: calc(18px * var(--mj-u, 1) * var(--mj-hs, 1));
  line-height: 1;
  cursor: pointer;
  &::after {
    border: none;
  }
}
.mj-info__coin {
  box-sizing: border-box;
  display: flex;
  flex: 0 0 auto;
  flex-direction: row;
  align-items: center;
  align-self: flex-start;
  gap: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(22px * var(--mj-u, 1) * var(--mj-hs, 1));
  padding: 0 calc(8px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  background: rgba($ftl-color-mj-hub-core, 0.55);
  border-radius: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
}
.mj-info__coin-dot {
  flex: 0 0 auto;
  width: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  border-radius: 50%;
  background: linear-gradient(
    145deg,
    $ftl-color-mj-gold-light,
    $ftl-color-mj-gold 55%,
    $ftl-color-gold-deep
  );
}
.mj-info__coin-value {
  flex: 0 1 auto;
  min-width: 0;
  color: $ftl-color-mj-gold-light;
  font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  white-space: nowrap;
}
.mj-info__meta {
  box-sizing: border-box;
  display: flex;
  flex: 0 0 auto;
  flex-direction: row;
  flex-wrap: nowrap;
  align-items: flex-start;
  gap: calc(8px * var(--mj-u, 1) * var(--mj-hs, 1));
  min-width: 0;
  overflow: hidden;
}
.mj-info__relation {
  flex: 0 0 auto;
  color: $ftl-color-mj-cream;
  font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
}
.mj-info__tags {
  display: flex;
  flex: 0 1 auto;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: calc(4px * var(--mj-u, 1) * var(--mj-hs, 1));
  min-width: 0;
  overflow: hidden;
}
.mj-info__tag {
  flex: 0 0 auto;
  padding: 0 calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  background: rgba($ftl-color-mj-gold, 0.18);
  border-radius: calc(4px * var(--mj-u, 1) * var(--mj-hs, 1));
  color: $ftl-color-mj-gold-light;
  font-size: calc(11px * var(--mj-u, 1) * var(--mj-hs, 1));
  line-height: 1.4;
  white-space: nowrap;
}
.mj-info__stats {
  display: flex;
  flex: 1 1 auto;
  flex-direction: row;
  align-items: stretch;
  gap: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  min-width: 0;
  min-height: 0;
}
.mj-info__stat {
  box-sizing: border-box;
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(2px * var(--mj-u, 1) * var(--mj-hs, 1));
  min-width: 0;
  padding: calc(2px * var(--mj-u, 1) * var(--mj-hs, 1)) calc(4px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  background: rgba($ftl-color-mj-hub-core, 0.55);
  border-radius: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
}
.mj-info__stat-label {
  color: $ftl-color-mj-sheen;
  font-size: calc(11px * var(--mj-u, 1) * var(--mj-hs, 1));
  line-height: 1.15;
  white-space: nowrap;
}
.mj-info__stat-value {
  color: $ftl-color-mj-gold-light;
  font-size: calc(16px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
  white-space: nowrap;
}
.mj-info__retry {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  align-self: flex-end;
  box-sizing: border-box;
  height: calc(18px * var(--mj-u, 1) * var(--mj-hs, 1));
  margin: 0;
  padding: 0 calc(10px * var(--mj-u, 1) * var(--mj-hs, 1));
  appearance: none;
  background: rgba($ftl-color-mj-gold, 0.2);
  border: $ftl-hairline solid $ftl-color-mj-gold;
  border-radius: calc(9px * var(--mj-u, 1) * var(--mj-hs, 1));
  color: $ftl-color-mj-gold-light;
  font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  &::after {
    border: none;
  }
}
</style>
