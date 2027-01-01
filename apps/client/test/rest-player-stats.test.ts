import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('net/rest.fetchPlayerMahjongStats', () => {
  beforeEach(() => { vi.resetModules(); });
  it('GET /players/:id/mahjong-stats：带鉴权、路径编码、data 原样交回', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true, status: 200, text: async () => JSON.stringify({ code: 0, data: { games: 3, wins: 1, maxFan: 2 } }),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);
    const { clientConfig } = await import('../src/config');
    clientConfig.token = 'a1';
    const rest = await import('../src/net/rest');
    const res = await rest.fetchPlayerMahjongStats('u 1');
    expect(fetchMock.mock.calls[0]![0]).toContain(`/players/${encodeURIComponent('u 1')}/mahjong-stats`);
    expect((fetchMock.mock.calls[0]![1].headers as Record<string, string>).Authorization).toBe('Bearer a1');
    expect(res).toMatchObject({ code: 0, data: { games: 3, wins: 1, maxFan: 2 } });
  });
});
