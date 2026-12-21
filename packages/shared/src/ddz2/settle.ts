import type { Ddz2SettlementResult, Ddz2Session } from './types';
import { DEFAULT_DDZ_RULES } from '@fight-the-landlord/protocol';
import { checkDdz2WinCondition } from './play';
import { computeDdzMultiplier } from '../ddz/settle';

/** 2 人结算：1v1 零和；farmerSeats 长度 1。 */
export function settleDdz2Game(session: Ddz2Session): Ddz2SettlementResult {
  const winner = checkDdz2WinCondition(session);
  if (!winner) throw new Error('Game not finished');

  const landlord = session.players.find((p) => p.isLandlord);
  if (!landlord) throw new Error('No landlord in session');
  if (!Number.isInteger(session.baseScore) || session.baseScore <= 0) {
    throw new Error(`Invalid baseScore: ${session.baseScore}`);
  }

  let spring: 'none' | 'spring' | 'anti-spring' = 'none';
  if (winner === 'landlord' && session.playPhase.farmerPlays === 0) spring = 'spring';
  else if (winner === 'farmer' && session.playPhase.landlordPlays === 1) spring = 'anti-spring';
  const springMultiplier = spring === 'none' ? 1 : 2;

  const rules = session.rules ?? DEFAULT_DDZ_RULES;
  const multiplier = computeDdzMultiplier(
    session.bidPhase.bidMultiplier,
    session.playPhase.bombCount,
    springMultiplier,
    rules,
  );
  const unitScore = session.baseScore * multiplier;
  const landlordScoreChange = winner === 'landlord' ? unitScore : -unitScore;
  const farmerScoreChange = -landlordScoreChange;

  return {
    roomCode: session.roomCode,
    baseScore: session.baseScore,
    winner,
    landlordSeat: landlord.seat,
    farmerSeats: session.players.filter((p) => !p.isLandlord).map((p) => p.seat),
    multiplier,
    spring,
    landlordScoreChange,
    farmerScoreChange,
    playerCount: 2,
  };
}
