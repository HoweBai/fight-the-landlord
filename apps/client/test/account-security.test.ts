/**
 * 玩家账号安全闭环（客户端）：
 *  - REST 改密端点；会话存储 mustChangePassword 持久化与 refresh 保留；
 *  - auth store 强制改密态 / 改密成功清本地会话 / 错误人话映射；
 *  - primeGameSessionFactory（强制态不建 WS，改密后重登可重建）。
 */
import { readFileSync } from 'node:fs';
import { flushPromises, mount } from '@vue/test-utils';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { installUniStub } from './helpers/uni-stub';
import { FakeSocket, flushHandshakes, resolveHandshakeAuth } from './helpers/fake-socket';
import type { SocketAuth, SocketFactory } from '../src/net/transport';
import { ErrCode } from '@fight-the-landlord/protocol';
import { clientConfig } from '../src/config';
import {
  clearSession,
  loadSession,
  saveSession,
  STORAGE_KEYS,
} from '../src/net/storage';
import { changePassword as restChangePassword } from '../src/net/rest';
import { useAuthStore } from '../src/stores/auth';
import ChangePasswordDialog from '../src/components/ChangePasswordDialog.vue';
import SettingsDialog from '../src/components/SettingsDialog.vue';
import LoginPage from '../src/pages/login/login.vue';
import { startGameSession } from '../src/composables/useGameSession';
import {
  isGameSessionReady,
  primeGameSessionFactory,
  restartGameSession,
  stopGameSession,
} from '../src/composables/useGameSession';

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status < 400,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

const BASE_SESSION = {
  accessToken: 'a1',
  refreshToken: 'r1',
  userId: 'u1',
  phone: '13800000000',
  nickname: '阿豆',
  // 第十五批合并远端头像线：StoredSession 全链路含 avatar（缺省 ''）。
  avatar: '',
};

function makeJwt(expEpoch: number): string {
  const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp: expEpoch })}.sig`;
}

function memoryUni() {
  return installUniStub();
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  clientConfig.token = '';
  memoryUni();
  vi.unstubAllGlobals();
});

afterEach(() => {
  stopGameSession();
  vi.unstubAllGlobals();
});

describe('rest.changePassword', () => {
  it('POST /users/me/password：body 仅 oldPassword/newPassword、带 Bearer、统一信封解析', async () => {
    clientConfig.token = 'tok-1';
    const fetchMock = vi.fn(async () => jsonResponse({ code: 0, data: { relogin: true } }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await restChangePassword('oldpass1', 'newpass1');

    expect(res).toEqual({ code: 0, data: { relogin: true } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toContain('/users/me/password');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
    expect(JSON.parse(String(init.body))).toEqual({ oldPassword: 'oldpass1', newPassword: 'newpass1' });
  });
});

describe('storage mustChangePassword 全链路', () => {
  it('save/load 保留 true；旧会话无字段按 false；clear 清除存储键', async () => {
    saveSession({ ...BASE_SESSION, mustChangePassword: true });
    expect(loadSession()).toEqual({ ...BASE_SESSION, mustChangePassword: true });
    expect(localStorage.getItem(STORAGE_KEYS.mustChangePassword)).toBe('1');

    clearSession();
    expect(localStorage.getItem(STORAGE_KEYS.mustChangePassword)).toBeNull();

    saveSession({ ...BASE_SESSION, mustChangePassword: false });
    expect(loadSession()).toEqual({ ...BASE_SESSION, mustChangePassword: false });
  });

  it('token-refresh 轮换保留 mustChangePassword=true（不丢强制标志）', async () => {
    vi.resetModules();
    const { clientConfig: cfg } = await import('../src/config');
    const { saveSession: save, loadSession: load } = await import('../src/net/storage');
    const expired = makeJwt(Math.floor(Date.now() / 1000) - 600);
    cfg.token = expired;
    save({
      accessToken: expired,
      refreshToken: 'r1',
      userId: 'u1',
      phone: '13800000000',
      nickname: '阿豆',
      mustChangePassword: true,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ code: 0, data: { accessToken: 'a2', refreshToken: 'r2' } })),
    );
    const { rotateRefreshToken } = await import('../src/net/token-refresh');
    expect(await rotateRefreshToken()).toBe('rotated');
    const stored = load();
    expect(stored?.accessToken).toBe('a2');
    expect(stored?.mustChangePassword).toBe(true);
  });
});

describe('auth store：强制改密状态与 changePassword', () => {
  it('applySession mustChangePassword=true ⇒ 留在登录页（不跳大厅）、持久化 true', () => {
    const auth = useAuthStore();
    auth.applySession({
      accessToken: 'a1',
      refreshToken: 'r1',
      user: { id: 'u1', phone: '13800000000', mustChangePassword: true },
    });
    expect(auth.loggedIn).toBe(true);
    expect(auth.mustChangePassword).toBe(true);
    expect(auth.page).toBe('login');
    expect(loadSession()?.mustChangePassword).toBe(true);
  });

  it('applySession false ⇒ 正常跳大厅；hydrate true ⇒ 保持登录页并恢复标志', () => {
    const auth = useAuthStore();
    auth.applySession({
      accessToken: 'a1',
      refreshToken: 'r1',
      user: { id: 'u1', phone: '13800000000', mustChangePassword: false },
    });
    expect(auth.mustChangePassword).toBe(false);
    expect(auth.page).toBe('lobby');

    setActivePinia(createPinia());
    saveSession({ ...BASE_SESSION, mustChangePassword: true });
    const auth2 = useAuthStore();
    expect(auth2.hydrate()).toBe(true);
    expect(auth2.loggedIn).toBe(true);
    expect(auth2.mustChangePassword).toBe(true);
    expect(auth2.page).toBe('login');
  });

  it('changePassword 成功：清本地会话/WS 会话 + 回登录页提示「密码已修改，请重新登录」', async () => {
    saveSession(BASE_SESSION);
    const auth = useAuthStore();
    auth.hydrate();
    startWithFactoryForTest();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ code: 0, data: { relogin: true } })));

    await expect(auth.changePassword('oldpass1', 'newpass1')).resolves.toBe(true);
    expect(loadSession()).toBeNull();
    expect(auth.loggedIn).toBe(false);
    expect(auth.mustChangePassword).toBe(false);
    expect(auth.page).toBe('login');
    expect(auth.error).toBe('密码已修改，请重新登录');
    expect(isGameSessionReady()).toBe(false);
  });

  it('changePassword 失败错误人话：11002 服务端文案 / 10006 / 10001 / 10007 / 未知 / 网络异常', async () => {
    const run = async (fetchImpl: () => Promise<Response>) => {
      setActivePinia(createPinia());
      localStorage.clear();
      saveSession(BASE_SESSION);
      clientConfig.token = 'a1';
      const auth = useAuthStore();
      auth.hydrate();
      vi.stubGlobal('fetch', vi.fn(fetchImpl));
      const ok = await auth.changePassword('oldpass1', 'newpass1');
      return { ok, error: auth.error, loggedIn: auth.loggedIn };
    };

    expect(
      await run(async () => jsonResponse({ code: ErrCode.BAD_CREDENTIALS, message: '旧密码错误' }, 401)),
    ).toMatchObject({ ok: false, error: '旧密码错误', loggedIn: true });

    expect(await run(async () => jsonResponse({ code: ErrCode.RATE_LIMITED }, 429))).toMatchObject({
      ok: false,
      error: '尝试次数过多，请稍后再试',
      loggedIn: true,
    });

    expect(
      await run(async () => jsonResponse({ code: ErrCode.BAD_PARAM, message: '新密码不能与旧密码相同' }, 400)),
    ).toMatchObject({ ok: false, error: '新密码不能与旧密码相同', loggedIn: true });

    expect(await run(async () => jsonResponse({ code: ErrCode.UPSTREAM_UNAVAILABLE }, 503))).toMatchObject({
      ok: false,
      error: '服务暂时不可用，请稍后重试',
      loggedIn: true,
    });

    expect(await run(async () => jsonResponse({ code: 99999 }, 500))).toMatchObject({
      ok: false,
      error: '修改密码失败，请稍后重试',
      loggedIn: true,
    });

    const thrown = await run(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(thrown.ok).toBe(false);
    expect(thrown.error).toBe('修改密码失败，请稍后重试');
    expect(thrown.error).not.toContain('Failed to fetch');
  });

  it('changePassword 令牌失效（10004）⇒ 清本地会话回登录页并提示重新登录', async () => {
    saveSession(BASE_SESSION);
    const auth = useAuthStore();
    auth.hydrate();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ code: ErrCode.TOKEN_EXPIRED }, 401)));
    await expect(auth.changePassword('oldpass1', 'newpass1')).resolves.toBe(false);
    expect(auth.loggedIn).toBe(false);
    expect(auth.page).toBe('login');
    expect(auth.error).toBe('登录状态已失效，请重新登录');
    expect(loadSession()).toBeNull();
  });
});

/** 启动一个假 WS 会话（供 clearLocalSession 销毁钩子断言）。 */
function startWithFactoryForTest(): void {
  const factory: SocketFactory = () => new FakeSocket();
  // 通过 prime + restart 建立（不依赖 main.ts 入口）
  primeGameSessionFactory(factory);
  restartGameSession();
}

describe('primeGameSessionFactory（强制改密态不建 WS，重登可重建）', () => {
  it('prime 后 restartGameSession 用当前令牌建连（不抛「会话尚未初始化」）', async () => {
    const hands: SocketAuth[] = [];
    const pending: Array<Promise<void>> = [];
    const factory: SocketFactory = (_url, opts) => {
      pending.push(
        resolveHandshakeAuth(opts.auth).then((h) => {
          hands.push(h);
        }),
      );
      return new FakeSocket();
    };
    primeGameSessionFactory(factory);
    expect(isGameSessionReady()).toBe(false);
    clientConfig.token = 'a-after-change';
    restartGameSession();
    await flushHandshakes(pending);
    expect(hands).toHaveLength(1);
    expect(hands[0]!.token).toBe('a-after-change');
  });

  it('main.ts：强制改密态走 primeGameSessionFactory，不 startGameSession', () => {
    const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    expect(src).toContain('primeGameSessionFactory');
    expect(src).toMatch(/if\s*\(\s*auth\.mustChangePassword\s*\)/);
    expect(src).toContain('auth.mustChangePassword');
  });
});


describe('ChangePasswordDialog（表单/可见性/校验/loading/forced）', () => {
  it('默认密码类型 + 显示隐藏切换（仅改 input type）', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const w = mount(ChangePasswordDialog, { global: { plugins: [pinia] } });
    const oldInput = w.find('input[data-field="old"]');
    const newInput = w.find('input[data-field="new"]');
    expect(oldInput.attributes('type')).toBe('password');
    expect(newInput.attributes('type')).toBe('password');
    await oldInput.setValue('oldpass1');
    await w.find('[data-toggle="old"]').trigger('click');
    expect(w.find('input[data-field="old"]').attributes('type')).toBe('text');
    expect((w.find('input[data-field="old"]').element as HTMLInputElement).value).toBe('oldpass1');
    await w.find('[data-toggle="old"]').trigger('click');
    expect(w.find('input[data-field="old"]').attributes('type')).toBe('password');
  });

  it('客户端预检：空 / 长度 / 两次不一致 / 与旧相同 ⇒ 人话错误且不调 store', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore();
    const spy = vi.spyOn(auth, 'changePassword');
    const w = mount(ChangePasswordDialog, { global: { plugins: [pinia] } });
    const submit = () => w.find('.chg__btn--primary').trigger('click');

    await submit();
    expect(w.find('.chg__error').text()).toContain('请输入旧密码');

    await w.find('input[data-field="old"]').setValue('oldpass1');
    await submit();
    expect(w.find('.chg__error').text()).toContain('请输入新密码');

    await w.find('input[data-field="new"]').setValue('12345');
    await w.find('input[data-field="confirm"]').setValue('12345');
    await submit();
    expect(w.find('.chg__error').text()).toBe('新密码长度须为 6–64 字符');

    await w.find('input[data-field="new"]').setValue('newpass1');
    await w.find('input[data-field="confirm"]').setValue('newpass2');
    await submit();
    expect(w.find('.chg__error').text()).toBe('两次输入的新密码不一致');

    await w.find('input[data-field="new"]').setValue('oldpass1');
    await w.find('input[data-field="confirm"]').setValue('oldpass1');
    await submit();
    expect(w.find('.chg__error').text()).toBe('新密码不能与旧密码相同');
    expect(spy).not.toHaveBeenCalled();
  });

  it('提交成功 emit success；失败显示 store 错误；busy 禁用防双击', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const store = useAuthStore();
    const spy = vi.spyOn(store, 'changePassword').mockResolvedValueOnce(true);
    const w = mount(ChangePasswordDialog, { global: { plugins: [pinia] } });
    await w.find('input[data-field="old"]').setValue('oldpass1');
    await w.find('input[data-field="new"]').setValue('newpass1');
    await w.find('input[data-field="confirm"]').setValue('newpass1');
    await w.find('.chg__btn--primary').trigger('click');
    await flushPromises();
    expect(spy).toHaveBeenCalledWith('oldpass1', 'newpass1');
    expect(w.emitted('success')).toHaveLength(1);

    // 失败 + busy：使用未 resolve 的 Promise 验证双击只调一次
    const pinia2 = createPinia();
    setActivePinia(pinia2);
    const store2 = useAuthStore();
    let resolve!: (v: boolean) => void;
    const pending = new Promise<boolean>((r) => {
      resolve = r;
    });
    const spy2 = vi.spyOn(store2, 'changePassword').mockImplementationOnce(async () => {
      store2.error = '旧密码错误';
      return pending;
    });
    const w2 = mount(ChangePasswordDialog, { global: { plugins: [pinia2] } });
    await w2.find('input[data-field="old"]').setValue('oldpass1');
    await w2.find('input[data-field="new"]').setValue('newpass1');
    await w2.find('input[data-field="confirm"]').setValue('newpass1');
    const btn = w2.find('.chg__btn--primary');
    await btn.trigger('click');
    await btn.trigger('click');
    expect(spy2).toHaveBeenCalledTimes(1);
    expect(btn.attributes('disabled')).toBeDefined();
    expect(btn.text()).toContain('提交中');
    resolve(false);
    await flushPromises();
    expect(w2.find('.chg__error').text()).toBe('旧密码错误');
    expect(w2.emitted('success')).toBeUndefined();
  });

  it('forced：标题/无关闭/遮罩与 ESC 不关闭/退出登录调 signOut；提示对局断开', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore();
    const signOut = vi.spyOn(auth, 'signOut').mockResolvedValue(undefined);
    const w = mount(ChangePasswordDialog, {
      props: { forced: true },
      global: { plugins: [pinia] },
    });
    expect(w.find('.chg__title').text()).toBe('首次登录请先修改密码');
    expect(w.find('.chg__close').exists()).toBe(false);
    expect(w.text()).toContain('修改成功后需重新登录，当前对局将断开');
    await w.find('.chg').trigger('click');
    await w.find('.chg').trigger('keydown', { key: 'Escape' });
    expect(w.emitted('close')).toBeUndefined();
    const exit = w.findAll('.chg__btn').find((b) => b.text().includes('退出登录'));
    expect(exit).toBeDefined();
    await exit!.trigger('click');
    await flushPromises();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('非 forced：有允许点击的关闭按钮（emit close）', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const w = mount(ChangePasswordDialog, { global: { plugins: [pinia] } });
    await w.find('.chg__close').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
  });
});

describe('设置入口 / 忘记密码 / 强制改密登录页', () => {
  it('SettingsDialog 含修改密码入口 emit openChangePassword；既有锚点保持', async () => {
    const w = mount(SettingsDialog, {
      props: { musicOn: true, sfxOn: true, hapticsOn: true, volume: 1 },
    });
    expect(w.findAll('.settings__switch')).toHaveLength(3);
    expect(w.findAll('.settings__link')).toHaveLength(2);
    const entry = w.find('.settings__password');
    expect(entry.exists()).toBe(true);
    await entry.trigger('click');
    expect(w.emitted('openChangePassword')).toHaveLength(1);
  });

  it('lobby/game 设置弹层接线打开 ChangePasswordDialog（源码锚点）', () => {
    for (const file of ['src/pages/lobby/lobby.vue', 'src/pages/game/game.vue']) {
      const src = readFileSync(join(__dirname, '..', file), 'utf8');
      expect(src, file).toContain('ChangePasswordDialog');
      expect(src, file).toContain('@open-change-password="openChangePassword"');
      expect(src, file).toContain('<ChangePasswordDialog');
    }
  });

  it('登录页忘记密码：次级入口（不在动作区按钮内）→ 客服指引；无请求/无输入；默认 2 输入不变', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const w = mount(LoginPage, { global: { plugins: [pinia] } });
    expect(w.findAll('.login__field input')).toHaveLength(2);
    expect(w.findAll('.login__actions .btn')).toHaveLength(1);
    const forgot = w.find('.login__forgot');
    expect(forgot.exists()).toBe(true);
    await forgot.trigger('click');
    const tip = w.find('.login__forgot-tip');
    expect(tip.exists()).toBe(true);
    expect(tip.text()).toContain('客服');
    expect(tip.text()).toContain('一次性初始密码');
    expect(tip.text()).toContain('解绑设备');
    expect(w.findAll('.login__field input')).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('登录页强制改密态：渲染 forced 弹层、隐藏登录表单；登录成功（mustChange=true）不重建游戏会话', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore();
    const hands: string[] = [];
    const factory: SocketFactory = () => {
      hands.push('connect');
      return new FakeSocket();
    };
    startGameSession(factory);
    await flushPromises();
    const before = hands.length;
    const signIn = vi.spyOn(auth, 'signIn').mockImplementation(async () => {
      auth.loggedIn = true;
      auth.mustChangePassword = true;
      auth.page = 'login';
      return true;
    });
    const w = mount(LoginPage, { global: { plugins: [pinia] } });
    await w.find('.login__field--phone input').setValue('13800000000');
    await w.find('.login__field--password input').setValue('oldpass1');
    await w.find('.login__agree').trigger('click');
    await w.find('.login__actions .btn--primary').trigger('click');
    await flushPromises();
    expect(signIn).toHaveBeenCalled();
    expect(hands.length).toBe(before);
    await flushPromises();
    // 强制态渲染 forced 弹层时隐藏登录面板（响应式切换）
    expect(w.find('.chg__panel').exists()).toBe(true);
    expect(w.find('.login__panel').exists()).toBe(false);
  });
});
