/**
 * 玩法 runtime 注册表（S1；2026-12-16 支持按 playerCount 精确注册）。
 *
 * - `register(runtime, opts?)`：不传 `playerCounts` = 通配该 `gameType` 全部人数；
 *   传 `playerCounts` = 仅登记这些人数。
 * - `get(gameType, playerCount?)`：给定人数时先精确后通配；不给定人数时通配优先，
 *   否则仅在存在唯一精确注册时返回，多个人数精确注册时抛错（防歧义）。
 * - 重复注册同一 key（含通配）⇒ 启动期错误；
 * - `has/list` 按 `gameType` 去重。
 */
import { Injectable } from '@nestjs/common';
import type { GameType } from '@fight-the-landlord/protocol';
import type { AnyGameRuntime } from './runtime';

export interface RegisterRuntimeOptions {
  readonly playerCounts?: readonly number[];
}

@Injectable()
export class GameRegistry {
  private readonly exact = new Map<string, AnyGameRuntime>();
  private readonly wildcard = new Map<GameType, AnyGameRuntime>();

  register(runtime: AnyGameRuntime, opts?: RegisterRuntimeOptions): void {
    const counts = opts?.playerCounts;
    if (counts === undefined || counts.length === 0) {
      if (this.wildcard.has(runtime.gameType)) {
        throw new Error(`game runtime already registered: ${runtime.gameType}`);
      }
      this.wildcard.set(runtime.gameType, runtime);
      return;
    }
    for (const count of counts) {
      const key = `${runtime.gameType}:${count}`;
      if (this.exact.has(key)) {
        throw new Error(`game runtime already registered: ${key}`);
      }
      this.exact.set(key, runtime);
    }
  }

  has(gameType: string): boolean {
    if (this.wildcard.has(gameType as GameType)) return true;
    for (const key of this.exact.keys()) {
      if (key.startsWith(`${gameType}:`)) return true;
    }
    return false;
  }

  get(gameType: GameType, playerCount?: number): AnyGameRuntime {
    if (playerCount !== undefined) {
      const exact = this.exact.get(`${gameType}:${playerCount}`);
      if (exact) return exact;
      const wild = this.wildcard.get(gameType);
      if (wild) return wild;
    } else {
      const wild = this.wildcard.get(gameType);
      if (wild) return wild;
      const matches = [...this.exact.entries()].filter(([key]) => key.startsWith(`${gameType}:`));
      if (matches.length === 1) return matches[0]![1];
      if (matches.length > 1) {
        throw new Error(`ambiguous game runtime for ${gameType}: specify playerCount`);
      }
    }
    throw new Error(`unknown game runtime: ${gameType}${playerCount === undefined ? '' : `:${playerCount}`}`);
  }

  list(): GameType[] {
    const types = new Set<GameType>(this.wildcard.keys());
    for (const key of this.exact.keys()) {
      const idx = key.indexOf(':');
      types.add(key.slice(0, idx) as GameType);
    }
    return [...types];
  }
}
