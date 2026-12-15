import type { RecentAction } from '@fight-the-landlord/protocol';
import type { Ddz2Session } from './types';

/** 桌面历史投影：窗口 2、旧→新、`cards:null` 表示不出。 */
export function projectDdz2RecentActions(
  session: Pick<Ddz2Session, 'actionLog'>,
  windowSize = 2,
): RecentAction[] {
  return (session.actionLog ?? []).slice(-windowSize).map((entry) => ({
    seat: entry.seat,
    cards: entry.kind === 'pass' ? null : entry.cards,
  }));
}
