/**
 * 麻将副露稳定 key（纯函数，零依赖）。
 *
 * 格式：`${seat}:${kind}:${有效牌型 type}`（effectiveType 优先，否则首张牌 tileType；
 * 可选第 4 段 `:${index}` 用于同座同有效牌型副露唯一化）。
 * 同一座位、同一副露种类、同一牌型视为同一条副露 —— 服务端增量追加时 key 稳定，
 * 供 Board（pop 增量）、River（`claimSourceMeldKey`）与 useTableSound 共用。
 */

import {
  tileType,
  type MahjongMeldKind,
  type MahjongMeldView,
} from '@fight-the-landlord/protocol';

export interface ParsedMeldKey {
  seat: number;
  kind: MahjongMeldKind;
  tileType: number;
  /** 4 段 key 携带副露数组下标；3 段旧 key 无此键。 */
  index?: number;
}

/**
 * 副露 key：`${seat}:${kind}:${首张 type}`。
 *
 * 空 `tiles`（服务端不应出站）时回退为 `-1`，保证 key 仍是三段可解析字符串；
 * 解析端把 `-1` 当作“空 tiles 哨兵”保留，不额外抛错。
 */
/** 副露有效牌型（与 claimSource 共用）：有效整数 effectiveType（0..33）优先，否则首张牌型；空 tiles -1。 */
export function meldKeyType(meld: MahjongMeldView): number {
  const et = meld.effectiveType;
  if (typeof et === 'number' && Number.isInteger(et) && et >= 0 && et <= 33) return et;
  const first = meld.tiles[0];
  return first ? tileType(first) : -1;
}

export function meldKey(seat: number, meld: MahjongMeldView, index?: number): string {
  const base = `${seat}:${meld.kind}:${meldKeyType(meld)}`;
  return index === undefined ? base : `${base}:${index}`;
}

/**
 * 解析副露 key ⇒ `{ seat, kind, tileType }`；非法格式一律返回 null：
 * - 段数不是 3；
 * - seat 不是非负整数；
 * - kind 不是 `peng` / `gang` / `angang`；
 * - tileType 不是整数，或不在协议范围 `0..33`（外加空 tiles 的 `-1` 哨兵）。
 */
export function parseMeldKey(key: string): ParsedMeldKey | null {
  if (typeof key !== 'string') return null;
  const parts = key.split(':');
  if (parts.length !== 3 && parts.length !== 4) return null;
  const [seatRaw, kindRaw, typeRaw, indexRaw] = parts as [string, string, string, string | undefined];
  if (!/^\d+$/.test(seatRaw)) return null;
  if (kindRaw !== 'peng' && kindRaw !== 'gang' && kindRaw !== 'angang' && kindRaw !== 'chi') return null;
  if (!/^-?\d+$/.test(typeRaw)) return null;
  const seat = Number(seatRaw);
  const type = Number(typeRaw);
  if (!Number.isSafeInteger(seat) || !Number.isSafeInteger(type)) return null;
  if (type !== -1 && (type < 0 || type > 33)) return null;
  if (indexRaw === undefined) return { seat, kind: kindRaw, tileType: type };
  if (!/^\d+$/.test(indexRaw)) return null;
  const index = Number(indexRaw);
  if (!Number.isSafeInteger(index)) return null;
  return { seat, kind: kindRaw, tileType: type, index };
}
