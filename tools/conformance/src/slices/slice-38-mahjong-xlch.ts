/**
 * slice-38：血流成河（xlch）真栈（T35 / spec §4.9.2）。
 *
 * ─── 覆盖（按 §4.9.2 的八条）────────────────────────────────────────────────
 *  ⓪ 整份麻将配置快照（`game.mahjong.enabled` + 两变体各 11 键 = 23 键）+
 *    `risk.predicate.sameIp/sameDevice` 临时关闭（slice-36 纪律：4 人同机匹配不关谓词凑不齐）；
 *    显式打开 xzdd 对照面（free/gold/friend）与 xlch 全部门闸/场次/补位，并把
 *    `xlch.entryMultiplier` 置 20（与 xzdd 的 10 区分 ⇒ 门槛/机器人水位断言有判别力）。
 *  ① 好友房 xlch：REST create/join 正路 + 缺/错 variant 的 REST/WS 负路（12012）→
 *    `room.matched.variant==='xlch'` → 视图 variant/无泄漏。
 *  ② 好友房整局：首胡后对局继续 → hued 座位打出摸牌 → **局中重连一次**（xlch 房先
 *    `room.join` 带 variant 再 `game.reconnect`）→ 墙空 `wallEmptyWithHu`、
 *    `winnerSeats` 与 `huInfos` 一致、4 座零和。
 *  ③ 好友局记录：4 人 `variant='xlch'`、`won` 与 `winnerSeats`/`huHistory` 一致、delta 对齐。
 *  ④ 免费匹配：xlch 与 xzdd 同底分落在**不同队列键**（6 段 vs 5 段）+ meta.variant →
 *    4 真人 xlch 匹配 `room.matched.variant==='xlch'` → 完整一局（xzdd 路径零变化由
 *    队列/门闸两个面承接）。
 *  ⑤ 门闸：关闸后新 xlch 匹配/REST 建房 12012、xzdd 匹配不受影响、存量票按 30s 补位窗口
 *    12007、回滚演练清 6 段队列键与 xlch 票 → 恢复闸（新匹配可再入队）。
 *  ⑥ 金币场：xlch 门槛 = baseScore × `xlchEntryMultiplier`（0/150/300 三档对照，150 时
 *    xzdd 可入而 xlch 不可入）；1 真人 + 3 机器人探针断言机器人水位 ≥ maxLevel × 倍率；
 *    4 真人金币局结算前把四座余额清零 ⇒ `game.balances.writtenOff` 与按事件账推导的
 *    座位/金额/原因**精确一致**（D12b 真栈面）；规则级 `writtenOff` 保持空。
 *  ⑦ 金金币局记录：4 人 `variant/won/huHistory/delta` 逐座一致。
 *  ⑧ 真库风控行：插入合成记录 + 4 行玩家行，跑 user-service 胜率 SQL 的镜像文本验证真库
 *    MySQL 的 JSON_CONTAINS 语义：`won=1 && score_change<=0` 不计胜、`burn` 含该座且
 *    `score_change>0` 不计胜、正/零分对照；finally 删除合成行。
 *  ⑨ 收尾：23+2 键整份还原 + GET 读数自证 + 队列/xlch 票零残留。
 *
 * ─── 为什么需要「slice-local 出牌启发式」────────────────────────────────────
 * T34 的共享 oracle 非 hued、非缺门时打 `hand[0]`。本片在本机用 shared 纯规则回放 300+ 局
 * 验证：该被动策略**只有约 13–18% 的局会成胡**；而 §4.9.2 要求断言「首胡后继续 / hued 打
 * 摸牌 / `wallEmptyWithHu`」—— 直接把「必然成胡」写成无条件断言会是一条 ~85% 概率变红的
 * 判据。⇒ 本片在**保持 T34 优先级**（缺门 > hued 的 lastDraw）的前提下，把「非 hued 的兜底
 * 出牌」换成一个只读本人视图的 keep-connection 启发式（对子/相邻/隔张计分，打最孤立的一张），
 * 并在 `claim` 窗口对**非 hued**座位在无胡时认碰（peng）—— 血流 D9 只禁**已胡者**碰/直杠/
 * 暗杠，非 hued 认碰是合法行为。两者把单局成胡率提到 ~95%。仍保留**最多 5 局**的好局重试
 * （未成胡的局按 `wallEmpty` 分支断言后重开），把本判据的假红概率压到 <0.05%。
 * 共享 driver（`lib/mahjong-driver.ts`）一行未改 —— 免费匹配那一局仍用它建/入房
 * （`startMahjongRoom` 的 matched/join 序列），但**整局推进**用本片的驱动（共享 driver 的
 * 240s 步预算不够 xlch 必打满整墙，且它不暴露首胡/重连钩子）；slice-36 的 xzdd 路径不受影响。
 *
 * ─── 时长预算（§4.9.2 第 7 条）──────────────────────────────────────────────
 * 血流无三家胡早停、必打满整墙 ⇒ 好友/免费/金币三局都放宽到 5–10 分钟专用预算（vs driver
 * 的 240s），金币主局还要叠加机器人手速（1–3s/步，主局用 4 真人避免这一叠加）。
 *
 * ─── 回滚演练（§4.9.2 第 8 条 / D22，见步骤 ⑤）──────────────────────────────
 * 关闸后清 `match:queue:*:mahjong:xlch:*`（6 段键）与 `match:meta:*` 里 variant=xlch 的票；
 * 旧镜像的扫描器**认不出** 6 段键且 ZSet 成员无 TTL ⇒ 不清理会留孤儿票。
 *
 * ─── 副作用与还原 ───────────────────────────────────────────────────────────
 * 配置：23 个麻将键（域总闸 + 两变体各 11 键）+ 两个风控谓词键整份快照/还原
 *（finally 兜底 + GET 读数自证）。
 * 资金：dev 栈管理面注资/清零（robot-pool、探针/金币局账号）—— 夹具账号一轮一换，
 * 与 slice-17/18 同款；金币局四座清零是**有意的构造**。真库：风控合成行 INSERT 后
 * **finally 删除**。机器人探针局（1 真人 + 3 机器人）留在栈上自走，不影响后续夹具。
 */
import {
  ErrCode,
  type MahjongAction,
  type MahjongPlayerView,
  type MahjongScoreEvent,
  type Tile,
} from '@fight-the-landlord/protocol';
import { assertNoLeak, Checks, ConformanceError, info, sleep, step } from '../lib/assert';
import { HarnessClient } from '../lib/client';
import { readRoomBots } from '../lib/ddz-driver';
import {
  adminGetConfig,
  adminLogin,
  adminPutConfig,
  getJson,
  postJson,
  registerUser,
  type HarnessUser,
} from '../lib/http';
import {
  MAHJONG_MATCH_TIMEOUT_MS,
  assertMustDiscard,
  currentMahjongView,
  mahjongJoinPayload,
  mahjongMatchPayload,
  startMahjongRoom,
  type MahjongRoom,
} from '../lib/mahjong-driver';
import { mysqlExec, mysqlNum, mysqlText } from '../lib/mysql';
import { redisRaw, redisReplyText } from '../lib/redis';

// ────────────────────────────────────────────────────────────────────────────
// 常量
// ────────────────────────────────────────────────────────────────────────────

/**
 * 整份麻将配置（T35 第 1 条「整份快照」；2026-12-05 两变体拆分后 = **23 键**）：
 * 域总闸 `game.mahjong.enabled` + 两变体各 11 键（`enabled`/五场次补位/倍率/抽水/
 * 金分/规则 + `game.levels.mahjong.<v>`）。旧 12 共用键已被迁移
 * `1799000000000-MahjongVariantConfigSplit` 删除 ⇒ 快照缺任一变体键即红（迁移没跑）。
 */
const MAHJONG_VARIANTS = ['xzdd', 'xlch'] as const;

const MAHJONG_CONFIG_KEYS = [
  'game.mahjong.enabled',
  ...MAHJONG_VARIANTS.flatMap((variant) => [
    `game.mahjong.${variant}.enabled`,
    `game.mahjong.${variant}.freeRoomEnabled`,
    `game.mahjong.${variant}.goldRoomEnabled`,
    `game.mahjong.${variant}.friendRoomEnabled`,
    `game.mahjong.${variant}.freeBotFillEnabled`,
    `game.mahjong.${variant}.goldBotFillEnabled`,
    `game.mahjong.${variant}.entryMultiplier`,
    `game.mahjong.${variant}.rakePercent`,
    `game.mahjong.${variant}.sbrGoldEnabled`,
    `game.mahjong.${variant}.rules`,
    `game.levels.mahjong.${variant}`,
  ]),
] as const;

/** slice-36 纪律：同机 4 个 conformance 账号匹配，两个谓词必须临时关闭。 */
const RISK_PREDICATE_KEYS = ['risk.predicate.sameIp', 'risk.predicate.sameDevice'] as const;

/** xlch 专属倍率（临时值）：xzdd 的 `entryMultiplier` 种子 = 10 ⇒ 20 才有判别力。 */
const XLCH_MULTIPLIER_TEST = 20;
/** 门槛对照底分（档位表最低档 = 15）。 */
const BASE_SCORE = 15;
/** xlch 金币门槛 = baseScore × xlchEntryMultiplier = 300（xzdd 同底分 = 150）。 */
const XLCH_GOLD_NEEDED = BASE_SCORE * XLCH_MULTIPLIER_TEST;
/** 金币局真人预充/探针金额（≥ 门槛 300）。 */
const GOLD_PLAYER_FUNDS = 1000;
/** 好友局/免费局/金币局的专用步预算（§4.9.2 第 7 条：xlch 必打满整墙）。 */
const FRIEND_DRIVE_TIMEOUT_MS = 420_000;
const FREE_DRIVE_TIMEOUT_MS = 300_000;
const GOLD_DRIVE_TIMEOUT_MS = 600_000;
/**
 * 好局重试上限（T35 复审 I2：3 → 5）：单局成胡率 ~95%（本机回放口径），5 局全失败的
 * 理论假红概率 <1e-5；权威轮据每次尝试的 info（首胡墙数/是否好局）校准真实成胡率。
 * 确定性发牌 test hook 已作为工单登记在 task-35-report，不在本任务实现。
 */
const FRIEND_GAME_ATTEMPTS = 5;
/** 金币局重试上限（T35 复审 I2：2 → 3）：4 真人「有支付事件」率 ~95%/局。 */
const GOLD_GAME_ATTEMPTS = 3;
/** 金币匹配等待上限（探针局 = 30s 补位窗口 + 机器人注资）。 */
const GOLD_MATCH_TIMEOUT_MS = 90_000;

/** 本 run 的动作号后缀（时间戳 + 随机分量；同栈「先单跑、后全序」跑两遍时避免幂等重放）。 */
const RUN_TAG = `${Date.now().toString(36).toUpperCase().slice(-4)}${Math.floor(Math.random() * 1296)
  .toString(36)
  .toUpperCase()
  .padStart(2, '0')}`;
let aidSeq = 0;
const AID = (s: string): string => `s38-${RUN_TAG}-${aidSeq++}-${s}`;

// ────────────────────────────────────────────────────────────────────────────
// 小工具：Redis / 配置 / 管理资金
// ────────────────────────────────────────────────────────────────────────────

function redisText(args: string[]): string {
  const reply = redisRaw(args);
  if (reply.status !== 0) {
    throw new ConformanceError(`redis-cli ${args.join(' ')} 失败：${redisReplyText(reply) || '（无输出）'}`);
  }
  return redisReplyText(reply);
}

function scanKeys(pattern: string): string[] {
  return redisText(['--scan', '--pattern', pattern]).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

interface AdminConfigData {
  config: Record<string, { value: unknown; version: number }>;
  version: number;
}

async function readAdminConfig(admin: string): Promise<AdminConfigData> {
  const res = await adminGetConfig<AdminConfigData>(admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(`GET /api/admin/config 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data!;
}

/** 整份快照（23 麻将键 + 2 风控谓词键）；任一键缺失 ⇒ 立即失败（迁移没跑）。 */
async function snapshotConfig(admin: string): Promise<Map<string, unknown>> {
  const cfg = await readAdminConfig(admin);
  const values = new Map<string, unknown>();
  for (const key of [...MAHJONG_CONFIG_KEYS, ...RISK_PREDICATE_KEYS]) {
    const entry = cfg.config[key];
    if (entry === undefined) {
      throw new ConformanceError(`管理面配置缺键 ${key}（config-service 迁移未跑？）`);
    }
    values.set(key, entry.value);
  }
  return values;
}

/** 键序无关的 JSON 文本（管理面回读比对用：MySQL JSON 可能重排对象键）。 */
function stableJson(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v !== null && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(v as Record<string, unknown>).sort()) {
        out[key] = norm((v as Record<string, unknown>)[key]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(norm(value));
}

async function putConfigOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(`PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
}

/** 管理面单笔调账（slice-18 同形；`ownerType` 缺省 = user）。返回 balanceAfter。 */
async function adminAdjust(
  admin: string,
  ownerId: string,
  delta: number,
  actionId: string,
  ownerType?: 'user' | 'robot',
): Promise<number> {
  const res = await postJson<{ balanceAfter: number }>(
    '/api/admin/wallet/adjust',
    {
      userId: ownerId,
      delta,
      reason: `slice38 ${RUN_TAG}`,
      actionId,
      ...(ownerType === undefined ? {} : { ownerType }),
    },
    admin,
  );
  if (res.status !== 200 || res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(
      `管理面调账 ${ownerType ?? 'user'}/${ownerId} ${delta > 0 ? '+' : ''}${delta} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  return res.body.data!.balanceAfter;
}

/** `GET /api/admin/wallet/accounts/:id` 的余额（未开户 = 0）。 */
async function adminBalance(admin: string, ownerId: string): Promise<number> {
  const res = await getJson<{ balance: number }>(
    `/api/admin/wallet/accounts/${encodeURIComponent(ownerId)}`,
    admin,
  );
  if (res.status !== 200 || res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(`管理面查余额 ${ownerId} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data?.balance ?? 0;
}

/** 补足到 `target`（已足额 ⇒ 零调用；唯一 actionId 防副作用重放吃掉后续轮次）。 */
async function topUpTo(admin: string, ownerId: string, target: number, why: string): Promise<number> {
  const current = await adminBalance(admin, ownerId);
  if (current >= target) return current;
  const after = await adminAdjust(admin, ownerId, target - current, AID(`topup-${why}`));
  if (after < target) throw new ConformanceError(`补足 ${ownerId} 到 ${target} 后余额仍为 ${after}`);
  return after;
}

// ────────────────────────────────────────────────────────────────────────────
// 纯策略（导出供单测；只读本人视图，不 import shared 规则）
// ────────────────────────────────────────────────────────────────────────────

export function sameTile(a: Tile, b: Tile): boolean {
  return a.s === b.s && a.r === b.r;
}

/**
 * `game.balances` 与 `game.settlement` 必须同局同 version。**版本在信封上**（两条消息的
 * payload 都没有 `version` 契约）——照 slice-18 `balancesMsgs[0].version` 先例。
 *
 * T35 复审 C1 抽出为纯函数以便单测证伪旧实现（读 `payload.version`）：
 *  - 正例：两信封同 version ⇒ true（payload 有没有 version 都不影响）；
 *  - 负例：payload 自带 version 且「恰好等于」settlement 信封 version，但 balances 信封
 *    缺失/不同 ⇒ **false**（旧实现会误判通过）；
 *  - 负例：settlement 信封缺失 ⇒ false。
 */
export function balancesEnvelopeMatchesSettlement(
  balancesMsg: { version?: unknown; payload?: unknown } | null | undefined,
  settlementMsg: { version?: unknown; payload?: unknown } | null | undefined,
): boolean {
  const balancesVersion = balancesMsg?.version;
  const settlementVersion = settlementMsg?.version;
  return (
    typeof balancesVersion === 'number' &&
    typeof settlementVersion === 'number' &&
    balancesVersion === settlementVersion
  );
}

function tileKey(t: Tile): string {
  return `${t.s}-${t.r}`;
}

/** 本座位是否已胡（xlch 门控；xzdd 视图不带 variant ⇒ 恒 false，与 T34 driver 一致）。 */
export function seatIsHued(view: MahjongPlayerView): boolean {
  return view.variant === 'xlch' && view.huInfos.some((h) => h.seat === view.seat);
}

/**
 * keep-connection 启发式（**仅 xlch 的非 hued 兜底**）：对子 +6×同张数、相邻 +3、隔张 +1，
 * 打「最孤立」的一张；平局按 低点数 → 低花色。只读本人 `hand`，不判规则。
 *
 * 理由见文件头「为什么需要 slice-local 出牌启发式」：被动 `hand[0]` 的成胡率不足以支撑
 * `wallEmptyWithHu`/hued 行为的真栈判据。
 */
export function pickKeepConnectionTile(hand: readonly Tile[]): Tile {
  if (hand.length === 0) throw new ConformanceError('麻将 oracle：行动者手牌为空（对局应已结束）');
  const counts = new Map<string, number>();
  for (const t of hand) counts.set(tileKey(t), (counts.get(tileKey(t)) ?? 0) + 1);
  let best: Tile = hand[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const t of hand) {
    let score = 0;
    for (const u of hand) {
      if (u === t || u.s !== t.s) continue;
      const d = Math.abs(u.r - t.r);
      const same = counts.get(tileKey(u)) ?? 1;
      if (d === 0) score += 6 * same;
      else if (d === 1) score += 3;
      else if (d === 2) score += 1;
    }
    if (score < bestScore || (score === bestScore && (t.r < best.r || (t.r === best.r && t.s < best.s)))) {
      best = t;
      bestScore = score;
    }
  }
  return { ...best };
}

/**
 * xlch 出牌优先级（**保持 T34 契约的前两档**）：缺门牌 > hued 的 `lastDrawTile` >
 * keep-connection 启发式（xzdd/缺省视图仍回落 `hand[0]`，便于本函数在旧路径被复用）。
 */
export function pickXlchDiscard(view: MahjongPlayerView): Tile {
  const lack = view.lackSuits[view.seat];
  if (lack !== null) {
    const lackTile = view.hand.find((t) => t.s === lack);
    if (lackTile) return { ...lackTile };
  }
  if (seatIsHued(view) && view.lastDrawTile) return { ...view.lastDrawTile };
  if (view.variant === 'xlch') return pickKeepConnectionTile(view.hand);
  const first = view.hand[0];
  if (!first) throw new ConformanceError('麻将 oracle：行动者手牌为空（对局应已结束）');
  return { ...first };
}

/**
 * slice-local 策略：换三张/定缺沿用 T34 的选法（数量最多的一门/数量最少的一门）；
 * 响应窗口「胡 >（非 hued）碰 > 过」；play 窗口「能胡就自摸，否则按 `pickXlchDiscard`」。
 *
 * 认碰只对**非 hued**（血流 D9 只禁已胡者碰/直杠/暗杠）；`rob`（抢杠）窗口无碰。
 */
export function chooseXlchAction(view: MahjongPlayerView): MahjongAction | null {
  if (view.state === 'ended') return null;
  if (view.state === 'exchange') {
    const counts: [number, number, number] = [0, 0, 0];
    for (const t of view.hand) { if (t.s === 0) counts[0] += 1; else if (t.s === 1) counts[1] += 1; else if (t.s === 2) counts[2] += 1; }
    let suit: 0 | 1 | 2 = 0;
    for (const s of [1, 2] as const) if (counts[s] > counts[suit]) suit = s;
    return { type: 'exchange', tiles: view.hand.filter((t) => t.s === suit).slice(0, 3).map((t) => ({ ...t })) };
  }
  if (view.state === 'lack') {
    const counts: [number, number, number] = [0, 0, 0];
    for (const t of view.hand) { if (t.s === 0) counts[0] += 1; else if (t.s === 1) counts[1] += 1; else if (t.s === 2) counts[2] += 1; }
    let suit: 0 | 1 | 2 = 0;
    for (const s of [1, 2] as const) if (counts[s] < counts[suit]) suit = s;
    return { type: 'lack', suit };
  }
  const hu = view.claimsForMe.find((c) => c.claim === 'hu');
  if (view.state === 'claim') {
    if (hu) return { type: 'claim', claim: 'hu' };
    if (!seatIsHued(view) && view.claimsForMe.some((c) => c.claim === 'peng')) {
      return { type: 'claim', claim: 'peng' };
    }
    const pass = view.claimsForMe.find((c) => c.claim === 'pass');
    return { type: 'claim', claim: pass ? 'pass' : (view.claimsForMe[0]?.claim ?? 'pass') };
  }
  if (view.state === 'rob') {
    if (hu) return { type: 'claim', claim: 'hu' };
    return { type: 'claim', claim: 'pass' };
  }
  if (view.state === 'play') {
    if (hu) return { type: 'selfDrawHu' };
    return { type: 'discard', tile: pickXlchDiscard(view) };
  }
  return null;
}

/** 截断明细（与 `game.balances.writtenOff` 的载荷同形）。 */
export interface ExpectedWrittenOff {
  seat: number;
  amount: number;
  reason: 'insufficientBalance' | 'flowerPigBurn';
}

/**
 * 按事件账推导 `game.balances.writtenOff`（**前提：四座结算时刻余额均为 0**）。
 * 口径与 room-service `computeMahjongSettlement` 的逐笔截断一致：
 *  - `hu`/`gang` 的每个 payer、`transfer.fromSeat`、`refund.fromSeat`（对每个 toSeat）、
 *    `chajiao.fromSeat`、`huazhu(payEach).seat`（对每个 payee）⇒ insufficientBalance；
 *  - `huazhu(burn48)` 无付款人 ⇒ 只经 `burn` 列表记 flowerPigBurn；
 *  - 逐座同 reason 合并；输出座位升序、座内 insufficientBalance → flowerPigBurn。
 */
export function expectedWrittenOffAtZeroBalances(
  events: ReadonlyArray<MahjongScoreEvent>,
  burn: ReadonlyArray<{ seat: number; amount: number }>,
): ExpectedWrittenOff[] {
  const bySeat = new Map<number, { insufficientBalance: number; flowerPigBurn: number }>();
  const add = (seat: number, reason: 'insufficientBalance' | 'flowerPigBurn', amount: number): void => {
    if (!Number.isSafeInteger(amount) || amount <= 0) return;
    const row = bySeat.get(seat) ?? { insufficientBalance: 0, flowerPigBurn: 0 };
    row[reason] += amount;
    bySeat.set(seat, row);
  };
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    switch (event.kind) {
      case 'hu':
      case 'gang':
        for (const p of event.payers) add(p.seat, 'insufficientBalance', p.amount);
        break;
      case 'transfer':
        add(event.fromSeat, 'insufficientBalance', event.amount);
        break;
      case 'refund':
        for (const p of event.toSeats) add(event.fromSeat, 'insufficientBalance', p.amount);
        break;
      case 'chajiao':
        add(event.fromSeat, 'insufficientBalance', event.amount);
        break;
      case 'huazhu':
        if (event.mode === 'payEach') {
          for (const p of event.payees) add(event.seat, 'insufficientBalance', p.amount);
        }
        break;
      default:
        break;
    }
  }
  for (const b of burn) add(b.seat, 'flowerPigBurn', b.amount);
  const out: ExpectedWrittenOff[] = [];
  for (const seat of [...bySeat.keys()].sort((a, b) => a - b)) {
    const row = bySeat.get(seat)!;
    if (row.insufficientBalance > 0) out.push({ seat, amount: row.insufficientBalance, reason: 'insufficientBalance' });
    if (row.flowerPigBurn > 0) out.push({ seat, amount: row.flowerPigBurn, reason: 'flowerPigBurn' });
  }
  return out;
}

/** 视图集合里全部已胡座位的并集（座位升序）。 */
export function unionHuSeats(views: ReadonlyArray<MahjongPlayerView>): number[] {
  const seats = new Set<number>();
  for (const view of views) for (const info of view.huInfos) seats.add(info.seat);
  return [...seats].sort((a, b) => a - b);
}

/**
 * 某座位在视图集合里的胡次数。
 *
 * ⚠️ 服务端每个座位的视图都携带**全量** `huInfos`（`view.ts` 对 session 的 huHistory
 * 全量 flatMap）⇒ 把 N 份视图逐份累加会把同一段历史数成 N 倍。这里改用**单一视图**
 * （取 `huInfos` 最长的一份 —— 同局各视图本应一致，取最长可容忍某一客户端缺最后一推）
 * 计数。T35 复审 C2：旧实现（逐视图累加）在 4 座 × 全量视图下会返回 4×。
 */
export function huCountForSeat(views: ReadonlyArray<MahjongPlayerView>, seat: number): number {
  let best: MahjongPlayerView['huInfos'] = [];
  for (const view of views) {
    if (view.huInfos.length > best.length) best = view.huInfos;
  }
  return best.filter((info) => info.seat === seat).length;
}

// ────────────────────────────────────────────────────────────────────────────
// 好友房（REST create/join + WS join）
// ────────────────────────────────────────────────────────────────────────────

interface FriendRoomNegatives {
  restMissingVariant: number;
  restWrongVariant: number;
  wsMissingVariant: number;
  wsWrongVariant: number;
  /** REST 建房响应的 `RoomInfo.variant`（麻将房恒出）。 */
  createVariant: string | undefined;
}

interface FriendXlchRoom {
  room: MahjongRoom;
  negatives: FriendRoomNegatives;
}

/** 建房 + 配置生效探针（PUT 后 room-service 快照可能滞后数秒；成功即返回房号与响应形态）。 */
async function createFriendXlchRoomWithRetry(
  host: HarnessUser,
): Promise<{ roomCode: string; variant?: string }> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const res = await postJson<{ code: string; variant?: string }>(
      '/api/rooms',
      { mode: 'practice', gameType: 'mahjong', playerCount: 4, variant: 'xlch' },
      host.accessToken,
    );
    const data = res.body?.data;
    const roomCode = res.body?.code === ErrCode.OK ? data?.code : undefined;
    if (typeof roomCode === 'string' && roomCode.length > 0) {
      const variant = data?.variant;
      return { roomCode, ...(variant === undefined ? {} : { variant }) };
    }
    if (Date.now() >= deadline) {
      throw new ConformanceError(
        `xlch 好友房 30s 内建不出来（配置缓存未生效？最后一次 HTTP ${res.status} ${JSON.stringify(res.body)}）`,
      );
    }
    await sleep(1_000);
  }
}

/**
 * 等 `game.deal`；迟到挂载（房间在 join 前已被扫描器开起来）时回落 `game.resync` 拉快照
 * （ack.data 是完整视图，与 `game.deal` 同形注入 received）。
 */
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

/**
 * 等 `room.matched`；好友房在「4 人 REST 占座后、最后一个 WS join 前」被 5s 扫描器
 * 开局的极小窗口里，matched 广播会早于该 socket 加入房间 ⇒ 用 `game.resync` 的视图
 * （roomCode/seat/variant 均为服务端真值）补一条同形消息，只用于断言与座位映射。
 */
async function waitMatchedOrResync(
  client: HarnessClient,
  roomCode: string,
  timeoutMs = 15_000,
): Promise<any> {
  try {
    return await client.waitFor('room.matched', timeoutMs, (m) => m?.payload?.roomCode === roomCode);
  } catch {
    const ack = await client.send('game.resync', {});
    if (ack.code === ErrCode.OK && ack.data !== undefined) {
      const view = ack.data as MahjongPlayerView;
      const synth = {
        type: 'room.matched',
        version: 0,
        payload: {
          roomCode: view.roomCode,
          seat: view.seat,
          gameType: 'mahjong',
          playerCount: 4,
          ...(view.variant === undefined ? {} : { variant: view.variant }),
        },
      };
      client.received.push({ type: 'room.matched', message: synth, at: Date.now() });
      return synth;
    }
    throw new ConformanceError(
      `${client.label} ${timeoutMs}ms 内未收到 room.matched，game.resync 亦失败：code=${ack.code} ${JSON.stringify(ack.message)}`,
    );
  }
}

/**
 * 起一间 xlch 好友房：REST 负路（缺/错 variant ⇒ 12012）→ REST 占座 4 人 →
 * WS 负路 → WS 挂载（带 variant）→ `room.matched`/`game.deal`。
 * 失败路径关闭全部已建客户端后抛。
 */
async function startFriendXlchRoom(
  labelPrefix: string,
  users: HarnessUser[],
  outsider: HarnessUser,
): Promise<FriendXlchRoom> {
  const created = await createFriendXlchRoomWithRetry(users[0]!);
  const roomCode = created.roomCode;
  const negatives: FriendRoomNegatives = {
    restMissingVariant: -1,
    restWrongVariant: -1,
    wsMissingVariant: -1,
    wsWrongVariant: -1,
    createVariant: created.variant,
  };
  const joinRest = (user: HarnessUser, body: Record<string, unknown>) =>
    postJson(`/api/rooms/${roomCode}/join`, body, user.accessToken);

  // REST 负路（房未满、waiting）：变体相等校验在占座之前（D18）。
  negatives.restMissingVariant = (await joinRest(outsider, { gameType: 'mahjong' })).body?.code ?? -2;
  negatives.restWrongVariant = (await joinRest(outsider, { gameType: 'mahjong', variant: 'xzdd' })).body?.code ?? -2;

  const clients: HarnessClient[] = [];
  const bySeat = new Map<number, HarnessClient>();
  try {
    /**
     * 逐人「REST 占座 → 连 WS → WS 挂载」：房间在**最后一个 WS join** 时才满触发开局
     * （R902），把「满房 → 扫描器抢先开局」的窗口从「4 次 connect 的时长」压到一次 RTT。
     * 极小窗口仍可能命中 ⇒ matched/deal 都有 `game.resync` 回落（见两个 wait 助手）。
     */
    for (const [i, user] of users.entries()) {
      const joined = await joinRest(user, { gameType: 'mahjong', variant: 'xlch' });
      if (joined.body?.code !== ErrCode.OK) {
        throw new ConformanceError(`xlch 好友房 REST 占座失败：HTTP ${joined.status} ${JSON.stringify(joined.body)}`);
      }
      const client = await HarnessClient.connect(`${labelPrefix}P${i}`, user);
      clients.push(client);
      if (i === 0) {
        // WS 负路（变体校验先于成员/座位判定）。
        negatives.wsMissingVariant = (await client.send('room.join', { roomCode, gameType: 'mahjong' })).code;
        negatives.wsWrongVariant = (await client.send('room.join', { roomCode, gameType: 'mahjong', variant: 'xzdd' })).code;
      }
      const ack = await client.send('room.join', mahjongJoinPayload(roomCode, 'xlch'));
      if (ack.code !== ErrCode.OK) {
        throw new ConformanceError(`${client.label} room.join（带 variant）失败：code=${ack.code} ${JSON.stringify(ack.message)}`);
      }
      bySeat.set(Number(ack.data?.seat ?? i), client);
    }
    const matched: any[] = [];
    for (const client of clients) matched.push(await waitMatchedOrResync(client, roomCode));
    const deals: MahjongPlayerView[] = [];
    for (const client of clients) deals.push((await waitDealOrResync(client)).payload as MahjongPlayerView);
    return {
      room: { roomCode, clients, bySeat, deals, matched: matched.map((m) => m.payload), playerCount: 4, variant: 'xlch' },
      negatives,
    };
  } catch (err) {
    for (const client of clients) client.close();
    throw err;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// xlch 驱动（好友/金币共用；本地策略 + 首胡钩子 + hued 观测）
// ────────────────────────────────────────────────────────────────────────────

interface FirstHuInfo {
  seat: number;
  wallCount: number;
  /** 检测时是否已经收到 `game.finished`（首胡即终局的边角：墙已空时可能为 true）。 */
  finishedAlready: boolean;
}

interface XlchDriveOutcome {
  actions: number;
  mustDiscardSeen: number;
  finished: any;
  settlement: any;
  finalViews: MahjongPlayerView[];
  huSeats: number[];
  /** 首胡时牌墙剩余（null = 整局未成胡）。 */
  firstHuWallCount: number | null;
  firstHuSeat: number | null;
  firstHuFinishedAlready: boolean;
  /** 首胡之后 hued 座位的动作数 / 其中「打出摸牌」的次数。 */
  huedActionsAfterHu: number;
  huedLastDrawDiscards: number;
  /** `lastDrawTile` 只在本人回合视图的违例（协议边界）。 */
  lastDrawViolations: string[];
}

async function driveXlchGame(
  room: MahjongRoom,
  options: {
    label: string;
    timeoutMs: number;
    onFirstHu?: (info: FirstHuInfo) => Promise<void>;
  },
): Promise<XlchDriveOutcome> {
  const sent = new Set<string>();
  const deadline = Date.now() + options.timeoutMs;
  let actions = 0;
  let mustDiscardSeen = 0;
  let firstHuWallCount: number | null = null;
  let firstHuSeat: number | null = null;
  let firstHuFinishedAlready = false;
  let huedActionsAfterHu = 0;
  let huedLastDrawDiscards = 0;
  let hookFired = false;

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
    } else {
      await Promise.all(
        pending.map(async (client) => {
          const view = currentMahjongView(client);
          if (!view) return;
          assertMustDiscard(view);
          if (view.mustDiscardSuit != null) mustDiscardSeen += 1;
          const action = chooseXlchAction(view);
          if (!action) return;
          const huedHere = seatIsHued(view);
          const key = `${view.windowId ?? 'x'}:${view.version}:${view.seat}`;
          if (sent.has(key)) return;
          sent.add(key);
          const ack = await client.send('game.play', { mahjong: action }, view.version, view.windowId);
          if (ack.code === ErrCode.OK) {
            actions += 1;
            if (firstHuWallCount !== null && huedHere) {
              huedActionsAfterHu += 1;
              if (
                action.type === 'discard' &&
                view.lastDrawTile !== undefined &&
                sameTile(action.tile, view.lastDrawTile)
              ) {
                huedLastDrawDiscards += 1;
              }
            }
            return;
          }
          if (
            ack.code === ErrCode.VERSION_CONFLICT ||
            ack.code === ErrCode.NOT_YOUR_TURN ||
            ack.code === ErrCode.RATE_LIMITED
          ) {
            sent.delete(key);
            // WS 限流档 = 20 条/5s（按 socket）—— 测试自己的重发风暴要退避到窗口外（T34 同款）。
            await sleep(ack.code === ErrCode.RATE_LIMITED ? 5_100 : 80);
            return;
          }
          throw new ConformanceError(
            `${client.label} 麻将动作 ${action.type} 被拒：code=${ack.code} message=${JSON.stringify(ack.message)}`,
          );
        }),
      );
    }

    if (firstHuWallCount === null) {
      const views = room.clients
        .map((c) => currentMahjongView(c))
        .filter((v): v is MahjongPlayerView => v !== undefined);
      const huSeats = unionHuSeats(views);
      if (huSeats.length > 0) {
        firstHuSeat = huSeats[0]!;
        firstHuWallCount = views[0]?.wallCount ?? -1;
        firstHuFinishedAlready = finishedOn() !== undefined;
        if (!hookFired) {
          hookFired = true;
          await options.onFirstHu?.({ seat: firstHuSeat, wallCount: firstHuWallCount, finishedAlready: firstHuFinishedAlready });
        }
      }
    }
    await sleep(40);
  }

  const finished = finishedOn();
  if (!finished) throw new ConformanceError(`${options.label}：${options.timeoutMs}ms 内未结束（xlch 必打满整墙）`);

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
  if (settlement === undefined) throw new ConformanceError(`${options.label}：结束后 10s 内未收到 game.settlement`);

  const finalViews = room.clients
    .map((c) => currentMahjongView(c))
    .filter((v): v is MahjongPlayerView => v !== undefined);

  // 协议边界：`lastDrawTile` 只进本人视图，且只在 play 状态、本人回合（扫描全部入站视图）。
  const lastDrawViolations: string[] = [];
  for (const client of room.clients) {
    for (const rec of client.received) {
      if (rec.type !== 'game.deal' && rec.type !== 'game.state_update') continue;
      const view = rec.message?.payload as MahjongPlayerView | undefined;
      if (view === undefined || view.lastDrawTile === undefined) continue;
      if (view.state !== 'play' || view.currentPlayer !== view.seat) {
        lastDrawViolations.push(
          `${client.label} v${view.version} state=${view.state} current=${view.currentPlayer} seat=${view.seat}`,
        );
      } else if (!view.hand.some((t) => sameTile(t, view.lastDrawTile!))) {
        lastDrawViolations.push(`${client.label} v${view.version} lastDrawTile 不在本人手牌`);
      }
    }
  }

  return {
    actions,
    mustDiscardSeen,
    finished,
    settlement,
    finalViews,
    huSeats: unionHuSeats(finalViews),
    firstHuWallCount,
    firstHuSeat,
    firstHuFinishedAlready,
    huedActionsAfterHu,
    huedLastDrawDiscards,
    lastDrawViolations,
  };
}

/** 等某座位离开行动窗口（重连的最佳时点：不会把在途窗口打断成超时）；终局立即返回。 */
async function waitSeatIdle(room: MahjongRoom, seat: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const client = room.bySeat.get(seat);
    const view = client ? currentMahjongView(client) : undefined;
    if (!view) return;
    if (view.state === 'ended') return; // T35 复审 I1：终局不再等待
    if (!view.activeSeats.includes(seat)) return;
    if (Date.now() >= deadline) return;
    await sleep(100);
  }
}

/**
 * 局中重连（**slice-local 版本**，替代共享 driver 的 `reconnectMahjongSeat`）。
 *
 * 与 driver 的语义逐字一致（xlch 房先 `room.join` 带 variant、再 `game.reconnect`、
 * 快照注入 `received`、成功后写回 `room.clients/bySeat`），唯一差异是**失败路径关闭
 * 临时客户端**：真栈首轮定位到网关**单 IP 并发 WS 限 5**（`10006 too many connections
 * from this IP`），孤儿连接会把后续阶段顶出上限。共享 driver 不在本任务文件白名单内，
 * 故在切片内重写这一小段。
 */
async function reconnectSeatClean(room: MahjongRoom, seat: number): Promise<HarnessClient> {
  const old = room.bySeat.get(seat);
  if (!old) throw new ConformanceError(`麻将重连：座位 ${seat} 不在房间`);
  old.disconnect();
  await sleep(300);
  let client: HarnessClient | undefined;
  try {
    client = await HarnessClient.connect(`S38-re${seat}`, old.user);
    if (room.variant === 'xlch') {
      const joinAck = await client.send('room.join', mahjongJoinPayload(room.roomCode, room.variant));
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
    // 与推送同形注入快照，供 currentMahjongView / 驱动复用。
    client.received.push({
      type: 'game.deal',
      message: { type: 'game.deal', version: ack.data.version, payload: ack.data },
      at: Date.now(),
    });
    const idx = room.clients.indexOf(old);
    if (idx >= 0) room.clients[idx] = client;
    room.bySeat.set(seat, client);
    return client;
  } catch (err) {
    client?.close(); // 失败不留孤儿连接（per-IP 名额）
    throw err;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 记录读取（好友局/金币局共用）
// ────────────────────────────────────────────────────────────────────────────

interface RecordSeatWire {
  seat: number;
  isOut: boolean;
  won: boolean;
  huHistory: Array<{ seat: number }>;
  delta: number;
}

interface MahjongRecordWire {
  roomCode: string;
  endedAt: number;
  gameType: string;
  mode: string;
  variant: string;
  playerCount: number;
  ownSeat: number;
  ownHand?: string;
  seats: RecordSeatWire[];
}

async function waitMahjongRecord(token: string, roomCode: string, timeoutMs = 20_000): Promise<MahjongRecordWire> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await getJson<{ items: MahjongRecordWire[] }>('/api/records/mine?gameType=mahjong', token);
    if (res.body?.code !== ErrCode.OK) {
      throw new ConformanceError(`麻将记录查询失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
    }
    const record = (res.body.data?.items ?? []).find((item) => item.roomCode === roomCode);
    if (record !== undefined) return record;
    if (Date.now() >= deadline) throw new ConformanceError(`本局（${roomCode}）麻将记录 ${timeoutMs}ms 内不可查`);
    await sleep(500);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 真库风控行（T23 SQL 的真库语义）
// ────────────────────────────────────────────────────────────────────────────

/**
 * ⚠️ **镜像文本**：真源 = `packages/user-service/src/risk/scan.service.ts` 的
 * `RISK_WIN_RATE_MAHJONG_SQL`（conformance 不 import 服务端源码 —— 它是独立 oracle）。
 * T23 的单测只钉 SQL 文本（fake DB）；这里用同一段 SQL 打**真库**，验证
 * `JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))` 的部分对象语义与 `score_change > 0`
 * 净胜口径。真源若改口径，本常量必须同步（review 可见）。
 */
const RISK_WIN_RATE_MAHJONG_SQL_MIRROR =
  "SELECT p.user_id, COUNT(*) AS games, SUM(CASE WHEN p.score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat)) THEN 1 ELSE 0 END) AS wins FROM game_record_players_mahjong p JOIN game_records_mahjong r ON r.id = p.record_id JOIN users u ON u.id = p.user_id AND u.status = 'active' WHERE r.mode IN ('random','gold') AND p.user_id IS NOT NULL AND p.is_robot = 0 AND NOT EXISTS (SELECT 1 FROM game_record_players_mahjong x WHERE x.record_id = p.record_id AND x.is_robot = 1) GROUP BY p.user_id";

// ────────────────────────────────────────────────────────────────────────────
// 主用例
// ────────────────────────────────────────────────────────────────────────────

export async function runSlice38(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  let admin = await adminLogin();
  const snapshot = await snapshotConfig(admin);
  const openClients: HarnessClient[] = [];
  let riskRecordId: string | null = null;
  let restored = false;

  const closeAll = (): void => {
    for (const client of openClients) {
      try {
        client.close();
      } catch {
        /* 收尾不看单个 close 的错 */
      }
    }
    openClients.length = 0;
  };

  /** 关闭给定客户端并从兜底清单移除（重复 close 无副作用）。 */
  const closeClients = (clients: ReadonlyArray<HarnessClient | undefined>): void => {
    for (const client of clients) {
      if (client === undefined) continue;
      try {
        client.close();
      } catch {
        /* 单个 close 的错不影响收尾 */
      }
      const idx = openClients.indexOf(client);
      if (idx >= 0) openClients.splice(idx, 1);
    }
  };

  /**
   * 阶段收尾：关客户端 + **等网关释放 per-IP 并发 WS 名额**（api-gateway 限单 IP 5，
   * disconnect 的名额释放是异步的；不等的话下一阶段前几个连接会短暂叠加）。
   * 真栈首轮证据：⑥ 金币主局 `S38G1P3` 握手被拒（`10006 too many connections from this IP`）
   * —— 好友/免费/探针阶段的客户端没有阶段内关闭，4 个金币客户端叠加后越过 5。
   */
  const closeClientsAndSettle = async (
    clients: ReadonlyArray<HarnessClient | undefined>,
  ): Promise<void> => {
    closeClients(clients);
    await sleep(300);
  };

  try {
    // ══════════════════════════════════════════════════════════════════════
    // ⓪ 整份配置快照 → 开 xlch（含倍率对照值）→ 两个谓词临时关闭
    // ══════════════════════════════════════════════════════════════════════
    step('⓪ 整份麻将配置快照（23 键 + 2 谓词）+ 开 xzdd 对照面与 xlch 门闸/场次/补位 + xlch.entryMultiplier=20');
    checks.eq(snapshot.size, MAHJONG_CONFIG_KEYS.length + RISK_PREDICATE_KEYS.length, '⓪ 快照键数 = 23 麻将键 + 2 风控谓词');
    // 独立变体断言（拆键后的快照面自证：域总闸 + 两套变体键必须同时在快照里，
    // 防「只迁移了一半」把两变体测试悄悄退化成单变体）。
    checks.that(
      typeof snapshot.get('game.mahjong.xzdd.enabled') === 'boolean',
      '⓪ 快照含布尔 xzdd 变体开关（迁移种子=true）',
    );
    checks.that(
      typeof snapshot.get('game.mahjong.xlch.enabled') === 'boolean',
      '⓪ 快照含布尔 xlch 变体开关（迁移种子=false，暗上线）',
    );
    for (const variant of MAHJONG_VARIANTS) {
      checks.that(
        snapshot.has(`game.levels.mahjong.${variant}`),
        `⓪ 快照含 ${variant} 变体档位表键`,
      );
      checks.eq(
        typeof snapshot.get(`game.mahjong.${variant}.entryMultiplier`),
        'number',
        `⓪ ${variant} 入场倍率快照是数字`,
      );
    }
    // 机器人水位 top = max(baseScoreLevels) × 倍率（规格 §6「读最大档」）—— 从**快照**取
    // 最大档而不是写死 1200：测试服的档位表可能被运营改过，写死会让水位判据假红。
    // 2026-12-05 两变体拆分（B4）：robot ensure/afterSettle 的档位与倍率都按**变体**取
    // ⇒ xlch 金币局的 top 读 `game.levels.mahjong.xlch`（两变体不再互相借用档位表）。
    const levelsSnapshot = snapshot.get('game.levels.mahjong.xlch');
    const maxMahjongLevel = Array.isArray(levelsSnapshot)
      ? levelsSnapshot.reduce((max, level) => Math.max(max, Number((level as { baseScore?: unknown }).baseScore ?? 0)), 0)
      : 0;
    if (!Number.isInteger(maxMahjongLevel) || maxMahjongLevel <= 0) {
      throw new ConformanceError(`game.levels.mahjong.xlch 快照不可解析：${JSON.stringify(levelsSnapshot)}`);
    }
    const robotWaterTop = maxMahjongLevel * XLCH_MULTIPLIER_TEST;
    info(`⓪ xlch 最大档 = ${maxMahjongLevel}；xlch 机器人水位 top = ${maxMahjongLevel} × ${XLCH_MULTIPLIER_TEST} = ${robotWaterTop}`);
    for (const key of RISK_PREDICATE_KEYS) await putConfigOrThrow(admin, key, false);
    // xzdd 对照面全开（⑤ 关 xlch 后 xzdd 匹配不受影响 / ⑥ 150 余额 xzdd 金币可入 /
    // ④ REST 随机房探针先过好友房开关）—— 收尾按快照还原（种子：enabled=true、场次=false）。
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.enabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.freeRoomEnabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.goldRoomEnabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.friendRoomEnabled', true);
    // 免费补位显式关：本片的「存量票 30s 12007」与队列隔离判据依赖「单人票不会被补位撮合」。
    // （生产 D13 前置会打开它 —— 本片收尾按快照还原，不把 dev 值当成生产态。）
    await putConfigOrThrow(admin, 'game.mahjong.xlch.freeBotFillEnabled', false);
    await putConfigOrThrow(admin, 'game.mahjong.xlch.goldBotFillEnabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xlch.friendRoomEnabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xlch.goldRoomEnabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xlch.freeRoomEnabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xlch.enabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xlch.entryMultiplier', XLCH_MULTIPLIER_TEST);
    await putConfigOrThrow(admin, 'game.mahjong.enabled', true);
    info('⓪ 配置已写；好友房建房循环兼作 room-service 快照生效探针');

    // 好友路径的四个夹具账号 + 负路用的第五人。
    const friendUsers = [await registerUser(80), await registerUser(81), await registerUser(82), await registerUser(83)];
    const outsider = await registerUser(84);

    // ══════════════════════════════════════════════════════════════════════
    // ① + ② 好友房 xlch：REST/WS 正负路 → 成胡好局（最多 5 局）→ 首胡后继续 /
    //         hued 打摸牌 / 局中重连 / wallEmptyWithHu / winnerSeats / 零和
    // ══════════════════════════════════════════════════════════════════════
    step('① 好友房 xlch：REST create/join + WS join（带 variant）；缺/错 variant ⇒ REST/WS 双面 12012');
    let goodFriend: { room: MahjongRoom; out: XlchDriveOutcome } | null = null;
    const friendAttempts: Array<{ roomCode: string; endReason: string; huSeats: number[] }> = [];
    let connectedOnce = false;

    for (let attempt = 1; attempt <= FRIEND_GAME_ATTEMPTS && goodFriend === null; attempt += 1) {
      const { room, negatives } = await startFriendXlchRoom(`S38F${attempt}`, friendUsers, outsider);
      openClients.push(...room.clients);
      if (!connectedOnce) {
        connectedOnce = true;
        checks.eq(negatives.createVariant, 'xlch', '① REST 建房响应 RoomInfo.variant=xlch');
        checks.eq(negatives.restMissingVariant, ErrCode.GAME_UNAVAILABLE, '① REST join 缺 variant ⇒ 12012');
        checks.eq(negatives.restWrongVariant, ErrCode.GAME_UNAVAILABLE, '① REST join 错 variant=xzdd ⇒ 12012');
        checks.eq(negatives.wsMissingVariant, ErrCode.GAME_UNAVAILABLE, '① WS join 缺 variant ⇒ 12012');
        checks.eq(negatives.wsWrongVariant, ErrCode.GAME_UNAVAILABLE, '① WS join 错 variant=xzdd ⇒ 12012');
        checks.that(
          room.matched.every((m) => m?.variant === 'xlch'),
          `① room.matched.variant 四座全为 xlch（${JSON.stringify(room.matched.map((m) => m?.variant))}）`,
        );
        checks.that(room.variant === 'xlch', '① driver 的 room.variant 与 matched payload 一致 = xlch');
        for (const [i, view] of room.deals.entries()) {
          checks.eq(view.variant, 'xlch', `① deal[${i}] 视图 variant=xlch`);
          checks.eq(view.hand.length, 13, `① deal[${i}] 手牌 13 张`);
          checks.eq(view.wallCount, 56, `① deal[${i}] 牌墙 56 张`);
          checks.that(!('wall' in (view as unknown as Record<string, unknown>)), `① deal[${i}] 不下发牌墙本体`);
          assertNoLeak(view, `① deal[${i}]`);
        }
      } else {
        checks.that(room.matched.every((m) => m?.variant === 'xlch'), `① 重试第 ${attempt} 局 matched.variant=xlch`);
      }

      step(`② 好友房第 ${attempt}/${FRIEND_GAME_ATTEMPTS} 局：驱动至终局（首胡后继续、hued 打摸牌、局中重连一次）`);
      let reconnectChecked = false;
      const out = await driveXlchGame(room, {
        label: `好友房第 ${attempt} 局`,
        timeoutMs: FRIEND_DRIVE_TIMEOUT_MS,
        onFirstHu: async (firstHu) => {
          /**
           * 首胡即终局（首胡落在墙空的最后一手）的边角：**不做重连**（game.reconnect 会
           * 以 13005 GAME_OVER 穿出，绕过本片的重试判定 —— T35 复审 I1）。
           * 判定用「任意座位视图的 state/wallCount」而不是只看 finished 是否已到达：
           * finished 推送可能比状态更新慢一拍。
           */
          const anyView = room.clients.map((c) => currentMahjongView(c)).find((v) => v !== undefined);
          if (firstHu.finishedAlready || anyView === undefined || anyView.state === 'ended' || anyView.wallCount === 0) {
            info(
              `② 第 ${attempt} 局首胡即终局（wall=${String(firstHu.wallCount)}，finished=${String(firstHu.finishedAlready)}）——不重连，交给重试`,
            );
            return;
          }
          // 局中重连一次：挑**已胡者**，等它离开行动窗口再断线回桌（xlch 房先 join 带 variant）。
          await waitSeatIdle(room, firstHu.seat, 10_000);
          let reClient: HarnessClient;
          try {
            reClient = await reconnectSeatClean(room, firstHu.seat);
          } catch (err) {
            // 窗口在等待期间关闭 ⇒ 视为「窗口不适配」，不硬红（复审 I1；白名单含
            // 13005 GAME_OVER / 12004 NOT_IN_ROOM / 12001 ROOM_NOT_FOUND（房间被回收）/
            // 13010 RECONNECT_RECORD_MISSING（凭据过期/不在房）。
            if (err instanceof ConformanceError && /code=(13005|12004|12001|13010)/.test(err.message)) {
              info(`② 第 ${attempt} 局重连窗口失效（${err.message}）—— 交给重试判定`);
              return;
            }
            throw err;
          }
          openClients.push(reClient);
          reconnectChecked = true;
          const reView = currentMahjongView(reClient);
          checks.that(reView !== undefined, '② 局中重连后拿到麻将快照');
          checks.eq(reView?.variant, 'xlch', '② 重连快照仍为 xlch 变体');
          checks.eq(reView?.seat, firstHu.seat, '② 重连快照座位一致（已胡者回桌）');
          checks.that(
            (reView?.huInfos ?? []).some((h) => h.seat === firstHu.seat),
            '② 重连快照保留已胡历史（huInfos 含该座）',
          );
          checks.that(
            reView !== undefined && !('wall' in (reView as unknown as Record<string, unknown>)),
            '② 重连快照不下发牌墙',
          );
        },
      });
      friendAttempts.push({
        roomCode: room.roomCode,
        endReason: String(out.finished.payload?.endReason),
        huSeats: out.huSeats,
      });
      const endReason = String(out.finished.payload?.endReason);
      info(
        `② 第 ${attempt}/${FRIEND_GAME_ATTEMPTS} 局结果：endReason=${endReason} huSeats=${JSON.stringify(out.huSeats)} ` +
          `首胡墙=${String(out.firstHuWallCount)} finished@hu=${String(out.firstHuFinishedAlready)} ` +
          `hued摸打=${out.huedLastDrawDiscards} hued动作=${out.huedActionsAfterHu} 重连=${String(reconnectChecked)}`,
      );
      // 阶段收尾：关掉本局 4 名真人客户端（记录只靠 token）+ 释放网关 per-IP 名额。
      await closeClientsAndSettle(room.clients);

      checks.that(
        endReason === 'wallEmptyWithHu' || endReason === 'wallEmpty',
        `② 第 ${attempt} 局 xlch 只以墙空结束（endReason=${endReason}）`,
      );
      checks.eq(out.settlement?.variant, 'xlch', `② 第 ${attempt} 局 settlement.variant=xlch`);
      const scoreSum = (out.settlement?.scoreChanges as Array<{ delta: number }> | undefined)?.reduce(
        (a, c) => a + c.delta,
        0,
      );
      checks.eq(scoreSum, 0, `② 第 ${attempt} 局 scoreChanges 4 座零和`);
      checks.eq((out.settlement?.writtenOff as unknown[])?.length ?? -1, 0, `② 第 ${attempt} 局规则级 writtenOff 恒空（D5）`);
      checks.that(
        out.lastDrawViolations.length === 0,
        `② 第 ${attempt} 局 lastDrawTile 只在本人回合视图（违例 ${out.lastDrawViolations.slice(0, 3).join(' | ') || '0'} 条）`,
      );

      if (out.firstHuWallCount === null) {
        // 零胡局：合法的 `wallEmpty`（D10 分支）——断言无赢家形态后重开。
        checks.eq(endReason, 'wallEmpty', `② 第 ${attempt} 局零胡 ⇒ endReason=wallEmpty`);
        checks.eq((out.finished.payload?.winnerSeats as unknown[])?.length ?? -1, 0, `② 第 ${attempt} 局零胡 ⇒ winnerSeats 空`);
        checks.eq(out.settlement?.liuju, true, `② 第 ${attempt} 局零胡 ⇒ liuju=true`);
        info(`② 第 ${attempt} 局零胡（wallEmpty）——按 §4.9.2 第 7 条的时长纪律重开一局`);
        continue;
      }

      // 成胡局：完整断言；「好局」= 首胡后还有牌（可观测后续行为）且 hued 确实打过摸牌。
      checks.eq(endReason, 'wallEmptyWithHu', `② 第 ${attempt} 局成胡 ⇒ endReason=wallEmptyWithHu`);
      checks.eq(out.settlement?.liuju, false, `② 第 ${attempt} 局成胡 ⇒ liuju=false`);
      const winners = ((out.finished.payload?.winnerSeats as number[] | undefined) ?? []).slice().sort((a, b) => a - b);
      checks.that(
        JSON.stringify(winners) === JSON.stringify(out.huSeats),
        `② 第 ${attempt} 局 winnerSeats 与 huInfos 座位一致（winnerSeats=${JSON.stringify(winners)}，huInfos=${JSON.stringify(out.huSeats)}）`,
      );

      const huedWindowOk =
        !out.firstHuFinishedAlready &&
        (out.firstHuWallCount ?? 0) > 0 &&
        out.huedLastDrawDiscards >= 1 &&
        out.huedActionsAfterHu >= 1;
      if (huedWindowOk) {
        checks.that(reconnectChecked, '② 好局完成过一次局中重连（xlch 房）');
        checks.atLeast(
          out.huedLastDrawDiscards,
          1,
          `② hued 座位「打出刚摸的牌」次数（首胡后；第 ${attempt} 局）`,
        );
        checks.atLeast(
          out.huedActionsAfterHu,
          1,
          `② 首胡后 hued 座位任意动作次数（胡/出牌/过；第 ${attempt} 局）`,
        );
        checks.atLeast(out.actions, 20, `② 整局动作数（第 ${attempt} 局）`);
        checks.atLeast(out.mustDiscardSeen, 1, `② 观察到非 null mustDiscardSuit（第 ${attempt} 局）`);
        goodFriend = { room, out };
      } else {
        info(
          `② 第 ${attempt} 局成胡但窗口不适配（首胡墙=${String(out.firstHuWallCount)}，finished=${String(out.firstHuFinishedAlready)}，` +
            `hued 摸打=${out.huedLastDrawDiscards}）—— 重开一局取完整证据`,
        );
      }
    }
    if (goodFriend === null) {
      throw new ConformanceError(
        `${FRIEND_GAME_ATTEMPTS} 局内未取得「首胡后继续 + hued 打摸牌」的完整证据（尝试=${JSON.stringify(friendAttempts)}）`,
      );
    }

    // 记录（用好友好局）：4 人逐人核对 variant/won/huHistory/delta。
    step('③ 好友局记录：4 人 variant=xlch、won=winnerSeats、huHistory 条数与 huInfos 一致');
    {
      const { room, out } = goodFriend;
      const settlementSeat = new Map<number, number>(
        (out.settlement.scoreChanges as Array<{ seat: number; delta: number }>).map((c) => [c.seat, c.delta]),
      );
      for (const client of room.clients) {
        const record = await waitMahjongRecord(client.user.accessToken, room.roomCode);
        const seat = record.ownSeat;
        const own = record.seats.find((s) => s.seat === seat);
        checks.eq(record.gameType, 'mahjong', `③ seat ${seat} 记录 gameType`);
        checks.eq(record.mode, 'practice', `③ seat ${seat} 记录 mode=practice（好友房）`);
        checks.eq(record.variant, 'xlch', `③ seat ${seat} 记录 variant=xlch`);
        checks.eq(record.seats.length, 4, `③ seat ${seat} 记录 seats 恰 4 条`);
        const expectedHu = huCountForSeat(out.finalViews, seat);
        checks.eq(own?.huHistory.length ?? -1, expectedHu, `③ seat ${seat} huHistory 条数 = 本座 huInfos 条数`);
        checks.eq(own?.won, expectedHu > 0, `③ seat ${seat} won = 胡过（huHistory>0）`);
        checks.eq(own?.won, out.huSeats.includes(seat), `③ seat ${seat} won 与 winnerSeats 一致`);
        checks.eq(own?.delta, settlementSeat.get(seat), `③ seat ${seat} 记录 delta = 结算 scoreChanges`);
      }
    }

    // ══════════════════════════════════════════════════════════════════════
    // ④ 免费匹配：xlch/xzdd 队列隔离（6 段 vs 5 段键）→ 4 真人 xlch 完整一局
    // ══════════════════════════════════════════════════════════════════════
    step('④ 免费匹配：xlch 与 xzdd 同底分落不同队列键（6 段/5 段）+ meta.variant 保真');
    const keyUserXlch = await registerUser(85);
    const keyUserXzdd = await registerUser(86);
    const keyClientXlch = await HarnessClient.connect('S38Q-x', keyUserXlch);
    const keyClientXzdd = await HarnessClient.connect('S38Q-z', keyUserXzdd);
    openClients.push(keyClientXlch, keyClientXzdd);
    const xlchQueueKey = `match:queue:random:mahjong:xlch:4:${BASE_SCORE}:global`;
    const xzddQueueKey = `match:queue:random:mahjong:4:${BASE_SCORE}:global`;
    try {
      const ackXlch = await keyClientXlch.send('room.match', mahjongMatchPayload({ variant: 'xlch' }));
      checks.eq(ackXlch.code, ErrCode.OK, '④ xlch 票入队 code');
      const ackXzdd = await keyClientXzdd.send('room.match', mahjongMatchPayload());
      checks.eq(ackXzdd.code, ErrCode.OK, '④ xzdd 票（不带 variant）入队 code');
      checks.that(redisText(['ZSCORE', xlchQueueKey, keyUserXlch.id]).length > 0, `④ xlch 票在 6 段键（${xlchQueueKey}）`);
      checks.that(redisText(['ZSCORE', xzddQueueKey, keyUserXzdd.id]).length > 0, `④ xzdd 票在 5 段键（${xzddQueueKey}）`);
      checks.eq(redisText(['ZSCORE', xzddQueueKey, keyUserXlch.id]), '', '④ 负对照：xlch 票不在 xzdd 键');
      checks.eq(redisText(['ZSCORE', xlchQueueKey, keyUserXzdd.id]), '', '④ 负对照：xzdd 票不在 xlch 键');
      checks.eq(redisText(['HGET', `match:meta:${keyUserXlch.id}`, 'variant']), 'xlch', '④ xlch 票 meta.variant=xlch');
      checks.eq(redisText(['HGET', `match:meta:${keyUserXzdd.id}`, 'variant']), '', '④ xzdd 票 meta 不写 variant（旧形状）');
      checks.eq(redisText(['HGET', `match:meta:${keyUserXlch.id}`, 'queueKey']), xlchQueueKey, '④ xlch 票 meta.queueKey=6 段键');
      checks.eq(redisText(['HGET', `match:meta:${keyUserXzdd.id}`, 'queueKey']), xzddQueueKey, '④ xzdd 票 meta.queueKey=5 段键');
      checks.eq((await keyClientXlch.send('room.unmatch', {})).code, ErrCode.OK, '④ xlch 退队 code');
      checks.eq((await keyClientXzdd.send('room.unmatch', {})).code, ErrCode.OK, '④ xzdd 退队 code');
      checks.eq(redisText(['ZSCORE', xlchQueueKey, keyUserXlch.id]), '', '④ 收尾：xlch 键零残留');
      checks.eq(redisText(['ZSCORE', xzddQueueKey, keyUserXzdd.id]), '', '④ 收尾：xzdd 键零残留');

      // §4.9.2 第 6 条「random 房在开关打开时仍是 xzdd」：房 meta 面（RoomInfo.variant 恒出）。
      // 该探针房会按手动房死线补机器人自走，不影响后续夹具。
      const xzddRoomProbe = await postJson<{ variant?: string }>(
        '/api/rooms',
        { mode: 'random', gameType: 'mahjong', playerCount: 4 },
        outsider.accessToken,
      );
      checks.eq(xzddRoomProbe.body?.code, ErrCode.OK, '④ 开关打开时 random 麻将房（不带 variant）可建');
      checks.eq(
        xzddRoomProbe.body?.data?.variant,
        'xzdd',
        '④ random 房不带 variant ⇒ RoomInfo.variant=xzdd（xlch 开关不误伤 xzdd）',
      );
    } finally {
      await closeClientsAndSettle([keyClientXlch, keyClientXzdd]);
    }

    step('④ 免费匹配 xlch 完整一局：room.matched.variant=xlch → 视图 variant → 墙空终局');
    {
      const freeRoom = await startMahjongRoom('S38FREE', { variant: 'xlch' });
      openClients.push(...freeRoom.clients);
      checks.that(
        freeRoom.matched.every((m) => m?.variant === 'xlch'),
        `④ 免费匹配 room.matched.variant 四座全为 xlch（${JSON.stringify(freeRoom.matched.map((m) => m?.variant))}）`,
      );
      for (const [i, view] of freeRoom.deals.entries()) {
        checks.eq(view.variant, 'xlch', `④ 免费局 deal[${i}] variant=xlch`);
        assertNoLeak(view, `④ 免费局 deal[${i}]`);
      }
      // 免费局同样用本片驱动（T34 共享 driver 的 240s 步预算不够 xlch 必打满整墙；
      // 本片不修改共享 driver —— 见文件头「时长预算」）。
      const freeOut = await driveXlchGame(freeRoom, {
        label: '免费匹配局',
        timeoutMs: FREE_DRIVE_TIMEOUT_MS,
      });
      checks.that(
        freeOut.finished.payload?.endReason === 'wallEmptyWithHu' || freeOut.finished.payload?.endReason === 'wallEmpty',
        `④ 免费局 endReason ∈ {wallEmptyWithHu,wallEmpty}（实测 ${String(freeOut.finished.payload?.endReason)}）`,
      );
      checks.eq(freeOut.finished.payload?.variant, 'xlch', '④ 免费局 game.finished.variant=xlch');
      checks.eq(freeOut.settlement?.variant, 'xlch', '④ 免费局 settlement.variant=xlch');
      const sum = (freeOut.settlement?.scoreChanges as Array<{ delta: number }>).reduce((a, c) => a + c.delta, 0);
      checks.eq(sum, 0, '④ 免费局 scoreChanges 4 座零和');
      // 阶段收尾：关 4 个免费局客户端 + 释放 per-IP 名额（下一阶段是门闸探针）。
      await closeClientsAndSettle(freeRoom.clients);
    }

    // ══════════════════════════════════════════════════════════════════════
    // ⑤ 门闸：关闸 12012 / xzdd 不受影响 / 存量票 30s 12007 / 回滚清 6 段键 / 恢复
    // ══════════════════════════════════════════════════════════════════════
    step('⑤ 门闸：关 xlchEnabled ⇒ 新匹配/REST 建房 12012；存量票 30s 12007；回滚清 6 段键；恢复');
    admin = await adminLogin();
    const gateUser = await registerUser(87);
    const gateClient = await HarnessClient.connect('S38GATE', gateUser);
    openClients.push(gateClient);
    /** 本阶段创建的三个客户端（存量票/关闸探针/恢复探针）—— finally 统一关闭。 */
    const gatePhaseClients: HarnessClient[] = [gateClient];
    try {
      const gateOnAck = await gateClient.send('room.match', mahjongMatchPayload({ variant: 'xlch' }));
      checks.eq(gateOnAck.code, ErrCode.OK, '⑤ 关闸前 xlch 入队成功（存量票构造）');
      checks.that(redisText(['ZSCORE', xlchQueueKey, gateUser.id]).length > 0, '⑤ 存量票在 6 段队列里');

      await putConfigOrThrow(admin, 'game.mahjong.xlch.enabled', false);
      // 生效观测 = 新匹配的返回码（配置缓存是 room-service 的真实出口）。
      const newUser = await registerUser(88);
      const newClient = await HarnessClient.connect('S38GATE2', newUser);
      openClients.push(newClient);
      gatePhaseClients.push(newClient);
      let closedAck = -1;
      const gateDeadline = Date.now() + 30_000;
      for (;;) {
        closedAck = (await newClient.send('room.match', mahjongMatchPayload({ variant: 'xlch' }))).code;
        if (closedAck === ErrCode.OK || closedAck === ErrCode.ALREADY_IN_QUEUE) {
          // 快照尚未切换时的正路：立刻退队，避免第二张票干扰断言（并退避防 WS 限流）。
          await newClient.send('room.unmatch', {});
          await sleep(500);
          continue;
        }
        if (closedAck === ErrCode.GAME_UNAVAILABLE || Date.now() >= gateDeadline) break;
        await sleep(1_000);
      }
      checks.eq(closedAck, ErrCode.GAME_UNAVAILABLE, '⑤ 关闸后新 xlch 匹配 ⇒ 12012');
      checks.eq(redisText(['ZSCORE', xlchQueueKey, newUser.id]), '', '⑤ 关闸探针未留下新票');

      const restClosed = await postJson(
        '/api/rooms',
        { mode: 'practice', gameType: 'mahjong', playerCount: 4, variant: 'xlch' },
        newUser.accessToken,
      );
      checks.eq(restClosed.body?.code, ErrCode.GAME_UNAVAILABLE, '⑤ 关闸后 REST 建 xlch 房 ⇒ 12012');

      // xzdd 路径零变化：同一用户匹配 xzdd 仍成功（随后退队）。
      const xzddAck = await newClient.send('room.match', mahjongMatchPayload());
      checks.eq(xzddAck.code, ErrCode.OK, '⑤ 关闸只拦 xlch：xzdd 匹配照常成功');
      checks.eq((await newClient.send('room.unmatch', {})).code, ErrCode.OK, '⑤ xzdd 退队 code');
      // T35 复审 M1：票「仍在队」或「已按 30s 收到 12007」二者其一即证明关闸不清票
      //（若前一步的生效探针耗时较长，票可能已经在断言前超时 —— 那是同一语义的另一种观测）。
      const stillQueued = redisText(['ZSCORE', xlchQueueKey, gateUser.id]).length > 0;
      const timeoutAlready = gateClient.received.some(
        (r) => r.type === 'system.error' && r.message?.payload?.code === ErrCode.MATCH_TIMEOUT,
      );
      checks.that(
        stillQueued || timeoutAlready,
        `⑤ 关闸不清存量票：票仍在队=${String(stillQueued)} 或已收到 12007=${String(timeoutAlready)}（skip 不是撤销）`,
      );

      const timeoutMsg = await gateClient.waitFor('system.error', 60_000, (m) => m?.payload?.code === ErrCode.MATCH_TIMEOUT);
      checks.eq(timeoutMsg.payload.code, ErrCode.MATCH_TIMEOUT, '⑤ 存量票按 30s 补位窗口 ⇒ 12007');
      checks.eq(redisText(['ZSCORE', xlchQueueKey, gateUser.id]), '', '⑤ 12007 后存量票已出队（ZSET 清理）');
      checks.eq(redisText(['EXISTS', `match:meta:${gateUser.id}`]), '0', '⑤ 12007 后 match:meta 已清');

      // 回滚演练（D22）：关闸期间清 6 段队列键与 xlch 票（旧镜像扫描器不认 6 段键）。
      const stale = scanKeys('match:queue:*:mahjong:xlch:*');
      for (const key of stale) redisText(['DEL', key]);
      let staleTickets = 0;
      for (const key of scanKeys('match:meta:*')) {
        if (redisText(['HGET', key, 'variant']) === 'xlch') {
          redisText(['DEL', key]);
          staleTickets += 1;
        }
      }
      info(`⑤ 回滚演练：清除 6 段队列键 ${stale.length} 个、xlch 票 ${staleTickets} 张`);
      checks.eq(scanKeys('match:queue:*:mahjong:xlch:*').length, 0, '⑤ 回滚后 6 段队列键零残留');

      await putConfigOrThrow(admin, 'game.mahjong.xlch.enabled', true);
      // 恢复观测：新 xlch 匹配可入队（成功即退队）。
      const restoreUser = await registerUser(89);
      const restoreClient = await HarnessClient.connect('S38GATE3', restoreUser);
      openClients.push(restoreClient);
      gatePhaseClients.push(restoreClient);
      let reopenAck = -1;
      const reopenDeadline = Date.now() + 30_000;
      for (;;) {
        reopenAck = (await restoreClient.send('room.match', mahjongMatchPayload({ variant: 'xlch' }))).code;
        if (reopenAck === ErrCode.OK || Date.now() >= reopenDeadline) break;
        await sleep(1_000);
      }
      checks.eq(reopenAck, ErrCode.OK, '⑤ 恢复闸后 xlch 匹配重新可入队');
      checks.eq((await restoreClient.send('room.unmatch', {})).code, ErrCode.OK, '⑤ 恢复探针退队 code');
    } finally {
      // 阶段收尾：三个探针客户端一起关（下一阶段金币门槛/探针要开新连接）。
      await closeClientsAndSettle(gatePhaseClients);
    }

    // ══════════════════════════════════════════════════════════════════════
    // ⑥ 金币场：门槛三档对照 → 机器人水位探针 → 4 真人金币局（清零 ⇒ writtenOff 精确）
    // ══════════════════════════════════════════════════════════════════════
    step('⑥ 金币场门槛：0 ⇒ 14003（需 300）；150 ⇒ xlch 仍 14003 而 xzdd（需 150）可入；300 ⇒ xlch 可入');
    admin = await adminLogin();
    const thresholdUser = await registerUser(90);
    const thresholdClient = await HarnessClient.connect('S38TH', thresholdUser);
    openClients.push(thresholdClient);
    let probeRoomCode: string | null = null;
    try {
      let ack = await thresholdClient.send('room.match', mahjongMatchPayload({ mode: 'gold', variant: 'xlch' }));
      checks.eq(ack.code, ErrCode.E_ENTRY_THRESHOLD, '⑥ 0 余额 xlch 金币 ⇒ 14003');
      checks.that(
        String(ack.message ?? '').includes(String(XLCH_GOLD_NEEDED)),
        `⑥ 14003 消息含 xlch 所需金额 ${XLCH_GOLD_NEEDED}（实际 ${JSON.stringify(ack.message)}）`,
      );
      await topUpTo(admin, thresholdUser.id, XLCH_GOLD_NEEDED / 2, 'threshold-150');
      // 倍率缓存生效观测：14003 文案里的金额必须变成 300（若快照仍是旧的 150，先退队再重试）。
      const needDeadline = Date.now() + 30_000;
      for (;;) {
        ack = await thresholdClient.send('room.match', mahjongMatchPayload({ mode: 'gold', variant: 'xlch' }));
        if (ack.code === ErrCode.OK || ack.code === ErrCode.ALREADY_IN_QUEUE) {
          await thresholdClient.send('room.unmatch', {});
          await sleep(500);
          continue;
        }
        if (ack.code === ErrCode.E_ENTRY_THRESHOLD && String(ack.message ?? '').includes(String(XLCH_GOLD_NEEDED))) break;
        if (Date.now() >= needDeadline) break;
        await sleep(1_000);
      }
      checks.that(
        ack.code === ErrCode.E_ENTRY_THRESHOLD && String(ack.message ?? '').includes(String(XLCH_GOLD_NEEDED)),
        `⑥ 150 余额 xlch 金币仍 ⇒ 14003 且文案含 300（实测 code=${ack.code} ${JSON.stringify(ack.message)}）`,
      );
      const xzddGold = await thresholdClient.send('room.match', mahjongMatchPayload({ mode: 'gold' }));
      checks.eq(xzddGold.code, ErrCode.OK, '⑥ 150 余额 xzdd 金币（需 150）可入 —— 衬托 xlch 倍率独立');
      checks.eq((await thresholdClient.send('room.unmatch', {})).code, ErrCode.OK, '⑥ xzdd 金币退队 code');

      await topUpTo(admin, thresholdUser.id, XLCH_GOLD_NEEDED, 'threshold-300');
      const okAck = await thresholdClient.send('room.match', mahjongMatchPayload({ mode: 'gold', variant: 'xlch' }));
      checks.eq(okAck.code, ErrCode.OK, '⑥ 300 余额 xlch 金币 ⇒ 入队成功（门槛 = base × xlchEntryMultiplier）');

      // 同一个票继续等 30s 补位窗口：1 真人 + 3 机器人 ⇒ 探针房（机器人水位证据）。
      // 池注资必须赶在补位**之前**（ensure 失败 ⇒ fillBots 返回 null ⇒ 不开局 ⇒ 票重试/超时）：
      // 3 个机器人的 ensure 目标 ≈ 3 × (top × 1.15+) ≈ 3 × 27600 ≈ 83k。
      {
        const pool = await adminBalance(admin, 'robot-pool');
        if (pool < 100_000) {
          await adminAdjust(admin, 'robot-pool', 100_000 - pool, AID('pool-topup'), 'robot');
          info(`⑥ robot-pool 注资 ${100_000 - pool}（余额 ${pool} → ≥100000）`);
        }
      }
      step('⑥ 机器人水位探针：1 真人 + 3 机器人 ⇒ ensure 水位 ≥ maxLevel × xlchEntryMultiplier');
      const matched = await thresholdClient.waitFor('room.matched', GOLD_MATCH_TIMEOUT_MS);
      probeRoomCode = matched.payload.roomCode as string;
      checks.eq(matched.payload.variant, 'xlch', '⑥ 探针房 room.matched.variant=xlch');
      const probeJoin = await thresholdClient.send('room.join', mahjongJoinPayload(probeRoomCode, 'xlch'));
      checks.eq(probeJoin.code, ErrCode.OK, '⑥ 探针房 room.join code');
      await waitDealOrResync(thresholdClient, 30_000);
      const bots = readRoomBots(probeRoomCode);
      const botIds = Object.values(bots);
      checks.eq(botIds.length, 3, `⑥ 探针房机器人恰 3 席（${JSON.stringify(bots)}）`);
      for (const botId of botIds) {
        const balance = await adminBalance(admin, botId);
        checks.atLeast(
          balance,
          robotWaterTop,
          `⑥ 机器人 ${botId} 结算前余额 ≥ ${robotWaterTop}（xlch 水位 = ${maxMahjongLevel} × ${XLCH_MULTIPLIER_TEST}；实测 ${balance}）`,
        );
      }
    } finally {
      // 阶段收尾：门槛/探针客户端关闭 + 释放 per-IP 名额（下一阶段金币主局要开 4 个）。
      await closeClientsAndSettle([thresholdClient]);
    }
    info(`⑥ 探针房 ${probeRoomCode ?? '？'} 留作机器人自走（不影响后续夹具）：水位证据已取`);

    step(
      `⑥ 金币主局（4 真人，最多 ${GOLD_GAME_ATTEMPTS} 次）：开局后四座清零 ⇒ game.balances.writtenOff 与事件账逐座精确一致`,
    );
    const goldUsers = [await registerUser(91), await registerUser(92), await registerUser(93), await registerUser(94)];

    let goldEvidence:
      | { room: MahjongRoom; out: XlchDriveOutcome; settlement: any; balancesMsg: any }
      | null = null;
    let lastGoldFailure = '';
    for (let attempt = 1; attempt <= GOLD_GAME_ATTEMPTS && goldEvidence === null; attempt += 1) {
      // 每轮换令牌：管理写桶 30 次/5 分钟按 token；预充/清零/重试要留余量。
      admin = await adminLogin();
      for (const user of goldUsers) await topUpTo(admin, user.id, GOLD_PLAYER_FUNDS, `gold-${attempt}`);
      const clients: HarnessClient[] = [];
      try {
        for (const [i, user] of goldUsers.entries()) {
          clients.push(await HarnessClient.connect(`S38G${attempt}P${i}`, user));
        }
        openClients.push(...clients);
        const matchPayload = mahjongMatchPayload({ mode: 'gold', variant: 'xlch' });
        for (const client of clients) {
          const ack = await client.send('room.match', matchPayload);
          if (ack.code !== ErrCode.OK) {
            throw new ConformanceError(`${client.label} 金币 xlch room.match code=${ack.code} ${JSON.stringify(ack.message)}`);
          }
        }
        const matched = await Promise.all(clients.map((c) => c.waitFor('room.matched', MAHJONG_MATCH_TIMEOUT_MS)));
        const roomCode = matched[0]!.payload.roomCode as string;
        checks.that(
          matched.every((m) => m.payload.variant === 'xlch'),
          `⑥ 第 ${attempt} 局金币 room.matched.variant 四座全为 xlch`,
        );
        const bySeat = new Map<number, HarnessClient>();
        for (const [i, client] of clients.entries()) {
          const ack = await client.send('room.join', mahjongJoinPayload(roomCode, 'xlch'));
          if (ack.code !== ErrCode.OK) throw new ConformanceError(`${client.label} 金币 room.join code=${ack.code}`);
          bySeat.set(Number(ack.data?.seat ?? i), client);
        }
        const deals: MahjongPlayerView[] = [];
        for (const client of clients) deals.push((await waitDealOrResync(client)).payload as MahjongPlayerView);
        checks.eq(deals[0]?.variant, 'xlch', `⑥ 第 ${attempt} 局金币 deal variant=xlch`);

        // 结算前把四座（全部是真人）清零 ⇒ 任何支付都全额截断（D12b 构造）。
        const drainedSeats: number[] = [];
        for (const [seat, client] of bySeat.entries()) {
          const balance = await adminBalance(admin, client.user.id);
          if (balance > 0) {
            await adminAdjust(admin, client.user.id, -balance, AID(`gold-drain-${attempt}-${seat}`));
          }
          drainedSeats.push(seat);
        }
        checks.eq(drainedSeats.length, 4, `⑥ 第 ${attempt} 局四座余额通道已清零（${drainedSeats.join(',')}）`);

        const room: MahjongRoom = {
          roomCode,
          clients,
          bySeat,
          deals,
          matched: matched.map((m) => m.payload),
          playerCount: 4,
          variant: 'xlch',
        };
        const out = await driveXlchGame(room, { label: `金币第 ${attempt} 局`, timeoutMs: GOLD_DRIVE_TIMEOUT_MS });
        const settlement = out.settlement;
        // T35 复审 C1：`version` 在**信封**（`game.balances` 的 payload 无 version）——
        // 保留整条消息，照 slice-18 的 `balancesMsgs[0].version` 先例比版本。
        let balancesMsg: any;
        for (let i = 0; i < 100 && balancesMsg === undefined; i += 1) {
          for (const client of clients) {
            const msg = client.last('game.balances');
            if (msg) {
              balancesMsg = msg;
              break;
            }
          }
          if (balancesMsg === undefined) await sleep(100);
        }
        if (balancesMsg === undefined) throw new ConformanceError(`⑥ 第 ${attempt} 局结算后 10s 内未收到 game.balances`);

        const hasPayment = ((out.settlement?.events as unknown[])?.length ?? 0) > 0;
        if (!hasPayment) {
          lastGoldFailure = `第 ${attempt} 局零支付事件（endReason=${String(out.finished.payload?.endReason)}）`;
          info(`⑥ ${lastGoldFailure}——重开一局构造截断场景（§4.9.2 第 7 条预算内）`);
          continue; // finally 关闭本轮客户端并等待 per-IP 名额释放
        }
        goldEvidence = { room, out, settlement, balancesMsg };
      } finally {
        // 每轮（成功/重试/异常）都关本轮 4 个真人客户端（记录只靠 token）并释放 per-IP
        // WS 名额（网关限 5；真栈首轮就是金币第 4 连被 10006 拒）。
        await closeClientsAndSettle(clients);
      }
    }
    if (goldEvidence === null) {
      throw new ConformanceError(`${GOLD_GAME_ATTEMPTS} 次金币局均无支付事件，无法构造 writtenOff（${lastGoldFailure}）`);
    }

    {
      const { room, out, settlement, balancesMsg } = goldEvidence;
      const balances = balancesMsg.payload;
      checks.eq(out.finished.payload?.variant, 'xlch', '⑥ 金币主局 game.finished.variant=xlch');
      checks.eq(settlement?.variant, 'xlch', '⑥ 金币主局 settlement.variant=xlch');
      const endReason = String(out.finished.payload?.endReason);
      checks.that(
        endReason === 'wallEmptyWithHu' || endReason === 'wallEmpty',
        `⑥ 金币主局 endReason ∈ {wallEmptyWithHu,wallEmpty}（实测 ${endReason}）`,
      );
      checks.eq(
        (settlement?.writtenOff as unknown[])?.length ?? -1,
        0,
        '⑥ 规则级 MahjongSettlementResult.writtenOff 保持空（D5：明细只走 game.balances）',
      );
      const scoreSum = (settlement?.scoreChanges as Array<{ delta: number }>).reduce((a, c) => a + c.delta, 0);
      checks.eq(scoreSum, 0, '⑥ 金币主局规则级 scoreChanges 零和');

      const balanceList = (balances?.balances as Array<{ seat: number; balance: number }>) ?? [];
      checks.eq(balanceList.length, 4, '⑥ game.balances 恰 4 座（麻将金币场）');
      checks.eq(balanceList.map((b) => b.seat).join(','), '0,1,2,3', '⑥ game.balances 座位升序 0..3');
      checks.eq(balances?.gameType, 'mahjong', '⑥ game.balances.gameType=mahjong');
      checks.eq(balances?.playerCount, 4, '⑥ game.balances.playerCount=4');
      // T35 复审 C1：版本在**信封**上（payload 无 version）——由纯函数做整条消息对整条消息比。
      const settlementEnvelope = room.clients[0]!.last('game.settlement');
      checks.that(
        balancesEnvelopeMatchesSettlement(balancesMsg, settlementEnvelope),
        `⑥ game.balances 信封 version = game.settlement 信封 version（balances=${String(balancesMsg?.version)}，settlement=${String(settlementEnvelope?.version)}）`,
      );
      checks.that(
        balanceList.every((b) => b.balance === 0),
        `⑥ 四座结算时刻余额均为 0（清零构造生效；实测 ${JSON.stringify(balanceList)}）`,
      );

      const expected = expectedWrittenOffAtZeroBalances(
        settlement?.events as MahjongScoreEvent[],
        (settlement?.burn as Array<{ seat: number; amount: number }>) ?? [],
      );
      const actual = (balances?.writtenOff as ExpectedWrittenOff[] | undefined) ?? [];
      checks.that(
        JSON.stringify(actual) === JSON.stringify(expected),
        `⑥ game.balances.writtenOff 与事件账推导逐座精确一致（actual=${JSON.stringify(actual)}，expected=${JSON.stringify(expected)}）`,
      );
      checks.that(
        expected.some((w) => w.reason === 'insufficientBalance'),
        `⑥ 截断场景非空：至少一笔 insufficientBalance（本局事件 ${((settlement?.events as unknown[] | undefined) ?? []).length} 条）`,
      );
      const insufficientTotal = expected
        .filter((w) => w.reason === 'insufficientBalance')
        .reduce((a, w) => a + w.amount, 0);
      checks.that(insufficientTotal > 0, `⑥ insufficientBalance 总额 > 0（${insufficientTotal}）`);
    }

    // 金币记录（主局 4 座全是真人 —— 逐人核对）。
    step('⑦ 金币主局记录：4 人 variant=xlch、won/huHistory/delta 逐座一致');
    {
      const { room, out, settlement } = goldEvidence;
      const settlementSeat = new Map<number, number>(
        (settlement.scoreChanges as Array<{ seat: number; delta: number }>).map((c) => [c.seat, c.delta]),
      );
      for (const client of room.clients) {
        const record = await waitMahjongRecord(client.user.accessToken, room.roomCode);
        const seat = record.ownSeat;
        const own = record.seats.find((s) => s.seat === seat);
        const expectedHu = huCountForSeat(out.finalViews, seat);
        checks.eq(record.mode, 'gold', `⑦ seat ${seat} 记录 mode=gold`);
        checks.eq(record.variant, 'xlch', `⑦ seat ${seat} 记录 variant=xlch`);
        checks.eq(own?.huHistory.length ?? -1, expectedHu, `⑦ seat ${seat} huHistory 条数 = huInfos 条数`);
        checks.eq(own?.won, expectedHu > 0, `⑦ seat ${seat} won = 胡过`);
        checks.eq(own?.delta, settlementSeat.get(seat), `⑦ seat ${seat} 记录 delta = 结算 scoreChanges`);
      }
    }

    // ══════════════════════════════════════════════════════════════════════
    // ⑧ 真库风控行：合成记录 + 4 行玩家行 → 胜率 SQL 原文 → 真库 JSON_CONTAINS 语义
    // ══════════════════════════════════════════════════════════════════════
    step('⑧ 真库风控行：won=1&&score<=0 不计胜；burn 含该座&&score>0 不计胜；真 MySQL JSON_CONTAINS 语义');
    {
      const users = [
        await registerUser(95), // seat 0: 胡过但净负
        await registerUser(96), // seat 1: 正分但花猪（burn 含该座）
        await registerUser(97), // seat 2: 正对照（正分且不在 burn）
        await registerUser(98), // seat 3: 零分对照
      ];
      const now = Date.now();
      const roomCode = `S38RISK${RUN_TAG}`.slice(0, 32);
      const hand27 = '0'.repeat(27);
      // burn 的形状与真实结算一致（seat/amount/reason 三键）；JSON_CONTAINS 的部分对象语义
      // 只匹配 seat 键 —— 这正是本步要验的真库行为。
      const burnJson = JSON.stringify([{ seat: 1, amount: 10, reason: 'flowerPig' }]);
      let cleanedId: string | null = null;
      try {
        mysqlExec(
          'INSERT INTO `game_records_mahjong` ' +
            '(`room_code`,`game_version`,`mode`,`game_type`,`player_count`,`base_score`,`dealer_seat`,`end_reason`,' +
            '`liuju`,`winner_seats`,`huazhu_seats`,`fan_details`,`events`,`burn`,`rake_total`,`started_at`,`ended_at`,`variant`) VALUES ' +
            `('${roomCode}',1,'random','mahjong',4,15,0,'wallEmptyWithHu',0,'[0]','[]','[]','[]','${burnJson}',0,${now},${now},'xlch')`,
        );
        const recordId = mysqlText(
          `SELECT id FROM game_records_mahjong WHERE room_code='${roomCode}' AND game_version=1`,
        ).trim();
        riskRecordId = recordId;
        checks.that(/^\d+$/.test(recordId), `⑧ 合成记录已落库（record_id=${recordId}）`);
        mysqlExec(
          'INSERT INTO `game_record_players_mahjong` ' +
            '(`record_id`,`seat`,`user_id`,`is_robot`,`nickname`,`hand`,`melds`,`discards`,`lack_suit`,`is_out`,`score_change`,`money_delta`,`won`,`hu_history`,`ended_at`) VALUES ' +
            `(${recordId},0,'${users[0]!.id}',0,'s38a','${hand27}','[]','[]',NULL,0,-10,NULL,1,'[]',${now}),` +
            `(${recordId},1,'${users[1]!.id}',0,'s38b','${hand27}','[]','[]',NULL,0,30,NULL,1,'[]',${now}),` +
            `(${recordId},2,'${users[2]!.id}',0,'s38c','${hand27}','[]','[]',NULL,0,20,NULL,1,'[]',${now}),` +
            `(${recordId},3,'${users[3]!.id}',0,'s38d','${hand27}','[]','[]',NULL,0,0,NULL,0,'[]',${now})`,
        );
        checks.eq(
          mysqlNum(`SELECT COUNT(*) FROM game_record_players_mahjong WHERE record_id=${recordId}`),
          4,
          '⑧ 合成玩家行恰 4 行',
        );
        // JSON_CONTAINS 部分对象语义（正/负对照）：burn 对象多两个键也必须按 seat 命中。
        checks.eq(
          mysqlNum(`SELECT JSON_CONTAINS('${burnJson}', JSON_OBJECT('seat', 1))`),
          1,
          '⑧ 真库 JSON_CONTAINS：burn 对象含额外键仍按 seat=1 命中（部分对象语义）',
        );
        checks.eq(
          mysqlNum(`SELECT JSON_CONTAINS('${burnJson}', JSON_OBJECT('seat', 2))`),
          0,
          '⑧ 真库 JSON_CONTAINS 负对照：seat=2 不命中',
        );

        const ids = users.map((u) => `'${u.id}'`).join(',');
        const aggregated = mysqlText(
          `SELECT GROUP_CONCAT(CONCAT(user_id, ':', games, ':', wins) ORDER BY user_id SEPARATOR '|') FROM (${RISK_WIN_RATE_MAHJONG_SQL_MIRROR}) t WHERE user_id IN (${ids})`,
        );
        const stat = new Map<string, { games: number; wins: number }>();
        for (const part of aggregated.split('|')) {
          const [id, games, wins] = part.split(':');
          if (id !== undefined && games !== undefined && wins !== undefined) {
            stat.set(id, { games: Number(games), wins: Number(wins) });
          }
        }
        const winsOf = (user: HarnessUser): number => stat.get(user.id)?.wins ?? -1;
        const gamesOf = (user: HarnessUser): number => stat.get(user.id)?.games ?? -1;
        checks.eq(stat.size, 4, '⑧ 胜率 SQL 返回 4 个夹具账号');
        checks.eq(gamesOf(users[0]!), 1, '⑧ games 口径：胡过但净负者仍计 1 局');
        checks.eq(winsOf(users[0]!), 0, '⑧ won=1 且 score_change=-10 ⇒ 不计胜');
        checks.eq(winsOf(users[1]!), 0, '⑧ burn 含该座（JSON_CONTAINS 真库命中）且 score_change=+30 ⇒ 不计胜');
        checks.eq(winsOf(users[2]!), 1, '⑧ 正对照：score_change=+20 且不在 burn ⇒ 计胜');
        checks.eq(winsOf(users[3]!), 0, '⑧ 零分对照 ⇒ 不计胜');
      } finally {
        if (riskRecordId !== null) {
          cleanedId = riskRecordId;
          mysqlExec(`DELETE FROM game_record_players_mahjong WHERE record_id=${cleanedId}`);
          mysqlExec(`DELETE FROM game_records_mahjong WHERE id=${cleanedId}`);
          riskRecordId = null;
        }
      }
      if (cleanedId !== null) {
        checks.eq(
          mysqlNum(`SELECT COUNT(*) FROM game_records_mahjong WHERE id=${cleanedId}`),
          0,
          '⑧ 合成记录已清理（零残留）',
        );
      }
    }

    // ══════════════════════════════════════════════════════════════════════
    // ⑨ 收尾：整份配置 + 风控谓词还原 + 读数自证 + 队列零残留
    // ══════════════════════════════════════════════════════════════════════
    step('⑨ 收尾：23+2 键整份还原（新令牌）+ GET 逐键自证 + xlch 队列零残留');
    await restoreConfig(snapshot);
    restored = true;
    checks.eq(scanKeys('match:queue:*:mahjong:xlch:*').length, 0, '⑨ xlch 6 段队列键零残留');
    let xlchTickets = 0;
    for (const key of scanKeys('match:meta:*')) {
      if (redisText(['HGET', key, 'variant']) === 'xlch') xlchTickets += 1;
    }
    checks.eq(xlchTickets, 0, '⑨ xlch 票 meta 零残留');

    return { passed: checks.passed };
  } finally {
    closeAll();
    if (riskRecordId !== null) {
      // ⑧ 中途抛错时兜底清合成行（不影响原始结论）。
      try {
        mysqlExec(`DELETE FROM game_record_players_mahjong WHERE record_id=${riskRecordId}`);
        mysqlExec(`DELETE FROM game_records_mahjong WHERE id=${riskRecordId}`);
      } catch (err) {
        info(`⑧ 兜底清理失败（手动核对 record_id=${riskRecordId}）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (!restored) {
      try {
        await restoreConfig(snapshot);
      } catch (err) {
        info(`⑨ 兜底还原失败（手工核对 23+2 键）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
}

/** 还原整份快照（新令牌避开管理写桶）+ GET 读数自证。 */
async function restoreConfig(snapshot: Map<string, unknown>): Promise<void> {
  const admin = await adminLogin();
  const failures: string[] = [];
  for (const [key, value] of snapshot) {
    const res = await adminPutConfig(key, value, admin);
    if (res.body?.code !== ErrCode.OK) {
      failures.push(`PUT ${key}: HTTP ${res.status} ${JSON.stringify(res.body)}`);
    }
  }
  if (failures.length > 0) {
    throw new ConformanceError(`整份配置还原失败：${failures.join(' | ')}`);
  }
  const cfg = await readAdminConfig(admin);
  const mismatched: string[] = [];
  for (const [key, value] of snapshot) {
    const now = cfg.config[key]?.value;
    if (stableJson(now) !== stableJson(value)) {
      mismatched.push(`${key}: now=${JSON.stringify(now)} prev=${JSON.stringify(value)}`);
    }
  }
  if (mismatched.length > 0) {
    throw new ConformanceError(`整份配置还原后读数不符：${mismatched.join(' | ')}`);
  }
  info(`⑨ 整份配置已还原（${snapshot.size} 键，GET 读数逐键一致）`);
}
