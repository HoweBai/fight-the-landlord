/**
 * slice-43：二人麻将（variant='ermj'，2 人 · 64 张 · 52 番种加法计番）真栈最小链路。
 *
 * 覆盖（spec §5.5 六组判据）：
 *  ① 配置：管理面 11 键存在；关闭态建房/匹配 12012；开启后生效；finally 还原全部改动键。
 *  ② 匹配：2 真人带 variant=ermj + playerCount=2 入队 → matched/deal 视图形状
 *     （playerCount=2 / wallCount=37 / cardCounts 合计 27 / mahjongRules.preset='ermj'）。
 *  ③ 终局：独立 oracle 驱动整局到终局；结算按 endReason 分别断言 win（fanDetails/events/scoreChanges）
 *     与 wallEmpty（按 gangPayEnabled/refundGangOnDraw 分支）。
 *  ④ 记录：GET /api/records/mine?gameType=mahjong&variant=ermj 返回 playerCount=2 / seats=2 /
 *     ownHand 34 位且筒/条位（9..26）为 '0'。
 *  ⑤ 好友房覆盖：practice+ermj 带 ermjRules → 房间快照生效（开局 mahjongRules.ermj.minFanToHu=2）；
 *     非 practice / 非 ermj / 通用 mahjongRules / 非法覆盖键 / 越界 → 10001；旧客户端缺 playerCount 入房 → 12012。
 *  ⑥ 流局分支专项：minFanToHu=200 + gangPayEnabled=true × refundGangOnDraw=false/true。
 *
 * 已知偏差：conformance 栈没有 `testTiles`/`seed` 网络注入通道（`StartRoomOptions.testTiles`
 * 仅房间服务内部可用），无法确定性构造必胡牌局；整局为随机推进 + 形状/分支不变量断言。
 * 胡/番种与杠分/流局退杠的确定性用例由 `packages/shared/src/mahjong/ermj/ermj-engine.test.ts`
 * 与 game-service 单测覆盖。本机无 Docker 时不跑真栈；baselines.full 按 slice-40/41/42 先例待权威轮回填。
 */
import {
  DEFAULT_ERMJ_RULES_CONFIG,
  DEFAULT_ERMJ_RULES_INPUT,
  ErrCode,
  parseConfigValue,
  type ErmjRoomRulesOverrides,
  type ErmjRulesConfig,
  type ErmjRulesInput,
  type MahjongPlayerView,
  type MahjongScoreEvent,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  assertNoLeak,
  Checks,
  ConformanceError,
  info,
  sleep,
  step,
} from '../lib/assert';
import {
  adminGetConfig,
  adminLogin,
  adminPutConfig,
  getJson,
  postJson,
  registerUser,
  type HarnessUser,
} from '../lib/http';
import { HarnessClient } from '../lib/client';
import {
  mahjongMatchPayload,
  mahjongJoinPayload,
  playMahjongToEnd,
  startMahjongRoom,
  type MahjongRoom,
} from '../lib/mahjong-driver';

const MASTER_KEY = 'game.mahjong.enabled';
const ERMJ_RULES_KEY = 'game.mahjong.ermj.rules';
const RISK_PREDICATE_KEYS = ['risk.predicate.sameIp', 'risk.predicate.sameDevice'] as const;

/** 二人麻将 11 键（migration `1799800000000-MahjongErmjConfig` 同一清单）。 */
export const ERMJ_CONFIG_KEYS = [
  'game.mahjong.ermj.enabled',
  'game.mahjong.ermj.freeRoomEnabled',
  'game.mahjong.ermj.goldRoomEnabled',
  'game.mahjong.ermj.friendRoomEnabled',
  'game.mahjong.ermj.freeBotFillEnabled',
  'game.mahjong.ermj.goldBotFillEnabled',
  'game.mahjong.ermj.entryMultiplier',
  'game.mahjong.ermj.rakePercent',
  'game.mahjong.ermj.sbrGoldEnabled',
  'game.mahjong.ermj.rules',
  'game.levels.mahjong.ermj',
] as const;

/** 规则夹具：深拷贝默认 4 键快照并应用稀疏覆盖（不修改冻结常量）。 */
export function ermjRulesInput(overrides: ErmjRoomRulesOverrides = {}): ErmjRulesInput {
  const base = JSON.parse(JSON.stringify(DEFAULT_ERMJ_RULES_INPUT)) as ErmjRulesInput;
  const { gangScores, ...rest } = overrides;
  Object.assign(base.ermj, rest);
  if (gangScores !== undefined) Object.assign(base.ermj.gangScores, gangScores);
  return base;
}

type GangEvent = Extract<MahjongScoreEvent, { kind: 'gang' }>;
type RefundEvent = Extract<MahjongScoreEvent, { kind: 'refund' }>;
type HuEvent = Extract<MahjongScoreEvent, { kind: 'hu' }>;

/** 独立结算事件推导（与协议事件账同口径；仅用于与 settlement.scoreChanges 对账）。 */
export function applyErmjEvents(
  events: readonly MahjongScoreEvent[],
  playerCount: number,
): number[] {
  const deltas = new Array<number>(playerCount).fill(0);
  for (const event of events) {
    switch (event.kind) {
      case 'gang':
      case 'hu':
        for (const payer of event.payers) {
          deltas[payer.seat] = (deltas[payer.seat] ?? 0) - payer.amount;
          deltas[event.seat] = (deltas[event.seat] ?? 0) + payer.amount;
        }
        break;
      case 'refund':
        for (const to of event.toSeats) {
          deltas[event.fromSeat] = (deltas[event.fromSeat] ?? 0) - to.amount;
          deltas[to.seat] = (deltas[to.seat] ?? 0) + to.amount;
        }
        break;
      case 'transfer':
        deltas[event.fromSeat] = (deltas[event.fromSeat] ?? 0) - event.amount;
        deltas[event.toSeat] = (deltas[event.toSeat] ?? 0) + event.amount;
        break;
      case 'chajiao':
        deltas[event.fromSeat] = (deltas[event.fromSeat] ?? 0) - event.amount;
        deltas[event.toSeat] = (deltas[event.toSeat] ?? 0) + event.amount;
        break;
      case 'huazhu':
        if (event.mode === 'payEach') {
          for (const payee of event.payees) {
            deltas[event.seat] = (deltas[event.seat] ?? 0) - payee.amount;
            deltas[payee.seat] = (deltas[payee.seat] ?? 0) + payee.amount;
          }
        }
        break;
    }
  }
  return deltas;
}

function scoreChangesOf(settlement: any): Array<{ seat: number; delta: number }> {
  return Array.isArray(settlement?.scoreChanges)
    ? (settlement.scoreChanges as Array<{ seat: number; delta: number }>)
    : [];
}

function eventLedgerViolations(settlement: any): string[] {
  const violations: string[] = [];
  const events = (settlement?.events ?? []) as MahjongScoreEvent[];
  const scoreChanges = scoreChangesOf(settlement);
  if (scoreChanges.length !== 2) {
    violations.push(`scoreChanges.length=${scoreChanges.length}（期望 2）`);
  }
  const sum = scoreChanges.reduce((acc, c) => acc + c.delta, 0);
  if (sum !== 0) violations.push(`scoreChanges 非零和（Σ=${sum}）`);
  const derived = applyErmjEvents(events, 2);
  for (let seat = 0; seat < 2; seat += 1) {
    const actual = scoreChanges.find((c) => c.seat === seat)?.delta;
    if (actual !== derived[seat]) {
      violations.push(`seat ${seat} scoreChanges=${String(actual)}，事件推导=${derived[seat]}`);
    }
  }
  return violations;
}

/** `endReason='wallEmpty'` 分支不变量（按 gangPayEnabled / refundGangOnDraw 三档）。 */
export function wallEmptyBranchViolations(settlement: any, rules: ErmjRulesConfig): string[] {
  const violations: string[] = [];
  const events = (settlement?.events ?? []) as MahjongScoreEvent[];
  const scoreChanges = scoreChangesOf(settlement);
  if (settlement?.liuju !== true) violations.push('wallEmpty 但 liuju !== true');
  if ((settlement?.winnerSeats ?? []).length !== 0) {
    violations.push(`wallEmpty 但 winnerSeats=${JSON.stringify(settlement?.winnerSeats)}`);
  }
  if ((settlement?.fanDetails ?? []).length !== 0) violations.push('wallEmpty 但 fanDetails 非空');
  if ((settlement?.revealedHands ?? []).length !== 0) {
    violations.push('wallEmpty 但 revealedHands 非空');
  }
  violations.push(...eventLedgerViolations(settlement));

  const gangEvents = events.filter((e): e is GangEvent => e.kind === 'gang');
  const refundEvents = events.filter((e): e is RefundEvent => e.kind === 'refund');

  if (!rules.gangPayEnabled) {
    if (events.length !== 0) {
      violations.push(`gangPayEnabled=false 但 events=${events.length} 条`);
    }
    if (scoreChanges.some((c) => c.delta !== 0)) {
      violations.push('gangPayEnabled=false 但 scoreChanges 非零');
    }
    return violations;
  }

  if (!rules.refundGangOnDraw) {
    if (refundEvents.length > 0) {
      violations.push(`refundGangOnDraw=false 但含 refund ${refundEvents.length} 条`);
    }
    const nonGang = events.filter((e) => e.kind !== 'gang');
    if (nonGang.length > 0) {
      violations.push(`流局含非 gang 事件：${nonGang.map((e) => e.kind).join(',')}`);
    }
    if (gangEvents.length === 0 && scoreChanges.some((c) => c.delta !== 0)) {
      violations.push('无 gang 事件但 scoreChanges 非零');
    }
    if (gangEvents.length > 0 && scoreChanges.every((c) => c.delta === 0)) {
      violations.push('有 gang 事件但 scoreChanges 全 0（应保留杠分）');
    }
    return violations;
  }

  if (refundEvents.length !== gangEvents.length) {
    violations.push(`refund 条数 ${refundEvents.length} ≠ gang 条数 ${gangEvents.length}`);
  }
  for (const gang of gangEvents) {
    const refund = refundEvents.find((r) => r.ref === gang.seq);
    if (!refund) {
      violations.push(`gang seq=${gang.seq} 缺对应 refund`);
      continue;
    }
    if (refund.reason !== 'drawRefund') {
      violations.push(`refund seq=${refund.seq} reason=${refund.reason}（期望 drawRefund）`);
    }
    if (refund.fromSeat !== gang.seat) {
      violations.push(`refund seq=${refund.seq} fromSeat=${refund.fromSeat} ≠ gang.seat=${gang.seat}`);
    }
    if (JSON.stringify(refund.toSeats) !== JSON.stringify(gang.payers)) {
      violations.push(
        `refund seq=${refund.seq} toSeats=${JSON.stringify(refund.toSeats)} ≠ gang.payers=${JSON.stringify(gang.payers)}`,
      );
    }
  }
  if (scoreChanges.some((c) => c.delta !== 0)) {
    violations.push('refundGangOnDraw=true 但 scoreChanges 非全零');
  }
  return violations;
}

/** `endReason='win'` 分支不变量（fanDetails/events/scoreChanges/payer）。 */
export function winBranchViolations(
  settlement: any,
  finishedPayload: any,
  rules: ErmjRulesConfig,
): string[] {
  const violations: string[] = [];
  const events = (settlement?.events ?? []) as MahjongScoreEvent[];
  const scoreChanges = scoreChangesOf(settlement);
  if (finishedPayload?.gameType !== 'mahjong') {
    violations.push(`finished.gameType=${String(finishedPayload?.gameType)}`);
  }
  if (finishedPayload?.playerCount !== 2) {
    violations.push(`finished.playerCount=${String(finishedPayload?.playerCount)}`);
  }
  if (finishedPayload?.variant !== 'ermj') {
    violations.push(`finished.variant=${String(finishedPayload?.variant)}`);
  }
  if (finishedPayload?.endReason !== 'win') {
    violations.push(`finished.endReason=${String(finishedPayload?.endReason)}`);
  }
  if (settlement?.gameType !== 'mahjong') violations.push('settlement.gameType ≠ mahjong');
  if (settlement?.playerCount !== 2) violations.push('settlement.playerCount ≠ 2');
  if (settlement?.variant !== 'ermj') violations.push('settlement.variant ≠ ermj');
  if (settlement?.rulesPreset !== 'ermj') violations.push('settlement.rulesPreset ≠ ermj');
  if (settlement?.endReason !== 'win') violations.push('settlement.endReason ≠ win');
  if (settlement?.liuju !== false) violations.push('win 局 liuju !== false');

  const winners = (settlement?.winnerSeats ?? []) as number[];
  if (winners.length !== 1) violations.push(`winnerSeats.length=${winners.length}（期望 1）`);
  const fanDetails = (settlement?.fanDetails ?? []) as Array<{
    seat: number;
    fan: number;
    multiplier: number;
    items: string[];
  }>;
  if (fanDetails.length !== 1) violations.push(`fanDetails.length=${fanDetails.length}（期望 1）`);
  const fd = fanDetails[0];
  if (fd) {
    if (fd.seat !== winners[0]) violations.push(`fanDetails[0].seat=${fd.seat} ≠ winner=${winners[0]}`);
    if (!(fd.fan >= 6)) violations.push(`fan=${fd.fan} < 6（本牌池最低 6 番）`);
    if (fd.multiplier !== fd.fan) {
      violations.push(`multiplier=${fd.multiplier} ≠ fan=${fd.fan}（默认 fanCap=0 时二者应相等）`);
    }
    if (!Array.isArray(fd.items) || fd.items.length < 1) violations.push('fanDetails[0].items 为空');
  }

  const huEvents = events.filter((e): e is HuEvent => e.kind === 'hu');
  if (huEvents.length !== 1) violations.push(`hu 事件 ${huEvents.length} 条（期望 1）`);
  const hu = huEvents[0];
  if (hu) {
    if (fd && hu.seat !== fd.seat) violations.push(`hu.seat=${hu.seat} ≠ fanDetails.seat=${fd.seat}`);
    if (fd && hu.fan !== fd.fan) violations.push(`hu.fan=${hu.fan} ≠ fanDetails.fan=${fd.fan}`);
    if (fd && hu.multiplier !== fd.multiplier) {
      violations.push(`hu.multiplier=${hu.multiplier} ≠ fanDetails.multiplier=${fd.multiplier}`);
    }
    const payerSeat = hu.seat === 0 ? 1 : 0;
    if (hu.payers.length !== 1 || hu.payers[0]!.seat !== payerSeat) {
      violations.push(`hu.payers=${JSON.stringify(hu.payers)}（期望仅另一座 ${payerSeat}）`);
    }
    if (hu.fromSeat !== null && hu.fromSeat !== payerSeat) {
      violations.push(`hu.fromSeat=${String(hu.fromSeat)}（期望 null 或 ${payerSeat}）`);
    }
    const unit = Number(settlement?.baseScore ?? 0) * (fd?.fan ?? hu.fan);
    if (hu.payers[0]?.amount !== unit) {
      violations.push(`hu.payers[0].amount=${String(hu.payers[0]?.amount)} ≠ baseScore×fan=${unit}`);
    }
    if (fd && !rules.gangPayEnabled) {
      const winnerDelta = scoreChanges.find((c) => c.seat === fd.seat)?.delta;
      const loserDelta = scoreChanges.find((c) => c.seat !== fd.seat)?.delta;
      if (winnerDelta !== unit) violations.push(`赢家 delta=${String(winnerDelta)} ≠ ${unit}`);
      if (loserDelta !== -unit) violations.push(`输家 delta=${String(loserDelta)} ≠ ${-unit}`);
    }
  }
  if (!rules.gangPayEnabled) {
    const nonHu = events.filter((e) => e.kind !== 'hu');
    if (nonHu.length > 0) violations.push(`gangPayEnabled=false 但含非 hu 事件 ${nonHu.length} 条`);
  }
  violations.push(...eventLedgerViolations(settlement));
  return violations;
}

interface RoomInfoWire {
  code: string;
  variant?: string;
  maxPlayers?: number;
  ermjRules?: ErmjRulesInput;
  mahjongRules?: unknown;
}

interface MahjongRecordWire {
  roomCode: string;
  gameType: string;
  variant: string;
  playerCount: number;
  ownSeat: number;
  ownHand?: string;
  seats: Array<Record<string, unknown> & { seat: number }>;
}

async function putOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(
      `管理面 PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
}

async function postCreate(body: Record<string, unknown>, token: string) {
  return postJson<RoomInfoWire>('/api/rooms', body, token);
}

/** 好友房建房（配置缓存生效可能滞后；有界重试）。 */
async function createPracticeErmjRoom(
  host: HarnessUser,
  ermjRules?: ErmjRoomRulesOverrides | Record<string, unknown>,
): Promise<{ roomCode: string; info: RoomInfoWire }> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const res = await postCreate(
      {
        mode: 'practice',
        gameType: 'mahjong',
        variant: 'ermj',
        playerCount: 2,
        ...(ermjRules === undefined ? {} : { ermjRules }),
      },
      host.accessToken,
    );
    const data = res.body?.data;
    if (res.body?.code === ErrCode.OK && typeof data?.code === 'string' && data.code.length > 0) {
      return { roomCode: data.code, info: data };
    }
    if (Date.now() >= deadline) {
      throw new ConformanceError(
        `ermj 好友房 30s 内建不出来（配置缓存未生效？最后一次 HTTP ${res.status} ${JSON.stringify(res.body)}）`,
      );
    }
    await sleep(1_000);
  }
}

/** 等 `game.deal`；迟到挂载时回落 `game.resync` 拉快照（与 slice-38 同款）。 */
async function waitDealOrResync(client: HarnessClient, timeoutMs = 8_000): Promise<any> {
  try {
    return await client.waitFor('game.deal', timeoutMs);
  } catch {
    const ack = await client.send('game.resync', {});
    if (ack.code === ErrCode.OK && ack.data !== undefined) {
      client.received.push({
        type: 'game.deal',
        message: { type: 'game.deal', version: ack.data.version, payload: ack.data },
        at: Date.now(),
      });
      return client.last('game.deal');
    }
    throw new ConformanceError(
      `${client.label} 8s 内未收到 game.deal，game.resync 亦失败：code=${ack.code} ${JSON.stringify(ack.message)}`,
    );
  }
}

interface FriendJoinNegatives {
  restMissingPlayerCount: number;
  wsMissingPlayerCount: number;
}

/** 进二人麻将好友房：REST 占座（必须带 playerCount=2）→ WS join → deal。 */
async function joinFriendErmjRoom(
  labelPrefix: string,
  roomCode: string,
  users: HarnessUser[],
): Promise<{ room: MahjongRoom; negatives: FriendJoinNegatives }> {
  const joinRest = (user: HarnessUser, body: Record<string, unknown>) =>
    postJson(`/api/rooms/${roomCode}/join`, body, user.accessToken);
  const negatives: FriendJoinNegatives = { restMissingPlayerCount: -1, wsMissingPlayerCount: -1 };
  const missing = await joinRest(users[0]!, { gameType: 'mahjong', variant: 'ermj' });
  negatives.restMissingPlayerCount = missing.body?.code ?? -2;

  const clients: HarnessClient[] = [];
  const bySeat = new Map<number, HarnessClient>();
  try {
    for (const [i, user] of users.entries()) {
      const joined = await joinRest(user, { gameType: 'mahjong', variant: 'ermj', playerCount: 2 });
      if (joined.body?.code !== ErrCode.OK) {
        throw new ConformanceError(
          `ermj 好友房 REST 占座失败：HTTP ${joined.status} ${JSON.stringify(joined.body)}`,
        );
      }
      const client = await HarnessClient.connect(`${labelPrefix}P${i}`, user);
      clients.push(client);
      if (i === 0) {
        const wsMissing = await client.send('room.join', {
          roomCode,
          gameType: 'mahjong',
          variant: 'ermj',
        });
        negatives.wsMissingPlayerCount = wsMissing.code;
      }
      const ack = await client.send('room.join', mahjongJoinPayload(roomCode, 'ermj', 2));
      if (ack.code !== ErrCode.OK) {
        throw new ConformanceError(
          `${client.label} room.join（ermj/playerCount=2）失败：code=${ack.code} ${JSON.stringify(ack.message)}`,
        );
      }
      bySeat.set(Number(ack.data?.seat ?? i), client);
    }
    const deals: MahjongPlayerView[] = [];
    for (const client of clients) {
      const deal = await waitDealOrResync(client);
      deals.push(deal.payload as MahjongPlayerView);
    }
    return {
      room: { roomCode, clients, bySeat, deals, matched: [], playerCount: 2, variant: 'ermj' },
      negatives,
    };
  } catch (err) {
    for (const client of clients) client.close();
    throw err;
  }
}

async function fetchErmjRecords(token: string): Promise<MahjongRecordWire[]> {
  const res = await getJson<{ items: MahjongRecordWire[] }>(
    '/api/records/mine?gameType=mahjong&variant=ermj',
    token,
  );
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(`ermj 记录查询失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data?.items ?? [];
}

async function waitErmjRecord(
  token: string,
  roomCode: string,
  timeoutMs = 15_000,
): Promise<{ record: MahjongRecordWire; items: MahjongRecordWire[] }> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const items = await fetchErmjRecords(token);
    const record = items.find((item) => item.roomCode === roomCode);
    if (record !== undefined) return { record, items };
    if (Date.now() >= deadline) {
      throw new ConformanceError(`本局（${roomCode}）ermj 记录 ${timeoutMs}ms 内不可查`);
    }
    await sleep(500);
  }
}

function assertErmjDealShape(checks: Checks, view: MahjongPlayerView, label: string): void {
  const total = view.cardCounts.reduce((a, b) => a + b, 0);
  const tiles: Tile[] = view.hand;
  checks.eq(view.variant, 'ermj', `${label}.variant`);
  checks.eq(view.playerCount, 2, `${label}.playerCount`);
  checks.eq(view.state, 'play', `${label}.state=play（无换三张/定缺）`);
  checks.eq(view.wallCount, 37, `${label}.wallCount=37（64-13×2-1）`);
  checks.eq(view.cardCounts.length, 2, `${label}.cardCounts.length=2`);
  checks.eq(total, 27, `${label} 总手牌 27（庄家 14 + 闲家 13）`);
  checks.eq(view.lackSuits.length, 2, `${label}.lackSuits.length=2`);
  checks.that(view.lackSuits.every((s) => s === null), `${label}.lackSuits 全 null`);
  checks.that(
    tiles.every((t) => t.s === 0 || t.s >= 3),
    `${label} 手牌只含万/字（禁筒条 s∈{1,2}）`,
  );
  checks.that(
    view.mahjongRules.preset === 'ermj' && view.mahjongRules.ermj !== undefined,
    `${label} mahjongRules.preset='ermj' 且含 ermj 对象`,
  );
  assertNoLeak(view, label);
}

function assertFinishedCommon(checks: Checks, finishedPayload: any, settlement: any, label: string): void {
  checks.eq(finishedPayload?.gameType, 'mahjong', `${label} finished.gameType=mahjong`);
  checks.eq(finishedPayload?.playerCount, 2, `${label} finished.playerCount=2`);
  checks.eq(finishedPayload?.variant, 'ermj', `${label} finished.variant=ermj`);
  checks.that(
    finishedPayload?.endReason === 'win' || finishedPayload?.endReason === 'wallEmpty',
    `${label} finished.endReason ∈ {win, wallEmpty}（实测 ${String(finishedPayload?.endReason)}）`,
  );
  checks.eq(settlement?.gameType, 'mahjong', `${label} settlement.gameType=mahjong`);
  checks.eq(settlement?.playerCount, 2, `${label} settlement.playerCount=2`);
  checks.eq(settlement?.variant, 'ermj', `${label} settlement.variant=ermj`);
  checks.eq(settlement?.rulesPreset, 'ermj', `${label} settlement.rulesPreset=ermj`);
  checks.eq(settlement?.endReason, finishedPayload?.endReason, `${label} 结算与 finished 的 endReason 一致`);
  const scoreChanges = scoreChangesOf(settlement);
  checks.eq(scoreChanges.length, 2, `${label} settlement.scoreChanges.length=2`);
  const sum = scoreChanges.reduce((acc, c) => acc + c.delta, 0);
  checks.eq(sum, 0, `${label} 结算零和（Σdelta=${sum}）`);
  checks.that(
    Array.isArray(settlement?.lackSuits) &&
      settlement.lackSuits.length === 2 &&
      settlement.lackSuits.every((s: unknown) => s === null),
    `${label} settlement.lackSuits=[null,null]`,
  );
  checks.that(
    Array.isArray(settlement?.meldsBySeat) && settlement.meldsBySeat.length === 2,
    `${label} settlement.meldsBySeat 2 座`,
  );
}

/** 断言一局终局（按 endReason 分派 win / wallEmpty 分支）；返回结算与规则。 */
function assertErmjTerminal(
  checks: Checks,
  label: string,
  out: Awaited<ReturnType<typeof playMahjongToEnd>>,
  rules: ErmjRulesConfig,
): { finishedPayload: any; settlement: any } {
  const finishedPayload = (out.finished as any)?.payload ?? out.finished;
  const settlement = out.settlement;
  assertFinishedCommon(checks, finishedPayload, settlement, label);
  if (settlement?.endReason === 'win') {
    const violations = winBranchViolations(settlement, finishedPayload, rules);
    checks.that(
      violations.length === 0,
      `${label} win 分支不变量（${violations.length === 0 ? 'ok' : violations.join(' | ')}）`,
    );
    checks.eq((settlement?.winnerSeats ?? []).length, 1, `${label} win winnerSeats.length=1`);
    const fd = (settlement?.fanDetails ?? [])[0] as { fan: number; items: string[] } | undefined;
    checks.that(fd !== undefined && fd.fan >= 6, `${label} win fan≥6（实测 ${String(fd?.fan)}）`);
    checks.that(
      fd !== undefined && Array.isArray(fd.items) && fd.items.length >= 1,
      `${label} win items 非空`,
    );
  } else {
    const violations = wallEmptyBranchViolations(settlement, rules);
    checks.that(
      violations.length === 0,
      `${label} wallEmpty 分支不变量（${violations.length === 0 ? 'ok' : violations.join(' | ')}）`,
    );
    checks.eq(settlement?.liuju, true, `${label} wallEmpty liuju=true`);
    checks.eq((settlement?.winnerSeats ?? []).length, 0, `${label} wallEmpty winnerSeats=[]`);
    checks.eq((settlement?.fanDetails ?? []).length, 0, `${label} wallEmpty fanDetails=[]`);
    checks.eq(
      (settlement?.revealedHands ?? []).length,
      0,
      `${label} wallEmpty revealedHands=[]`,
    );
  }
  return { finishedPayload, settlement };
}

/** 用好友房覆盖建一局并驱动到终局（流局分支专项）。 */
async function runBranchGame(
  checks: Checks,
  labelPrefix: string,
  overrides: ErmjRoomRulesOverrides,
): Promise<void> {
  const host = await registerUser(451);
  const guest = await registerUser(452);
  const created = await createPracticeErmjRoom(host, overrides);
  const { room } = await joinFriendErmjRoom(labelPrefix, created.roomCode, [host, guest]);
  try {
    const rules = room.deals[0]!.mahjongRules.ermj!;
    const out = await playMahjongToEnd(room);
    assertErmjTerminal(checks, labelPrefix, out, rules);
    const finishedPayload = (out.finished as any)?.payload ?? out.finished;
    if (finishedPayload?.endReason === 'wallEmpty') {
      checks.eq(
        finishedPayload?.endReason,
        'wallEmpty',
        `${labelPrefix} minFanToHu=200 下流局（实测 wallEmpty）`,
      );
      const events = (out.settlement?.events ?? []) as MahjongScoreEvent[];
      const gangCount = events.filter((e) => e.kind === 'gang').length;
      const refundCount = events.filter((e) => e.kind === 'refund').length;
      checks.eq(
        refundCount,
        overrides.refundGangOnDraw === true ? gangCount : 0,
        `${labelPrefix} refund 条数=${refundCount}（gang=${gangCount}, refundGangOnDraw=${String(overrides.refundGangOnDraw)}）`,
      );
      if (gangCount === 0) {
        checks.skip(
          `${labelPrefix} 本局出现杠事件并验证保留/退还的非空样本`,
          '随机整局未出现杠，且 conformance 栈无 testTiles 注入通道；杠分/流局退杠的非空用例由 shared ermj-engine 单测覆盖',
        );
      }
      info(
        `${labelPrefix} 流局：gang=${gangCount} refund=${refundCount} events=${events.length}`,
      );
    } else {
      // minFanToHu 上限 200，但理论最高番（大四喜+字一色+四暗刻+单吊 = 217）仍可能胡牌；
      // 随机局出现 win 时不再硬判 wallEmpty（避免理论 flake），登记为显式跳过。
      checks.skip(
        `${labelPrefix} wallEmpty 流局分支断言（minFanToHu=200）`,
        `随机整局实测 endReason=${String(finishedPayload?.endReason)}（理论最高番 ≥200 可胡）；流局退杠分支由 shared ermj-engine 单测覆盖`,
      );
    }
  } finally {
    for (const client of room.clients) client.close();
  }
}


/** 键序无关 JSON（admin 规范化往返可能重排对象键顺序；比较语义等价）。 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function runSlice43(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  const admin = await adminLogin();
  const cfg = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
  const config = cfg.body?.data?.config ?? {};

  const allKeys = [
    MASTER_KEY,
    ...RISK_PREDICATE_KEYS,
    ...ERMJ_CONFIG_KEYS,
    // ⑤ 非 ermj 带 ermjRules 负例走 xzdd practice 建房：需先确保 xzdd 好友房开闸（独立跑时种子为 false）
    'game.mahjong.xzdd.friendRoomEnabled',
  ];
  const prev = new Map<string, unknown>();
  for (const key of allKeys) {
    checks.that(
      Object.prototype.hasOwnProperty.call(config, key),
      `管理面存在配置键 ${key}`,
    );
    prev.set(key, config[key]?.value);
  }
  const boolKeys = [
    'game.mahjong.ermj.enabled',
    'game.mahjong.ermj.freeRoomEnabled',
    'game.mahjong.ermj.goldRoomEnabled',
    'game.mahjong.ermj.friendRoomEnabled',
    'game.mahjong.ermj.freeBotFillEnabled',
    'game.mahjong.ermj.goldBotFillEnabled',
    'game.mahjong.ermj.sbrGoldEnabled',
  ];
  for (const key of boolKeys) {
    checks.that(typeof config[key]?.value === 'boolean', `管理面 ${key} 为布尔`);
  }
  checks.that(
    typeof config['game.mahjong.ermj.entryMultiplier']?.value === 'number',
    '管理面 game.mahjong.ermj.entryMultiplier 为数字',
  );
  checks.that(
    typeof config['game.mahjong.ermj.rakePercent']?.value === 'number',
    '管理面 game.mahjong.ermj.rakePercent 为数字',
  );
  const prevRules = config[ERMJ_RULES_KEY]?.value as Record<string, unknown> | undefined;
  checks.that(
    typeof prevRules === 'object' && prevRules !== null && prevRules.preset === 'ermj' && prevRules.ermj !== undefined,
    '管理面 game.mahjong.ermj.rules 为对象且 preset=ermj',
  );
  checks.that(
    Array.isArray(config['game.levels.mahjong.ermj']?.value) &&
      (config['game.levels.mahjong.ermj']!.value as unknown[]).length > 0,
    '管理面 game.levels.mahjong.ermj 为非空数组',
  );

  let restored = false;
  const restore = async (): Promise<void> => {
    if (restored) return;
    restored = true;
    for (const [key, value] of prev) await putOrThrow(admin, key, value);
    const after = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
    const afterCfg = after.body?.data?.config ?? {};
    for (const [key, value] of prev) {
      // admin PUT 会把稀疏规则输入规范化为完整 MahjongRulesConfig；还原比对按同一规范化口径。
      const expected =
        key === ERMJ_RULES_KEY ? parseConfigValue(key, value) : value;
      checks.eq(
        canonicalJson(afterCfg[key]?.value),
        canonicalJson(expected),
        `还原后读数 ${key} = 快照原值`,
      );
    }
    info(`ermj 配置已按快照还原（${prev.size} 键）`);
  };

  try {
    for (const key of RISK_PREDICATE_KEYS) await putOrThrow(admin, key, false);
    await putOrThrow(admin, ERMJ_RULES_KEY, DEFAULT_ERMJ_RULES_INPUT);
    await putOrThrow(admin, 'game.mahjong.ermj.freeRoomEnabled', true);
    await putOrThrow(admin, 'game.mahjong.ermj.friendRoomEnabled', true);
    await putOrThrow(admin, 'game.mahjong.xzdd.friendRoomEnabled', true);
    await putOrThrow(admin, 'game.mahjong.ermj.enabled', false);
    await putOrThrow(admin, MASTER_KEY, true);
    await sleep(5000);

    step('① 配置闸：11 键存在；关闭态建房/匹配 12012');
    const closedUser = await registerUser(430);
    const closedCreate = await postCreate(
      { mode: 'practice', gameType: 'mahjong', variant: 'ermj', playerCount: 2 },
      closedUser.accessToken,
    );
    checks.eq(
      closedCreate.body?.code,
      ErrCode.GAME_UNAVAILABLE,
      `关闭态 ermj 建房 12012（实测 ${String(closedCreate.body?.code)}）`,
    );
    const closedClient = await HarnessClient.connect('S43CLOSED', closedUser);
    try {
      const ack = await closedClient.send(
        'room.match',
        mahjongMatchPayload({ variant: 'ermj', playerCount: 2 }),
      );
      checks.eq(
        ack.code,
        ErrCode.GAME_UNAVAILABLE,
        `关闭态 ermj 匹配 12012（实测 ${ack.code}）`,
      );
    } finally {
      closedClient.close();
    }

    await putOrThrow(admin, 'game.mahjong.ermj.enabled', true);
    await sleep(5000);

    step('② 免费匹配：2 真人 variant=ermj/playerCount=2 → matched/deal 视图形状');
    const room = await startMahjongRoom('S43', { variant: 'ermj', playerCount: 2 });
    try {
      checks.eq(room.playerCount, 2, 'driver 记录 playerCount=2');
      checks.eq(room.matched.length, 2, 'room.matched 恰 2 项');
      for (const [i, m] of room.matched.entries()) {
        const payload = m as { gameType?: string; variant?: string; playerCount?: number };
        checks.eq(payload.gameType, 'mahjong', `matched[${i}].gameType=mahjong`);
        checks.eq(payload.variant, 'ermj', `matched[${i}].variant=ermj`);
        checks.eq(payload.playerCount, 2, `matched[${i}].playerCount=2`);
      }
      checks.eq(room.deals.length, 2, 'game.deal 恰 2 份视图');
      for (const [i, view] of room.deals.entries()) {
        assertErmjDealShape(checks, view, `deal[${i}]`);
        checks.that(
          JSON.stringify(view.mahjongRules.ermj) === JSON.stringify(DEFAULT_ERMJ_RULES_CONFIG),
          `deal[${i}] 规则为默认（minFanToHu=0/fanCap=0/gangPayEnabled=false/refundGangOnDraw=false）`,
        );
      }

      step('③ 终局：驱动整局，按 endReason 断言 win / wallEmpty 分支');
      const defaultRules = room.deals[0]!.mahjongRules.ermj!;
      const out = await playMahjongToEnd(room);
      assertErmjTerminal(checks, 'S43-main', out, defaultRules);
      checks.that(out.actions > 0, `整局至少推进 1 步（实测 ${out.actions}）`);

      step('④ 记录：GET /api/records/mine?gameType=mahjong&variant=ermj');
      const token = room.clients[0]!.user.accessToken;
      const { record, items } = await waitErmjRecord(token, room.roomCode);
      checks.that(
        items.every((item) => item.variant === 'ermj'),
        `variant=ermj 查询结果全部为 ermj（${items.length} 条）`,
      );
      checks.eq(record.gameType, 'mahjong', '记录 gameType=mahjong');
      checks.eq(record.variant, 'ermj', '记录 variant=ermj');
      checks.eq(record.playerCount, 2, '记录 playerCount=2');
      checks.eq(record.seats.length, 2, '记录 seats 恰 2 条');
      checks.eq(record.ownHand?.length, 34, '记录 ownHand 34 位');
      checks.that(
        typeof record.ownHand === 'string' &&
          /^[0-4]{34}$/.test(record.ownHand) &&
          record.ownHand.slice(9, 27) === '0'.repeat(18),
        '记录 ownHand 筒/条位（9..26）为 0',
      );
      checks.that(
        !('rngSeed' in (record as unknown as Record<string, unknown>)),
        '记录不含 rngSeed',
      );
      checks.that(
        record.seats.every((s) => !('hand' in s) && !('finalHand' in s)),
        '记录 seats 不含他人手牌/终局手牌',
      );
    } finally {
      for (const client of room.clients) client.close();
    }

    step('⑤ 好友房覆盖：practice+ermj 带 ermjRules → 房间快照生效；非法组合拒绝');
    const host = await registerUser(431);
    const randomWithRules = await postCreate(
      {
        mode: 'random',
        gameType: 'mahjong',
        variant: 'ermj',
        playerCount: 2,
        ermjRules: { minFanToHu: 2 },
      },
      host.accessToken,
    );
    checks.eq(
      randomWithRules.body?.code,
      ErrCode.BAD_PARAM,
      `非 practice 带 ermjRules 拒绝 10001（实测 ${String(randomWithRules.body?.code)}）`,
    );
    const xzddWithErmjRules = await postCreate(
      {
        mode: 'practice',
        gameType: 'mahjong',
        variant: 'xzdd',
        playerCount: 4,
        ermjRules: { minFanToHu: 2 },
      },
      host.accessToken,
    );
    checks.eq(
      xzddWithErmjRules.body?.code,
      ErrCode.BAD_PARAM,
      `非 ermj 带 ermjRules 拒绝 10001（实测 ${String(xzddWithErmjRules.body?.code)}）`,
    );
    const ermjWithGenericRules = await postCreate(
      {
        mode: 'practice',
        gameType: 'mahjong',
        variant: 'ermj',
        playerCount: 2,
        mahjongRules: {},
      },
      host.accessToken,
    );
    checks.eq(
      ermjWithGenericRules.body?.code,
      ErrCode.BAD_PARAM,
      `ermj 带通用 mahjongRules 拒绝 10001（实测 ${String(ermjWithGenericRules.body?.code)}）`,
    );
    const forbiddenKey = await postCreate(
      {
        mode: 'practice',
        gameType: 'mahjong',
        variant: 'ermj',
        playerCount: 2,
        ermjRules: { claimWindowMs: 9000 },
      },
      host.accessToken,
    );
    checks.eq(
      forbiddenKey.body?.code,
      ErrCode.BAD_PARAM,
      `ermjRules 携带不可覆盖键 claimWindowMs 拒绝 10001（实测 ${String(forbiddenKey.body?.code)}）`,
    );
    const outOfRange = await postCreate(
      {
        mode: 'practice',
        gameType: 'mahjong',
        variant: 'ermj',
        playerCount: 2,
        ermjRules: { minFanToHu: 201 },
      },
      host.accessToken,
    );
    checks.eq(
      outOfRange.body?.code,
      ErrCode.BAD_PARAM,
      `ermjRules 越界 minFanToHu=201 拒绝 10001（实测 ${String(outOfRange.body?.code)}）`,
    );

    const created = await createPracticeErmjRoom(host, { minFanToHu: 2 });
    checks.eq(created.info.variant, 'ermj', '好友房响应 variant=ermj');
    checks.eq(created.info.maxPlayers, 2, '好友房响应 maxPlayers=2');
    const snap = created.info.ermjRules;
    checks.that(
      snap !== undefined &&
        snap.preset === 'ermj' &&
        snap.rulesVersion === 1 &&
        snap.claimWindowMs === 5000,
      '好友房响应 ermjRules 为 4 键快照（preset/rulesVersion/claimWindowMs）',
    );
    checks.eq(snap?.ermj.minFanToHu, 2, '好友房快照 minFanToHu=2（覆盖生效）');
    checks.eq(snap?.ermj.allowChi, true, '好友房快照其余字段沿用全局默认（allowChi=true）');
    checks.that(
      created.info.mahjongRules === undefined,
      'ermj 房 RoomInfo 不输出通用 mahjongRules',
    );

    const guest = await registerUser(432);
    const friend = await joinFriendErmjRoom('S43F', created.roomCode, [host, guest]);
    try {
      checks.eq(
        friend.negatives.restMissingPlayerCount,
        ErrCode.GAME_UNAVAILABLE,
        '好友房 REST 入房缺 playerCount ⇒ 12012（旧客户端占座前拦）',
      );
      checks.eq(
        friend.negatives.wsMissingPlayerCount,
        ErrCode.GAME_UNAVAILABLE,
        '好友房 WS 入房缺 playerCount ⇒ 12012',
      );
      checks.eq(friend.room.deals.length, 2, '好友房 deal 恰 2 份视图');
      for (const [i, view] of friend.room.deals.entries()) {
        assertErmjDealShape(checks, view, `friend deal[${i}]`);
        checks.eq(
          view.mahjongRules.ermj?.minFanToHu,
          2,
          `friend deal[${i}] mahjongRules.ermj.minFanToHu=2（房间快照生效）`,
        );
      }
      const friendRules = friend.room.deals[0]!.mahjongRules.ermj!;
      const friendOut = await playMahjongToEnd(friend.room);
      assertErmjTerminal(checks, 'S43-friend', friendOut, friendRules);
    } finally {
      for (const client of friend.room.clients) client.close();
    }

    step('⑥ 流局分支专项：minFanToHu=200 + gangPayEnabled=true × refundGangOnDraw=false/true');
    await runBranchGame(checks, 'S43G0', {
      minFanToHu: 200,
      gangPayEnabled: true,
      refundGangOnDraw: false,
    });
    await runBranchGame(checks, 'S43G1', {
      minFanToHu: 200,
      gangPayEnabled: true,
      refundGangOnDraw: true,
    });
  } finally {
    await restore();
  }
  return { passed: checks.passed };
}
