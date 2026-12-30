<script setup lang="ts">
/** 入口级设置弹层（D25）：音乐/音效/震动开关 + 音量；哑组件，值由宿主喂入、变更 emit。 */
import { computed } from 'vue';
const props = withDefaults(
  defineProps<{ musicOn?: boolean; sfxOn?: boolean; hapticsOn?: boolean; volume?: number }>(),
  { musicOn: true, sfxOn: true, hapticsOn: true, volume: 1 },
);
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'music', on: boolean): void;
  (e: 'sfx', on: boolean): void;
  (e: 'haptics', on: boolean): void;
  (e: 'volume', value: number): void;
  (e: 'openLegal', doc: 'terms' | 'privacy'): void;
  (e: 'openChangePassword'): void;
}>();
const VOLUME_STEP = 0.25;
const pct = computed(() => `${Math.round(props.volume * 100)}%`);
const minusDisabled = computed(() => props.volume <= VOLUME_STEP + 1e-9);
const plusDisabled = computed(() => props.volume >= 1 - 1e-9);
function step(delta: number): void {
  if ((delta < 0 && minusDisabled.value) || (delta > 0 && plusDisabled.value)) return;
  const next = Math.max(VOLUME_STEP, Math.min(1, Math.round((props.volume + delta) * 100) / 100));
  if (next !== props.volume) emit('volume', next);
}
</script>

<template>
  <view class="settings" @click="emit('close')">
    <view class="settings__panel" @click.stop>
      <view class="settings__head">
        <text class="settings__title">设置</text>
        <button type="button" class="settings__close" aria-label="关闭" @click="emit('close')">×</button>
      </view>
      <view class="settings__row">
        <text class="settings__label">音乐</text>
        <button type="button" class="settings__switch" :class="{ 'settings__switch--on': musicOn }" role="switch" :aria-checked="musicOn ? 'true' : 'false'" @click="emit('music', !musicOn)">{{ musicOn ? '开' : '关' }}</button>
      </view>
      <view class="settings__row">
        <text class="settings__label">音效</text>
        <button type="button" class="settings__switch" :class="{ 'settings__switch--on': sfxOn }" role="switch" :aria-checked="sfxOn ? 'true' : 'false'" @click="emit('sfx', !sfxOn)">{{ sfxOn ? '开' : '关' }}</button>
      </view>
      <view class="settings__row">
        <text class="settings__label">震动</text>
        <button type="button" class="settings__switch" :class="{ 'settings__switch--on': hapticsOn }" role="switch" :aria-checked="hapticsOn ? 'true' : 'false'" @click="emit('haptics', !hapticsOn)">{{ hapticsOn ? '开' : '关' }}</button>
      </view>
      <view class="settings__row">
        <text class="settings__label">音量</text>
        <view class="settings__vol">
          <button type="button" class="settings__step" :disabled="minusDisabled" aria-label="减小音量" @click="step(-0.25)">－</button>
          <text class="settings__pct">{{ pct }}</text>
          <button type="button" class="settings__step" :disabled="plusDisabled" aria-label="增大音量" @click="step(0.25)">＋</button>
        </view>
      </view>
      <view class="settings__row">
        <text class="settings__label">账号安全</text>
        <button type="button" class="settings__password" @click="emit('openChangePassword')">修改密码</button>
      </view>
      <view class="settings__legal">
        <button type="button" class="settings__link" @click="emit('openLegal', 'terms')">用户协议</button>
        <button type="button" class="settings__link" @click="emit('openLegal', 'privacy')">隐私政策</button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.settings {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba($ftl-gf-ink, 0.55);
}
.settings__panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-5;
  width: 640px;
  max-height: 100%;
  padding: $ftl-space-7;
  overflow-y: auto;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-lg;
  background: $ftl-gf-paper;
  box-shadow: $ftl-gf-shadow-card;
  color: $ftl-gf-ink;
}
.settings__head { display: flex; align-items: center; justify-content: space-between; }
.settings__title { font-size: $ftl-font-lg; font-weight: 700; }
.settings__close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  margin: 0;
  padding: 0;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-sm;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink;
  font-size: $ftl-font-md;
  font-weight: 700;
  line-height: 1;
  &::after { border: none; }
}
.settings__row { display: flex; align-items: center; justify-content: space-between; gap: $ftl-space-5; }
.settings__label { font-size: $ftl-font-md; font-weight: 700; color: $ftl-gf-ink-soft; }
.settings__switch {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 96px;
  min-height: $ftl-control-h-sm;
  margin: 0;
  padding: 0 $ftl-space-5;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink-soft;
  font-size: $ftl-font-sm;
  font-weight: 700;
  line-height: 1;
  &::after { border: none; }
}
.settings__switch--on { border-color: $ftl-gf-gold-light; background: $ftl-gf-jade; color: $ftl-gf-ivory; }
.settings__password {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 120px;
  min-height: $ftl-control-h-sm;
  margin: 0;
  padding: 0 $ftl-space-5;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink;
  font-size: $ftl-font-sm;
  font-weight: 700;
  line-height: 1;
  &::after { border: none; }
}
.settings__vol { display: flex; align-items: center; gap: $ftl-space-5; }
.settings__step {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: $ftl-control-h-sm;
  margin: 0;
  padding: 0;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink;
  font-size: $ftl-font-md;
  font-weight: 700;
  line-height: 1;
  &::after { border: none; }
}
.settings__pct { min-width: 90px; text-align: center; font-size: $ftl-font-sm; font-weight: 700; }
.settings__legal { display: flex; gap: $ftl-space-6; justify-content: center; margin-top: $ftl-space-3; }
.settings__link {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  box-shadow: none;
  color: $ftl-gf-gold-light;
  font-size: $ftl-font-sm;
  font-weight: 700;
  line-height: 1.2;
  text-decoration: underline;
  &::after { border: none; }
}
</style>
