<script setup lang="ts">
/**
 * 玩家修改密码弹层（账号安全闭环）。
 *
 * - 旧密码 / 新密码 / 确认新密码；各字段独立显示隐藏切换（只改 input type）；
 * - 客户端预检：非空 / 6–64 字符 / 两次一致 / 不得与旧密码相同（服务端仍为权威）；
 * - 提交加载态（防双击）、错误人话（来自 auth.changePassword 归一）；
 * - `forced`（客服重置后首登强制改密）：隐藏关闭按钮，遮罩/ESC 不关闭，仅「退出登录」可离开。
 */
import { computed, ref } from 'vue';
import { useAuthStore } from '../stores/auth';

const props = withDefaults(defineProps<{ forced?: boolean }>(), { forced: false });
const emit = defineEmits<{ (e: 'close'): void; (e: 'success'): void }>();

const auth = useAuthStore();
const oldPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const showOld = ref(false);
const showNew = ref(false);
const showConfirm = ref(false);
const busy = ref(false);
const error = ref('');

const title = computed(() => (props.forced ? '首次登录请先修改密码' : '修改密码'));

/** 遮罩/ESC：forced 模式不得关闭（防绕过强制改密），仅普通模式可关闭。 */
function onMaskOrEscape(): void {
  if (!props.forced) emit('close');
}

async function exitLogin(): Promise<void> {
  if (busy.value) return;
  await auth.signOut();
  emit('close');
}

async function submit(): Promise<void> {
  if (busy.value) return;
  error.value = '';
  const oldPw = oldPassword.value;
  const nextPw = newPassword.value;
  const confirmPw = confirmPassword.value;
  let invalid = '';
  if (!oldPw) invalid = '请输入旧密码';
  else if (!nextPw) invalid = '请输入新密码';
  else if (nextPw.length < 6 || nextPw.length > 64) invalid = '新密码长度须为 6–64 字符';
  else if (nextPw !== confirmPw) invalid = '两次输入的新密码不一致';
  else if (nextPw === oldPw) invalid = '新密码不能与旧密码相同';
  if (invalid) {
    error.value = invalid;
    return;
  }
  busy.value = true;
  try {
    const ok = await auth.changePassword(oldPw, nextPw);
    if (ok) {
      emit('success');
      return;
    }
    error.value = auth.error || '修改密码失败，请稍后重试';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <view class="chg" tabindex="0" @click="onMaskOrEscape" @keydown.esc="onMaskOrEscape">
    <view class="chg__panel" @click.stop>
      <view class="chg__head">
        <text class="chg__title">{{ title }}</text>
        <button v-if="!forced" type="button" class="chg__close" aria-label="关闭" @click="emit('close')">×</button>
      </view>
      <text class="chg__hint">
        {{ forced ? '请先设置新密码；修改成功后需重新登录，当前对局将断开。' : '修改成功后需重新登录，当前对局将断开。' }}
      </text>

      <view class="chg__field">
        <text class="chg__label">旧密码</text>
        <view class="chg__input-row">
          <input
            v-model="oldPassword"
            class="chg__input"
            data-field="old"
            :type="showOld ? 'text' : 'password'"
            autocomplete="current-password"
            placeholder="请输入当前密码"
          />
          <button
            type="button"
            class="chg__toggle"
            data-toggle="old"
            :aria-label="showOld ? '隐藏旧密码' : '显示旧密码'"
            @click="showOld = !showOld"
          >
            {{ showOld ? '隐藏' : '显示' }}
          </button>
        </view>
      </view>

      <view class="chg__field">
        <text class="chg__label">新密码</text>
        <view class="chg__input-row">
          <input
            v-model="newPassword"
            class="chg__input"
            data-field="new"
            :type="showNew ? 'text' : 'password'"
            autocomplete="new-password"
            placeholder="6–64 个字符，且不得与旧密码相同"
          />
          <button
            type="button"
            class="chg__toggle"
            data-toggle="new"
            :aria-label="showNew ? '隐藏新密码' : '显示新密码'"
            @click="showNew = !showNew"
          >
            {{ showNew ? '隐藏' : '显示' }}
          </button>
        </view>
      </view>

      <view class="chg__field">
        <text class="chg__label">确认新密码</text>
        <view class="chg__input-row">
          <input
            v-model="confirmPassword"
            class="chg__input"
            data-field="confirm"
            :type="showConfirm ? 'text' : 'password'"
            autocomplete="new-password"
            placeholder="再次输入新密码"
          />
          <button
            type="button"
            class="chg__toggle"
            data-toggle="confirm"
            :aria-label="showConfirm ? '隐藏确认密码' : '显示确认密码'"
            @click="showConfirm = !showConfirm"
          >
            {{ showConfirm ? '隐藏' : '显示' }}
          </button>
        </view>
      </view>

      <text v-if="error" class="chg__error" role="alert">{{ error }}</text>

      <view class="chg__actions">
        <button v-if="forced" type="button" class="chg__btn" :disabled="busy" @click="exitLogin">退出登录</button>
        <button type="button" class="chg__btn chg__btn--primary" :disabled="busy" @click="submit">
          {{ busy ? '提交中…' : '确认修改' }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.chg {
  position: absolute;
  inset: 0;
  z-index: 32;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba($ftl-gf-ink, 0.6);
}
.chg__panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-4;
  width: 560px;
  max-height: 92%;
  padding: $ftl-space-7;
  overflow-y: auto;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-lg;
  background: $ftl-gf-paper;
  box-shadow: $ftl-gf-shadow-card;
  color: $ftl-gf-ink;
}
.chg__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $ftl-space-4;
}
.chg__title {
  font-size: $ftl-font-lg;
  font-weight: 700;
}
.chg__close {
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
.chg__hint {
  font-size: $ftl-font-sm;
  line-height: 1.5;
  color: $ftl-gf-ink-soft;
}
.chg__field {
  display: flex;
  flex-direction: column;
  gap: $ftl-space-2;
}
.chg__label {
  font-size: $ftl-font-sm;
  font-weight: 700;
  color: $ftl-gf-ink-soft;
}
.chg__input-row {
  display: flex;
  align-items: center;
  gap: $ftl-space-4;
}
.chg__input {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  height: $ftl-control-h-sm;
  padding: 0 $ftl-space-5;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper;
  color: $ftl-gf-ink;
  font-size: $ftl-font-md;
}
.chg__toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 88px;
  min-height: $ftl-control-h-sm;
  margin: 0;
  padding: 0 $ftl-space-4;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink-soft;
  font-size: $ftl-font-sm;
  font-weight: 700;
  line-height: 1;
  &::after { border: none; }
}
.chg__error {
  font-size: $ftl-font-sm;
  line-height: 1.5;
  color: $ftl-gf-vermilion-deep;
}
.chg__actions {
  display: flex;
  gap: $ftl-space-5;
  margin-top: $ftl-space-3;
}
.chg__btn {
  box-sizing: border-box;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  height: $ftl-control-h-sm;
  min-height: $ftl-control-h-sm;
  margin: 0;
  padding: 0 $ftl-space-4;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink;
  font-size: $ftl-font-md;
  font-weight: 700;
  line-height: 1;
  text-align: center;
  &::after { border: none; }
}
.chg__btn--primary {
  border-color: $ftl-gf-gold-light;
  background: $ftl-gf-jade;
  color: $ftl-gf-ivory;
}
.chg__btn[disabled] {
  opacity: 0.6;
}
</style>
