import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

/**
 * 为什么不用 `vi.mock('../src/net/rest')`：`test/setup.ts` 会先 import
 * `composables/useSettlementReveal` → `stores/game` → `net/rest`，真实模块在本文件
 * 的 `vi.mock` 注册**之前**就被评估，store 已经绑定真实导出 ⇒ `vi.mock` 截不住
 * store 的调用（探针实测：本文件后续 `import * as restModule` 拿到替身，但 store
 * 内仍调真函数）。这里改为对已加载模块的命名导出 `vi.spyOn`（Vite SSR 的命名导入
 * 在调用点取活属性 ⇒ 能截住 store 调用；`restoreMocks: true` 每个用例前自动恢复，
 * 所以 spy 在 `beforeEach` 里重装）。
 */
import * as restModule from '../src/net/rest';
import { useGameStore } from '../src/stores/game';

const fetchMock = vi.fn();

describe('store：seatIds 与 playerStats', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    fetchMock.mockReset();
    vi.spyOn(restModule, 'fetchPlayerMahjongStats').mockImplementation(
      (id: string): ReturnType<typeof restModule.fetchPlayerMahjongStats> => fetchMock(id),
    );
  });

  it('applyRoomState 权威重建 seatIds（缺 id 不残留），reset() 清空', () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-0', seat: 0 }, { seat: 1 }, { id: '', seat: 2 }] });
    expect(store.seatIds).toEqual({ 0: 'u-0' });
    expect(store.seatId(0)).toBe('u-0');
    expect(store.seatId(1)).toBeNull();
    store.applyRoomState({ players: [{ seat: 0 }] });
    expect(store.seatIds).toEqual({});
    store.applyRoomState({ players: [{ id: 'u-0', seat: 0 }] });
    store.reset();
    expect(store.seatIds).toEqual({});
    expect(store.playerStats).toEqual({});
  });

  it('fetchPlayerStats：seat-N 不特判、统一请求；成功缓存后不再请求', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'seat-1', seat: 1 }] });
    fetchMock.mockResolvedValue({ code: 0, data: { games: 0, wins: 0, maxFan: null } });
    await store.fetchPlayerStats(1);
    expect(fetchMock).toHaveBeenCalledWith('seat-1');
    expect(store.playerStats['seat-1']).toEqual({ status: 'ok', games: 0, wins: 0, maxFan: null });
    await store.fetchPlayerStats(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('无 id 不发请求；非 0 信封 / 抛错 ⇒ error；error 后重开可重试', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ seat: 1 }] });
    await store.fetchPlayerStats(1);
    expect(fetchMock).not.toHaveBeenCalled();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    fetchMock.mockResolvedValueOnce({ code: 500, message: 'x', data: null });
    await store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'error' });
    fetchMock.mockResolvedValueOnce({ code: 0, data: { games: 4, wins: 2, maxFan: 3 } });
    await store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'ok', games: 4, wins: 2, maxFan: 3 });
  });

  it('loading 中去重？—— 重开卡片重发并用 seq 作废旧响应', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    let resolveFirst!: (v: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    const first = store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'loading' });
    fetchMock.mockResolvedValueOnce({ code: 0, data: { games: 9, wins: 9, maxFan: 9 } });
    await store.fetchPlayerStats(1);
    resolveFirst({ code: 0, data: { games: 1, wins: 0, maxFan: null } });
    await first;
    expect(store.playerStats['u-1']).toEqual({ status: 'ok', games: 9, wins: 9, maxFan: 9 });
  });

  it('reset() 后在途响应丢弃（seq）', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    let resolve!: (v: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const p = store.fetchPlayerStats(1);
    store.reset();
    resolve({ code: 0, data: { games: 3, wins: 1, maxFan: 1 } });
    await p;
    expect(store.playerStats).toEqual({});
  });

  it('响应字段做数字归一（坏形状 ⇒ error）', async () => {
    const store = useGameStore();
    store.applyRoomState({ players: [{ id: 'u-1', seat: 1 }] });
    fetchMock.mockResolvedValueOnce({ code: 0, data: { games: 'x', wins: 1, maxFan: 2 } });
    await store.fetchPlayerStats(1);
    expect(store.playerStats['u-1']).toEqual({ status: 'error' });
  });
});
