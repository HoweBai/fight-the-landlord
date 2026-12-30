import { describe, expect, it, vi } from 'vitest';
import { ROOM_TTL_SECONDS, avatarsKey, nicknamesKey } from '../src/rooms/rooms.seats';
import { RoomNicknamesService } from '../src/rooms/room-nicknames.service';
import { seat } from './helpers/room-fixture';

/** 最小 Redis Hash 仿真：按 key 区分两份 Hash（nicknames / avatars）。 */
function fakeRedis(initial: Record<string, Record<string, string>> = {}) {
  const hashes = new Map<string, Map<string, string>>();
  for (const [key, fields] of Object.entries(initial)) hashes.set(key, new Map(Object.entries(fields)));
  const hgetall = vi.fn(async (key: string) => Object.fromEntries(hashes.get(key) ?? []));
  const hset = vi.fn(async (key: string, fields: Record<string, string>) => {
    let hash = hashes.get(key);
    if (!hash) {
      hash = new Map();
      hashes.set(key, hash);
    }
    for (const [field, value] of Object.entries(fields)) hash.set(field, value);
    return Object.keys(fields).length;
  });
  const expire = vi.fn(async () => 1);
  return { redis: { hgetall, hset, expire } as never, hashes, hgetall, hset, expire };
}

type Profile = { nickname: string | null; avatar: string | null | undefined };
function fakeClient(result: Map<string, Profile>) {
  return { getProfiles: vi.fn(async () => result) };
}

const NICK = nicknamesKey('ROOM1');
const AV = avatarsKey('ROOM1');

describe('RoomNicknamesService.ensureProfiles', () => {
  it('两个 Hash 均命中 ⇒ 不回源；返回只含非空昵称/合法头像', async () => {
    const { redis } = fakeRedis({
      [NICK]: { u1: '阿豆', u2: '' },
      [AV]: { u1: 'preset_03', u2: '' },
    });
    const client = fakeClient(new Map());
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('u1', 0), seat('u2', 1)]);

    expect(result.nicknames.get('u1')).toBe('阿豆');
    expect(result.nicknames.has('u2')).toBe(false);
    expect(result.avatars.get('u1')).toBe('preset_03');
    expect(result.avatars.has('u2')).toBe(false);
    expect(client.getProfiles).not.toHaveBeenCalled();
  });

  it('缓存命中的机器人 displayId 昵称仍会返回；机器人不进 RPC、不进 avatars', async () => {
    const { redis } = fakeRedis({ [NICK]: { p_abc: '阿豆' }, [AV]: {} });
    const client = fakeClient(new Map([['u1', { nickname: '小北', avatar: 'preset_02' }]]));
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('u1', 0), seat('p_abc', 1, true)]);

    expect(result.nicknames.get('p_abc')).toBe('阿豆');
    expect(result.avatars.has('p_abc')).toBe(false);
    expect(result.nicknames.get('u1')).toBe('小北');
    expect(result.avatars.get('u1')).toBe('preset_02');
    expect(client.getProfiles).toHaveBeenCalledWith(['u1']);
  });

  it('缓存命中的机器人 displayId 头像也会返回（不进 RPC）', async () => {
    const { redis } = fakeRedis({
      [NICK]: { p_abc: '阿豆' },
      [AV]: { p_abc: 'preset_09' },
    });
    const client = fakeClient(new Map([['u1', { nickname: '小北', avatar: 'preset_02' }]]));
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('p_abc', 1, true), seat('u1', 0)]);

    expect(result.avatars.get('p_abc')).toBe('preset_09');
    expect(result.nicknames.get('p_abc')).toBe('阿豆');
    expect(client.getProfiles).toHaveBeenCalledWith(['u1']);
  });

  it('头像 Hash 缺键但昵称命中 ⇒ 只对人类回源一次并写 avatars Hash + 两个 key 的 TTL', async () => {
    const { redis, hashes, hset, expire } = fakeRedis({ [NICK]: { u1: '阿豆' }, [AV]: {} });
    const client = fakeClient(new Map([['u1', { nickname: '阿豆', avatar: 'preset_06' }]]));
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('u1', 0)]);

    expect(client.getProfiles).toHaveBeenCalledWith(['u1']);
    expect(result.avatars.get('u1')).toBe('preset_06');
    expect(hset).toHaveBeenCalledWith(AV, { u1: 'preset_06' });
    expect(hashes.get(AV)!.get('u1')).toBe('preset_06');
    expect(expire).toHaveBeenCalledWith(NICK, ROOM_TTL_SECONDS);
    expect(expire).toHaveBeenCalledWith(AV, ROOM_TTL_SECONDS);
  });

  it('avatar === undefined（旧服务端缺字段）⇒ 不写头像字段，下次仍算缺失并重试', async () => {
    const { redis, hashes } = fakeRedis();
    const client = fakeClient(new Map([['u1', { nickname: '阿豆', avatar: undefined }]]));
    const service = new RoomNicknamesService(redis, client as never);

    const first = await service.ensureProfiles('ROOM1', [seat('u1', 0)]);
    expect(first.nicknames.get('u1')).toBe('阿豆');
    expect(first.avatars.has('u1')).toBe(false);
    expect(hashes.get(AV)?.has('u1') ?? false).toBe(false);

    await service.ensureProfiles('ROOM1', [seat('u1', 0)]);
    expect(client.getProfiles).toHaveBeenCalledTimes(2);
  });

  it('avatar === null ⇒ 写空串哨兵；合法 ID 写原值；昵称 null 写空串哨兵', async () => {
    const { redis, hashes } = fakeRedis();
    const client = fakeClient(
      new Map([
        ['u1', { nickname: null, avatar: null }],
        ['u2', { nickname: '小北', avatar: 'preset_11' }],
      ]),
    );
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('u1', 0), seat('u2', 1)]);

    expect(hashes.get(NICK)!.get('u1')).toBe('');
    expect(hashes.get(AV)!.get('u1')).toBe('');
    expect(hashes.get(NICK)!.get('u2')).toBe('小北');
    expect(hashes.get(AV)!.get('u2')).toBe('preset_11');
    expect(result.avatars.get('u1')).toBeUndefined();
    expect(result.avatars.get('u2')).toBe('preset_11');

    // 哨兵命中后不再回源
    client.getProfiles.mockClear();
    await service.ensureProfiles('ROOM1', [seat('u1', 0), seat('u2', 1)]);
    expect(client.getProfiles).not.toHaveBeenCalled();
  });

  it('缓存里读到非法头像串 ⇒ 视为 missing 并回源覆盖', async () => {
    const { redis, hashes } = fakeRedis({
      [NICK]: { u1: '阿豆' },
      [AV]: { u1: 'http://dirty' },
    });
    const client = fakeClient(new Map([['u1', { nickname: '阿豆', avatar: 'preset_09' }]]));
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('u1', 0)]);

    expect(client.getProfiles).toHaveBeenCalledWith(['u1']);
    expect(hashes.get(AV)!.get('u1')).toBe('preset_09');
    expect(result.avatars.get('u1')).toBe('preset_09');
  });

  it('缓存写/续期抛错 ⇒ fail-open：不抛并返回已取到的值', async () => {
    const { redis, hset, expire } = fakeRedis();
    hset.mockRejectedValue(new Error('redis down'));
    expire.mockRejectedValue(new Error('redis down'));
    const client = fakeClient(new Map([['u1', { nickname: '阿豆', avatar: 'preset_01' }]]));
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('u1', 0)]);

    expect(result.nicknames.get('u1')).toBe('阿豆');
    expect(result.avatars.get('u1')).toBe('preset_01');
  });

  it('回源失败（空 map）⇒ 不写缓存，本次返回已缓存的部分', async () => {
    const { redis, hset } = fakeRedis({ [NICK]: { u9: '已缓存' }, [AV]: { u9: 'preset_02' } });
    const client = fakeClient(new Map());
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('u1', 0), seat('u9', 1)]);

    expect(result.nicknames.get('u9')).toBe('已缓存');
    expect(result.avatars.get('u9')).toBe('preset_02');
    expect(result.nicknames.has('u1')).toBe(false);
    expect(hset).not.toHaveBeenCalled();
  });

  it('无缓存且全是机器人 ⇒ 不发 RPC、不进结果', async () => {
    const { redis } = fakeRedis();
    const client = fakeClient(new Map());
    const service = new RoomNicknamesService(redis, client as never);

    const result = await service.ensureProfiles('ROOM1', [seat('p_abc', 1, true)]);

    expect(result.nicknames.has('p_abc')).toBe(false);
    expect(result.avatars.has('p_abc')).toBe(false);
    expect(client.getProfiles).not.toHaveBeenCalled();
  });
});
