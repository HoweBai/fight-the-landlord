import { describe, expect, it, vi } from 'vitest';
import {
  SESSION_REVOKED_CHANNEL,
  publishDeviceUnbindKicked,
  publishSessionLogout,
  publishSessionRevoked,
  type SessionRevocationEvent,
} from '../src/auth/session-revocation';

function makeRedis() {
  return {
    publish: vi.fn(async (_channel: string, _message: string) => 1),
  };
}

const logger = { warn: vi.fn() };
const FIXED_AT = 1_700_000_000_000;

describe('session-revocation 频道与发布', () => {
  it('频道字面量逐字 = session:revoked', () => {
    expect(SESSION_REVOKED_CHANNEL).toBe('session:revoked');
  });

  it('改密事件：publish channel + payload {userId,reason,version}（规范字段顺序）', async () => {
    const redis = makeRedis();
    await publishSessionRevoked(redis as never, 'u1', 'password_changed', logger, 3);

    expect(redis.publish).toHaveBeenCalledTimes(1);
    const [channel, raw] = redis.publish.mock.calls[0]!;
    expect(channel).toBe('session:revoked');
    expect(JSON.parse(raw)).toEqual({
      userId: 'u1',
      reason: 'password_changed',
      version: 3,
    } satisfies SessionRevocationEvent);
  });

  it('封禁事件：无 version 键，含 at（Date.now 毫秒）', async () => {
    const redis = makeRedis();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(FIXED_AT);
    try {
      await publishSessionRevoked(redis as never, 'u2', 'banned', logger);
      const [, raw] = redis.publish.mock.calls[0]!;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      expect(parsed).toEqual({ userId: 'u2', reason: 'banned', at: FIXED_AT });
      expect('version' in parsed).toBe(false);
      expect('jti' in parsed).toBe(false);
      expect('sid' in parsed).toBe(false);
      // 显式传入 at 时优先使用（设备解绑调用方在 post-commit Redis 操作前捕获）
      redis.publish.mockClear();
      await publishSessionRevoked(redis as never, 'u2', 'banned', logger, undefined, FIXED_AT - 5);
      expect(JSON.parse(redis.publish.mock.calls[0]![1])).toEqual({
        userId: 'u2',
        reason: 'banned',
        at: FIXED_AT - 5,
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('非 banned 事件（改密/重置）即使传 at 也不写 at 键', async () => {
    const redis = makeRedis();
    await publishSessionRevoked(redis as never, 'u1', 'password_reset', logger, 1, FIXED_AT);
    const parsed = JSON.parse(redis.publish.mock.calls[0]![1]) as Record<string, unknown>;
    expect(parsed).toEqual({ userId: 'u1', reason: 'password_reset', version: 1 });
    expect('at' in parsed).toBe(false);
  });

  it('发布失败只 warn、不抛出（不阻断已提交动作）', async () => {
    const redis = makeRedis();
    redis.publish.mockRejectedValueOnce(new Error('redis down'));
    logger.warn.mockClear();

    await expect(
      publishSessionRevoked(redis as never, 'u1', 'password_reset', logger, 1),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain('session revocation publish failed');
  });

  it('登出事件：payload {userId, reason:"logout", jti}（无 version 键）', async () => {
    const redis = makeRedis();
    await publishSessionLogout(redis as never, 'u1', 'jti-1', logger);

    expect(redis.publish).toHaveBeenCalledTimes(1);
    const [channel, raw] = redis.publish.mock.calls[0]!;
    expect(channel).toBe('session:revoked');
    expect(JSON.parse(raw)).toEqual({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
    });
    expect('version' in (JSON.parse(raw) as Record<string, unknown>)).toBe(false);
    expect('sid' in (JSON.parse(raw) as Record<string, unknown>)).toBe(false);
  });

  it('登出事件带 sid：字段顺序 userId,reason,jti,sid；空串/1/非字符串不写 sid 键', async () => {
    const redis = makeRedis();
    await publishSessionLogout(redis as never, 'u1', 'jti-1', logger, 'sid-1');

    const [, raw] = redis.publish.mock.calls[0]!;
    expect(raw).toBe(JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', sid: 'sid-1' }));
    expect(Object.keys(JSON.parse(raw) as Record<string, unknown>)).toEqual([
      'userId',
      'reason',
      'jti',
      'sid',
    ]);

    for (const bad of ['', '1', 1 as never, null as never]) {
      redis.publish.mockClear();
      await publishSessionLogout(redis as never, 'u1', 'jti-1', logger, bad);
      const [, rawBad] = redis.publish.mock.calls[0]!;
      expect('sid' in (JSON.parse(rawBad) as Record<string, unknown>), String(bad)).toBe(false);
    }
  });

  it('登出事件发布失败只 warn、不抛出', async () => {
    const redis = makeRedis();
    redis.publish.mockRejectedValueOnce(new Error('redis down'));
    logger.warn.mockClear();

    await expect(
      publishSessionLogout(redis as never, 'u1', 'jti-1', logger),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain('session revocation publish failed');
  });

  it('设备解绑踢线事件：payload {userId, reason:"device_unbind", at}（无 version/jti/sid）；失败只 warn', async () => {
    const redis = makeRedis();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(FIXED_AT);
    try {
      await publishDeviceUnbindKicked(redis as never, 'u1', logger);
      expect(redis.publish).toHaveBeenCalledTimes(1);
      const [channel, raw] = redis.publish.mock.calls[0]!;
      expect(channel).toBe('session:revoked');
      expect(raw).toBe(
        JSON.stringify({ userId: 'u1', reason: 'device_unbind', at: FIXED_AT }),
      );
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      expect('version' in parsed).toBe(false);
      expect('jti' in parsed).toBe(false);
      expect('sid' in parsed).toBe(false);

      redis.publish.mockClear();
      await publishDeviceUnbindKicked(redis as never, 'u1', logger, FIXED_AT - 5);
      expect(JSON.parse(redis.publish.mock.calls[0]![1])).toEqual({
        userId: 'u1',
        reason: 'device_unbind',
        at: FIXED_AT - 5,
      });

      redis.publish.mockRejectedValueOnce(new Error('redis down'));
      logger.warn.mockClear();
      await expect(
        publishDeviceUnbindKicked(redis as never, 'u1', logger),
      ).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0]![0])).toContain('session revocation publish failed');
      expect(String(logger.warn.mock.calls[0]![0])).toContain('device_unbind');
    } finally {
      nowSpy.mockRestore();
    }
  });
});
