/**
 * Task 2：大厅玩法偏好本地持久化（`ftl.lobbyPrefs`，按 userId 隔离）。
 *
 * 判据：
 *  ① 往返：recordLobbyEnter → loadLobbyPrefs 精确对象；recordLobbyMode 同 key 保留 baseScore、
 *     换 key 清空；recentModeKeys 最新在前、去重、最多 3 个；
 *  ② 账号隔离：u1 写入后 u2 读空；`userId === ''` 读写安全；clearSession 不删除该键；
 *  ③ 不可信输入逐字段清洗：坏 JSON/非对象/字段类型错各自独立处置；超长 key 被拒绝；
 *  ④ 宿主异常（无 uni / 存储后端不可用）不抛异常，读空、写 no-op。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installUniStub } from './helpers/uni-stub';

const KEY = 'ftl.lobbyPrefs';

beforeEach(() => {
  installUniStub();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Task 2：大厅玩法偏好存储', () => {
  it('recordLobbyEnter 写入 lastModeKey / lastBaseScore / recentModeKeys（精确对象）', async () => {
    const { loadLobbyPrefs, recordLobbyEnter } = await import('../src/net/storage');
    recordLobbyEnter('u1', 'mahjong:sx', 15);
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: 'mahjong:sx',
      lastBaseScore: 15,
      recentModeKeys: ['mahjong:sx'],
    });
  });

  it('recordLobbyMode：同 key 保留 lastBaseScore；换 key 清空', async () => {
    const { loadLobbyPrefs, recordLobbyEnter, recordLobbyMode } = await import('../src/net/storage');
    recordLobbyEnter('u1', 'mahjong:sx', 15);
    expect(loadLobbyPrefs('u1').lastBaseScore, '前置：非空').toBe(15);

    recordLobbyMode('u1', 'mahjong:sx');
    expect(loadLobbyPrefs('u1').lastBaseScore, '同 key 不清').toBe(15);

    recordLobbyMode('u1', 'paodekuai');
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: 'paodekuai',
      lastBaseScore: null,
      recentModeKeys: ['mahjong:sx'],
    });
  });

  it('recentModeKeys：最新在前、去重、最多 3 个', async () => {
    const { loadLobbyPrefs, recordLobbyEnter } = await import('../src/net/storage');
    recordLobbyEnter('u1', 'a', 15);
    recordLobbyEnter('u1', 'b', 15);
    recordLobbyEnter('u1', 'c', 15);
    recordLobbyEnter('u1', 'd', 15);
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual(['d', 'c', 'b']);
    recordLobbyEnter('u1', 'b', 15);
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual(['b', 'd', 'c']);
  });

  it('账号隔离：u2 读空、空 userId 读写安全、clearSession 不删除该键', async () => {
    const { loadLobbyPrefs, recordLobbyEnter, recordLobbyMode, clearSession } = await import(
      '../src/net/storage'
    );
    recordLobbyEnter('u1', 'mahjong:sx', 15);
    expect(loadLobbyPrefs('u2')).toEqual({
      userId: 'u2',
      lastModeKey: '',
      lastBaseScore: null,
      recentModeKeys: [],
    });

    recordLobbyMode('', 'doudizhu');
    recordLobbyEnter('', 'doudizhu', 15);
    expect(loadLobbyPrefs('')).toEqual({
      userId: '',
      lastModeKey: '',
      lastBaseScore: null,
      recentModeKeys: [],
    });

    clearSession();
    expect(loadLobbyPrefs('u1'), '同账号在会话结束后仍保留').toEqual({
      userId: 'u1',
      lastModeKey: 'mahjong:sx',
      lastBaseScore: 15,
      recentModeKeys: ['mahjong:sx'],
    });
    expect(loadLobbyPrefs('u2').lastModeKey).toBe('');
  });

  it('写入侧校验：非法 modeKey 写入 no-op；非有限 baseScore 记 null', async () => {
    const { loadLobbyPrefs, recordLobbyMode, recordLobbyEnter } = await import('../src/net/storage');
    recordLobbyMode('u1', '');
    recordLobbyMode('u1', 'a'.repeat(65));
    recordLobbyMode('u1', 123 as never);
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: '',
      lastBaseScore: null,
      recentModeKeys: [],
    });

    recordLobbyEnter('u1', 'doudizhu', Number.NaN as never);
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: 'doudizhu',
      lastBaseScore: null,
      recentModeKeys: ['doudizhu'],
    });
  });

  it('逐字段清洗：坏 JSON / 非对象 / userId 不符 ⇒ 空偏好', async () => {
    const { loadLobbyPrefs } = await import('../src/net/storage');
    const empty = {
      userId: 'u1',
      lastModeKey: '',
      lastBaseScore: null,
      recentModeKeys: [],
    };
    for (const raw of ['not-json', '[]', '"str"', 'null', '{"lastModeKey":"doudizhu"}', '{"userId":"u2","lastModeKey":"doudizhu"}']) {
      localStorage.setItem(KEY, raw);
      expect(loadLobbyPrefs('u1'), raw).toEqual(empty);
    }
  });

  it('逐字段清洗：单字段非法只清洗该字段，其它合法字段保留', async () => {
    const { loadLobbyPrefs } = await import('../src/net/storage');
    localStorage.setItem(
      KEY,
      JSON.stringify({ userId: 'u1', lastModeKey: 123, lastBaseScore: 10, recentModeKeys: ['doudizhu'] }),
    );
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: '',
      lastBaseScore: 10,
      recentModeKeys: ['doudizhu'],
    });
  });

  it('逐字段清洗：lastBaseScore / recentModeKeys / 超长 lastModeKey', async () => {
    const { loadLobbyPrefs } = await import('../src/net/storage');
    for (const bad of ['"15"', '1e999', 'null']) {
      localStorage.setItem(
        KEY,
        `{"userId":"u1","lastModeKey":"doudizhu","lastBaseScore":${bad},"recentModeKeys":[]}`,
      );
      expect(loadLobbyPrefs('u1').lastBaseScore, bad).toBeNull();
    }

    localStorage.setItem(
      KEY,
      JSON.stringify({ userId: 'u1', lastModeKey: 'x', lastBaseScore: 15, recentModeKeys: 'nope' }),
    );
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual([]);

    localStorage.setItem(
      KEY,
      JSON.stringify({
        userId: 'u1',
        lastModeKey: 'a'.repeat(65),
        lastBaseScore: 15,
        recentModeKeys: [1, '', 'a'.repeat(65), 'doudizhu', 'doudizhu', 'mahjong:sx'],
      }),
    );
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: '',
      lastBaseScore: 15,
      recentModeKeys: ['doudizhu', 'mahjong:sx'],
    });
  });

  it('宿主异常：无 uni 不抛且读空；存储后端不可用（setStorageSync 抛）不抛', async () => {
    const { loadLobbyPrefs, recordLobbyEnter } = await import('../src/net/storage');
    vi.stubGlobal('uni', undefined);
    expect(() => recordLobbyEnter('u1', 'doudizhu', 15)).not.toThrow();
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('');

    vi.stubGlobal('localStorage', undefined);
    installUniStub();
    expect(() => recordLobbyEnter('u1', 'doudizhu', 15)).not.toThrow();
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('');
  });
});
