/**
 * 麻将出站视图 / 结算 / 记录 / 机器人特征（协议层唯一归属）。
 *
 * 禁出站（view/record 投影必须遵守）：
 * - 牌墙 `wall`、他人 `hand`、`rngSeed`、`botId`/`skillLevel`/`thinkingSpeed`、`passedHu` 内部结构；
 * - 已胡者手牌只能进 `revealedHands[].tiles`（字段名不是 `hand`，避免撞禁键）。
 */
import { ProtocolError } from '../validate';
import type { GameViewBase } from '../views';
import type { SettlementVector } from '../pdk/types';
import type { MahjongActionRecord } from './actions';
import type { MahjongClaim } from './actions';
import type { MahjongRulesConfig } from './rules';
import type { MahjongSuit, Tile } from './tile';
import {
  DEFAULT_MAHJONG_VARIANT,
  isMahjongVariant,
  MAHJONG_VARIANTS,
  type MahjongVariant,
} from './variant';

// 变体的叶子真源在 `./variant`（零 import）；这里并入 `mahjong` 命名空间出口。
export * from './variant';

/**
 * 解析麻将变体 id（血流成河 S1；缺省 = `xzdd`）。
 *
 * - `undefined` / `null`（旧载荷 / 旧会话持久化）⇒ `xzdd`；
 * - 合法 id（`xzdd` / `xlch`）⇒ 原样返回；
 * - 其余（空串 / 拼错 / 大写 / 非字符串）⇒ `ProtocolError`（⇒ `10001`）。
 *
 * ⚠️ 变体**不进** `MahjongRulesConfig`：它是房间/匹配维度，不是规则字段
 * （`parseMahjongRules` 与规则表单门禁保持不动）。
 */
export function parseMahjongVariant(value: unknown, path: string): MahjongVariant {
  if (value === undefined || value === null) return DEFAULT_MAHJONG_VARIANT;
  if (isMahjongVariant(value)) return value;
  throw new ProtocolError(
    `${path} must be one of ${MAHJONG_VARIANTS.join(' | ')}, got ${JSON.stringify(value)}`,
  );
}

export type MahjongPhase = 'exchange' | 'lack' | 'play' | 'claim' | 'rob' | 'draw' | 'ended';

export type MahjongMeldKind = 'peng' | 'gang' | 'angang' | 'chi';

export interface MahjongMeldView {
  kind: MahjongMeldKind;
  tiles: Tile[];
  /** 碰/明杠/吃的来源座位；暗杠/补杠为 undefined。 */
  fromSeat?: number;
  /** 吃牌中被吃的那张弃牌（用于弃牌隐藏归类；缺省时按 tiles[0]）。 */
  claimedTile?: Tile;
  /** 红中变体特殊副露：癞子替牌 = 0..26 的有效牌型；天然红中字牌副露 = 31；普通天然数牌副露缺省。 */
  effectiveType?: number;
  /** 该副露中作为癞子代位的红中张数（0..3）；普通/字牌红中副露缺省。 */
  wildcardCount?: number;
}

export interface MahjongHuInfo {
  seat: number;
  /** 点炮者；自摸为 null。 */
  fromSeat: number | null;
  tile: Tile;
  fan: number;
  multiplier: number;
  items: string[];
  selfDraw: boolean;
}

export interface MahjongClaimOption {
  claim: MahjongClaim;
  tile?: Tile;
  /** 吃候选的两张手牌（`tile` 为被吃的弃牌）。 */
  tiles?: Tile[];
  /** 胡候选时的当前番（展示/排序用）。 */
  fan?: number;
}

/** v21：换三张完成后的结果方向（实际方向；与规则配置的 random 区分，禁止 random）。 */
export const MAHJONG_EXCHANGE_RESULT_DIRECTIONS = [
  'clockwise',
  'counterclockwise',
  'opposite',
] as const;
export type MahjongExchangeResultDirection = (typeof MAHJONG_EXCHANGE_RESULT_DIRECTIONS)[number];

/** v21：换三张结果（仅本人视图、仅 lack 阶段携带）。 */
export interface MahjongExchangeResult {
  direction: MahjongExchangeResultDirection;
  myPick: Tile[];
}

export interface MahjongMaResult {
  /** 翻出的马牌（只读牌墙前部；不删牌墙）。 */
  tiles: Tile[];
  /** 各赢家座位的中马数（仅含赢家座位）。 */
  hitsBySeat: Array<{ seat: number; hitCount: number }>;
}

/** 分数事件账（结算/记录展示用；scoreChanges 由它截断后汇总）。 */
export type MahjongScoreEvent =
  | {
      kind: 'gang';
      seq: number;
      seat: number;
      gang: 'melded' | 'added' | 'concealed';
      tile: Tile;
      payers: Array<{ seat: number; amount: number }>;
    }
  | {
      kind: 'hu';
      seq: number;
      seat: number;
      fromSeat: number | null;
      fan: number;
      multiplier: number;
      payers: Array<{ seat: number; amount: number }>;
      items: string[];
    }
  | {
      kind: 'ma';
      seq: number;
      seat: number;
      tiles: Tile[];
      hitCount: number;
      payers: Array<{ seat: number; amount: number }>;
    }
  | {
      kind: 'transfer';
      seq: number;
      ref: number;
      fromSeat: number;
      toSeat: number;
      amount: number;
      reason: 'gangShoot';
    }
  | {
      kind: 'refund';
      seq: number;
      ref: number;
      fromSeat: number;
      toSeats: Array<{ seat: number; amount: number }>;
      reason: 'robbed' | 'shootAfterGang' | 'notReady' | 'drawRefund';
    }
  | { kind: 'chajiao'; seq: number; fromSeat: number; toSeat: number; amount: number; fan: number }
  | {
      kind: 'huazhu';
      seq: number;
      seat: number;
      amount: number;
      mode: 'payEach' | 'burn48';
      payees: Array<{ seat: number; amount: number }>;
    };

export interface MahjongFanDetail {
  seat: number;
  fan: number;
  multiplier: number;
  items: string[];
}

export interface MahjongPlayerView extends GameViewBase<Tile> {
  gameType: 'mahjong';
  playerCount: 2 | 4;
  /** 变体（血战/血流）；**可选**——旧服务端/旧会话缺失 ⇒ 客户端按 xzdd 渲染。新代码必写。 */
  variant?: MahjongVariant;
  state: MahjongPhase;
  dealerSeat: number;
  /** 牌墙剩余张数（永不下发牌墙本身）。 */
  wallCount: number;
  /** 按座位；未定缺为 null。 */
  lackSuits: Array<MahjongSuit | null>;
  melds: MahjongMeldView[][];
  discards: Tile[][];
  isOut: boolean[];
  huInfos: MahjongHuInfo[];
  /** 当前窗口待决策座位。 */
  activeSeats: number[];
  /** Batch 5：当前听牌的座位（含自己）。零作弊风险——只广播座位号。 */
  tingSeats: number[];
  /** 仅接收者可用的候选动作；服务端算好，客户端只展示。 */
  claimsForMe: MahjongClaimOption[];
  /** 仅当自己手里仍有缺门牌时 = 缺门花色；否则 null/省略。仅作展示提示，服务端仍权威。 */
  mustDiscardSuit?: MahjongSuit | null;
  tingTiles?: Tile[];
  maxFanForMe?: number;
  /** 规则快照（字段名不是 rules）。 */
  mahjongRules: MahjongRulesConfig;
  /** 杠分/临时分投影；终局以结算为准。 */
  pendingScoreChanges?: Array<{ seat: number; delta: number }>;
  /** 已胡者亮牌；只含已胡者。 */
  revealedHands: Array<{ seat: number; tiles: Tile[]; huTile: Tile }>;
  /**
   * 刚摸到的牌（血流「已胡后只能打刚摸的牌」展示用）。
   * **仅接收者本人**，且 `state === 'play'`、`currentPlayer === seat` 时才出现；
   * 投影（只给本人）由 game-service 的视图构建负责——协议层只声明可选字段。
   */
  lastDrawTile?: Tile;
  /**
   * v21：换三张结果（仅本人 myPick；仅 `state === 'lack'` 投影）。
   * 旧服务端/旧会话缺失 ⇒ 客户端整行省略。
   */
  exchangeResult?: MahjongExchangeResult;
  /** 当前多行动者窗口 id（客户端原样回传）。 */
  windowId?: string;
  /** 报听/上架声明状态（按座位；山西麻将输出，其他变体可省略）。 */
  declaredTing?: boolean[];
  /** 当前行动者在本回合可用于报听的弃牌候选（仅 sx 报听模式当前行动者 play 阶段）。 */
  declareTingTiles?: Tile[];
  /** 推倒胡鬼牌类型（排序去重牌型 id；无鬼省略/空）。 */
  ghostTypes?: number[];
  /** 推倒胡翻鬼指示牌（fan/fanDouble 时公开）。 */
  ghostIndicator?: Tile;
  /** 推倒胡买马结果（仅 ended 后公开）。 */
  maResult?: MahjongMaResult;
}

export interface MahjongSettlementResult extends SettlementVector {
  gameType: 'mahjong';
  playerCount: 2 | 4;
  /** 变体（血战/血流）；**可选**——旧服务端缺失 ⇒ 按 xzdd 解读。 */
  variant?: MahjongVariant;
  winnerSeats: number[];
  /** 截断后事件净额；零和；不含 burn/rake。 */
  scoreChanges: Array<{ seat: number; delta: number }>;
  fanDetails: MahjongFanDetail[];
  events: MahjongScoreEvent[];
  /** 花猪罚分（burn 的一半；不含抽水）。 */
  burn: Array<{ seat: number; amount: number; reason: 'flowerPig' }>;
  /** 抽水（burn 的另一半）。 */
  rakeTotal: number;
  chajiao: Array<{ from: number; to: number; amount: number }>;
  liuju: boolean;
  huazhuSeats: number[];
  endReason: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu' | 'win';
  writtenOff: Array<{ seat: number; amount: number; reason: string }>;
  /** 已胡者亮牌（终局手牌快照；仅 winnerSeats 中的座位）。 */
  revealedHands?: Array<{ seat: number; tiles: Tile[]; huTile: Tile }>;
  /** 全部 4 座副露快照。 */
  meldsBySeat?: Array<{ seat: number; melds: MahjongMeldView[] }>;
  /** 全部 4 座定缺花色快照。 */
  lackSuits?: Array<MahjongSuit | null>;
  /** 规则预设名（'chengdu' | 'sbr'）；自定义规则省略。 */
  rulesPreset?: string;
  /** 推倒胡买马结果（maCount>0 且非流局时）。 */
  maResult?: MahjongMaResult;
  /** 推倒胡鬼牌类型（flowers 等；旧记录/无鬼省略）。 */
  ghostTypes?: number[];
  /** 推倒胡翻鬼指示牌。 */
  ghostIndicator?: Tile;
}

export interface MahjongRecordSeat {
  seat: number;
  playerId: string;
  isRobot: boolean;
  /** 发牌后、换三张前的初始 13 张（27 位计数串）。 */
  hand: string;
  /** 终局手牌（含胡牌张，13/14 张）。 */
  finalHand?: string;
  melds: MahjongMeldView[];
  discards: Tile[];
  lackSuit: MahjongSuit | null;
  isOut: boolean;
  /** 兼容镜像：**最后一条**胡牌记录（旧读侧只认它）。 */
  hu?: MahjongHuInfo;
  /** 全部胡牌记录（血流可多次胡）；新代码必写，旧记录缺失 ⇒ 读侧回落 `hu` 单条。 */
  huHistory?: MahjongHuInfo[];
  fan?: number;
  multiplier?: number;
  delta: number;
}

export interface MahjongRecordEnvelope {
  startedAt: number;
  gameType: 'mahjong';
  playerCount: 2 | 4;
  ghostTypes?: number[];
  ghostIndicator?: Tile;
  maResult?: MahjongMaResult;
  /** 变体（血战/血流）；**可选**——旧信封缺失 ⇒ 记录侧按 xzdd 解读。 */
  variant?: MahjongVariant;
  dealerSeat: number;
  rules: MahjongRulesConfig;
  /** 服务端审计；不得出站到历史接口。 */
  rngSeed?: string;
  seats: MahjongRecordSeat[];
  actions: MahjongActionRecord[];
  resultSummary: {
    fanDetails: MahjongFanDetail[];
    events: MahjongScoreEvent[];
    burn: Array<{ seat: number; amount: number; reason: 'flowerPig' }>;
    rakeTotal: number;
    writtenOff: Array<{ seat: number; amount: number; reason: string }>;
    liuju: boolean;
    huazhuSeats: number[];
    endReason: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu' | 'win';
  };
}

/** 历史接口的裁剪形态：只给自己的手牌，不给他人未胡手牌/rngSeed。 */
export interface MahjongRecordView {
  roomCode: string;
  endedAt: number;
  gameType: 'mahjong';
  mode: 'random' | 'practice' | 'gold';
  playerCount: 2 | 4;
  ghostTypes?: number[];
  ghostIndicator?: Tile;
  maResult?: MahjongMaResult;
  /** 变体（血战/血流）；**可选**——旧记录为 null/缺失。 */
  variant?: MahjongVariant;
  dealerSeat: number;
  ownSeat: number;
  ownHand?: string;
  seats: Array<{
    seat: number;
    nickname?: string;
    melds: MahjongMeldView[];
    discards: Tile[];
    lackSuit: MahjongSuit | null;
    isOut: boolean;
    /**
     * 本局是否胡过（血流可多次胡；`hu`/`fan` 仍是最后一条镜像）。
     * **S1 先可选**（旧记录无此列），T22 输出。
     */
    won?: boolean;
    hu?: MahjongHuInfo;
    /** 全部胡牌记录（血流）；旧记录缺失 ⇒ 回落到 `hu` 单条。 */
    huHistory?: MahjongHuInfo[];
    fan?: number;
    delta: number;
  }>;
}

/** 机器人公开特征：只含已公开信息；不含任何手牌/牌墙/RNG。 */
export interface MahjongRobotFeatures {
  gameType: 'mahjong';
  /** 变体（决策只需它；无新泄漏）；旧服务端缺失 ⇒ xzdd。 */
  variant?: MahjongVariant;
  seat: number;
  phase: MahjongPhase;
  wallCount: number;
  melds: MahjongMeldView[][];
  discards: Tile[][];
  lackSuits: Array<MahjongSuit | null>;
  isOut: boolean[];
  activeSeats: number[];
  lastDiscard: { seat: number; tile: Tile } | null;
  lastDraw: { seat: number; fromKong: boolean } | null;
  claimsForMe: MahjongClaimOption[];
}
