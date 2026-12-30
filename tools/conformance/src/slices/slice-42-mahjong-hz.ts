/**
 * slice-42：红中麻将（xzdd_hz / xlch_hz）真栈最小链路。
 *
 * 覆盖：管理面配置快照 → 显式 PUT 两变体规则（xzdd_hz exchangeable=true 非默认 / xlch_hz 默认 false）
 * 与开关 → 两变体各 4 人免费匹配 → deal 视图（112 张/60 牌墙/换三张状态/规则快照具体 exchangeable 值）
 * → 驱动整局（换三张/定缺/结算零和/rulesPreset=chengdu_hz/exchangeResult 隔离）→ 34 位记录查询 → finally 还原配置。
 *
 * ⚠️ 本机无 Docker CLI 时真栈不跑；首次全序权威轮前需回填 baselines.json（与 slice-40/41 先例一致）。
 */
import {
  DEFAULT_CHENGDU_HZ_RULES_INPUT,
  ErrCode,
  type MahjongRulesConfig,
} from '@fight-the-landlord/protocol';
import {
  assertNoLeak,
  Checks,
  ConformanceError,
  exchangeResultIsolationViolations,
  info,
  sleep,
  step,
} from '../lib/assert';
import { adminGetConfig, adminLogin, adminPutConfig, getJson } from '../lib/http';
import { playMahjongToEnd, startMahjongRoom, type MahjongRoom } from '../lib/mahjong-driver';

const MASTER_KEY = 'game.mahjong.enabled';
const VARIANTS = ['xzdd_hz', 'xlch_hz'] as const;
const RISK_PREDICATE_KEYS = ['risk.predicate.sameIp', 'risk.predicate.sameDevice'] as const;

/** 规则夹具：每次深拷贝默认并只改 exchangeable，不修改冻结常量。 */
export function hzRulesInput(exchangeable: boolean): MahjongRulesConfig {
  const clone = JSON.parse(JSON.stringify(DEFAULT_CHENGDU_HZ_RULES_INPUT)) as MahjongRulesConfig;
  if (!clone.hz) throw new Error('DEFAULT_CHENGDU_HZ_RULES_INPUT 缺少 hz');
  clone.hz.hongzhong.exchangeable = exchangeable;
  return clone;
}

async function putOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(
      `管理面 PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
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

async function waitMahjongRecord(
  token: string,
  roomCode: string,
  timeoutMs = 15_000,
): Promise<MahjongRecordWire> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await getJson<{ items: MahjongRecordWire[] }>(
      '/api/records/mine?gameType=mahjong',
      token,
    );
    if (res.body?.code !== ErrCode.OK) {
      throw new ConformanceError(`麻将记录查询失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
    }
    const record = (res.body.data?.items ?? []).find((item) => item.roomCode === roomCode);
    if (record !== undefined) return record;
    if (Date.now() >= deadline) {
      throw new ConformanceError(`本局（${roomCode}）麻将记录 ${timeoutMs}ms 内不可查`);
    }
    await sleep(500);
  }
}

async function runVariant(
  checks: Checks,
  variant: (typeof VARIANTS)[number],
  expectedExchangeable: boolean,
  labelPrefix: string,
): Promise<void> {
  let room: MahjongRoom | null = null;
  try {
    step(`① ${variant} 免费匹配：4 人带 variant 入队，112 张/60 墙/换三张/规则快照`);
    room = await startMahjongRoom(labelPrefix, { variant });
    checks.eq(room.variant, variant, `${variant} driver 记录变体`);
    for (const [i, m] of room.matched.entries()) {
      checks.eq((m as { variant?: string }).variant, variant, `${variant} matched[${i}].variant`);
      checks.eq((m as { playerCount?: number }).playerCount, 4, `${variant} matched[${i}].playerCount = 4`);
    }
    for (const [i, view] of room.deals.entries()) {
      checks.eq(view.variant, variant, `${variant} deal[${i}].variant`);
      checks.eq(view.playerCount, 4, `${variant} deal[${i}].playerCount = 4`);
      checks.eq(view.state, 'exchange', `${variant} deal[${i}].state=exchange`);
      checks.eq(view.hand.length, 13, `${variant} deal[${i}] 手牌 13 张`);
      checks.eq(view.wallCount, 60, `${variant} deal[${i}] 牌墙 60 张`);
      const total = view.cardCounts.reduce((a, b) => a + b, 0);
      checks.eq(total, 52, `${variant} deal[${i}] 总手牌 52（4×13）`);
      const rules = view.mahjongRules as MahjongRulesConfig;
      checks.eq(rules.preset, 'chengdu_hz', `${variant} deal[${i}] preset=chengdu_hz`);
      checks.that(rules.hz !== undefined, `${variant} deal[${i}] 规则含 hz`);
      checks.eq(
        rules.hz?.hongzhong.exchangeable,
        expectedExchangeable,
        `${variant} deal[${i}] hz.hongzhong.exchangeable=${String(expectedExchangeable)}`,
      );
      assertNoLeak(view, `${variant} deal[${i}]`);
    }

    step(`② ${variant} 驱动整局：交换隔离/结算零和/rulesPreset=chengdu_hz`);
    const out = await playMahjongToEnd(room, {
      stepTimeoutMs: variant === 'xzdd_hz' ? 420_000 : 600_000,
    });
    checks.eq(out.lackViews.length, 4, `${variant} lack 阶段四座视图齐全`);
    checks.eq(out.exchangePicks.size, 4, `${variant} 四座均提交换三张`);
    const exchangeViolations = exchangeResultIsolationViolations({
      views: out.lackViews as unknown as Array<{
        seat: number;
        exchangeResult?: { direction?: unknown; myPick?: unknown };
      }>,
      submittedPicks: out.exchangePicks,
    });
    checks.eq(
      exchangeViolations.length,
      0,
      `${variant} exchangeResult 四座隔离/一致性违例=${exchangeViolations.join(',') || '0'}`,
    );
    const finishedPayload = (out.finished as { payload?: unknown })?.payload ?? out.finished;
    const endReason = (finishedPayload as { endReason?: string } | undefined)?.endReason;
    checks.that(
      endReason === 'threeWinners' || endReason === 'wallEmpty' || endReason === 'wallEmptyWithHu',
      `${variant} endReason ∈ {threeWinners,wallEmpty,wallEmptyWithHu}（实测 ${String(endReason)}）`,
    );
    checks.eq(out.settlement?.variant, variant, `${variant} settlement.variant`);
    checks.eq(out.settlement?.rulesPreset, 'chengdu_hz', `${variant} settlement.rulesPreset=chengdu_hz`);
    const deltas = (out.settlement?.scoreChanges ?? []) as Array<{ delta: number }>;
    const sum = deltas.reduce((acc, c) => acc + c.delta, 0);
    checks.eq(sum, 0, `${variant} 结算零和（Σdelta=${sum}）`);
    const settlementJson = JSON.stringify(out.settlement ?? null);
    checks.that(!settlementJson.includes('"exchangeResult"'), `${variant} 结算不含 exchangeResult`);
    checks.that(!settlementJson.includes('"myPick"'), `${variant} 结算不含 myPick`);
    checks.that(out.actions > 0, `${variant} 整局至少推进 1 步（实测 ${out.actions}）`);
    checks.that(
      out.finalViews.every((v) => !('exchangeResult' in (v as unknown as Record<string, unknown>))),
      `${variant} 终局视图不带 exchangeResult`,
    );

    step(`③ ${variant} 记录：GET /api/records/mine 34 位手牌、variant、无内部泄漏`);
    const token = room.clients[0]!.user.accessToken;
    const record = await waitMahjongRecord(token, room.roomCode);
    checks.eq(record.gameType, 'mahjong', `${variant} 记录 gameType=mahjong`);
    checks.eq(record.variant, variant, `${variant} 记录 variant=${variant}`);
    checks.eq(record.playerCount, 4, `${variant} 记录 playerCount=4`);
    checks.eq(record.seats.length, 4, `${variant} 记录 seats 恰 4 条`);
    checks.eq(record.ownHand?.length, 34, `${variant} 记录 ownHand 34 位`);
    checks.that(
      !('rngSeed' in (record as unknown as Record<string, unknown>)),
      `${variant} 记录不含 rngSeed`,
    );
    checks.that(
      record.seats.every((s) => !('hand' in s)),
      `${variant} 记录 seats 不含他人手牌`,
    );
    checks.that(
      record.seats.every((s) => !('finalHand' in s)),
      `${variant} 记录 seats 不含他人终局手牌`,
    );
    const recordJson = JSON.stringify(record);
    checks.that(!recordJson.includes('"exchangeResult"'), `${variant} 记录不含 exchangeResult`);
    checks.that(!recordJson.includes('"myPick"'), `${variant} 记录不含 myPick`);
  } finally {
    for (const client of room?.clients ?? []) client.close();
  }
}

export async function runSlice42(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  const admin = await adminLogin();
  const cfg = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
  const config = cfg.body?.data?.config ?? {};
  const boolKeys = [
    ...RISK_PREDICATE_KEYS,
    MASTER_KEY,
    ...VARIANTS.flatMap((v) => [
      `game.mahjong.${v}.enabled`,
      `game.mahjong.${v}.freeRoomEnabled`,
    ]),
  ];
  const ruleKeys = VARIANTS.map((v) => `game.mahjong.${v}.rules`);
  const prevBools = new Map<string, boolean>();
  for (const key of boolKeys) {
    const value = config[key]?.value;
    checks.that(typeof value === 'boolean', `管理面存在布尔键 ${key}`);
    prevBools.set(key, value === true);
  }
  const prevRules = new Map<string, unknown>();
  for (const key of ruleKeys) {
    const value = config[key]?.value;
    checks.that(
      typeof value === 'object' && value !== null,
      `管理面存在规则对象键 ${key}`,
    );
    prevRules.set(key, value);
  }
  let restored = false;
  const restore = async (): Promise<void> => {
    if (restored) return;
    restored = true;
    for (const [key, value] of prevBools) await putOrThrow(admin, key, value);
    for (const [key, value] of prevRules) await putOrThrow(admin, key, value);
    const after = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
    const afterCfg = after.body?.data?.config ?? {};
    for (const [key, value] of prevBools) {
      checks.eq(afterCfg[key]?.value, value, `还原后读数 ${key} = 快照原值`);
    }
    for (const [key, value] of prevRules) {
      checks.eq(
        JSON.stringify(afterCfg[key]?.value),
        JSON.stringify(value),
        `还原后读数 ${key} = 快照原值`,
      );
    }
    info(`hz 配置已按快照还原（${prevBools.size} 布尔 + ${prevRules.size} 规则键）`);
  };

  try {
    for (const key of RISK_PREDICATE_KEYS) await putOrThrow(admin, key, false);
    await putOrThrow(admin, `game.mahjong.${VARIANTS[0]}.rules`, hzRulesInput(true));
    await putOrThrow(admin, `game.mahjong.${VARIANTS[1]}.rules`, hzRulesInput(false));
    for (const variant of VARIANTS) {
      await putOrThrow(admin, `game.mahjong.${variant}.freeRoomEnabled`, true);
      await putOrThrow(admin, `game.mahjong.${variant}.enabled`, true);
    }
    await putOrThrow(admin, MASTER_KEY, true);
    await sleep(5000);

    await runVariant(checks, 'xzdd_hz', true, 'S42A');
    await runVariant(checks, 'xlch_hz', false, 'S42B');
  } finally {
    await restore();
  }
  return { passed: checks.passed };
}
