import { Body, Controller, Header, Headers, HttpCode, Post } from '@nestjs/common';
import { ErrCode } from '@fight-the-landlord/protocol';
import { httpException, toHttpException } from '../http/errors';
import { AccountSecurityService } from './account-security.service';

const USER_ID_HEADER = 'x-user-id';

/**
 * 玩家自服务改密：`POST /api/users/me/password`。
 *
 * 身份**只**来自网关注入的 `X-User-Id`（与 `records.controller` 同族；全局 internal-token
 * 中间件挡住直连伪造）。请求体里的任何 userId/phone 一律忽略。网关不转发 Authorization，
 * 因此本控制器不挂 `JwtAuthGuard` —— 与网关验签后的身份模型一致。
 */
@Controller('users/me')
export class AccountSecurityController {
  constructor(private readonly accountSecurity: AccountSecurityService) {}

  @Post('password')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async changePassword(
    @Headers(USER_ID_HEADER) userId: string | undefined,
    @Body() body: { oldPassword?: unknown; newPassword?: unknown } | undefined,
  ) {
    if (typeof userId !== 'string' || userId.length === 0) {
      throw httpException(ErrCode.UNAUTHENTICATED, 'X-User-Id header is required');
    }
    const oldPassword = body?.oldPassword;
    const newPassword = body?.newPassword;
    if (typeof oldPassword !== 'string' || oldPassword.length === 0) {
      throw httpException(ErrCode.BAD_PARAM, '旧密码不能为空');
    }
    if (typeof newPassword !== 'string' || newPassword.length === 0) {
      throw httpException(ErrCode.BAD_PARAM, '新密码不能为空');
    }
    try {
      const data = await this.accountSecurity.changePassword(userId, oldPassword, newPassword);
      return { code: ErrCode.OK, data };
    } catch (err) {
      throw toHttpException(err);
    }
  }
}
