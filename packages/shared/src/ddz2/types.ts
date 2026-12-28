import type {
  BidDecision,
  Card,
  DdzHandRulesConfig,
  DdzRulesConfig,
  DdzSettlementResult,
  LastPlayedHand,
} from '@fight-the-landlord/protocol';
import type {
  ActionLogEntryBase,
  GamePlayerBase,
  GameSessionBase,
} from '../core/session';
import type { GameState } from '../ddz/types';

/**
 * 二人斗地主（竞技版 · 21 张让牌）会话类型。
 * 与 3 人 `ddz/types.ts` 分离：所有导出名带 `Ddz2` 前缀/唯一名，避免 barrel 冲突。
 */
export type Ddz2SettlementResult = DdzSettlementResult;

export interface Ddz2Player extends GamePlayerBase<Card> {
  isLandlord: boolean;
}

export interface Ddz2ActionLogEntry extends ActionLogEntryBase<Card> {}

export interface Ddz2BidPhase {
  currentBidder: number;
  landlordCandidate: number;
  grabCount: number;
  letCount: number;
  bidMultiplier: number;
  redealCount: number;
  decisions: BidDecision[];
}

export interface Ddz2Session extends GameSessionBase<Card> {
  gameType: 'doudizhu';
  playerCount: 2;
  /** 好友房计分规则快照；旧会话/匹配房缺省 ⇒ 默认全开不封顶。 */
  rules?: DdzRulesConfig;
  /** 好友房牌型规则快照；旧会话/匹配房缺省 ⇒ 标准规则。 */
  ddzHandRules?: DdzHandRulesConfig;
  roomCode: string;
  baseScore: number;
  state: GameState;
  players: Ddz2Player[];
  /** 3 张地主牌（地主确定时并入地主手牌；叫抢期不出站，定地主后出站为 bottomCards） */
  landlordCards: Card[];
  /** 9 张废牌（全程不可见，ended 后出站为 deadCards） */
  deadCards: Card[];
  currentPlayer: number;
  lastPlayedHand: LastPlayedHand | null;
  lastPlayerIdx: number;
  turnDeadlineAt: number;
  version: number;
  actionLog: Ddz2ActionLogEntry[];
  bidPhase: Ddz2BidPhase;
  playPhase: {
    bombCount: number;
    landlordPlays: number;
    farmerPlays: number;
    consecutivePasses: number;
  };
  winner?: 'landlord' | 'farmer';
  initialHands?: Card[][];
  createdAt: number;
  finishedAt: number | null;
}
