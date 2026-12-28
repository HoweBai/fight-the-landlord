import { IsInt, IsOptional, IsEnum, IsIn, IsObject, IsString, Allow } from 'class-validator';
import {
  GAME_TYPES,
  MAHJONG_VARIANTS,
  type GameType,
  type MahjongVariant,
} from '@fight-the-landlord/protocol';

/**
 * §3.1：模式**只有**两种。旧枚举里的 `friend` / `score` 不在 MVP 契约内。
 *
 * 注意 `rooms.service.ts` 另有一个同名的字面量联合类型 `RoomMode`
 * （'random' | 'practice'）用于内部 `Room` 形状；两者取值完全一致，
 * 字符串枚举成员可以直接赋给该联合类型，因此不需要任何 cast。
 */
export enum RoomMode {
  RANDOM = 'random',
  PRACTICE = 'practice',
}

/**
 * 🔴 **不得**声明 `roomCode`（审查 P0-1）：HTTP 建房无任何合法自定义房号调用点，
 * 而把客户端字段透传给 `RoomsService.create()` 会让任何已认证玩家覆盖存活房
 * `room:{code}` 元数据（mode/gameType），局终结算静默跳过或记录丢失。
 * 房号一律服务端 `generateCode()`；`RoomsService.create()` 的 `roomCode?` 只作
 * 内部/测试缝。`ValidationPipe({whitelist:true})` 会把未声明字段静默剥离。
 */
export class CreateRoomDto {
  @IsEnum(RoomMode)
  mode!: RoomMode;

  /**
   * 片规格 §2.4 协议⑤：底分。**是不是合法档位由 `RoomsService.create()` 校验**
   * （要经 RPC 查表 ⇒ 那是服务层的事，DTO 只管「是不是一个整数」）。
   *
   * 🔴 **这个字段是那扇门**：`main.ts` 的 `ValidationPipe({whitelist: true})` 会把
   * **未声明**的属性**静默剥掉**（不是报错）—— 少了它，`{"mode":"random","baseScore":999}`
   * 会以缺省底分建房**成功**，协议⑤ 的校验根本到不了。
   * ⚠️ 同样理由，它**不能**写成无装饰器的普通属性（无校验元数据 ⇒ 一样被剥掉）。
   */
  @IsOptional()
  @IsInt()
  baseScore?: number;

  /**
   * 多玩法（Task 2.2 / spec §4.6.2）：玩法 id。缺省 = doudizhu（旧客户端）。
   * 🔴 **必须在这里声明**：`ValidationPipe({whitelist:true})` 会静默剥掉未声明属性，
   * 少了它新客户端建的跑得快房会静默变成斗地主房（与 `baseScore` 同一扇门）。
   */
  @IsOptional()
  @IsIn([...GAME_TYPES])
  gameType?: GameType;

  /** 人数（跑得快 2/3/4；斗地主 3）。合法人数/玩法闸在 service（12012）。 */
  @IsOptional()
  @IsInt()
  playerCount?: number;

  /**
   * 血流成河 T18（spec §4.5.4 / D6）：麻将变体。缺省 = xzdd（旧客户端）；xlch 另受
   * `game.mahjong.xlch.enabled` 总闸门控（关闸 ⇒ controller 12012）。
   *
   * 🔴 **必须在这里声明**：`ValidationPipe({whitelist:true})` 会把未声明属性**静默剥掉**
   * —— 与 `gameType` 同一扇门。非麻将带 variant 由 service 拒 `12012`（本 DTO 只管取值域）。
   */
  @IsOptional()
  @IsIn([...MAHJONG_VARIANTS])
  variant?: MahjongVariant;

  /** 麻将 option profile（仅麻将合法；option profile 须大厅换三张选项开启）。 */
  @IsOptional()
  @IsString()
  profileId?: string;

  /**
   * 山西麻将好友房自定义规则覆盖（仅 mode='practice' 且 variant='sx' 合法）。
   * 必须显式声明：ValidationPipe({whitelist:true}) 会静默剥掉未声明字段。
   */
  @IsOptional()
  @IsObject()
  sxRules?: Record<string, unknown>;

  /**
   * 跑得快 / 麻将（非 sx） / 斗地主 好友房规则覆盖（2026-12-22）。
   * ⚠️ 用 `@Allow()` 而不是 `@IsObject()`：`@IsObject` 会让 Nest ValidationPipe 在
   * 进入服务层前直接抛非信封 400，客户端会误映射成 10007；`@Allow` 只保留白名单字段，
   * 形状校验统一由 `RoomsService.create` 返回 `10001` 信封。
   */
  @IsOptional()
  @Allow()
  pdkRules?: Record<string, unknown>;

  @IsOptional()
  @Allow()
  mahjongRules?: Record<string, unknown>;

  @IsOptional()
  @Allow()
  ddzRules?: Record<string, unknown>;

  @IsOptional()
  @Allow()
  ddzHandRules?: Record<string, unknown>;

  @IsOptional()
  @Allow()
  ermjRules?: unknown;
}

/**
 * `POST /api/rooms/:code/join` 的请求体（Task 2.2 / spec RB1）。
 *
 * 旧客户端**不带 body** ⇒ `gameType` 缺省 = doudizhu；进跑得快房 ⇒ `12012`（不占座）。
 * 身份仍**只**来自网关注入的 `X-User-Id`（§5.2）——本 DTO 不含 userId。
 */
export class JoinRoomDto {
  @IsOptional()
  @IsIn([...GAME_TYPES])
  gameType?: GameType;

  /**
   * 血流成河 T18（spec §4.5.4 / D18）：麻将变体；缺省 = xzdd（旧客户端）。
   * 相等校验在 `RoomsService.join`（占座之前，xlch 房缺/错变体 ⇒ 12012）。
   */
  @IsOptional()
  @IsIn([...MAHJONG_VARIANTS])
  variant?: MahjongVariant;

  /** 麻将 option profile（仅麻将合法；应与房间一致）。 */
  @IsOptional()
  @IsString()
  profileId?: string;

  /** 房间容量人数（仅 2 人斗地主需要客户端显式携带；旧客户端省略）。 */
  @IsOptional()
  @IsInt()
  playerCount?: number;
}
