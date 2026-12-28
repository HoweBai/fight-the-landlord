/** 推倒胡结算：事件账 + 流局退杠（纯函数；未截断）。 */
import {
  tdhRulesOf,
  type MahjongHuInfo,
  type MahjongScoreEvent,
  type MahjongSettlementResult,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { MahjongPlayer, MahjongSession } from '../session';

function applyEvent(deltas: number[], event: MahjongScoreEvent): void {
  switch (event.kind) {
    case 'gang':
    case 'hu':
    case 'ma':
      for (const p of event.payers) {
        deltas[p.seat] = (deltas[p.seat] ?? 0) - p.amount;
        deltas[event.seat] = (deltas[event.seat] ?? 0) + p.amount;
      }
      break;
    case 'transfer':
      deltas[event.fromSeat] = (deltas[event.fromSeat] ?? 0) - event.amount;
      deltas[event.toSeat] = (deltas[event.toSeat] ?? 0) + event.amount;
      break;
    case 'refund':
      for (const p of event.toSeats) {
        deltas[event.fromSeat] = (deltas[event.fromSeat] ?? 0) - p.amount;
        deltas[p.seat] = (deltas[p.seat] ?? 0) + p.amount;
      }
      break;
    case 'chajiao':
      deltas[event.fromSeat] = (deltas[event.fromSeat] ?? 0) - event.amount;
      deltas[event.toSeat] = (deltas[event.toSeat] ?? 0) + event.amount;
      break;
    case 'huazhu':
      if (event.mode === 'payEach') {
        for (const p of event.payees) {
          deltas[event.seat] = (deltas[event.seat] ?? 0) - p.amount;
          deltas[p.seat] = (deltas[p.seat] ?? 0) + p.amount;
        }
      }
      break;
  }
}

function lastHuOf(p: MahjongPlayer): MahjongHuInfo | null {
  const history = p.huHistory ?? [];
  return history[history.length - 1] ?? p.hu ?? null;
}

function isHued(p: MahjongPlayer): boolean {
  return (p.huHistory?.length ?? 0) > 0 || p.hu !== null;
}

function tileSort(a: Tile, b: Tile): number {
  return a.s - b.s || a.r - b.r;
}

export function settleTdh(session: MahjongSession): MahjongSettlementResult {
  if (session.state !== 'ended') {
    throw new Error(`麻将结算要求 ended 状态，当前 ${session.state}`);
  }
  const rules = tdhRulesOf(session.rules);
  const events: MahjongScoreEvent[] = session.scoreEvents.map((e) => ({ ...e }));
  const nextSeq = (): number => events.reduce((max, e) => Math.max(max, e.seq), 0) + 1;

  // 流局退杠：每条 gang 至多一次反向 refund（无流局退杠 → 不生成）。
  if (session.endReason === 'wallEmpty' && rules.refundGangOnDraw) {
    const settledRefs = new Set(
      events
        .filter((e) => e.kind === 'transfer' || e.kind === 'refund')
        .map((e) => e.ref),
    );
    for (const event of [...events]) {
      if (event.kind !== 'gang') continue;
      if (settledRefs.has(event.seq)) continue;
      if (event.payers.length === 0) continue;
      settledRefs.add(event.seq);
      events.push({
        kind: 'refund',
        seq: nextSeq(),
        ref: event.seq,
        fromSeat: event.seat,
        toSeats: event.payers.map((p) => ({ seat: p.seat, amount: p.amount })),
        reason: 'drawRefund',
      });
    }
  }

  const playerCount: 2 | 4 = session.playerCount === 2 ? 2 : 4;
  const deltas = new Array<number>(playerCount).fill(0);
  for (const event of events) applyEvent(deltas, event);
  const sum = deltas.reduce((a, b) => a + b, 0);
  if (sum !== 0) throw new Error(`推倒胡结算非零和：${sum}`);

  const winners = session.players.filter((p) => isHued(p)).map((p) => p.seat);
  const fanDetails = events
    .filter((e): e is Extract<MahjongScoreEvent, { kind: 'hu' }> => e.kind === 'hu')
    .map((e) => ({ seat: e.seat, fan: e.fan, multiplier: e.multiplier, items: [...e.items] }));

  const revealedHands = session.players
    .filter((p) => isHued(p))
    .map((p) => ({
      seat: p.seat,
      tiles: [...p.hand].sort(tileSort),
      huTile: lastHuOf(p)!.tile,
    }))
    .sort((a, b) => a.seat - b.seat);

  const meldsBySeat = session.players
    .map((p) => ({
      seat: p.seat,
      melds: p.melds.map((m) => ({
        ...m,
        tiles: m.tiles.map((t) => ({ ...t })),
        ...(m.claimedTile ? { claimedTile: { ...m.claimedTile } } : {}),
      })),
    }))
    .sort((a, b) => a.seat - b.seat);

  return {
    roomCode: session.roomCode,
    gameType: 'mahjong',
    playerCount,
    baseScore: session.baseScore,
    variant: 'tdh',
    winnerSeats: winners,
    scoreChanges: deltas.map((delta, seat) => ({ seat, delta })),
    fanDetails,
    events,
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: winners.length === 0,
    huazhuSeats: [],
    endReason: session.endReason ?? 'win',
    writtenOff: [],
    revealedHands,
    meldsBySeat,
    lackSuits: session.players.map(() => null),
    rulesPreset: session.rules.preset,
    ...(session.maResult === undefined ? {} : { maResult: session.maResult }),
    ...(session.ghostTypes === undefined || session.ghostTypes.length === 0
      ? {}
      : { ghostTypes: [...session.ghostTypes] }),
    ...(session.ghostIndicator === undefined ? {} : { ghostIndicator: { ...session.ghostIndicator } }),
  };
}
