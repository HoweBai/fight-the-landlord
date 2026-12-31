import type { Redis } from 'ioredis';
import {
  ADMIN_CREATE_SESSION_LUA,
  ADMIN_REVOKE_ALL_SESSIONS_LUA,
  ADMIN_REVOKE_SESSION_LUA,
} from '../../src/admin/admin-session-store';

/**
 * 管理会话/版本键的状态化 Redis 替身（只实现被测的两个 Lua 与 GET/SET/DEL/SADD/EXPIRE）。
 * 语义必须真的存键：版本比较、删会话键、清索引、版本 INCR 都用真实状态，不能用调用次数冒充。
 */
export class FakeAdminSessionRedis {
  strings = new Map<string, string>();
  sets = new Map<string, Set<string>>();
  ttls = new Map<string, number>();
  calls: Array<{ op: string; args: unknown[] }> = [];

  async get(key: string): Promise<string | null> {
    this.calls.push({ op: 'get', args: [key] });
    return this.strings.get(key) ?? null;
  }

  async set(key: string, value: string, ...args: unknown[]): Promise<'OK'> {
    this.calls.push({ op: 'set', args: [key, value, ...args] });
    this.strings.set(key, value);
    const exIdx = args.findIndex((a) => String(a).toUpperCase() === 'EX');
    if (exIdx >= 0 && args[exIdx + 1] !== undefined) {
      this.ttls.set(key, Number(args[exIdx + 1]));
    }
    return 'OK';
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    this.calls.push({ op: 'sadd', args: [key, ...members] });
    const set = this.sets.get(key) ?? new Set<string>();
    let added = 0;
    for (const m of members) {
      if (!set.has(m)) {
        set.add(m);
        added += 1;
      }
    }
    this.sets.set(key, set);
    return added;
  }

  async expire(key: string, seconds: number): Promise<number> {
    this.calls.push({ op: 'expire', args: [key, seconds] });
    if (!this.strings.has(key) && !this.sets.has(key)) return 0;
    this.ttls.set(key, Number(seconds));
    return 1;
  }

  async del(...keys: string[]): Promise<number> {
    this.calls.push({ op: 'del', args: keys });
    let n = 0;
    for (const k of keys) {
      const a = this.strings.delete(k);
      const b = this.sets.delete(k);
      const c = this.ttls.delete(k);
      if (a || b || c) n += 1;
    }
    return n;
  }

  async eval(script: string, _numKeys: number, ...args: unknown[]): Promise<unknown> {
    this.calls.push({ op: 'eval', args: [script, _numKeys, ...args] });
    if (script === ADMIN_CREATE_SESSION_LUA) {
      const [sessionKey, indexKey, versionKey, json, jti, ttlRaw, expectedRaw] = args as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ];
      const raw = this.strings.get(versionKey);
      let cur = 0;
      if (raw !== undefined) {
        if (!/^\d+$/.test(raw)) return -1;
        cur = Number(raw);
      }
      if (cur !== Number(expectedRaw)) return 0;
      this.strings.set(sessionKey, json);
      this.ttls.set(sessionKey, Number(ttlRaw));
      const set = this.sets.get(indexKey) ?? new Set<string>();
      set.add(jti);
      this.sets.set(indexKey, set);
      this.ttls.set(indexKey, Number(ttlRaw));
      return 1;
    }
    if (script === ADMIN_REVOKE_ALL_SESSIONS_LUA) {
      const [indexKey, versionKey, prefix] = args as [string, string, string];
      const members = [...(this.sets.get(indexKey) ?? [])];
      for (const jti of members) {
        this.strings.delete(prefix + jti);
        this.ttls.delete(prefix + jti);
      }
      this.sets.delete(indexKey);
      this.ttls.delete(indexKey);
      const ver = Number(this.strings.get(versionKey) ?? '0') + 1;
      this.strings.set(versionKey, String(ver));
      return [members.length, ver];
    }
    if (script === ADMIN_REVOKE_SESSION_LUA) {
      const [sessionKey, indexKey, jti] = args as [string, string, string];
      const removed = this.strings.delete(sessionKey) ? 1 : 0;
      this.ttls.delete(sessionKey);
      const set = this.sets.get(indexKey);
      const srem = set && set.delete(jti) ? 1 : 0;
      if (set && set.size === 0) {
        this.sets.delete(indexKey);
        this.ttls.delete(indexKey);
      }
      return [removed, srem];
    }
    throw new Error(`FakeAdminSessionRedis: unexpected eval script: ${script.slice(0, 40)}`);
  }

  reset(): void {
    this.strings = new Map();
    this.sets = new Map();
    this.ttls = new Map();
    this.calls = [];
  }
}

export const asAdminRedis = (redis: FakeAdminSessionRedis) => redis as unknown as Redis;
