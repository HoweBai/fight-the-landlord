/** 麻将记录信封（服务端内部；历史接口再用 MahjongRecordView 裁剪）。 */
import {
  encodeMahjongHand,
  isHongzhongVariant,
  type MahjongRecordEnvelope,
  type MahjongScoreEvent,
} from '@fight-the-landlord/protocol';
import type { MahjongSession } from '@fight-the-landlord/shared';
import { huHistoryOf, lastHuOf, settleMahjong, variantOf } from '@fight-the-landlord/shared';

export function buildMahjongRecord(session: MahjongSession): MahjongRecordEnvelope {
  const variant = variantOf(session);
  const handTypes: 27 | 34 | 38 =
    variant === 'tdh'
      ? session.rules.tdh?.ghost.mode === 'flowers'
        ? 38
        : 34
      : variant === 'sx' || variant === 'ermj' || isHongzhongVariant(variant)
        ? 34
        : 27;
  const playerCount = session.playerCount as 2 | 4;
  let deltas: number[] = new Array<number>(session.players.length).fill(0);
  let burn: MahjongRecordEnvelope['resultSummary']['burn'] = [];
  let rakeTotal = 0;
  let writtenOff: MahjongRecordEnvelope['resultSummary']['writtenOff'] = [];
  let fanDetails: MahjongRecordEnvelope['resultSummary']['fanDetails'] = [];
  let events: MahjongScoreEvent[] = [...session.scoreEvents];
  // 记录口径以 `settleMahjong` 为唯一真源（xlch 的 eligible/liuju/花猪与旧公式不同；
  // 手工再算一份迟早漂移）。非 ended 的兜底保持旧公式（正常链路不会走到）。
  let liuju = session.endReason === 'wallEmpty';
  let huazhuSeats = session.players
    .filter((p) => p.lackSuit !== null && p.hand.some((t) => t.s === p.lackSuit))
    .map((p) => p.seat);
  let endReason = session.endReason ?? 'threeWinners';
  if (session.state === 'ended') {
    const result = settleMahjong(session);
    deltas = result.scoreChanges.map((c) => c.delta);
    burn = result.burn;
    rakeTotal = result.rakeTotal;
    writtenOff = result.writtenOff;
    fanDetails = result.fanDetails;
    events = result.events;
    liuju = result.liuju;
    huazhuSeats = result.huazhuSeats;
    endReason = result.endReason;
  }
  return {
    startedAt: session.createdAt,
    gameType: 'mahjong',
    playerCount,
    variant,
    dealerSeat: session.dealerSeat,
    ...(session.ghostTypes && session.ghostTypes.length > 0
      ? { ghostTypes: [...session.ghostTypes] }
      : {}),
    ...(session.ghostIndicator === undefined ? {} : { ghostIndicator: { ...session.ghostIndicator } }),
    ...(session.maResult === undefined ? {} : { maResult: session.maResult }),
    rules: session.rules,
    rngSeed: session.rngSeed,
    seats: session.players.map((p) => {
      // 血流可多次胡：`huHistory` 是纯新增字段（副本），`hu`/`fan`/`multiplier`
      // 保持最后一条的旧读兼容镜像。
      const huHistory = huHistoryOf(p).map((h) => ({ ...h, items: [...h.items] }));
      const lastHu = lastHuOf(p);
      return {
        seat: p.seat,
        playerId: p.id,
        isRobot: p.isBot,
        hand: encodeMahjongHand(session.initialHands?.[p.seat] ?? p.hand, handTypes),
        finalHand: encodeMahjongHand(p.hand, handTypes),
        melds: p.melds.map((m) => ({
          ...m,
          tiles: m.tiles.map((t) => ({ ...t })),
          ...(m.claimedTile ? { claimedTile: { ...m.claimedTile } } : {}),
        })),
        discards: [...p.discards],
        lackSuit: p.lackSuit,
        isOut: p.isOut,
        huHistory,
        ...(lastHu === null
          ? {}
          : {
              hu: { ...lastHu, items: [...lastHu.items] },
              fan: lastHu.fan,
              multiplier: lastHu.multiplier,
            }),
        delta: deltas[p.seat] ?? 0,
      };
    }),
    actions: session.actionLog,
    resultSummary: {
      fanDetails,
      events,
      burn,
      rakeTotal,
      writtenOff,
      liuju,
      huazhuSeats,
      endReason,
    },
  };
}
