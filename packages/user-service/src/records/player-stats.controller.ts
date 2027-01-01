import { Controller, Get, Headers, Param } from '@nestjs/common';
import { ErrCode } from '@fight-the-landlord/protocol';
import { httpException, toHttpException } from '../http/errors';
import { RecordsService } from './records.service';

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** `GET /api/players/:userId/mahjong-stats`（user-service 面；身份由网关验签注入 X-User-Id）。 */
@Controller('players')
export class PlayerStatsController {
  constructor(private readonly recordsService: RecordsService) {}

  @Get(':userId/mahjong-stats')
  async mahjongStats(
    @Headers('x-user-id') callerId: string | undefined,
    @Param('userId') userId: string,
  ) {
    if (typeof callerId !== 'string' || callerId.length === 0) {
      throw httpException(ErrCode.UNAUTHENTICATED, 'X-User-Id header is required');
    }
    if (typeof userId !== 'string' || !SAFE_ID.test(userId)) {
      throw httpException(ErrCode.BAD_PARAM, 'userId 非法');
    }
    try {
      return { code: ErrCode.OK, data: await this.recordsService.getPlayerMahjongStats(userId) };
    } catch (err) {
      throw toHttpException(err);
    }
  }
}
