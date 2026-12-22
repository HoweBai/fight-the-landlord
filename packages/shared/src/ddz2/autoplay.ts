import type { GameAction } from '../core/action';
import { GameState } from '../ddz/types';
import { Rank } from '../card/card';
import { HandType } from '../rule/rule';
import { findSmallestBeatingCards } from '../rule/autoplay';
import type { Ddz2Session } from './types';

/** 超时/托管共用唯一自动决策入口。 */
export function decideDdz2AutoAction(session: Ddz2Session, seat: number): GameAction {
  if (session.state === GameState.Bidding) return { kind: 'bid', grab: false };
  const player = session.players[seat];
  if (!player) throw new Error(`Player at seat ${seat} not found`);
  const hand = player.hand;
  if (hand.length === 0) throw new Error(`Player ${player.id} has no card to play`);
  const target = session.lastPlayedHand ?? {
    type: HandType.Invalid,
    keyRank: 0 as Rank,
    length: 0,
  };
  const beating = findSmallestBeatingCards(hand, target, session.ddzHandRules);
  if (beating && beating.length > 0) return { kind: 'play', cards: beating };
  return { kind: 'pass' };
}
