import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  isAvatarPresetId,
  type AvatarPresetId,
  type Seat,
} from '@fight-the-landlord/protocol';
import Redis from 'ioredis';
import { NicknameClient } from '../gateway/nickname.client';
import { avatarsKey, nicknamesKey, ROOM_TTL_SECONDS } from './rooms.seats';

export interface RoomProfiles {
  /** 非空昵称（含缓存命中的机器人 displayId 昵称）。 */
  nicknames: Map<string, string>;
  /** 合法预置头像 ID（含缓存命中的人类与机器人 displayId、非空值；RPC 只查人类）。 */
  avatars: Map<string, AvatarPresetId>;
}

/**
 * 房间昵称 + 预设头像缓存（昵称片 D4 / 头像片 2026-12-29）。
 *
 * `ensureProfiles` 是唯一入口：读 `room:{code}:nicknames` 与 `room:{code}:avatars`，
 * 只对**缺失的人类 userId**（昵称缺、头像缺键、或头像缓存是非法脏值）批量回源一次；
 * 成功后写回（昵称 `nickname ?? ''`；头像合法写 ID、`null` 写空串哨兵、`undefined`
 * =旧服务端缺字段 ⇒ **不写**以便下次重试）。回源失败（空 map）**不写缓存**。
 * 缓存写/续期失败 fail-open（只 warn）——展示字段绝不能拖垮入房/推送。
 * 返回的 Map **只含非空值**（调用方据此决定是否加字段）。
 */
@Injectable()
export class RoomNicknamesService {
  private readonly logger = new Logger(RoomNicknamesService.name);

  constructor(
    @Inject(Redis) private readonly redis: Redis,
    private readonly client: NicknameClient,
  ) {}

  async ensureProfiles(code: string, players: readonly Seat[]): Promise<RoomProfiles> {
    const nickKey = nicknamesKey(code);
    const avKey = avatarsKey(code);

    const [nickRaw, avRaw] = await Promise.all([
      this.redis.hgetall(nickKey),
      this.redis.hgetall(avKey),
    ]);

    const nickCache = new Map<string, string | null>();
    for (const [userId, value] of Object.entries(nickRaw ?? {})) {
      nickCache.set(userId, value === '' ? null : value);
    }
    const avCache = new Map<string, AvatarPresetId | null>();
    for (const [userId, value] of Object.entries(avRaw ?? {})) {
      if (value === '') avCache.set(userId, null);
      else if (isAvatarPresetId(value)) avCache.set(userId, value);
      // 非法脏值：不写缓存（视为 missing，回源覆盖）
    }

    const humanIds = [...new Set(players.filter((p) => !p.isRobot).map((p) => p.userId))];
    const missing = humanIds.filter((userId) => !nickCache.has(userId) || !avCache.has(userId));

    if (missing.length > 0) {
      const fetched = await this.client.getProfiles(missing);
      const nickFields: Record<string, string> = {};
      const avFields: Record<string, string> = {};
      for (const userId of missing) {
        const entry = fetched.get(userId);
        if (!entry) continue;
        nickCache.set(userId, entry.nickname);
        nickFields[userId] = entry.nickname ?? '';
        if (entry.avatar !== undefined) {
          const avatar = isAvatarPresetId(entry.avatar) ? entry.avatar : null;
          avCache.set(userId, avatar);
          avFields[userId] = avatar ?? '';
        }
      }
      if (Object.keys(nickFields).length > 0) {
        try {
          await this.redis.hset(nickKey, nickFields);
          await this.redis.expire(nickKey, ROOM_TTL_SECONDS);
          if (Object.keys(avFields).length > 0) {
            await this.redis.hset(avKey, avFields);
            await this.redis.expire(avKey, ROOM_TTL_SECONDS);
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          this.logger.warn(`room profile cache write failed (code=${code}): ${reason}`);
        }
      }
    }

    const nicknames = new Map<string, string>();
    for (const [userId, nickname] of nickCache) if (nickname) nicknames.set(userId, nickname);
    const avatars = new Map<string, AvatarPresetId>();
    for (const [userId, avatar] of avCache) if (avatar) avatars.set(userId, avatar);
    return { nicknames, avatars };
  }
}
