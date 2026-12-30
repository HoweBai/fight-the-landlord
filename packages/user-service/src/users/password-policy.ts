import { ErrCode } from '@fight-the-landlord/protocol';
import { DomainError } from '../http/errors';

/** 玩家密码策略（注册/改密/重置统一口径；登录不为存量超长密码收紧）。 */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;
/** bcrypt 只使用前 72 字节；超过会产生“不同密码等价”的静默截断。 */
export const PASSWORD_MAX_BYTES = 72;

/**
 * 校验密码策略：6–64 个 JS 字符（UTF-16 码元）且 UTF-8 字节数 ≤72。
 * 失败抛 `DomainError(BAD_PARAM)`，文案供客户端直接展示。
 */
export function validatePasswordPolicy(password: unknown, label = '密码'): asserts password is string {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    throw new DomainError(ErrCode.BAD_PARAM, `${label}长度须为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 字符`);
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    throw new DomainError(ErrCode.BAD_PARAM, `${label}过长（UTF-8 最多 ${PASSWORD_MAX_BYTES} 字节）`);
  }
}
