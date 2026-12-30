/**
 * slice-41：山西麻将（variant='sx'）真栈最小链路。
 *
 * 覆盖：管理面开启 sx 键 → 4 人匹配（带 variant）/入座 → 开局视图（136 牌/84→83 墙/无缺门/无换三张/规则快照 shanxi）
 * → 独立 oracle 驱动整局到终局 → 结算（variant=sx、规则 shanxi、零和、endReason=win|wallEmpty）→ 配置按快照还原。
 */
import { DEFAULT_SHANXI_RULES_INPUT, ErrCode, parseConfigValue } from '@fight-the-landlord/protocol';
import { assertNoLeak, Checks, ConformanceError, info, sleep, step } from '../lib/assert';
import { adminGetConfig, adminLogin, adminPutConfig } from '../lib/http';
import { playMahjongToEnd, startMahjongRoom } from '../lib/mahjong-driver';

const MASTER_KEY = 'game.mahjong.enabled';
const SX_RULES_KEY = 'game.mahjong.sx.rules';
const SX_KEYS = ['game.mahjong.sx.enabled', 'game.mahjong.sx.freeRoomEnabled'] as const;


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

async function putOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(
      `管理面 PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
}

export async function runSlice41(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  const admin = await adminLogin();
  const cfg = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
  const config = cfg.body?.data?.config ?? {};
  const prev = new Map<string, boolean>();
  for (const key of [MASTER_KEY, ...SX_KEYS]) {
    const value = config[key]?.value;
    checks.that(typeof value === 'boolean', `管理面存在 sx 配置键 ${key}`);
    prev.set(key, value === true);
  }
  const prevSameIp = config['risk.predicate.sameIp']?.value === true;
  const prevSameDevice = config['risk.predicate.sameDevice']?.value === true;
  const prevRules = config[SX_RULES_KEY]?.value;
  checks.that(
    typeof prevRules === 'object' && prevRules !== null,
    '管理面存在 sx 规则键（对象）',
  );
  let restored = false;
  const restore = async (): Promise<void> => {
    if (restored) return;
    restored = true;
    await adminPutConfig('risk.predicate.sameIp', prevSameIp, admin);
    await adminPutConfig('risk.predicate.sameDevice', prevSameDevice, admin);
    for (const [key, value] of prev) await putOrThrow(admin, key, value);
    if (prevRules !== undefined) await putOrThrow(admin, SX_RULES_KEY, prevRules);
    const after = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
    const afterCfg = after.body?.data?.config ?? {};
    for (const [key, value] of prev) {
      checks.eq(afterCfg[key]?.value, value, `还原后读数 ${key} = 快照原值`);
    }
    if (prevRules !== undefined) {
      // admin PUT 会把稀疏输入规范化为完整 MahjongRulesConfig（parseConfigValue 口径），
      // 因此还原比对的是「规范化后的快照原值」而不是原始稀疏 JSON 字符串。
      checks.eq(
        canonicalJson(afterCfg[SX_RULES_KEY]?.value),
        canonicalJson(parseConfigValue(SX_RULES_KEY, prevRules)),
        '还原后读数 game.mahjong.sx.rules = 规范化快照原值',
      );
    }
    info(`sx 配置已按快照还原（${prev.size + 1} 键）`);
  };

  try {
    await putOrThrow(admin, 'risk.predicate.sameIp', false);
    await putOrThrow(admin, 'risk.predicate.sameDevice', false);
    await putOrThrow(admin, SX_RULES_KEY, DEFAULT_SHANXI_RULES_INPUT);
    await putOrThrow(admin, 'game.mahjong.sx.freeRoomEnabled', true);
    await putOrThrow(admin, 'game.mahjong.sx.enabled', true);
    await putOrThrow(admin, MASTER_KEY, true);
    await sleep(5000);

    step('① 免费匹配：4 人带 variant=sx 入队，matched/deal 视图 136 牌与规则快照口径');
    const room = await startMahjongRoom('S41', { variant: 'sx' });
    checks.eq(room.variant, 'sx', 'driver 记录变体 sx');
    for (const [i, m] of room.matched.entries()) {
      checks.eq(m.variant, 'sx', `room.matched[${i}].variant = sx`);
      checks.eq((m as { playerCount?: number }).playerCount, 4, `room.matched[${i}].playerCount = 4`);
    }
    const deals = room.deals;
    for (const [i, view] of deals.entries()) {
      checks.eq(view.variant, 'sx', `deal[${i}].variant = sx`);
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
        view.mahjongRules.preset === 'shanxi' &&
          view.mahjongRules.sx !== undefined &&
          view.mahjongRules.sx.tingMode === 'none',
        `deal[${i}] 规则快照为 shanxi 中性默认（含 sx 统一配置）`,
      );
      checks.that(
        Array.isArray(view.declaredTing) && view.declaredTing.every((b) => b === false),
        `deal[${i}].declaredTing 全 false`,
      );
      assertNoLeak(view, `deal[${i}]`);
    }

    step('② 驱动整局到终局：endReason ∈ {win, wallEmpty}；结算 variant=sx/rulesPreset=shanxi 且零和');
    const out = await playMahjongToEnd(room);
    const finishedPayload = (out.finished as any)?.payload ?? out.finished;
    checks.that(
      finishedPayload?.endReason === 'win' || finishedPayload?.endReason === 'wallEmpty',
      `game.finished.endReason ∈ {win, wallEmpty}（实测 ${String(finishedPayload?.endReason)}）`,
    );
    checks.eq(out.settlement?.variant, 'sx', 'settlement.variant = sx');
    const deltas = (out.settlement?.scoreChanges ?? []) as Array<{ delta: number }>;
    const sum = deltas.reduce((acc, c) => acc + c.delta, 0);
    checks.eq(sum, 0, `结算零和（Σdelta=${sum}）`);
    checks.eq(out.settlement?.rulesPreset, 'shanxi', 'settlement.rulesPreset = shanxi');
    checks.that(out.actions > 0, `整局至少推进 1 步（实测 ${out.actions}）`);
  } finally {
    await restore();
  }
  return { passed: checks.passed };
}
