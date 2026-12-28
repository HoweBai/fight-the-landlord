/**
 * slice-36：四川麻将全链路（T12 / spec §7）。
 *
 * 覆盖：管理面开启 → 4 人匹配/开局视图（13 张/牌墙/activeSeats/无泄漏）→ 换三张/定缺/
 * 出牌/claim 主路径（独立 oracle）→ 断线重连 → 终局（finished mahjong）→ 结算
 * （4 座零和/事件账）→ 记录（`gameType=mahjong` 双表、只给本人初始手牌）。
 *
 * ⚠️ 前置：本切片经管理面开启域总闸 `game.mahjong.enabled` + xzdd 变体开关
 *    `game.mahjong.xzdd.enabled` + xzdd 免费场 `game.mahjong.xzdd.freeRoomEnabled`
 *    （迁移种子：xzdd=true / 其余 false）。收尾 finally 按**快照原值**逐键还原并 GET 自证
 *    （不得硬编码 false —— 种子 xzdd.enabled=true 会被反向污染）；残留会污染后续手工复跑。
 * ⚠️ 独立 oracle：`mahjong-driver` 不 import shared 规则，只读视图字段。
 */
import { ErrCode } from '@fight-the-landlord/protocol';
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
import {
  currentMahjongView,
  playMahjongToEnd,
  reconnectMahjongSeat,
  startMahjongRoom,
} from '../lib/mahjong-driver';

/** 域总闸（两变体共用；2026-12-05 拆变体后保留的唯一旧键）。 */
const MAHJONG_ENABLED_KEY = 'game.mahjong.enabled';
/** xzdd 变体开关（本片走 xzdd 匹配：驱动不带 variant）。 */
const MAHJONG_XZDD_ENABLED_KEY = 'game.mahjong.xzdd.enabled';
/** xzdd 免费场开关（拆变体后的新键；旧共用 `game.mahjong.freeRoomEnabled` 已被迁移删除）。 */
const MAHJONG_XZDD_FREE_KEY = 'game.mahjong.xzdd.freeRoomEnabled';

async function putOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(`管理面 PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
}

/** 管理面读一个布尔的原始快照值（缺键/非布尔 ⇒ 直接红：迁移没跑或键被删）。 */
function snapshotBool(
  checks: Checks,
  config: Record<string, { value: unknown }>,
  key: string,
): boolean {
  const value = config[key]?.value;
  checks.that(
    typeof value === 'boolean',
    `迁移后管理面有布尔键 ${key}（快照原值=${JSON.stringify(value)}）`,
  );
  return value as boolean;
}

/** PUT 还原一个布尔键；失败抛（管理面 400/10001 都算还原失败）。 */
async function restoreBool(
  checks: Checks,
  admin: string,
  key: string,
  value: boolean,
): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(
      `还原 ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  checks.ok(`已还原 ${key}=${JSON.stringify(value)}`);
}

/**
 * 开启麻将（域总闸 + xzdd 变体开关 + xzdd 免费场），用一次 `sleep` 等配置广播 + 扫描器
 * 周期生效；返回收尾还原函数（**按快照原值**还原，不硬编码 false）。
 *
 * 2026-12-05 两变体拆分：旧共用 `game.mahjong.freeRoomEnabled` 已被迁移删除 ⇒ xzdd 路径
 * 改写 `game.mahjong.xzdd.*`。迁移种子 `xzdd.enabled=true`，硬编码 false 会把种子反向污染。
 */
async function enableMahjong(checks: Checks): Promise<{ disable: () => Promise<void> }> {
  const admin = await adminLogin();
  /**
   * 风险谓词：种子默认 false，但测试服可能被其他片/人工改开（sameIp/sameDevice 开时
   * 同机 4 个 conformance 账号无法成桌）。本片显式保存原值、临时关闭，收尾还原。
   * 麻将三键同理：保存原值、临时全开，收尾按原值还原并 GET 自证。
   */
  const cfg = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
  const config = cfg.body?.data?.config ?? {};
  const prevPredicates = {
    sameIp: config['risk.predicate.sameIp']?.value === true,
    sameDevice: config['risk.predicate.sameDevice']?.value === true,
  };
  const prevMahjong = new Map<string, boolean>([
    [MAHJONG_ENABLED_KEY, snapshotBool(checks, config, MAHJONG_ENABLED_KEY)],
    [MAHJONG_XZDD_ENABLED_KEY, snapshotBool(checks, config, MAHJONG_XZDD_ENABLED_KEY)],
    [MAHJONG_XZDD_FREE_KEY, snapshotBool(checks, config, MAHJONG_XZDD_FREE_KEY)],
  ]);
  await putOrThrow(admin, 'risk.predicate.sameIp', false);
  await putOrThrow(admin, 'risk.predicate.sameDevice', false);
  await putOrThrow(admin, MAHJONG_XZDD_FREE_KEY, true);
  await putOrThrow(admin, MAHJONG_XZDD_ENABLED_KEY, true);
  await putOrThrow(admin, MAHJONG_ENABLED_KEY, true);

  // 配置广播 + 匹配扫描器各 5s 一轮：等一个完整周期再入队（不造探针票，避免第 5 张票干扰匹配）。
  await sleep(5000);
  info('麻将开关已开启（master enabled + xzdd.enabled + xzdd.freeRoomEnabled）');

  return {
    disable: async () => {
      // 先还原风险谓词（与本片开关互不依赖；即使下面失败也要还原）。
      await adminPutConfig('risk.predicate.sameIp', prevPredicates.sameIp, admin);
      await adminPutConfig('risk.predicate.sameDevice', prevPredicates.sameDevice, admin);
      // 按**快照原值**逐键还原（迁移种子 xzdd.enabled=true ⇒ 不得硬编码 false）。
      for (const [key, value] of prevMahjong) await restoreBool(checks, admin, key, value);
      // GET 自证：逐键读数必须与快照原值一致（PUT 的 code=0 不等于值已落对）。
      const afterCfg = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
      const after = afterCfg.body?.data?.config ?? {};
      for (const [key, value] of prevMahjong) {
        checks.eq(after[key]?.value, value, `还原后读数 ${key} = 快照原值`);
      }
      info(`麻将开关已按快照还原（${prevMahjong.size} 键，GET 读数逐键一致）`);
    },
  };
}

interface RecordSeatWire {
  seat: number;
  nickname?: string;
  isRobot?: boolean;
  melds: unknown[];
  discards: unknown[];
  lackSuit: number | null;
  isOut: boolean;
  fan?: number;
  delta: number;
}

interface MahjongRecordWire {
  roomCode: string;
  endedAt: number;
  gameType: string;
  mode: string;
  playerCount: number;
  dealerSeat: number;
  ownSeat: number;
  ownHand?: string;
  seats: RecordSeatWire[];
}

export async function runSlice36(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  const setup = await enableMahjong(checks);
  let room: Awaited<ReturnType<typeof startMahjongRoom>> | null = null;
  try {
    step('① 匹配/开局：4 人、13 张、牌墙 56、activeSeats 四人、无内部字段');
    room = await startMahjongRoom('S36');
    checks.eq(room.matched[0]?.gameType, 'mahjong', 'room.matched 带 gameType=mahjong');
    checks.eq(room.matched[0]?.playerCount, 4, 'room.matched 带 playerCount=4');
    for (const [i, view] of room.deals.entries()) {
      checks.eq(view.gameType, 'mahjong', `deal[${i}] gameType=mahjong`);
      checks.eq(view.playerCount, 4, `deal[${i}] playerCount=4`);
      checks.eq(view.hand.length, 13, `deal[${i}] 手牌 13 张`);
      checks.eq(view.wallCount, 56, `deal[${i}] 牌墙 56 张`);
      checks.eq(view.cardCounts.length, 4, `deal[${i}] cardCounts 长度=4`);
      checks.eq(view.activeSeats.length, 4, `deal[${i}] 换三张窗口 4 人同时待决策`);
      checks.eq(view.state, 'exchange', `deal[${i}] 默认成都规则进入换三张`);
      checks.that(view.lackSuits.every((s) => s === null), `deal[${i}] 尚未定缺`);
      checks.that(view.melds.length === 4 && view.discards.length === 4, `deal[${i}] 副露/弃牌按 4 座`);
      checks.that(!('wall' in (view as unknown as Record<string, unknown>)), `deal[${i}] 不下发牌墙本体`);
      checks.that(
        !('exchangeResult' in (view as unknown as Record<string, unknown>)),
        `deal[${i}] 换三张前不带 exchangeResult`,
      );
      assertNoLeak(view, `deal[${i}]`);
    }

    step('② 断线重连：换三张阶段同一账号回桌，ack 快照可用');
    const reconnected = await reconnectMahjongSeat(room, 1);
    const reView = currentMahjongView(reconnected);
    checks.that(reView !== undefined, '重连后拿到麻将视图');
    checks.eq(reView?.gameType, 'mahjong', '重连视图 gameType=mahjong');
    checks.eq(reView?.seat, 1, '重连视图 seat=1');
    checks.eq(reView?.hand.length, 13, '重连后手牌仍 13 张');
    checks.that(reView !== undefined && !('wall' in (reView as unknown as Record<string, unknown>)), '重连视图不下发牌墙');

    step('③ 驱动整局：换三张 → 定缺 → 出牌/claim → 终局');
    const out = await playMahjongToEnd(room);
    checks.atLeast(out.actions, 20, '整局动作数');
    checks.atLeast(out.mustDiscardSeen, 1, '整局至少观察到一次非 null mustDiscardSuit');
    const exchangeViolations = exchangeResultIsolationViolations({
      views: out.lackViews as unknown as Array<{
        seat: number;
        state?: string;
        exchangeResult?: { direction?: unknown; myPick?: unknown };
        [key: string]: unknown;
      }>,
      submittedPicks: out.exchangePicks,
    });
    checks.that(
      exchangeViolations.length === 0,
      `exchangeResult 四座隔离/一致性违例：${exchangeViolations.join(' | ') || '0'}`,
    );
    checks.that(
      out.finalViews.every(
        (view) => !('exchangeResult' in (view as unknown as Record<string, unknown>)),
      ),
      '终局视图不带 exchangeResult（离开 lack 即消失）',
    );
    const finished = out.finished;
    checks.eq(finished.payload?.gameType, 'mahjong', 'game.finished.gameType=mahjong');
    checks.that(Array.isArray(finished.payload?.winnerSeats), 'game.finished.winnerSeats 是数组');
    checks.that(
      finished.payload?.endReason === 'threeWinners' ||
        finished.payload?.endReason === 'wallEmpty' ||
        // 血流 T35（spec §4.9.2 第 6 条）：默认成都规则下不出现；合法集补上以便与
        // slice-38 的 `wallEmptyWithHu` 分支共用同一口径（不弱化：仍只允许墙空/三家胡）。
        finished.payload?.endReason === 'wallEmptyWithHu',
      'game.finished.endReason ∈ {threeWinners,wallEmpty,wallEmptyWithHu}',
    );
    checks.that(Array.isArray(finished.payload?.huazhuSeats), 'game.finished.huazhuSeats 是数组');

    step('④ 结算：4 座零和 + 事件账 + burn/rake 形状');
    const settlement = out.settlement;
    checks.eq(settlement.gameType, 'mahjong', 'settlement.gameType=mahjong');
    checks.eq(settlement.playerCount, 4, 'settlement.playerCount=4');
    checks.that(Array.isArray(settlement.scoreChanges) && settlement.scoreChanges.length === 4, 'scoreChanges 恰 4 座');
    const sum = (settlement.scoreChanges as Array<{ delta: number }>).reduce((a, c) => a + c.delta, 0);
    checks.eq(sum, 0, 'scoreChanges 零和');
    // 荒庄且四家均听牌时事件账可以为空（不强行造杠/胡）；只验证形状。
    checks.that(Array.isArray(settlement.events), 'settlement.events 是数组事件账');
    checks.that(Array.isArray(settlement.burn), 'settlement.burn 是数组');
    checks.that(typeof settlement.rakeTotal === 'number' && settlement.rakeTotal >= 0, 'rakeTotal 非负数字');
    checks.that(Array.isArray(settlement.writtenOff), 'settlement.writtenOff 是数组');
    const settlementJson = JSON.stringify(settlement ?? null);
    checks.that(!settlementJson.includes('"exchangeResult"'), '结算不含 exchangeResult');
    checks.that(!settlementJson.includes('"myPick"'), '结算不含 myPick');

    step('⑤ 记录：GET /api/records/mine?gameType=mahjong 双表可读、不泄漏他人手牌');
    const token = room.clients[0]!.user.accessToken;
    let record: MahjongRecordWire | undefined;
    const recordDeadline = Date.now() + 15_000;
    while (record === undefined && Date.now() < recordDeadline) {
      const res = await getJson<{ items: MahjongRecordWire[] }>(
        '/api/records/mine?gameType=mahjong',
        token,
      );
      if (res.body?.code !== ErrCode.OK) {
        throw new ConformanceError(`麻将记录查询失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
      }
      record = res.body.data?.items.find((item) => item.roomCode === room!.roomCode);
      if (record === undefined) await sleep(500);
    }
    checks.that(record !== undefined, '本局麻将记录可在 15s 内查到');
    if (record !== undefined) {
      checks.eq(record.gameType, 'mahjong', '记录 gameType=mahjong');
      checks.eq(record.playerCount, 4, '记录 playerCount=4');
      checks.eq(record.seats.length, 4, '记录 seats 恰 4 条');
      checks.eq(record.ownHand?.length, 27, '记录只给自己的 27 位初始手牌');
      checks.that(!('rngSeed' in (record as unknown as Record<string, unknown>)), '记录不含 rngSeed');
      checks.that(
        record.seats.every((s) => !('hand' in (s as unknown as Record<string, unknown>))),
        '记录 seats 不含他人手牌',
      );
      checks.that(
        record.seats.every((s) => !('finalHand' in (s as unknown as Record<string, unknown>))),
        '记录 seats 不含他人终局手牌',
      );
      const recordJson = JSON.stringify(record ?? null);
      checks.that(!recordJson.includes('"exchangeResult"'), '记录不含 exchangeResult');
      checks.that(!recordJson.includes('"myPick"'), '记录不含 myPick');
    }

    return { passed: checks.passed };
  } finally {
    for (const client of room?.clients ?? []) client.close();
    await setup.disable();
  }
}
