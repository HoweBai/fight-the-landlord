/**
 * 四川麻将 conformance 驱动（T12 / spec §7）。
 *
 * ⚠️ **独立 oracle**：本文件不 import `shared/src/mahjong` 的任何规则/状态机；
 * 只读服务端视图（`MahjongPlayerView` 的出站字段）并按下面的极简策略行动：
 *  - 换三张：选数量最多的一门，取该门前 3 张；
 *  - 定缺：选数量最少的一门（并列按 万→筒→条）；
 *  - 响应窗口：能胡就胡，否则过；不碰/不杠（本 oracle 只验证主路径）；
 *  - 出牌：有缺门牌先打缺门；xlch 已胡者若带 `lastDrawTile` 则打摸牌；
 *    其余（含整个 xzdd 路径）打第一张；自摸能胡就胡。
 *
 * 机械要点沿用 `pdk-driver`：按座位取行动者、每次动作带 `windowId`、失败关闭全部客户端。
 */
import {
  isXlchFlow,
  isRedDragon,
  mahjongVariantPlayerCount,
  ErrCode,
  type MahjongAction,
  type MahjongPlayerView,
  type MahjongVariant,
  type Tile,
} from '@fight-the-landlord/protocol';
import { ConformanceError, sleep } from './assert';
import { registerUser, type HarnessUser } from './http';
import { HarnessClient } from './client';

export const MAHJONG_MATCH_TIMEOUT_MS = 90_000;
export const MAHJONG_STEP_TIMEOUT_MS = 240_000;

export interface MahjongRoom {
  roomCode: string;
  clients: HarnessClient[];
  bySeat: Map<number, HarnessClient>;
  deals: MahjongPlayerView[];
  matched: any[];
  /** 房间人数（4 人变体 = 4；ermj = 2）。 */
  playerCount: number;
  /** 非默认变体记录（xzdd/缺省为 undefined，保持旧形状；支持 xlch/tdh/sx/ermj）。 */
  variant?: MahjongVariant;
}

/**
 * 断言 `(variant, playerCount)` 配对（协议真源 `mahjongVariantPlayerCount`）：
 * 错配是调用方编排错误，直接抛 `ConformanceError`（fail-closed）。
 */
export function assertMahjongVariantPlayerCount(
  variant: MahjongVariant | undefined,
  playerCount: number,
  where: string,
): void {
  const effective = variant ?? 'xzdd';
  const expected = mahjongVariantPlayerCount(effective, playerCount as 2 | 4);
  if (playerCount !== expected) {
    throw new ConformanceError(
      `${where}：(variant=${effective}, playerCount=${playerCount}) 错配（期望 ${expected}）`,
    );
  }
}

/**
 * `room.match` 载荷：变体门控 —— **仅 xlch 带 `variant` 键**；xzdd/缺省省略键，
 * 与旧驱动逐字段一致（协议：麻将载荷的 variant 可选，缺省归一 xzdd）。
 */
export function mahjongMatchPayload(options: {
  mode?: 'random' | 'gold';
  baseScore?: number;
  variant?: MahjongVariant;
  /** 人数（默认 4）；必须与 variant 配对（ermj ⇒ 2；tdh 允许 2/4；其余 ⇒ 4）。 */
  playerCount?: 2 | 4;
} = {}): {
  mode: 'random' | 'gold';
  baseScore: number;
  gameType: 'mahjong';
  playerCount: 2 | 4;
  variant?: MahjongVariant;
} {
  const playerCount = options.playerCount ?? 4;
  assertMahjongVariantPlayerCount(options.variant, playerCount, 'mahjongMatchPayload');
  return {
    mode: options.mode ?? 'random',
    baseScore: options.baseScore ?? 15,
    gameType: 'mahjong',
    playerCount,
    ...(options.variant !== undefined && options.variant !== 'xzdd'
      ? { variant: options.variant }
      : {}),
  };
}

/**
 * `room.join` 载荷：同一门控 —— 仅非 xzdd 带 `variant`；`playerCount` 仅非 4 时带
 * （ermj ⇒ 2；4 人旧形状不新增键）。WS 入座有变体/人数校验（ermj 缺 playerCount ⇒ 12012）。
 */
export function mahjongJoinPayload(
  roomCode: string,
  variant?: MahjongVariant,
  playerCount: number = 4,
): { roomCode: string; gameType: 'mahjong'; playerCount?: number; variant?: MahjongVariant } {
  assertMahjongVariantPlayerCount(variant, playerCount, 'mahjongJoinPayload');
  return {
    roomCode,
    gameType: 'mahjong',
    ...(playerCount === 4 ? {} : { playerCount }),
    ...(variant !== undefined && variant !== 'xzdd' ? { variant } : {}),
  };
}

/** 起一局麻将（随机/金币场；默认 4 真人；ermj 按 `playerCount: 2` 建 2 个客户端）。 */
export async function startMahjongRoom(
  labelPrefix: string,
  options: {
    mode?: 'random' | 'gold';
    baseScore?: number;
    users?: HarnessUser[];
    /** 血流 T34：'xlch' ⇒ 匹配/入座载荷带 variant；'xzdd'/缺省 ⇒ 省略键（旧形状）。 */
    variant?: MahjongVariant;
    /** 人数（默认 4）；必须与 variant 配对（ermj ⇒ 2；tdh 允许 2/4）。 */
    playerCount?: 2 | 4;
  } = {},
): Promise<MahjongRoom> {
  const playerCount = options.playerCount ?? 4;
  assertMahjongVariantPlayerCount(options.variant, playerCount, 'startMahjongRoom');
  const variant =
    options.variant === undefined || options.variant === 'xzdd' ? undefined : options.variant;
  const matchPayload = mahjongMatchPayload({
    mode: options.mode,
    baseScore: options.baseScore,
    variant,
    playerCount,
  });
  const clients: HarnessClient[] = [];
  try {
    for (let i = 0; i < playerCount; i += 1) {
      const user = options.users?.[i] ?? (await registerUser(100 + i));
      clients.push(await HarnessClient.connect(`${labelPrefix}${i}`, user));
    }
    for (const client of clients) {
      const ack = await client.send('room.match', matchPayload);
      if (ack.code !== ErrCode.OK) {
        throw new ConformanceError(
          `${client.label} room.match code=${ack.code} message=${JSON.stringify(ack.message)}（麻将开关/免费场是否已开？）`,
        );
      }
    }
    const matched = await Promise.all(
      clients.map((c) =>
        c.waitFor('room.matched', MAHJONG_MATCH_TIMEOUT_MS, (m) => m?.payload?.gameType === 'mahjong'),
      ),
    );
    const roomCode = matched[0]!.payload.roomCode as string;
    const bySeat = new Map<number, HarnessClient>();
    for (const [i, client] of clients.entries()) {
      const seat = matched[i]!.payload.seat as number;
      bySeat.set(seat, client);
      const ack = await client.send('room.join', mahjongJoinPayload(roomCode, variant, playerCount));
      if (ack.code !== ErrCode.OK) throw new ConformanceError(`${client.label} room.join code=${ack.code}`);
    }
    const dealMsgs = await Promise.all(
      clients.map((c) => c.waitFor('game.deal', MAHJONG_MATCH_TIMEOUT_MS)),
    );
    return {
      roomCode,
      clients,
      bySeat,
      deals: dealMsgs.map((m) => m.payload as MahjongPlayerView),
      matched: matched.map((m) => m.payload),
      playerCount,
      ...(variant === undefined ? {} : { variant }),
    };
  } catch (err) {
    const seen = clients
      .map((c) => `${c.label}:${c.received.map((r) => r.type).join(',') || '(none)'}`)
      .join(' | ');
    for (const client of clients) client.close();
    throw new Error(`${(err as Error).message}；已收消息=[${seen}]`);
  }
}

/** 某客户端最近一次收到的麻将视图。 */
export function currentMahjongView(client: HarnessClient): MahjongPlayerView | undefined {
  for (let i = client.received.length - 1; i >= 0; i -= 1) {
    const r = client.received[i]!;
    if (r.type === 'game.deal' || r.type === 'game.state_update') {
      return r.message?.payload as MahjongPlayerView;
    }
  }
  return undefined;
}

function suitCounts(hand: readonly Tile[]): [number, number, number] {
  const counts: [number, number, number] = [0, 0, 0];
  for (const tile of hand) {
    if (tile.s === 0) counts[0] += 1;
    else if (tile.s === 1) counts[1] += 1;
    else if (tile.s === 2) counts[2] += 1;
  }
  return counts;
}

/** 换三张：数量最多的一门取 3 张（13 张牌必有某门 ≥5）。 */
export function pickExchangeTiles(hand: readonly Tile[]): Tile[] {
  const counts = suitCounts(hand);
  let best: 0 | 1 | 2 = 0;
  for (const suit of [1, 2] as const) if (counts[suit] > counts[best]) best = suit;
  return hand.filter((t) => t.s === best).slice(0, 3).map((t) => ({ ...t }));
}

/** 定缺：数量最少的一门（并列按 万→筒→条）。 */
export function pickLackSuit(hand: readonly Tile[]): 0 | 1 | 2 {
  const counts = suitCounts(hand);
  let best: 0 | 1 | 2 = 0;
  for (const suit of [1, 2] as const) if (counts[suit] < counts[best]) best = suit;
  return best;
}

/**
 * 出牌优先级（spec §4.9.1）：**缺门牌 >（xlch 且该座已胡时的 `lastDrawTile`）> hz discardable=false 兜底 > hand[0]**。
 *
 * - 缺门牌必须先行（服务端同样拒绝非缺门出牌）；
 * - 血流已胡者只能打刚摸的牌 —— 判据只读视图（`isXlchFlow(variant)` + 本座在 `huInfos` 中）；
 * - hz `discardable=false`：已胡摸红中/非已胡路径均优先非红中，手牌仅红中时兜底打红中；
 * - `lastDrawTile` 缺失（旧服务端/投影缺口）⇒ 回落 `hand[0]`（hz discardable=false 走上述兜底），
 *   由服务端兜底裁决；其余（含整个 xzdd 路径）逐字保持旧行为 = `hand[0]`。
 */
export function pickDiscardTile(view: MahjongPlayerView): Tile {
  const lack = view.lackSuits[view.seat];
  if (lack !== null) {
    const lackTile = view.hand.find((t) => t.s === lack);
    if (lackTile) return { ...lackTile };
  }
  if (isXlchFlow(view.variant) && view.huInfos.some((h) => h.seat === view.seat) && view.lastDrawTile) {
    if (
      view.mahjongRules.hz?.hongzhong.discardable === false &&
      isRedDragon(view.lastDrawTile)
    ) {
      const nonRed = view.hand.find((t) => !isRedDragon(t));
      return { ...(nonRed ?? view.lastDrawTile) };
    }
    return { ...view.lastDrawTile };
  }
  // 山西麻将已报听：只能打刚摸到的牌（服务端会拒绝其它弃牌）。
  if (view.variant === 'sx' && view.declaredTing?.[view.seat] === true && view.lastDrawTile) {
    return { ...view.lastDrawTile };
  }
  // 红中变体 discardable=false：红中非首选，手牌仅红中时兜底（覆盖非已胡路径）。
  if (view.mahjongRules.hz?.hongzhong.discardable === false) {
    const nonRed = view.hand.find((t) => !isRedDragon(t));
    if (nonRed) return { ...nonRed };
    const red = view.hand.find(isRedDragon);
    if (red) return { ...red };
  }
  if (view.variant === 'tdh' && Array.isArray(view.ghostTypes) && view.ghostTypes.length > 0) {
    const ghosts = new Set(view.ghostTypes);
    const tt = (t: Tile): number =>
      t.s <= 2 ? t.s * 9 + (t.r - 1) : t.s === 3 ? 27 + (t.r - 1) : t.s === 4 ? 31 + (t.r - 1) : 34 + (t.r - 1);
    const nonGhost = view.hand.find((t) => !ghosts.has(tt(t)));
    if (nonGhost) return { ...nonGhost };
    if (view.hand[0]) return { ...view.hand[0] };
  }
  const tile = view.hand[0];
  if (!tile) throw new ConformanceError('mahjong oracle：行动者手牌为空（对局应已结束）');
  return { ...tile };
}

/** 缺门引导契约：mustDiscardSuit 必须与「手里仍有缺门牌」一致（独立 oracle）。 */
export function assertMustDiscard(view: MahjongPlayerView): void {
  const lack = view.lackSuits[view.seat];
  const expected = lack !== null && view.hand.some((t) => t.s === lack) ? lack : null;
  if ((view.mustDiscardSuit ?? null) !== expected) {
    throw new ConformanceError(
      `${view.seat} 座 mustDiscardSuit=${String(view.mustDiscardSuit)}，期望 ${String(expected)}`,
    );
  }
}

/** 纯策略：只读视图字段，不判规则。 */
export function pickMahjongAction(view: MahjongPlayerView): MahjongAction | null {
  if (view.state === 'ended') return null;
  if (view.state === 'exchange') return { type: 'exchange', tiles: pickExchangeTiles(view.hand) };
  if (view.state === 'lack') return { type: 'lack', suit: pickLackSuit(view.hand) };
  const hu = view.claimsForMe.find((c) => c.claim === 'hu');
  const isErmj = view.variant === 'ermj';
  if (view.state === 'claim' || view.state === 'rob') {
    if (hu) return { type: 'claim', claim: 'hu' };
    if (isErmj) {
      // 二人麻将 oracle：优先杠/碰/吃（吃必须显式带两张手牌 `tiles`），否则过。
      const gang = view.claimsForMe.find((c) => c.claim === 'gang');
      if (gang) return { type: 'claim', claim: 'gang' };
      const peng = view.claimsForMe.find((c) => c.claim === 'peng');
      if (peng) return { type: 'claim', claim: 'peng' };
      const chi = view.claimsForMe.find(
        (c) => c.claim === 'chi' && Array.isArray(c.tiles) && c.tiles.length === 2,
      );
      if (chi) {
        return { type: 'claim', claim: 'chi', tiles: chi.tiles!.map((t) => ({ ...t })) };
      }
    }
    const pass = view.claimsForMe.find((c) => c.claim === 'pass');
    return { type: 'claim', claim: pass ? 'pass' : (view.claimsForMe[0]?.claim ?? 'pass') };
  }
  if (view.state === 'play') {
    if (hu) return { type: 'selfDrawHu' };
    if (isErmj) {
      // 二人麻将自摸回合：有暗杠/补杠候选优先杠（服务端按手牌张数区分两种动作）。
      const gang = view.claimsForMe.find((c) => c.claim === 'gang' && c.tile !== undefined);
      if (gang?.tile) {
        const count = view.hand.filter(
          (t) => t.s === gang.tile!.s && t.r === gang.tile!.r,
        ).length;
        return count >= 4
          ? { type: 'concealedGang', tile: { ...gang.tile } }
          : { type: 'addedGang', tile: { ...gang.tile } };
      }
    }
    if (view.variant === 'sx' && view.declareTingTiles && view.declareTingTiles.length > 0) {
      return { type: 'declareTing', tile: { ...view.declareTingTiles[0]! } };
    }
    return { type: 'discard', tile: pickDiscardTile(view) };
  }
  return null;
}

export interface MahjongOutcome {
  actions: number;
  /** 观测次数（重试/轮询会重复计；仅用于 atLeast ≥1）。 */
  mustDiscardSeen: number;
  finished: any;
  settlement: any;
  finalViews: MahjongPlayerView[];
  /** v21：每座首次进入 lack 时的视图快照（校验 exchangeResult 隔离）。 */
  lackViews: MahjongPlayerView[];
  /** v21：每座成功提交的换三张 3 张牌。 */
  exchangePicks: Map<number, Tile[]>;
}

/**
 * 把一局从 `game.deal` 驱到 `game.finished`（4 个真人）。
 * 判据留在切片里；本函数只做推进 + 事实回传。动作被拒/超时 ⇒ 抛。
 */
export async function playMahjongToEnd(
  room: MahjongRoom,
  options: { stepTimeoutMs?: number } = {},
): Promise<MahjongOutcome> {
  const stepTimeoutMs = options.stepTimeoutMs ?? MAHJONG_STEP_TIMEOUT_MS;
  const sent = new Set<string>();
  const deadline = Date.now() + stepTimeoutMs;
  let actions = 0;
  let mustDiscardSeen = 0;
  const lackViews: MahjongPlayerView[] = [];
  const lackSeen = new Set<number>();
  const exchangePicks = new Map<number, Tile[]>();

  const finishedOn = (): any | undefined => {
    for (const client of room.clients) {
      const msg = client.last('game.finished');
      if (msg) return msg;
    }
    return undefined;
  };

  while (Date.now() < deadline) {
    if (finishedOn()) break;
    const pending = room.clients.filter((client) => {
      const view = currentMahjongView(client);
      return view !== undefined && view.state !== 'ended' && view.activeSeats.includes(view.seat);
    });
    if (pending.length === 0) {
      await sleep(50);
      continue;
    }
    await Promise.all(
      pending.map(async (client) => {
        const view = currentMahjongView(client);
        if (!view) return;
        if (view.state === 'lack' && !lackSeen.has(view.seat)) {
          lackSeen.add(view.seat);
          lackViews.push(JSON.parse(JSON.stringify(view)) as MahjongPlayerView);
        }
        assertMustDiscard(view);
        if (view.mustDiscardSuit != null) mustDiscardSeen += 1;
        const action = pickMahjongAction(view);
        if (!action) return;
        const key = `${view.windowId ?? 'x'}:${view.version}:${view.seat}`;
        if (sent.has(key)) return;
        sent.add(key);
        const ack = await client.send('game.play', { mahjong: action }, view.version, view.windowId);
        if (ack.code === ErrCode.OK) {
          actions += 1;
          if (action.type === 'exchange') exchangePicks.set(view.seat, [...action.tiles]);
          return;
        }
        if (
          ack.code === ErrCode.VERSION_CONFLICT ||
          ack.code === ErrCode.NOT_YOUR_TURN ||
          ack.code === ErrCode.RATE_LIMITED
        ) {
          sent.delete(key);
          // WS 限流档 = 20 条/5s（按 socket）。状态回推慢时驱动会对同一窗口快速重发，
          // 触发 10006「Too many messages」—— 那是**测试自己的重发风暴**，不是对局缺陷
          //（限流语义由 room-service 单测钉住）⇒ 退避到限流窗口（5s）外再试，不判红。
          // 2026-10-29 权威轮实证：merged 栈上 discard 首次发送即被 10006 拒绝。
          await sleep(ack.code === ErrCode.RATE_LIMITED ? 5_100 : 80);
          return;
        }
        throw new ConformanceError(
          `${client.label} 麻将动作 ${action.type} 被拒：code=${ack.code} message=${JSON.stringify(ack.message)}`,
        );
      }),
    );
    await sleep(40);
  }

  const finished = finishedOn();
  if (!finished) throw new ConformanceError(`麻将对局 ${stepTimeoutMs}ms 内未结束`);
  let settlement: any;
  for (let i = 0; i < 100 && settlement === undefined; i += 1) {
    for (const client of room.clients) {
      const msg = client.last('game.settlement');
      if (msg) {
        settlement = msg.payload;
        break;
      }
    }
    if (settlement === undefined) await sleep(100);
  }
  if (settlement === undefined) throw new ConformanceError('麻将对局结束后 10s 内未收到 game.settlement');
  return {
    actions,
    mustDiscardSeen,
    finished,
    settlement,
    finalViews: room.clients.map((c) => currentMahjongView(c)!).filter(Boolean),
    lackViews,
    exchangePicks,
  };
}

/**
 * 断线重连一个座位（同一账号；用 `game.reconnect` 的 ack 快照回填视图）。
 *
 * 血流 T34：xlch 房的回桌先走 `room.join` **带 variant**（WS 入座有变体相等校验：
 * 缺/错 variant ⇒ 12012）；xzdd 房维持旧路径（只发 `game.reconnect`，载荷形状零变化）。
 */
export async function reconnectMahjongSeat(room: MahjongRoom, seat: number): Promise<HarnessClient> {
  const old = room.bySeat.get(seat);
  if (!old) throw new ConformanceError(`麻将重连：座位 ${seat} 不在房间`);
  old.disconnect();
  await sleep(300);
  const client = await HarnessClient.connect(`S36-re${seat}`, old.user);
  if (room.variant !== undefined && room.variant !== 'xzdd') {
    const joinAck = await client.send(
      'room.join',
      mahjongJoinPayload(room.roomCode, room.variant, room.playerCount),
    );
    if (joinAck.code !== ErrCode.OK) {
      throw new ConformanceError(
        `麻将重连 room.join 失败：code=${joinAck.code} message=${JSON.stringify(joinAck.message)}`,
      );
    }
  }
  const ack = await client.send('game.reconnect', { lastVersion: 0 });
  if (ack.code !== ErrCode.OK || ack.data === undefined) {
    throw new ConformanceError(`麻将重连失败：code=${ack.code} message=${JSON.stringify(ack.message)}`);
  }
  // 把 ack 快照注入 received，供 currentMahjongView / 驱动复用（与推送同形）。
  client.received.push({
    type: 'game.deal',
    message: { type: 'game.deal', version: ack.data.version, payload: ack.data },
    at: Date.now(),
  });
  const idx = room.clients.indexOf(old);
  if (idx >= 0) room.clients[idx] = client;
  room.bySeat.set(seat, client);
  return client;
}
