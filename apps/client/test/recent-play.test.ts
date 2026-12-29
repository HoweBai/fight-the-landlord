/**
 * 「最近玩过」= 真正进牌桌/开局（2026-12-29）：
 *  - room.matched 后 join 成功才记录；join 失败 / payload 缺 gameType 不记录；
 *  - 牌桌挂载时已有 view 也记录（immediate），重复 state_update 不重复写；
 *  - 手动 join 记录见 auth-ui-wiring.test.ts。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession, loadLobbyPrefs } from '../src/net/storage';
import { FakeSocket, playerViewFixture, serverMessage } from './helpers/fake-socket';
import { modeKeyFromRoomInfo, modeKeyFromView } from '../src/gameModes';
import TablePage from '../src/pages/table/table.vue';

let pinia: ReturnType<typeof createPinia>;
const sockets: FakeSocket[] = [];
const wrappers: ReturnType<typeof mount>[] = [];

function login(userId = 'u1') {
  const auth = useAuthStore();
  auth.applySession({
    accessToken: 'a1',
    refreshToken: 'r1',
    user: { id: userId, phone: '13800000000', nickname: '阿豆' },
  });
  return auth;
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  localStorage.clear();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
  while (sockets.length > 0) sockets.pop();
  stopGameSession();
  clearSession();
});

describe('最近玩过：room.matched → join 成功才记录', () => {
  it('麻将变体匹配成功并 join ack 0 ⇒ 记录对应复合键', async () => {
    const auth = login();
    const socket = new FakeSocket();
    sockets.push(socket);
    startGameSession(() => socket);

    socket.push(
      serverMessage(
        'room.matched',
        { roomCode: 'MJ1', seat: 0, gameType: 'mahjong', variant: 'xlch', playerCount: 4 },
        0,
      ),
    );
    expect(loadLobbyPrefs('u1').recentModeKeys, 'join 前不得记录').toEqual([]);
    const join = socket.emittedOf('room.join')[0]!;
    join.ack(null, {
      code: 0,
      data: { roomCode: 'MJ1', seat: 0, players: [] },
    });
    await flushPromises();
    expect(auth.page).toBe('table');
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual(['mahjong:xlch']);
  });

  it('join ack 非 0 ⇒ 不记录最近玩过', async () => {
    login();
    const socket = new FakeSocket();
    sockets.push(socket);
    startGameSession(() => socket);
    socket.push(
      serverMessage('room.matched', { roomCode: 'R1', seat: 1, gameType: 'doudizhu' }, 0),
    );
    socket.emittedOf('room.join')[0]!.ack(null, { code: 12004, message: '房间不存在' });
    await flushPromises();
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual([]);
  });

  it('room.matched 缺 gameType（旧服务端）⇒ 不凭空猜玩法、不记录', async () => {
    login();
    const socket = new FakeSocket();
    sockets.push(socket);
    startGameSession(() => socket);
    socket.push(serverMessage('room.matched', { roomCode: 'OLD', seat: 0 }, 0));
    const join = socket.emittedOf('room.join')[0]!;
    join.ack(null, { code: 0, data: { roomCode: 'OLD', seat: 0, players: [] } });
    await flushPromises();
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual([]);
  });
});

describe('玩法键解析（权威来源，不猜测）', () => {
  it('modeKeyFromView：合法视图解析；坏形状/非法变体返回 null', () => {
    expect(modeKeyFromView(playerViewFixture({ gameType: 'doudizhu' }))).toBe('doudizhu');
    expect(modeKeyFromView({})).toBeNull();
    expect(modeKeyFromView(null)).toBeNull();
    expect(
      modeKeyFromView({ roomCode: 'M1', state: 'playing', gameType: 'mahjong', variant: 'xlch' }),
    ).toBe('mahjong:xlch');
    expect(
      modeKeyFromView({ roomCode: 'M1', state: 'playing', gameType: 'mahjong' }),
    ).toBe('mahjong:xzdd');
    expect(
      modeKeyFromView({ roomCode: 'M1', state: 'playing', gameType: 'mahjong', variant: 'bogus' }),
    ).toBeNull();
  });

  it('modeKeyFromRoomInfo：优先回包权威字段，缺失回落本次 join 参数', () => {
    expect(modeKeyFromRoomInfo({ gameType: 'mahjong', variant: 'xlch' }, 'mahjong', 'xzdd')).toBe(
      'mahjong:xlch',
    );
    expect(modeKeyFromRoomInfo({ gameType: 'paodekuai' }, 'doudizhu', 'xzdd')).toBe('paodekuai');
    expect(modeKeyFromRoomInfo({}, 'mahjong', 'ermj')).toBe('mahjong:ermj');
    expect(modeKeyFromRoomInfo({ gameType: 'mahjong', variant: 'bogus' }, 'mahjong', 'xlch')).toBe(
      'mahjong:xlch',
    );
  });
});

describe('最近玩过：牌桌收到 view（含挂载前已有 view）', () => {
  it('挂载时 view 已存在 ⇒ immediate 记录；后续 state_update 同玩法不重复写', async () => {
    login();
    const store = useGameStore();
    const socket = new FakeSocket();
    sockets.push(socket);
    startGameSession(() => socket);
    store.setRoom('ROOM1', 0);
    store.applySnapshot(playerViewFixture({ gameType: 'doudizhu', version: 1 }));
    expect(loadLobbyPrefs('u1').recentModeKeys, '挂载前未记录').toEqual([]);

    const wrapper = mount(TablePage, { global: { plugins: [pinia] } });
    wrappers.push(wrapper);
    await nextTick();
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual(['doudizhu']);

    // 同一玩法的新视图（version 递增）不再重复写 localStorage
    const writes: string[] = [];
    const orig = uni.setStorageSync.bind(uni);
    uni.setStorageSync = ((key: string, value: string) => {
      writes.push(key);
      return orig(key, value);
    }) as typeof uni.setStorageSync;
    store.applySnapshot(playerViewFixture({ gameType: 'doudizhu', version: 2 }));
    await nextTick();
    expect(writes.filter((k) => k === 'ftl.lobbyPrefs')).toHaveLength(0);
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual(['doudizhu']);
  });
});
