/**
 * slice-44：二人斗地主竞技版（gameType='doudizhu' + playerCount=2）真栈最小链路。
 *
 * 覆盖：管理面 `game.doudizhu.twoPlayerEnabled` 存在；关闭态 2 人匹配 12012；
 * 开启后 2 人匹配/入座 → 视图 playerCount=2/每人 21 张/暗置地主牌 → 独立驱动整局到终局 →
 * 结算零和 → 记录查询（`gameType=doudizhu&playerCount=2`）playerCount=2、两座。
 * 配置 finally 按快照还原。
 *
 * 已知偏差：本机无 Docker 时不跑真栈；baselines.full 按 slice-40/41/42 先例先登记保守下限，
 * 权威轮实测后只允许上调。
 */
import { ErrCode } from '@fight-the-landlord/protocol';
import { assertNoLeak, Checks, ConformanceError, info, sleep, step } from '../lib/assert';
import { adminGetConfig, adminLogin, adminPutConfig, getJson, registerUser } from '../lib/http';
import { HarnessClient } from '../lib/client';
import { playFullGameToEnd, startFreshRoom, type FreshRoom } from '../lib/ddz-driver';

const TWO_PLAYER_KEY = 'game.doudizhu.twoPlayerEnabled';

async function putOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(
      `管理面 PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
}

export async function runSlice44(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  const admin = await adminLogin();
  const cfg = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
  const config = cfg.body?.data?.config ?? {};
  const rawPrev = config[TWO_PLAYER_KEY]?.value;
  checks.that(typeof rawPrev === 'boolean', `管理面存在 ${TWO_PLAYER_KEY}（快照=${JSON.stringify(rawPrev)}）`);
  const prev = rawPrev === true;
  const prevSameIp = config['risk.predicate.sameIp']?.value === true;
  const prevSameDevice = config['risk.predicate.sameDevice']?.value === true;
  let restored = false;
  const restore = async (): Promise<void> => {
    if (restored) return;
    restored = true;
    await adminPutConfig('risk.predicate.sameIp', prevSameIp, admin);
    await adminPutConfig('risk.predicate.sameDevice', prevSameDevice, admin);
    await putOrThrow(admin, TWO_PLAYER_KEY, prev);
    const after = await adminGetConfig<{ config: Record<string, { value: unknown }> }>(admin);
    checks.eq(
      after.body?.data?.config?.[TWO_PLAYER_KEY]?.value,
      prev,
      `还原后 ${TWO_PLAYER_KEY} = 快照原值`,
    );
    info(`ddz2 配置已按快照还原（${TWO_PLAYER_KEY}=${String(prev)}）`);
  };

  let room: FreshRoom | null = null;
  try {
    await putOrThrow(admin, 'risk.predicate.sameIp', false);
    await putOrThrow(admin, 'risk.predicate.sameDevice', false);

    step('① 配置闸：关闭态 2 人匹配 12012');
    await putOrThrow(admin, TWO_PLAYER_KEY, false);
    await sleep(5000);
    const negUser = await registerUser(141);
    const negClient = await HarnessClient.connect('S44NEG', negUser);
    try {
      const ack = await negClient.send('room.match', {
        mode: 'random',
        baseScore: 15,
        gameType: 'doudizhu',
        playerCount: 2,
      });
      checks.eq(ack.code, ErrCode.GAME_UNAVAILABLE, '关闭态 2 人匹配 ⇒ 12012');
    } finally {
      negClient.close();
    }

    step('② 开启 2 人闸 → 匹配/入座 → 21 张视图与 playerCount=2');
    await putOrThrow(admin, TWO_PLAYER_KEY, true);
    await sleep(5000);
    const started = await startFreshRoom('S44', { playerCount: 2 });
    room = started;
    checks.eq(started.matched?.[0]?.playerCount, 2, 'room.matched playerCount=2');
    checks.eq(started.deals.length, 2, '两个客户端各收到 game.deal');
    for (const [i, view] of started.deals.entries()) {
      const v = view as unknown as { playerCount?: number; hand?: unknown[]; bottomCards?: unknown };
      checks.eq(v.playerCount, 2, `deal[${i}] playerCount=2`);
      checks.eq(view.hand?.length, 21, `deal[${i}] 手牌 21 张`);
      checks.eq(v.bottomCards ?? null, null, `deal[${i}] 叫抢阶段地主牌暗置`);
      assertNoLeak(view, `deal[${i}]`);
    }

    step('③ 驱动整局到终局（独立 oracle）');
    const out = await playFullGameToEnd(started, 'S44 二人斗地主');
    checks.that(out.winner === 'landlord' || out.winner === 'farmer', `终局 winner=${String(out.winner)}`);
    checks.that(out.humanActions > 0, `整局至少推进 1 步（实测 ${out.humanActions}）`);

    step('④ 记录查询：gameType=doudizhu&playerCount=2');
    const token = started.clients[0]!.user.accessToken;
    let rec: any = null;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && rec === null) {
      const page = await getJson<any>(
        '/api/records/mine?gameType=doudizhu&playerCount=2',
        token,
      );
      if (page.body?.code === ErrCode.OK) {
        rec =
          (page.body?.data?.items ?? []).find((r: any) => r.roomCode === started.roomCode) ?? null;
      }
      if (rec === null) await sleep(500);
    }
    checks.that(rec !== null, '2 人斗地主记录可查（GET /api/records/mine?gameType=doudizhu&playerCount=2）');
    if (rec !== null) {
      checks.eq(rec.playerCount, 2, '记录 playerCount=2');
      checks.eq(rec.players?.length, 2, '记录恰 2 座');
    }
  } finally {
    if (room !== null) {
      for (const c of room.clients) c.close();
    }
    await restore();
  }
  return { passed: checks.passed };
}
