import 'reflect-metadata';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { ErrCode } from '@fight-the-landlord/protocol';
import { UsersController } from '../src/users/users.controller';
import type { UsersService } from '../src/users/users.service';

async function caught(fn: () => Promise<unknown>): Promise<HttpException> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof HttpException) return err;
    throw err;
  }
  throw new Error('expected HttpException, nothing thrown');
}

describe('UsersController（X-User-Id 身份链 + 头像显式校验）', () => {
  let service: {
    getMe: ReturnType<typeof vi.fn>;
    updateProfile: ReturnType<typeof vi.fn>;
  };
  let controller: UsersController;

  beforeEach(() => {
    service = {
      getMe: vi.fn(async () => ({ id: 'u1', phone: '13800000001', nickname: '阿豆', status: 'active', avatar: 'preset_05' })),
      updateProfile: vi.fn(async () => undefined),
    };
    controller = new UsersController(service as unknown as UsersService);
  });

  it('合法 avatar：透传给 service 并返回 {code:0}', async () => {
    const res = await controller.updateProfile('u1', { avatar: 'preset_05' });
    expect(res).toEqual({ code: ErrCode.OK, data: null });
    expect(service.updateProfile).toHaveBeenCalledWith('u1', { avatar: 'preset_05' });
  });

  it('非法 avatar（任意串/null/空串/数字）⇒ 400 + 10001 信封，且不调 service', async () => {
    for (const avatar of ['http://x', null, '', 7]) {
      const err = await caught(() =>
        controller.updateProfile('u1', { avatar } as never),
      );
      expect(err.getStatus(), `avatar=${JSON.stringify(avatar)}`).toBe(400);
      expect(err.getResponse()).toEqual({ code: ErrCode.BAD_PARAM, message: '头像无效', data: null });
    }
    expect(service.updateProfile).not.toHaveBeenCalled();
  });

  it('只允许更新 avatar：携带 nickname（单独或混合）⇒ 400 + 10001 信封，且不调 service', async () => {
    for (const dto of [{ nickname: '  新名字  ' }, { avatar: 'preset_05', nickname: '新名字' }]) {
      const err = await caught(() => controller.updateProfile('u1', dto as never));
      expect(err.getStatus(), JSON.stringify(dto)).toBe(400);
      expect(err.getResponse()).toEqual({
        code: ErrCode.BAD_PARAM,
        message: '仅支持更新头像',
        data: null,
      });
    }
    expect(service.updateProfile).not.toHaveBeenCalled();
  });

  it('缺 x-user-id ⇒ 401 + 10002（getMe / updateProfile）', async () => {
    const err1 = await caught(() => controller.getMe(undefined));
    expect(err1.getStatus()).toBe(401);
    expect(err1.getResponse()).toMatchObject({ code: ErrCode.UNAUTHENTICATED });
    const err2 = await caught(() => controller.updateProfile(undefined, { avatar: 'preset_01' }));
    expect(err2.getStatus()).toBe(401);
    expect(err2.getResponse()).toMatchObject({ code: ErrCode.UNAUTHENTICATED });
    expect(service.getMe).not.toHaveBeenCalled();
    expect(service.updateProfile).not.toHaveBeenCalled();
  });

  it('getMe 走 x-user-id 并原样返回 service 结果', async () => {
    const res = await controller.getMe('u1');
    expect(res).toMatchObject({ code: ErrCode.OK, data: { id: 'u1', avatar: 'preset_05' } });
    expect(service.getMe).toHaveBeenCalledWith('u1');
  });
});
