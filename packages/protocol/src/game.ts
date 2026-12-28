/**
 * 玩法目录（多玩法平台化的**单一静态真源**）。
 *
 * 约定（spec §4.2 / K3）：
 *  - 规范 id 只有 `doudizhu` / `paodekuai`；`ddz` 仅作为机器人池旧键别名，不在此处。
 *  - 只有 `undefined` / `null`（字段缺失）才缺省斗地主；空串/未知/`ddz` 一律抛错。
 *  - `supportedPlayerCounts` 是协议/房间/匹配的共用能力表；生产是否暴露 2/4 由
 *    配置 `game.paodekuai.twoPlayerEnabled` / `game.paodekuai.nonThreePlayerEnabled`
 *    分别闸住，不在这里硬编码。
 */
import { ProtocolError } from './validate';
import {
  DEFAULT_GAME_TYPE,
  GAME_TYPES,
  isGameType,
  type GameType,
} from './game-types';

/**
 * 审查 P2-5：玩法 id 的定义在**叶子** `game-types.ts`（零 import），
 * `validate.ts` 也直接引用同一元组 —— 不再维护第二份 `KNOWN_GAME_TYPES`。
 * 这里 re-export 保持既有 API/导入路径不变。
 */
export { DEFAULT_GAME_TYPE, GAME_TYPES, isGameType };
export type { GameType };

export interface GameCapabilities {
  /** 是否支持记牌器（斗地主专属付费能力）。 */
  cardCounter: boolean;
  /** 是否支持机器人补位。 */
  bots: boolean;
  /** 是否支持金币场。 */
  goldRoom: boolean;
  /** 是否有牌型语音播报。 */
  voiceAnnouncements: boolean;
}

export interface GameMeta {
  readonly id: GameType;
  readonly name: string;
  /** 升序；跑得快 = [2,3,4]，斗地主 = [2,3]，麻将 = [2,4]（2 人仅 variant=ermj，见 mahjongVariantPlayerCount）。 */
  readonly supportedPlayerCounts: readonly number[];
  readonly defaultPlayerCount: number;
  readonly capabilities: GameCapabilities;
}

/**
 * ⚠️ **必须 `as const`**：`id` 要在类型层保持**字面量**（`'doudizhu'` / `'paodekuai'` / `'mahjong'`），
 * 不能被拓宽回 `GameType` 联合 —— 客户端卡片复合键 `GameModeKey`（血流成河 T25）从
 * `GAME_MODES` 的条目（其 `id` 来自这里）类型级派生；一旦拓宽，`'mahjong'`、
 * `'doudizhu:xlch'` 这类非法键会在编译期合法（spec D2 的编译期口径失效）。
 * `satisfies` 只做形状校验（三玩法齐、字段类型对），不改变字面量推断。
 */
export const GAME_META = {
  doudizhu: {
    id: 'doudizhu',
    name: '斗地主',
    supportedPlayerCounts: [2, 3],
    defaultPlayerCount: 3,
    capabilities: {
      cardCounter: true,
      bots: true,
      goldRoom: true,
      voiceAnnouncements: true,
    },
  },
  paodekuai: {
    id: 'paodekuai',
    name: '跑得快',
    supportedPlayerCounts: [2, 3, 4],
    defaultPlayerCount: 3,
    capabilities: {
      cardCounter: false,
      bots: true,
      goldRoom: true,
      voiceAnnouncements: true,
    },
  },
  mahjong: {
    id: 'mahjong',
    name: '四川麻将',
    supportedPlayerCounts: [2, 4],
    defaultPlayerCount: 4,
    capabilities: {
      cardCounter: false,
      bots: true,
      goldRoom: true,
      voiceAnnouncements: true,
    },
  },
} as const satisfies Readonly<Record<GameType, GameMeta>>;

/**
 * 解析玩法 id。
 *
 * - `undefined` / `null` ⇒ `DEFAULT_GAME_TYPE`（旧载荷缺字段）；
 * - 空串、`ddz`、拼错的 id ⇒ `ProtocolError`（不得静默当斗地主）。
 */
export function parseGameType(value: unknown): GameType {
  if (value === undefined || value === null) return DEFAULT_GAME_TYPE;
  if (isGameType(value)) return value;
  throw new ProtocolError(
    `gameType must be one of ${GAME_TYPES.join(' | ')}, got ${JSON.stringify(value)}`,
  );
}

export function supportsPlayerCount(gameType: GameType, count: number): boolean {
  // `GAME_META` 是 as-const（字面量元组）⇒ 按 GameType 索引得到元组联合；
  // 先拓宽成 `readonly number[]` 再 `includes`（否则联合调用签名求交成 never）。
  const counts: readonly number[] = GAME_META[gameType].supportedPlayerCounts;
  return counts.includes(count);
}

/**
 * 按 `(gameType, playerCount)` 派生能力位（消费方单一真源）。
 * 斗地主 2 人（竞技版）禁用机器人补位与记牌器；其余沿用 `GAME_META` 声明。
 */
export function capabilitiesFor(gameType: GameType, playerCount: number): GameCapabilities {
  const capabilities = GAME_META[gameType].capabilities;
  if (gameType === 'doudizhu' && playerCount === 2) {
    return { ...capabilities, bots: false, cardCounter: false };
  }
  return capabilities;
}
