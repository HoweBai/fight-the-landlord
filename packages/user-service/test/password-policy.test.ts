import { describe, expect, it } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePasswordPolicy,
} from '../src/users/password-policy';
import { DomainError } from '../src/http/errors';

describe('password-policy（6–64 字符 + UTF-8 ≤72 字节）', () => {
  it('常量：6 / 64 / 72', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(6);
    expect(PASSWORD_MAX_LENGTH).toBe(64);
    expect(PASSWORD_MAX_BYTES).toBe(72);
  });

  it('边界：5 拒、6 过、64 过、65 拒；非字符串/空拒', () => {
    expect(() => validatePasswordPolicy('12345', '新密码')).toThrow(DomainError);
    expect(() => validatePasswordPolicy('123456', '新密码')).not.toThrow();
    expect(() => validatePasswordPolicy('a'.repeat(64), '新密码')).not.toThrow();
    try {
      validatePasswordPolicy('a'.repeat(65), '新密码');
      throw new Error('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe(ErrCode.BAD_PARAM);
      expect((e as DomainError).message).toBe('新密码长度须为 6–64 字符');
    }
    for (const bad of [undefined, null, 123456, {}, []]) {
      expect(() => validatePasswordPolicy(bad as never, '新密码')).toThrow(/新密码长度须为 6–64 字符/);
    }
  });

  it('UTF-8 字节上限：24 个中文=72 字节通过；25 个中文=75 字节拒绝；19 个 emoji=76 字节拒绝', () => {
    expect(() => validatePasswordPolicy('密'.repeat(24), '新密码')).not.toThrow();
    try {
      validatePasswordPolicy('密'.repeat(25), '新密码');
      throw new Error('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe(ErrCode.BAD_PARAM);
      expect((e as DomainError).message).toBe('新密码过长（UTF-8 最多 72 字节）');
    }
    expect(() => validatePasswordPolicy('😀'.repeat(19), '新密码')).toThrow(
      /新密码过长（UTF-8 最多 72 字节）/,
    );
    expect(() => validatePasswordPolicy('😀'.repeat(18), '新密码')).not.toThrow();
  });
});
