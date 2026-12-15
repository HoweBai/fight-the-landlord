import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import type { Ddz2Record } from '../src/net/rest';
import HistoryPage from '../src/pages/history/history.vue';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { stopGameSession } from '../src/composables/useGameSession';
import { installUniStub } from './helpers/uni-stub';

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();

const HAND42 = Array.from({ length: 21 }, () => ({ r: 3, s: 0 }));
const T0 = new Date(2026, 11, 16, 12, 0).getTime();

function record(over: Partial<Ddz2Record> = {}): Ddz2Record {
  return {
    gameType: 'doudizhu',
    playerCount: 2,
    roomCode: 'D2R1',
    mode: 'random',
    endedAt: T0,
    baseScore: 15,
    winner: 'landlord',
    landlordSeat: 0,
    letCount: 2,
    grabCount: 2,
    multiplier: 3,
    spring: 'none',
    landlordScoreChange: 45,
    farmerScoreChange: -45,
    mySeat: 0,
    moneyDelta: null,
    bottomCards: [{ r: 7, s: 0 }, { r: 8, s: 0 }, { r: 9, s: 0 }],
    deadCards: Array.from({ length: 9 }, (_, i) => ({ r: 10 + i, s: 0 })),
    players: [
      { seat: 0, nickname: 'Alice', role: 'landlord', scoreChange: 45, won: true, hand: HAND42 },
      { seat: 1, nickname: 'Bob', role: 'farmer', scoreChange: -45, won: false, hand: HAND42 },
    ],
    ...over,
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  installUniStub();
  localStorage.clear();
  clientConfig.token = '';
});
afterEach(() => {
  stopGameSession();
  clearSession();
  vi.restoreAllMocks();
});

describe('历史页：二人斗地主', () => {
  it('筛选「二人斗地主」请求 gameType=doudizhu&playerCount=2 并渲染让牌/手牌/地主牌/废牌', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        const body = url.includes('playerCount=2')
          ? { code: 0, data: { items: [record()], nextCursor: null } }
          : { code: 0, data: { items: [], nextCursor: null } };
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      }),
    );
    const wrapper = mount(HistoryPage, { global: { plugins: [createPinia()] } });
    await flushPromises();

    await wrapper.find('.history__select').trigger('click');
    const item = wrapper
      .findAll('.history__dropdown-item')
      .find((w) => flat(w.text()).includes('二人斗地主'));
    expect(item).toBeTruthy();
    await item!.trigger('click');
    await flushPromises();

    expect(calls.some((u) => u.includes('gameType=doudizhu') && u.includes('playerCount=2'))).toBe(true);
    const card = wrapper.find('.history__card');
    expect(card.exists()).toBe(true);
    const text = flat(card.text());
    expect(text).toContain('二人斗地主');
    expect(text).toContain('2 人局');
    expect(text).toContain('让牌 2 张');
    expect(text).toContain('地主');
    expect(text).toContain('+45');

    await wrapper.find('.history__summary').trigger('click');
    expect(flat(card.text())).toContain('已抢 2 次');
    expect(flat(card.text())).toContain('地主牌');
    expect(flat(card.text())).toContain('废牌');
    expect(card.findAll('.history__player .card')).toHaveLength(42);
  });
});
