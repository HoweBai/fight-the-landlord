<script setup lang="ts">
/** 用户协议 / 隐私政策阅读弹层（D24）。 */
import { computed } from 'vue';
import { LEGAL_DOCS } from '../legal/documents';

const props = defineProps<{ doc: 'terms' | 'privacy' }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const content = computed(() => LEGAL_DOCS[props.doc]);
</script>

<template>
  <view class="legal" @click="emit('close')">
    <view class="legal__panel" @click.stop>
      <view class="legal__head">
        <text class="legal__title">{{ content.title }}</text>
        <button type="button" class="legal__close" aria-label="关闭" @click="emit('close')">×</button>
      </view>
      <text class="legal__meta">更新日期：{{ content.updatedAt }}</text>
      <scroll-view class="legal__body" scroll-y>
        <view v-for="sec in content.sections" :key="sec.heading" class="legal__section">
          <text class="legal__heading">{{ sec.heading }}</text>
          <text class="legal__text">{{ sec.body }}</text>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.legal {
  position: absolute;
  inset: 0;
  z-index: 28;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba($ftl-gf-ink, 0.6);
}
.legal__panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-4;
  width: 980px;
  max-height: 86%;
  padding: $ftl-space-7;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-lg;
  background: $ftl-gf-paper;
  box-shadow: $ftl-gf-shadow-card;
  color: $ftl-gf-ink;
}
.legal__head { display: flex; align-items: center; justify-content: space-between; }
.legal__title { font-size: $ftl-font-lg; font-weight: 700; }
.legal__close {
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
.legal__meta { font-size: $ftl-font-sm; color: $ftl-gf-ink-soft; }
.legal__body { display: flex; flex-direction: column; gap: $ftl-space-5; min-height: 0; overflow-y: auto; }
.legal__section { display: flex; flex-direction: column; gap: $ftl-space-3; }
.legal__heading { font-size: $ftl-font-md; font-weight: 700; color: $ftl-gf-gold-light; }
.legal__text { font-size: $ftl-font-sm; line-height: 1.55; color: $ftl-gf-ink-soft; }
</style>
