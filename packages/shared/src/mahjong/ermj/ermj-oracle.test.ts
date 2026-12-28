import { describe, expect, it } from 'vitest';
import { DEFAULT_ERMJ_RULES_CONFIG, tileType, type Tile } from '@fight-the-landlord/protocol';
import {
  ERMJ_FAN_KEYS,
  ERMJ_FAN_VALUES,
  ERMJ_TILE_TYPES,
  ermjStandardDecompositions,
  scoreErmjBestHand,
} from './index';

const w = (r: number): Tile => ({ s: 0, r });
const f = (r: number): Tile => ({ s: 3, r });
const j = (r: number): Tile => ({ s: 4, r });
const rep = (t: Tile, n: number): Tile[] => Array.from({ length: n }, () => ({ ...t }));

/** 独立朴素分解器：从最小非零牌位贪心回溯（与实现不同写法）。 */
function naiveStandard(hand: Tile[]): string[] {
  const counts = new Array<number>(34).fill(0);
  for (const t of hand) counts[tileType(t)]! += 1;
  const out: string[] = [];
  const valid = new Set(ERMJ_TILE_TYPES);
  for (let i = 0; i < 34; i += 1) if (counts[i]! > 0 && !valid.has(i)) return [];

  const pickLowest = (c: number[], from: number): number => {
    for (let i = from; i < 34; i += 1) if (c[i]! > 0) return i;
    return -1;
  };
  const walk = (c: number[], sets: string[]): void => {
    const t = pickLowest(c, 0);
    if (t < 0) {
      out.push([...sets].sort().join(','));
      return;
    }
    if (c[t]! >= 3) {
      c[t]! -= 3;
      walk(c, [...sets, `p${t}`]);
      c[t]! += 3;
    }
    if (t <= 6 && c[t + 1]! > 0 && c[t + 2]! > 0) {
      c[t]! -= 1;
      c[t + 1]! -= 1;
      c[t + 2]! -= 1;
      walk(c, [...sets, `c${t}`]);
      c[t]! += 1;
      c[t + 1]! += 1;
      c[t + 2]! += 1;
    }
  };
  for (const p of ERMJ_TILE_TYPES) {
    if (counts[p]! < 2) continue;
    const work = [...counts];
    work[p]! -= 2;
    const before = out.length;
    walk(work, []);
    for (let i = before; i < out.length; i += 1) out[i] = `${p}:${out[i]}`;
  }
  return out.sort();
}

function implCanonical(hand: Tile[]): string[] {
  return ermjStandardDecompositions(hand)
    .map((d) => {
      const sets = d.sets
        .map((s) => `${s.kind === 'chow' ? 'c' : 'p'}${s.type}`)
        .sort()
        .join(',');
      return `${d.pair}:${sets}`;
    })
    .sort();
}

describe('ermj 独立 oracle 对拍', () => {
  it('随机手牌：两种独立算法得到完全相同的标准型分解集合', () => {
    let seed = 12345;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const tileOf = (type: number): Tile =>
      type < 9 ? { s: 0, r: type + 1 } : type < 31 ? { s: 3, r: type - 26 } : { s: 4, r: type - 30 };
    let checked = 0;
    for (let round = 0; round < 300; round += 1) {
      // 随机拼一个必然可胡的 14 张（4 面子 + 将），限制每牌 ≤4 张
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const counts = new Array<number>(34).fill(0);
        const parts: number[][] = [];
        let ok = true;
        for (let s = 0; s < 4; s += 1) {
          if (random() < 0.5) {
            const start = Math.floor(random() * 7);
            parts.push([start, start + 1, start + 2]);
          } else {
            const t = ERMJ_TILE_TYPES[Math.floor(random() * ERMJ_TILE_TYPES.length)]!;
            parts.push([t, t, t]);
          }
        }
        const pairT = ERMJ_TILE_TYPES[Math.floor(random() * ERMJ_TILE_TYPES.length)]!;
        parts.push([pairT, pairT]);
        for (const part of parts) for (const t of part) counts[t]! += 1;
        if (counts.some((c) => c > 4)) ok = false;
        if (!ok) continue;
        const hand: Tile[] = [];
        for (let t = 0; t < 34; t += 1) for (let k = 0; k < counts[t]!; k += 1) hand.push(tileOf(t));
        const a = naiveStandard(hand);
        const b = implCanonical(hand);
        expect(b, `round ${round} hand=${JSON.stringify(hand)}`).toEqual(a);
        if (a.length > 0) checked += 1;
        break;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('golden：大四喜 + 字一色 + 四暗刻 = 216 番', () => {
    const hand = [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), ...rep(f(4), 3), ...rep(j(3), 2)];
    const r = scoreErmjBestHand({
      hand,
      melds: [],
      wonTile: j(3),
      winKind: 'discard',
      winAfterKong: false,
      haiDi: false,
      visibleTiles: [],
      rules: DEFAULT_ERMJ_RULES_CONFIG,
    })!;
    expect(r.keys).toEqual(['daSiXi', 'ziYiSe', 'siAnKe', 'danDiaoJiang']);
    expect(r.fan).toBe(88 + 64 + 64 + 1);
    expect(r.cappedFan).toBe(217);
    expect(r.items).toEqual(['大四喜×88', '字一色×64', '四暗刻×64', '单吊将×1']);
  });

  it('golden：七对 + 清一色 + 门前清 = 50 番（无标准型分解）', () => {
    const hand = [...rep(w(1), 2), ...rep(w(2), 2), ...rep(w(3), 2), ...rep(w(4), 2), ...rep(w(5), 2), ...rep(w(7), 2), ...rep(w(9), 2)];
    expect(ermjStandardDecompositions(hand)).toHaveLength(0);
    const r = scoreErmjBestHand({
      hand,
      melds: [],
      wonTile: w(9),
      winKind: 'discard',
      winAfterKong: false,
      haiDi: false,
      visibleTiles: [],
      rules: DEFAULT_ERMJ_RULES_CONFIG,
    })!;
    expect(r.keys).toEqual(['qiDui', 'qingYiSe', 'menQianQing']);
    expect(r.fan).toBe(24 + 24 + 2);
  });

  it('性质：随机成胡手牌的结果自洽（fan=key 和、keys 唯一、封顶一致）', () => {
    let seed = 999;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const tileOf = (type: number): Tile =>
      type < 9 ? { s: 0, r: type + 1 } : type < 31 ? { s: 3, r: type - 26 } : { s: 4, r: type - 30 };
    let found = 0;
    for (let round = 0; round < 200; round += 1) {
      const counts = new Array<number>(34).fill(0);
      const parts: number[][] = [];
      for (let sIdx = 0; sIdx < 4; sIdx += 1) {
        if (random() < 0.5) {
          const start = Math.floor(random() * 7);
          parts.push([start, start + 1, start + 2]);
        } else {
          const t = ERMJ_TILE_TYPES[Math.floor(random() * ERMJ_TILE_TYPES.length)]!;
          parts.push([t, t, t]);
        }
      }
      const pairT = ERMJ_TILE_TYPES[Math.floor(random() * ERMJ_TILE_TYPES.length)]!;
      parts.push([pairT, pairT]);
      for (const part of parts) for (const t of part) counts[t]! += 1;
      if (counts.some((c) => c > 4)) continue;
      const hand: Tile[] = [];
      for (let t = 0; t < 34; t += 1) for (let k = 0; k < counts[t]!; k += 1) hand.push(tileOf(t));
      const cap = round % 3 === 0 ? 0 : 16;
      const r = scoreErmjBestHand({
        hand,
        melds: [],
        wonTile: hand[13]!,
        winKind: random() < 0.5 ? 'selfDraw' : 'discard',
        winAfterKong: false,
        haiDi: false,
        visibleTiles: [],
        rules: { ...DEFAULT_ERMJ_RULES_CONFIG, fanCap: cap },
      });
      if (!r) continue;
      found += 1;
      expect(new Set(r.keys).size).toBe(r.keys.length);
      for (const k of r.keys) expect(ERMJ_FAN_KEYS).toContain(k);
      expect(r.fan).toBe(r.keys.reduce((s, k) => s + ERMJ_FAN_VALUES[k], 0));
      expect(r.items).toHaveLength(r.keys.length);
      expect(r.cappedFan).toBe(cap > 0 ? Math.min(r.fan, cap) : r.fan);
    }
    expect(found).toBeGreaterThan(50);
  });
});
