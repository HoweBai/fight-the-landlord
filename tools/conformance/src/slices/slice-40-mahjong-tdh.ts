/**
 * slice-40：广东推倒胡（variant='tdh'）真栈最小链路。
 *
 * 覆盖：管理面开启 tdh 键 → 4 人匹配（带 variant）/入座 → 开局视图（136 牌/84→83 墙/无缺门/无换三张）
 * → 独立 oracle 驱动整局到终局 → 结算（variant=tdh、零和、endReason=win|wallEmpty）→ 配置按快照还原。
 */
import { ErrCode } from '@fight-the-landlord/protocol';
import { assertNoLeak, Checks, ConformanceError, info, sleep, step } from '../lib/assert';
import { adminGetConfig, adminLogin, adminPutConfig } from '../lib/http';
import { playMahjongToEnd, startMahjongRoom } from '../lib/mahjong-driver';

const MASTER_KEY = 'game.mahjong.enabled';
const TDH_KEYS = ['game.mahjong.tdh.enabled', 'game.mahjong.tdh.freeRoomEnabled'] as const;

async function putOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(
      `管理面 PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
}

export async function runSlice40(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  const admin = await adminLogin();
  const cfg = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
  const config = cfg.body?.data?.config ?? {};
  const prev = new Map<string, boolean>();
  for (const key of [MASTER_KEY, ...TDH_KEYS]) {
    const value = config[key]?.value;
    checks.that(typeof value === 'boolean', `管理面存在 tdh 配置键 ${key}`);
    prev.set(key, value === true);
  }
  const prevSameIp = config['risk.predicate.sameIp']?.value === true;
  const prevSameDevice = config['risk.predicate.sameDevice']?.value === true;
  let restored = false;
  const restore = async (): Promise<void> => {
    if (restored) return;
    restored = true;
    await adminPutConfig('risk.predicate.sameIp', prevSameIp, admin);
    await adminPutConfig('risk.predicate.sameDevice', prevSameDevice, admin);
    for (const [key, value] of prev) await putOrThrow(admin, key, value);
    const after = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
    const afterCfg = after.body?.data?.config ?? {};
    for (const [key, value] of prev) {
      checks.eq(afterCfg[key]?.value, value, `还原后读数 ${key} = 快照原值`);
    }
    info(`tdh 配置已按快照还原（${prev.size} 键）`);
  };

  try {
    await putOrThrow(admin, 'risk.predicate.sameIp', false);
    await putOrThrow(admin, 'risk.predicate.sameDevice', false);
    await putOrThrow(admin, 'game.mahjong.tdh.freeRoomEnabled', true);
    await putOrThrow(admin, 'game.mahjong.tdh.enabled', true);
    await putOrThrow(admin, MASTER_KEY, true);
    await sleep(5000);

    step('① 免费匹配：4 人带 variant=tdh 入队，matched/deal 视图 136 牌口径');
    const room = await startMahjongRoom('S40', { variant: 'tdh' });
    checks.eq(room.variant, 'tdh', 'driver 记录变体 tdh');
    for (const [i, m] of room.matched.entries()) {
      checks.eq(m.variant, 'tdh', `room.matched[${i}].variant = tdh`);
      checks.eq((m as { playerCount?: number }).playerCount, 4, `room.matched[${i}].playerCount = 4`);
    }
    const deals = room.deals;
    for (const [i, view] of deals.entries()) {
      checks.eq(view.variant, 'tdh', `deal[${i}].variant = tdh`);
      checks.eq(view.playerCount, 4, `deal[${i}].playerCount = 4`);
      checks.eq(view.state, 'play', `deal[${i}].state = play（无换三张/定缺）`);
      checks.eq(view.wallCount, 83, `deal[${i}].wallCount = 83（136-52-1）`);
      checks.that(
        view.lackSuits.every((s) => s === null),
        `deal[${i}].lackSuits 全 null`,
      );
      const total = view.cardCounts.reduce((a, b) => a + b, 0);
      checks.eq(total, 53, `deal[${i}] 总手牌 53（庄家 14 + 其余 13）`);
      checks.that(
        view.mahjongRules.preset === 'tuidaohu' && view.mahjongRules.tdh !== undefined,
        `deal[${i}] 规则快照为 tuidaohu（含 tdh 轻开关）`,
      );
      assertNoLeak(view, `deal[${i}]`);
    }

    step('② 驱动整局到终局：endReason ∈ {win, wallEmpty}；结算 variant=tdh 且零和');
    const out = await playMahjongToEnd(room);
    const finishedPayload = (out.finished as any)?.payload ?? out.finished;
    checks.that(
      finishedPayload?.endReason === 'win' || finishedPayload?.endReason === 'wallEmpty',
      `game.finished.endReason ∈ {win, wallEmpty}（实测 ${String(finishedPayload?.endReason)}）`,
    );
    checks.eq(out.settlement?.variant, 'tdh', 'settlement.variant = tdh');
    const deltas = (out.settlement?.scoreChanges ?? []) as Array<{ delta: number }>;
    const sum = deltas.reduce((acc, c) => acc + c.delta, 0);
    checks.eq(sum, 0, `结算零和（Σdelta=${sum}）`);
    checks.eq(out.settlement?.rulesPreset, 'tuidaohu', 'settlement.rulesPreset = tuidaohu');
    checks.that(out.actions > 0, `整局至少推进 1 步（实测 ${out.actions}）`);
  } finally {
    await restore();
  }
  return { passed: checks.passed };
}
