import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Module, ValidationPipe, type DynamicModule, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AddressInfo } from 'node:net';
import { ErrCode } from '@fight-the-landlord/protocol';
import { AccountSecurityController } from '../src/users/account-security.controller';
import { AccountSecurityService } from '../src/users/account-security.service';
import { DomainError } from '../src/http/errors';

@Module({})
class ProbeModule {}

describe('AccountSecurityController（POST /api/users/me/password）', () => {
  let app: INestApplication;
  let url: string;
  let changePassword: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    changePassword = vi.fn(async () => ({ relogin: true }));
    const module: DynamicModule = {
      module: ProbeModule,
      controllers: [AccountSecurityController],
      providers: [{ provide: AccountSecurityService, useValue: { changePassword } }],
    };
    app = await NestFactory.create(module, { logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    changePassword.mockResolvedValue({ relogin: true });
  });

  const post = async (body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${url}/api/users/me/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
  };

  it('缺 X-User-Id ⇒ 401 + 10002，且不进 service', async () => {
    const res = await post({ oldPassword: 'oldpass1', newPassword: 'newpass1' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      code: ErrCode.UNAUTHENTICATED,
      message: 'X-User-Id header is required',
      data: null,
    });
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('只信任 X-User-Id：body 里的 userId/phone 被忽略；成功 200 + relogin + no-store', async () => {
    const res = await post(
      { oldPassword: 'oldpass1', newPassword: 'newpass1', userId: 'victim', phone: '13900000000' },
      { 'x-user-id': 'real-user' },
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: ErrCode.OK, data: { relogin: true } });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(changePassword).toHaveBeenCalledWith('real-user', 'oldpass1', 'newpass1');
  });

  it('body 字段缺失/非字符串 ⇒ 400 + 10001 文案，且不进 service', async () => {
    for (const body of [
      { oldPassword: 'oldpass1' },
      { newPassword: 'newpass1' },
      { oldPassword: 123, newPassword: 'newpass1' },
      { oldPassword: 'oldpass1', newPassword: 123 },
    ]) {
      const res = await post(body, { 'x-user-id': 'u1' });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe(ErrCode.BAD_PARAM);
      expect(res.body.message).toMatch(/不能为空/);
    }
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('DomainError 映射：400/401/404/429/503', async () => {
    const cases: Array<[ErrCode, number, string]> = [
      [ErrCode.BAD_PARAM, 400, '新密码长度须为 6–64 字符'],
      [ErrCode.BAD_CREDENTIALS, 401, '旧密码错误'],
      [ErrCode.USER_NOT_FOUND, 404, '用户不存在'],
      [ErrCode.RATE_LIMITED, 429, '尝试次数过多，请稍后再试'],
      [ErrCode.UPSTREAM_UNAVAILABLE, 503, '服务暂时不可用，请稍后重试'],
    ];
    for (const [code, status, message] of cases) {
      changePassword.mockRejectedValueOnce(new DomainError(code, message));
      const res = await post({ oldPassword: 'a', newPassword: 'b' }, { 'x-user-id': 'u1' });
      expect(res.status, String(code)).toBe(status);
      expect(res.body).toEqual({ code, message, data: null });
    }
  });
});
