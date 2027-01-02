﻿<script setup lang="ts">
/**
 * 登录页。认证走 REST（§5.1），成功后由 App 层建立 socket 连接。
 *
 * ⚠️ 登录成功必须用**新**令牌重建 WS 会话：应用启动时的连接可能还是匿名/开发身份，
 * 而握手只在建连时读一次 `clientConfig.token`。用 `restartGameSession()` 重建，
 * **不要**从 `main.ts` 导出工厂（会形成入口模块循环依赖）。
 *
 * 开发期提供「以开发身份进入」：直连协调者的 mock 时不需要 token。
 *
 * 页面栈（Task 3）：本页是 `pages.json` 的**首个页面**（冷启动入口）。本地有令牌时
 * `hydrate()` 已经把 `auth.page` 置成 `'lobby'` ⇒ 走 `usePageAlignment('login')` 对齐。
 *
 * ➊ 重排（本片 Task 1）/ 2026-10-10 去重（用户裁决）：
 *  - `.login__seg` 分段控件是**唯一**的「登录 / 注册」形态切换（选中态 `.login__seg-item--active`）；
 *  - `.login__actions` 只有**一颗**主按钮：文案随形态变「登录 / 注册」（提交中「登录中… / 注册中…」）。
 *    旧版那颗「另一个动作直接提交」的次按钮已删 —— 与分段控件语义重复，且会跳过
 *    注册态的两次密码校验；走注册路径 = 先点分段「注册」、再点主按钮（探针同步迁移）；
 *  - 注册态多一个确认密码字段（纯 UI 字段，从不发给服务端）；
 *  - 密码可见性只改 input 的 `type`（默认必须是 `password`）；
 *  - 提交中主按钮文案变「登录中… / 注册中…」并禁用（M06 的 UI 面）。
 *
 * ⚠️ 校验只做**非空**与「注册态两次密码一致」（R650）：手机号/密码的格式权威判定在服务端，
 * 前端不重复（§12 精神：不造第二个真源）。
 */
import { computed, ref, watch } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useGameStore } from '../../stores/game';
import { restartGameSession } from '../../composables/useGameSession';
import { refreshInviteBootConfig } from '../../composables/useClientConfig';
import { usePageAlignment } from '../../composables/usePageAlignment';
import AvatarPicker from '../../components/AvatarPicker.vue';
import { avatarPresetSrc, pickRandomAvatarId } from '../../game/avatar-presets';
import LegalDocumentDialog from '../../components/LegalDocumentDialog.vue';
import ChangePasswordDialog from '../../components/ChangePasswordDialog.vue';
import { recordConsent } from '../../legal/consent';
/** 片①：横屏画布（R710）。 */
import LandscapeStage from '../../components/LandscapeStage.vue';
import NoticeStack from '../../components/NoticeStack.vue';
import { usePageNotices } from '../../composables/usePageNotices';

const auth = useAuthStore();
const game = useGameStore();
usePageAlignment('login');

/**
 * 提示收敛（Task 5）：本页错误不再占文档流，统一走 `NoticeStack` 浮层（挂在
 * `LandscapeStage` 的 `overlay` 槽）。
 *
 * 两个状态位：
 *  - `field`：纯前端字段校验（error 8s 自消）；
 *  - `auth`：`auth.error` 的投影，**sticky**（`durationMs: 0`）到下一次提交 ——
 *    登录/注册开始时 store 会先清 `error`，watch 收到空串 ⇒ `setNotice` 自动 dismiss。
 *    `immediate: true`：BACK_TO_LOBBY 踢出 / 冷启动失效留下的原因在挂载时就呈现。
 */
const notices = usePageNotices();
const { items: noticeItems } = notices;

watch(
  () => auth.error,
  (text) => {
    notices.setNotice('auth', text, { level: 'error', durationMs: 0 });
  },
  { immediate: true },
);

function setFieldError(text: string): void {
  notices.setNotice('field', text, { level: 'error' });
}

type AuthMode = 'login' | 'register';

const mode = ref<AuthMode>('login');
const forcedChange = computed(() => auth.loggedIn && auth.mustChangePassword);
const forgotOpen = ref(false);
const phone = ref('');
const password = ref('');
/** 确认密码：**仅注册态**渲染，也从不出现在请求载荷里。 */
const confirm = ref('');
/** 昵称（昵称片）：**仅注册态**渲染，必填、trim 后 1–20 字符。 */
const nickname = ref('');
/** 代理分润（2026-10-26）：可选/必填邀请码；仅入口开启或 boot 失败兜底时渲染。 */
const inviteCode = ref('');
const inviteConfigLoading = ref(false);
const inviteBootFailed = ref(false);
let inviteLoadPromise: Promise<void> | null = null;
const INVITE_BOOT_TIMEOUT_MS = 3000;
const showPassword = ref(false);
const busy = ref(false);
/** D24：协议同意（默认不勾选）与文档弹层。 */
const agreeChecked = ref(false);
const legalDoc = ref<'terms' | 'privacy' | null>(null);
/** 头像（2026-12-29）：注册态默认随机预选一张；可选。 */
const avatar = ref(pickRandomAvatarId());
const avatarPickerOpen = ref(false);

const isRegister = computed(() => mode.value === 'register');
/**
 * 邀请码字段门控：注册态 ∧ 服务端开关。登录页在**每次进入注册态**懒拉一次
 * `GET /api/config/boot`（公开白名单；只回 version + agentInviteEnabled/Required）。
 * 即使全量配置已加载也刷新：退出登录会保留旧配置快照，运营刚开启必填时旧 false
 * 会把字段永久藏住（只能杀进程恢复）。boot 失败 ⇒ 兜底展示输入框。
 */
const showInviteCode = computed(
  () => isRegister.value && (game.agentInviteEnabled === true || inviteBootFailed.value),
);
const inviteRequired = computed(
  () => showInviteCode.value && game.agentInviteRequired === true,
);
function ensureInviteConfig(): Promise<void> {
  if (inviteLoadPromise !== null) return inviteLoadPromise;
  inviteLoadPromise = (async () => {
    inviteConfigLoading.value = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), INVITE_BOOT_TIMEOUT_MS);
      });
      const ok = await Promise.race([refreshInviteBootConfig(), timeout]);
      inviteBootFailed.value = !ok;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      inviteConfigLoading.value = false;
      inviteLoadPromise = null;
    }
  })();
  return inviteLoadPromise;
}
/** 主按钮文案：正在提交时进入加载态（禁用态/加载态文案只在 `busy` 期间出现）。 */
const primaryLabel = computed(() => {
  if (busy.value) return isRegister.value ? '注册中…' : '登录中…';
  return isRegister.value ? '注册' : '登录';
});

/**
 * 开发态幽灵入口的门（仅 dev/mock 调试用，生产构建必须消失）。
 *
 * ⚠️ **必须在 `<script>` 里读、模板只引用变量**：Vue 模板表达式解析器不是 module 模式，
 * 在模板里直接写 `import.meta.env.DEV` 会编译失败（`import.meta may appear only with
 * sourceType: "module"`，实测收集期炸一片用例）。这里仍是**直接属性访问**
 *（config.ts 纪律：不得写 `typeof import.meta` 守卫），构建期照样被替换成字面量。
 * vitest 下 DEV=true ⇒ 幽灵按钮在测试里照常存在。
 */
const isDev = import.meta.env.DEV;

function setMode(next: AuthMode) {
  mode.value = next;
  // 切形态后旧字段错误已不对应（「两次密码不一致」在登录态没有意义）。
  notices.dismiss('field');
  // 代理分润：首次进入注册态懒拉配置（失败不阻塞；字段保持隐藏）。
  if (next === 'register') void ensureInviteConfig();
}

/**
 * 字段级校验（R650）：只有这三条。
 *
 * 手机号/密码的**格式**判定属于服务端（前端不造第二个真源）⇒ 这里只看「填了没有」
 * 与「注册态两次输入是否一致」。
 */
function validate(): string {
  if (!phone.value.trim()) return '请输入手机号';
  if (!password.value) return '请输入密码';
  if (isRegister.value && confirm.value !== password.value) return '两次输入的密码不一致';
  // 昵称（昵称片）：校验顺序放在密码之后，保持既有「两次密码不一致」优先的体验。
  if (isRegister.value && !nickname.value.trim()) return '请输入昵称';
  if (isRegister.value && nickname.value.trim().length > 20) return '昵称最多 20 个字符';
  if (inviteRequired.value && !inviteCode.value.trim()) return '请填写邀请码';
  if (!agreeChecked.value) return '请先阅读并同意用户协议和隐私政策';
  return '';
}

/**
 * 提交**当前形态**的动作。
 *
 * ⚠️ **不再是 `<form @submit.prevent>`**（Task 2 的 A 项按派工单把 `form` 改成 `view`，
 * 见标签映射表）。语义不变：`.login__actions` 里那颗主按钮的 `@click` 按当前分段形态
 * 走「登录」或「注册」（形态由顶部 `.login__seg` 唯一决定）。
 *
 * 注：`label` → `view` 后失去了「点文字聚焦输入框」的原生关联。uni-app 里
 * 内层原生 input 由运行时生成，恢复它要依赖 `uni.createSelectorQuery().node()`，
 * 在 jsdom 测试环境里不可用 ⇒ 不为一个便利行为引入跨端不确定代码。
 */
async function submit() {
  if (busy.value) return;
  // 双击守卫必须在 await 之前置 busy；注册态先等 boot（避免旧快照把必填显示成选填）。
  busy.value = true;
  try {
    if (isRegister.value) await ensureInviteConfig();
    const invalid = validate();
    if (invalid) {
      setFieldError(invalid);
      return;
    }
    notices.dismiss('field');
    let signed: boolean;
    if (isRegister.value) {
      const code = showInviteCode.value ? inviteCode.value.trim().toUpperCase() : '';
      signed = code
        ? await auth.signUp(phone.value.trim(), password.value, nickname.value.trim(), code, avatar.value)
        : await auth.signUp(phone.value.trim(), password.value, nickname.value.trim(), undefined, avatar.value);
    } else {
      signed = await auth.signIn(phone.value.trim(), password.value);
    }
    if (signed) {
      recordConsent(auth.userId);
      if (!auth.mustChangePassword) restartGameSession();
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <LandscapeStage tone="day">
    <view class="login" :class="auth.page !== 'login' ? 'login--boot' : 'ftl-page-in'">
      <template v-if="auth.page !== 'login'">
        <view class="login__boot">
          <image class="login__boot-logo" src="/static/ui/logo.png" mode="aspectFit" />
          <image class="login__boot-emblem" src="/static/ui/emblem-jade.png" mode="aspectFit" />
          <text class="login__boot-dots">● ● ●</text>
        </view>
      </template>
      <template v-else>
        <view v-if="!forcedChange" class="login__brand">
          <image class="login__logo" src="/static/ui/logo.png" mode="aspectFit" />
        </view>
        <view v-if="!forcedChange" class="login__hero">
          <view class="login__ring" aria-hidden="true"></view>
          <view class="login__slogan">
            <text class="login__slogan-main">雅致国风 · 畅快对局</text>
            <text class="login__slogan-sub">棋牌 · 麻将 · 好友房</text>
          </view>
        </view>

        <view v-if="!forcedChange" class="login__panel">
          <text class="login__card-title">账号登录</text>
          <view class="login__card-rule" />
          <view class="login__seg">
            <button type="button" class="login__seg-item" :class="{ 'login__seg-item--active': !isRegister }" @click="setMode('login')">登录</button>
            <button type="button" class="login__seg-item" :class="{ 'login__seg-item--active': isRegister }" @click="setMode('register')">注册</button>
          </view>

          <view class="login__form">
            <view class="login__field login__field--phone">
              <text>手机号</text>
              <input v-model="phone" type="text" autocomplete="username" placeholder="13800000000" />
            </view>
            <view class="login__field login__field--password">
              <text>密码</text>
              <input v-model="password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" placeholder="••••••" />
              <button type="button" class="login__toggle-visibility" @click="showPassword = !showPassword">
                {{ showPassword ? '隐藏' : '显示' }}
              </button>
            </view>
            <view v-if="!isRegister" class="login__forgot-wrap">
              <button type="button" class="login__forgot" @click="forgotOpen = !forgotOpen">
                {{ forgotOpen ? '收起找回说明' : '忘记密码？' }}
              </button>
              <text v-if="forgotOpen" class="login__forgot-tip">
                忘记密码请联系客服重置；重置后会获得一次性初始密码，首次登录须先修改密码，如提示绑定其他设备请联系客服解绑设备。
              </text>
            </view>
            <view v-if="isRegister" class="login__field login__field--confirm">
              <text>确认密码</text>
              <input v-model="confirm" type="password" autocomplete="new-password" placeholder="再次输入密码" />
            </view>
            <view v-if="isRegister" class="login__field login__field--nickname">
              <text>昵称</text>
              <input v-model="nickname" type="text" maxlength="20" placeholder="1–20 个字符" />
            </view>
            <view v-if="isRegister" class="login__field login__field--avatar">
              <text>头像</text>
              <view class="login__avatar-row">
                <image
                  class="login__avatar-preview"
                  :src="avatarPresetSrc(avatar)"
                  mode="aspectFill"
                />
                <button
                  type="button"
                  class="btn btn--small login__avatar-choose"
                  @click="avatarPickerOpen = true"
                >
                  选择头像
                </button>
              </view>
            </view>
            <view v-if="showInviteCode" class="login__field login__field--invite">
              <text>{{ inviteRequired ? '邀请码（必填）' : (inviteBootFailed && !game.agentInviteEnabled ? '邀请码' : '邀请码（选填）') }}</text>
              <input v-model="inviteCode" type="text" maxlength="16" placeholder="填写代理邀请码" />
            </view>

            <view class="login__agree" role="checkbox" :aria-checked="agreeChecked ? 'true' : 'false'" tabindex="0" @click="agreeChecked = !agreeChecked" @keydown.enter.prevent="agreeChecked = !agreeChecked" @keydown.space.prevent="agreeChecked = !agreeChecked">
              <view class="login__agree-box" :class="{ 'login__agree-box--on': agreeChecked }"><text v-if="agreeChecked" class="login__agree-tick">✓</text></view>
              <text class="login__agree-text">我已阅读并同意</text>
              <button type="button" class="login__agree-link" @click.stop="legalDoc = 'terms'">《用户协议》</button>
              <text class="login__agree-text">和</text>
              <button type="button" class="login__agree-link" @click.stop="legalDoc = 'privacy'">《隐私政策》</button>
            </view>

            <view class="login__actions">
              <button type="button" class="btn btn--primary" :disabled="busy" @click="submit">
                {{ primaryLabel }}
              </button>
            </view>
          </view>
        </view>

        <button v-if="isDev && !forcedChange" type="button" class="btn btn--ghost" @click="auth.enterAsDevUser()">
          以开发身份进入（连 mock 用）
        </button>
        <LegalDocumentDialog v-if="legalDoc" :doc="legalDoc" @close="legalDoc = null" />
        <ChangePasswordDialog v-if="forcedChange" forced />
        <AvatarPicker
          :open="avatarPickerOpen"
          :current="avatar"
          title="选择头像"
          @select="avatar = $event; avatarPickerOpen = false"
          @close="avatarPickerOpen = false"
        />
      </template>
    </view>

    <template #overlay>
      <NoticeStack :items="noticeItems" surface="login" @dismiss="notices.dismiss" />
    </template>
  </LandscapeStage>
</template>

<style scoped lang="scss">
@import "../../styles/animations.scss";

$login-panel-top: 76px;

.login {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: $ftl-space-6;
  overflow: hidden;
}
.login--boot { display: flex; align-items: center; justify-content: center; }
.login__boot { display: flex; flex-direction: column; align-items: center; gap: $ftl-space-6; }
.login__boot-logo { width: 384px; height: 192px; }
.login__boot-emblem { width: 220px; height: 256px; }
.login__boot-dots { font-size: $ftl-font-md; color: $ftl-gf-gold-light; letter-spacing: 6px; }

.login__brand { position: absolute; left: $ftl-space-10; top: $ftl-space-8; z-index: 2; }
.login__logo { width: 192px; height: 96px; }

.login__hero {
  position: absolute;
  left: 120px;
  top: 190px;
  width: 560px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $ftl-space-6;
}
.login__ring {
  width: 400px;
  height: 400px;
  border-radius: 50%;
  border: $ftl-hairline solid $ftl-gf-gold;
  background: rgba($ftl-gf-paper, 0.55);
  background-image: $ftl-art-emblem-jade;
  background-repeat: no-repeat;
  background-position: center;
  background-size: 280px 326px;
  box-shadow: $ftl-gf-shadow-card;
}
.login__slogan {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $ftl-space-2;
  padding: $ftl-space-4 $ftl-space-8;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: rgba($ftl-gf-paper, 0.88);
}
.login__slogan-main { font-size: $ftl-font-lg; font-weight: 700; color: $ftl-gf-ink; letter-spacing: 4px; }
.login__slogan-sub { font-size: $ftl-font-sm; color: $ftl-gf-ink-soft; letter-spacing: 3px; }

.login__panel {
  position: absolute;
  right: 90px;
  top: $login-panel-top;
  box-sizing: border-box;
  width: 540px;
  max-height: calc(100% - $login-panel-top - $ftl-space-6);
  padding: $ftl-space-7 $ftl-space-8 $ftl-space-6;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-4;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-lg;
  background: $ftl-gf-paper;
  background-image: $ftl-art-paper-texture;
  background-repeat: repeat;
  background-size: 128px 128px;
  box-shadow: $ftl-gf-shadow-card;
}
.login__panel > view,
.login__panel > text { flex-shrink: 0; }
.login__card-title { text-align: center; font-size: $ftl-font-lg; font-weight: 700; color: $ftl-gf-ink; letter-spacing: 3px; }
.login__card-rule { height: $ftl-hairline; background: linear-gradient(90deg, transparent, $ftl-gf-gold, transparent); }

.login__seg {
  box-sizing: border-box;
  display: flex;
  gap: $ftl-space-3;
  padding: $ftl-space-2;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  border: $ftl-hairline solid $ftl-gf-outline;
}
.login__seg-item {
  box-sizing: border-box;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: $ftl-control-h-sm;
  margin: 0;
  padding: 0 $ftl-space-5;
  border: $ftl-hairline solid transparent;
  border-radius: $ftl-radius-sm;
  background: transparent;
  color: $ftl-gf-ink-soft;
  font-size: $ftl-font-md;
  font-weight: 700;
  line-height: 1.2;
}
.login__seg-item--active { background: $ftl-gf-jade; border-color: $ftl-gf-gold-light; color: $ftl-gf-ivory; }

.login__form { display: flex; flex-direction: column; gap: $ftl-space-4; }
.login__field {
  display: flex;
  flex-direction: column;
  gap: $ftl-space-2;
  font-size: $ftl-font-sm;
  font-weight: 700;
  color: $ftl-gf-ink-soft;
}
.login__field input {
  box-sizing: border-box;
  width: 100%;
  height: $ftl-control-h-sm;
  padding: 0 $ftl-space-6;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper;
  color: $ftl-gf-ink;
  font-size: $ftl-font-md;
}
.login__field--password { display: grid; grid-template-columns: 1fr auto; align-items: center; row-gap: $ftl-space-2; column-gap: $ftl-space-5; }
.login__field--password text { grid-column: span 2; }
.login__toggle-visibility {
  align-self: center;
  margin: 0;
  padding: 0;
  border: 0 solid transparent;
  background: transparent;
  color: $ftl-gf-gold-light;
  font-size: $ftl-font-sm;
  font-weight: 700;
  line-height: 1.2;
}
.login__forgot-wrap { display: flex; flex-direction: column; align-items: flex-start; gap: $ftl-space-2; }
.login__forgot {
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
.login__forgot-tip {
  font-size: $ftl-font-sm;
  line-height: 1.5;
  color: $ftl-gf-ink-soft;
}
.login__agree { display: flex; align-items: center; flex-wrap: wrap; gap: $ftl-space-2; font-size: $ftl-font-sm; color: $ftl-gf-ink-soft; }
.login__agree-box {
  width: 32px;
  height: 32px;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-sm;
  background: $ftl-gf-paper;
  display: flex;
  align-items: center;
  justify-content: center;
}
.login__agree-box--on { background: $ftl-gf-jade; border-color: $ftl-gf-gold-light; }
.login__agree-tick { color: $ftl-gf-ivory; font-size: $ftl-font-sm; font-weight: 700; }
.login__agree-text { font-size: $ftl-font-sm; color: $ftl-gf-ink-soft; }
.login__agree-link {
  border: none;
  background: transparent;
  padding: 0;
  margin: 0;
  min-height: 0;
  line-height: 1.2;
  box-shadow: none;
  color: $ftl-gf-gold-light;
  font-size: $ftl-font-sm;
  font-weight: 700;
  text-decoration: underline;
  &::after { border: none; }
}
.login__actions { display: flex; flex-direction: row; gap: $ftl-space-5; margin-top: $ftl-space-6; }
.login__actions .btn {
  flex: 1 1 0;
  min-height: $ftl-control-h-sm;
  margin: 0;
  border-radius: $ftl-radius-md;
  font-weight: 700;
}
.btn {
  @include ftl-btn;
  border-color: $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink;
  background-image: none;
}
.login__actions .btn--primary {
  border-color: $ftl-gf-gold-light;
  background: linear-gradient(180deg, $ftl-gf-jade 0%, $ftl-gf-jade-deep 100%);
  color: $ftl-gf-ivory;
  border-radius: $ftl-radius-md;
  box-shadow: $ftl-gf-shadow-btn;
}
.btn--ghost {
  position: absolute;
  left: $ftl-space-10;
  bottom: $ftl-space-8;
  min-height: $ftl-control-h-sm;
  padding: 0 $ftl-space-6;
  border-style: dashed;
  border-color: $ftl-gf-outline;
  background: transparent;
  background-image: none;
  color: $ftl-gf-ink-soft;
  font-size: $ftl-font-sm;
}
.btn[disabled] { opacity: 0.6; }

.login__field--avatar { align-items: flex-start; }
.login__avatar-row {
  display: flex;
  align-items: center;
  gap: $ftl-space-4;
}
.login__avatar-preview {
  box-sizing: border-box;
  width: $ftl-control-h-sm;
  height: $ftl-control-h-sm;
  overflow: hidden;
  border: $ftl-hairline solid $ftl-gf-gold;
  border-radius: $ftl-radius-pill;
  background: $ftl-gf-paper-deep;
}
.login__avatar-choose { margin: 0; }
</style>
