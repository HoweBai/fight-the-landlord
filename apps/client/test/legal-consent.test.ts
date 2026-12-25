/** D24：协议同意行、文档弹层、本地同意记录（纯客户端）。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import LoginPage from '../src/pages/login/login.vue';
import { useAuthStore } from '../src/stores/auth';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { FakeSocket } from './helpers/fake-socket';
import { hasConsent, recordConsent } from '../src/legal/consent';
import { LEGAL_VERSION } from '../src/legal/documents';

let pinia: ReturnType<typeof createPinia>;
const mounted: VueWrapper[] = [];
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  localStorage.clear();
  startGameSession(() => new FakeSocket());
});
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount();
  stopGameSession();
  vi.restoreAllMocks();
});

describe('D24 用户协议与隐私政策', () => {
  it('默认不勾选；未勾选提交被拦截且不发请求', async () => {
    const w = mount(LoginPage, { global: { plugins: [pinia] } });
    mounted.push(w);
    const auth = useAuthStore();
    const spy = vi.spyOn(auth, 'signIn').mockResolvedValue(true);
    const box = w.find('.login__agree');
    expect(box.attributes('aria-checked')).toBe('false');
    await w.find('.login__field--phone input').setValue('13800000000');
    await w.find('.login__field--password input').setValue('pass1234');
    await w.find('.login__actions .btn--primary').trigger('click');
    await flushPromises();
    expect(spy).not.toHaveBeenCalled();
    expect(w.text()).toContain('请先阅读并同意用户协议和隐私政策');
  });

  it('勾选后可提交并记录本地同意', async () => {
    const w = mount(LoginPage, { global: { plugins: [pinia] } });
    mounted.push(w);
    const auth = useAuthStore();
    auth.userId = 'u-100';
    const spy = vi.spyOn(auth, 'signIn').mockResolvedValue(true);
    await w.find('.login__field--phone input').setValue('13800000000');
    await w.find('.login__field--password input').setValue('pass1234');
    await w.find('.login__agree').trigger('click');
    expect(w.find('.login__agree').attributes('aria-checked')).toBe('true');
    await w.find('.login__actions .btn--primary').trigger('click');
    await flushPromises();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(hasConsent('u-100')).toBe(true);
    expect(hasConsent('u-other')).toBe(false);
  });

  it('协议文档可打开与关闭', async () => {
    const w = mount(LoginPage, { global: { plugins: [pinia] } });
    mounted.push(w);
    await w.findAll('.login__agree-link')[0]!.trigger('click');
    expect(w.find('.legal').exists()).toBe(true);
    expect(w.find('.legal__title').text()).toBe('用户协议');
    await w.find('.legal__close').trigger('click');
    expect(w.find('.legal').exists()).toBe(false);
    await w.findAll('.login__agree-link')[1]!.trigger('click');
    expect(w.find('.legal__title').text()).toBe('隐私政策');
  });

  it('consent：版本记录与覆盖；recordConsent 写入当前版本', () => {
    expect(hasConsent('u1')).toBe(false);
    recordConsent('u1');
    expect(hasConsent('u1')).toBe(true);
    const raw = JSON.parse(uni.getStorageSync('ftl.legal.consent') as string) as { version: string };
    expect(raw.version).toBe(LEGAL_VERSION);
  });
});
