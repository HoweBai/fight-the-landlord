import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterDto, UpdateProfileDto } from '../src/users/users.dto';

async function errorsFor(input: Record<string, unknown>) {
  return validate(plainToInstance(RegisterDto, input));
}

describe('RegisterDto.inviteCode（选填，但类型必须正确）', () => {
  it('合法码 trim + 大写；空白串 ⇒ 视为未填（undefined）', async () => {
    const dto = plainToInstance(RegisterDto, {
      phone: '13800000000',
      password: 'passw0rd',
      nickname: '阿豆',
      inviteCode: ' abcd2345 ',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.inviteCode).toBe('ABCD2345');

    const blank = plainToInstance(RegisterDto, {
      phone: '13800000000',
      password: 'passw0rd',
      nickname: '阿豆',
      inviteCode: '   ',
    });
    expect(await validate(blank)).toHaveLength(0);
    expect(blank.inviteCode).toBeUndefined();
  });

  it('非字符串（数字/对象/数组）⇒ inviteCode 校验失败（不得静默当缺省）', async () => {
    for (const inviteCode of [12345678, { code: 'ABCD2345' }, ['ABCD2345']]) {
      const errors = await errorsFor({
        phone: '13800000000',
        password: 'passw0rd',
        nickname: '阿豆',
        inviteCode,
      });
      expect(
        errors.some((e) => e.property === 'inviteCode'),
        `inviteCode=${JSON.stringify(inviteCode)}`,
      ).toBe(true);
    }
  });
});

describe('RegisterDto.nickname（注册昵称必填）', () => {
  it('合法昵称通过，且被 trim', async () => {
    const dto = plainToInstance(RegisterDto, {
      phone: '13800000000',
      password: 'passw0rd',
      nickname: '  阿豆  ',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.nickname).toBe('阿豆');
  });

  it('缺省 / 空串 / 纯空白 ⇒ nickname 校验失败', async () => {
    for (const nickname of [undefined, '', '   ']) {
      const errors = await errorsFor({ phone: '13800000000', password: 'passw0rd', nickname });
      expect(errors.some((e) => e.property === 'nickname'), `nickname=${JSON.stringify(nickname)}`).toBe(
        true,
      );
    }
  });

  it('超过 20 字符 ⇒ nickname 校验失败；恰 20 字符通过', async () => {
    const tooLong = await errorsFor({
      phone: '13800000000',
      password: 'passw0rd',
      nickname: 'a'.repeat(21),
    });
    expect(tooLong.some((e) => e.property === 'nickname')).toBe(true);

    const exact = await errorsFor({
      phone: '13800000000',
      password: 'passw0rd',
      nickname: 'a'.repeat(20),
    });
    expect(exact).toHaveLength(0);
  });
});


describe('RegisterDto.password（账号安全闭环统一中文策略）', () => {
  it('5 字符 / 65 字符被拒且消息中文', async () => {
    for (const password of ['12345', 'a'.repeat(65)]) {
      const errors = await errorsFor({
        phone: '13800000000',
        password,
        nickname: '阿豆',
      });
      const passwordError = errors.find((e) => e.property === 'password');
      expect(passwordError, password.length.toString()).toBeDefined();
      expect(Object.values(passwordError!.constraints ?? {})).toContain('密码长度须为 6–64 字符');
    }
    const ok = await errorsFor({ phone: '13800000000', password: 'a'.repeat(64), nickname: '阿豆' });
    expect(ok).toHaveLength(0);
  });
});

describe('头像字段（@Allow 防止 whitelist 剥掉；错误由显式校验产出）', () => {
  const base = { phone: '13800000000', password: 'passw0rd', nickname: '阿豆' };

  it('RegisterDto：真实 whitelist 下 avatar 保留任何值且不产生 DTO 错误', async () => {
    const okDto = plainToInstance(RegisterDto, { ...base, avatar: 'preset_01' });
    expect(await validate(okDto, { whitelist: true })).toHaveLength(0);
    expect(okDto.avatar).toBe('preset_01');

    for (const avatar of [7, null, '', 'http://x']) {
      const dto = plainToInstance(RegisterDto, { ...base, avatar });
      const errors = await validate(dto, { whitelist: true });
      expect(errors, `avatar=${JSON.stringify(avatar)}`).toHaveLength(0);
      expect('avatar' in dto, `avatar=${JSON.stringify(avatar)} 不应被 whitelist 剥掉`).toBe(true);
    }
  });

  it('UpdateProfileDto：真实 whitelist 下 avatar 保留任何值且不产生 DTO 错误', async () => {
    const dto = plainToInstance(UpdateProfileDto, { avatar: 'http://x' });
    expect(await validate(dto, { whitelist: true })).toHaveLength(0);
    expect(dto.avatar).toBe('http://x');
  });
});
