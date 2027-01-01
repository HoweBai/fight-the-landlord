import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import { metricsRegistry } from '@fight-the-landlord/shared';
import { ErrCode } from '@fight-the-landlord/protocol';
import {
  AgentBindingsService,
  BIND_AGENT_SELECT_FOR_UPDATE_SQL,
} from '../src/agent/agent-bindings.service';
import type { AgentInviteService } from '../src/agent/agent-invite.service';
import type { AgentSettingsService } from '../src/agent/agent-settings.service';
import { hmacPhone } from '../src/agent/agent.util';

interface BindRow {
  agent_id: string;
  phone_hash: string;
  phone_masked: string;
  source: string;
  bound_at: Date;
}

function makeDb(
  initial: Record<string, BindRow> = {},
  agentStatus: string | { value: string } = 'active',
  opts: {
    codeStatus?: string;
    failBindingInsert?: boolean;
    /** 模拟 RR 快照盲：这些 owner 的幂等预检（普通 SELECT）看不到绑定；FOR UPDATE 当前读仍可见。 */
    snapshotBlindOwners?: string[];
  } = {},
) {
  const statusRef = typeof agentStatus === 'string' ? { value: agentStatus } : agentStatus;
  const codeStatus = { value: opts.codeStatus ?? 'active' };
  const bindings = new Map(Object.entries(initial));
  const history: Array<Record<string, unknown>> = [];
  const audit: Array<Record<string, unknown>> = [];
  const claimParams: unknown[][] = [];
  const manager = {
    query: async (sql: string, params?: unknown[]) => {
      const p = params ?? [];
      if (sql.includes('FROM `agent_accounts` WHERE `id`')) {
        return [{ status: statusRef.value }];
      }
      if (sql.includes('FROM `agent_invite_codes` WHERE `code` = ?')) {
        return [{ status: codeStatus.value }];
      }
      if (sql.startsWith("UPDATE `agent_invite_codes` SET `status` = 'used'")) {
        claimParams.push(p);
        if (codeStatus.value !== 'active') return { affectedRows: 0 };
        codeStatus.value = 'used';
        return { affectedRows: 1 };
      }
      if (sql.includes('INSERT IGNORE INTO `agent_bindings`')) {
        if (opts.failBindingInsert === true) throw new Error('insert failed');
        const owner = String(p[0]);
        if (bindings.has(owner)) return { affectedRows: 0 };
        bindings.set(owner, {
          agent_id: String(p[1]),
          phone_hash: String(p[2]),
          phone_masked: String(p[3]),
          source: 'signup',
          bound_at: new Date('2026-10-26T00:00:00Z'),
        });
        return { affectedRows: 1 };
      }
      if (sql.startsWith('DELETE FROM `agent_bindings`')) {
        return { affectedRows: bindings.delete(String(p[0])) ? 1 : 0 };
      }
      if (sql === BIND_AGENT_SELECT_FOR_UPDATE_SQL) {
        const row = bindings.get(String(p[0]));
        return row === undefined ? [] : [{ agent_id: row.agent_id }];
      }
      if (sql === 'SELECT `agent_id` FROM `agent_bindings` WHERE `owner_id` = ?') {
        if (opts.snapshotBlindOwners?.includes(String(p[0]))) return [];
        const row = bindings.get(String(p[0]));
        return row === undefined ? [] : [{ ...row, agent_id: row.agent_id }];
      }
      if (sql.includes('FROM `agent_bindings` WHERE `owner_id`')) {
        const row = bindings.get(String(p[0]));
        return row === undefined ? [] : [{ ...row, agent_id: row.agent_id }];
      }
      if (sql.startsWith('UPDATE `agent_bindings` SET `agent_id` = ?')) {
        if (sql.includes('`phone_hash` = ?')) {
          // 单玩家改绑：params = [agentId, actor, phoneHash, phoneMasked, ownerId]
          const owner = String(p[4]);
          const row = bindings.get(owner);
          if (row === undefined) return { affectedRows: 0 };
          bindings.set(owner, {
            ...row,
            agent_id: String(p[0]),
            phone_hash: String(p[2]),
            phone_masked: String(p[3]),
            source: 'admin',
          });
          return { affectedRows: 1 };
        }
        // 批量改绑：params = [agentId, actor, ownerId]
        const owner = String(p[2]);
        const row = bindings.get(owner);
        if (row === undefined) return { affectedRows: 0 };
        bindings.set(owner, { ...row, agent_id: String(p[0]), source: 'admin' });
        return { affectedRows: 1 };
      }
      if (sql.startsWith('DELETE FROM `agent_bindings`')) {
        return { affectedRows: bindings.delete(String(p[0])) ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO `agent_binding_history`')) {        history.push({ owner: p[0], agent: p[1], action: p[2], actor: p[3], reason: p[4] });
        return undefined;
      }
      if (sql.includes('INSERT INTO `agent_admin_audit`')) {
        audit.push({ actor: p[0], action: p[1], target: p[3] });
        return undefined;
      }
      if (sql.includes('SELECT COUNT(*) AS `cnt` FROM `agent_bindings`')) {
        let n = 0;
        for (const r of bindings.values()) if (r.agent_id === String(p[0])) n += 1;
        return [{ cnt: n }];
      }
      if (sql.includes('SELECT `owner_id` FROM `agent_bindings` WHERE `agent_id`')) {
        const from = String(p[0]);
        const last = String(p[1]);
        return [...bindings.entries()]
          .filter(([owner, r]) => r.agent_id === from && owner > last)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .slice(0, 500)
          .map(([owner]) => ({ owner_id: owner }));
      }
      if (sql.includes('UPDATE `agent_bindings` SET `agent_id` = ?')) {
        return { affectedRows: 1 };
      }
      if (sql.includes('FROM `agent_bindings` WHERE `agent_id`')) {
        return [...bindings.entries()]
          .filter(([, r]) => r.agent_id === String(p[0]))
          .map(([owner, r]) => ({ owner_id: owner, bound_at: r.bound_at, source: r.source }));
      }
      throw new Error(`fake DB 未识别 SQL：${sql}`);
    },
  } as unknown as EntityManager;
  const dataSource = {
    transaction: async <T>(cb: (m: EntityManager) => Promise<T>) => {
      const snapBindings = new Map(bindings);
      const snapHistory = [...history];
      const snapAudit = [...audit];
      const snapCode = codeStatus.value;
      try {
        return await cb(manager);
      } catch (err) {
        bindings.clear();
        for (const [k, v] of snapBindings) bindings.set(k, v);
        history.length = 0;
        history.push(...snapHistory);
        audit.length = 0;
        audit.push(...snapAudit);
        codeStatus.value = snapCode;
        throw err;
      }
    },
    query: (sql: string, params?: unknown[]) => manager.query(sql, params),
  };
  return { manager, dataSource, bindings, history, audit, codeStatus, claimParams };
}

function makeService(
  db: ReturnType<typeof makeDb>,
  opts: { enabled?: boolean; inviteEnabled?: boolean; hasSnapshot?: boolean; resolved?: unknown } = {},
) {
  const settings = {
    getOrDefault: vi.fn(async () => ({
      enabled: opts.enabled ?? true,
      effectiveFrom: new Date('2026-10-01T00:00:00Z'),
      defaultRateBp: 0,
      minSettlementYuan: 100,
      coinPerYuan: 100,
      quotaHoldDays: 0,
      quotaAdminAdjustDailyLimitCoins: 50000,
      adjustMaxYuanPerOp: 10000,
      adjustMaxYuanPerDay: 20000,
    })),
  } as unknown as AgentSettingsService;
  const config = {
    agentInviteEnabled: () => opts.inviteEnabled ?? true,
    hasSnapshot: () => opts.hasSnapshot ?? true,
  } as never;
  const invite = {
    resolve: vi.fn(async () =>
      opts.resolved === undefined
        ? { agentId: 'a', agentName: '代理甲', agentStatus: 'active', codeStatus: 'active' }
        : opts.resolved,
    ),
  } as unknown as AgentInviteService;
  const svc = new AgentBindingsService(
    db.dataSource as unknown as DataSource,
    settings,
    config,
    invite,
  );
  return { svc, invite };
}

describe('AgentBindingsService：注册绑定', () => {
  it('两个开关都开 ⇒ bound；写 history；phone_hash = hmac(trim(phone))', async () => {
    const db = makeDb();
    const { svc } = makeService(db);
    const res = await svc.bindFromSignup({ ownerId: 'u1', code: ' abcd2345 ', phone: ' 13800000000 ' });
    expect(res).toEqual({ status: 'bound' });
    expect(db.bindings.get('u1')!.agent_id).toBe('a');
    expect(db.bindings.get('u1')!.phone_hash).toBe(hmacPhone('13800000000'));
    expect(db.history).toEqual([{ owner: 'u1', agent: 'a', action: 'bind', actor: 'signup', reason: null }]);
  });

  it('settings 关闭 / 邀请码开关关闭 / 快照不可用 ⇒ ignored + reason（不做任何写入）', async () => {
    for (const [opts, reason] of [
      [{ enabled: false }, 'settings_disabled'],
      [{ inviteEnabled: false }, 'invite_disabled'],
      [{ hasSnapshot: false }, 'config_unavailable'],
    ] as const) {
      const db = makeDb();
      const { svc, invite } = makeService(db, opts);
      await expect(
        svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
      ).resolves.toEqual({ status: 'ignored', reason });
      expect(db.bindings.size).toBe(0);
      expect(invite.resolve).not.toHaveBeenCalled();
    }
  });

  it('码不存在 / 代理冻结 ⇒ AGENT_INVITE_INVALID', async () => {
    const missing = makeDb();
    const missingSvc = makeService(missing, { resolved: null }).svc;
    await expect(
      missingSvc.bindFromSignup({ ownerId: 'u1', code: 'BAD', phone: '13800000000' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码无效' });
    expect(missing.bindings.size).toBe(0);

    const frozen = makeDb({}, 'frozen');
    await expect(
      makeService(frozen).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码无效' });
    expect(frozen.codeStatus.value).toBe('active');
  });

  it('码已使用 ⇒ 11006 邀请码已被使用；revoked ⇒ 邀请码无效', async () => {
    const used = makeDb({}, 'active', { codeStatus: 'used' });
    await expect(
      makeService(used).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码已被使用' });

    const revoked = makeDb({}, 'active', { codeStatus: 'revoked' });
    await expect(
      makeService(revoked).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码无效' });
  });

  it('成功绑定 ⇒ 码变 used + used_by/used_at；同码第二次 ⇒ 已被使用', async () => {
    const db = makeDb();
    const { svc } = makeService(db);
    await expect(
      svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).resolves.toEqual({ status: 'bound' });
    expect(db.bindings.get('u1')!.agent_id).toBe('a');
    expect(db.codeStatus.value).toBe('used');
    expect(db.claimParams).toEqual([['u1', 'ABCD2345']]);
    await expect(
      svc.bindFromSignup({ ownerId: 'u2', code: 'ABCD2345', phone: '13800000001' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码已被使用' });
  });

  it('已有同代理绑定 ⇒ already_bound，且不消费新码', async () => {
    const db = makeDb({
      u1: { agent_id: 'a', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() },
    });
    const { svc } = makeService(db);
    await expect(
      svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).resolves.toEqual({ status: 'already_bound' });
    expect(db.codeStatus.value).toBe('active');
  });

  it('已有同代理绑定 + 码已 used/revoked 或代理 frozen ⇒ 先于码状态/代理锁返回 already_bound（第十二批重试契约）', async () => {
    for (const opts of [
      { codeStatus: 'used', agentStatus: 'active', expectedCode: 'used' },
      { codeStatus: 'revoked', agentStatus: 'active', expectedCode: 'revoked' },
      { codeStatus: 'active', agentStatus: 'frozen', expectedCode: 'active' },
    ] as const) {
      const db = makeDb(
        { u1: { agent_id: 'a', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() } },
        opts.agentStatus,
        { codeStatus: opts.codeStatus },
      );
      const { svc } = makeService(db);
      await expect(
        svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
      ).resolves.toEqual({ status: 'already_bound' });
      expect(db.codeStatus.value).toBe(opts.expectedCode);
      expect(db.claimParams).toEqual([]);
      expect(db.history).toEqual([]);
    }
  });

  it('已有异代理绑定 + 码已 used ⇒ 11006 邀请码无效（不消费码）；同 ownerId 无绑定 + used ⇒ 已被使用', async () => {
    const other = makeDb(
      { u1: { agent_id: 'old', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() } },
      'active',
      { codeStatus: 'used' },
    );
    await expect(
      makeService(other).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码无效' });
    expect(other.codeStatus.value).toBe('used');
    expect(other.claimParams).toEqual([]);

    const freshOwner = makeDb({}, 'active', { codeStatus: 'used' });
    await expect(
      makeService(freshOwner).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码已被使用' });
    expect(freshOwner.claimParams).toEqual([]);
  });

  it('已有同代理绑定 + 同代理的新 active 码 ⇒ already_bound 且新码保持 active（不消费）', async () => {
    const db = makeDb({
      u1: { agent_id: 'a', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() },
    });
    await expect(
      makeService(db).svc.bindFromSignup({ ownerId: 'u1', code: 'NEWCODE2', phone: '13800000000' }),
    ).resolves.toEqual({ status: 'already_bound' });
    expect(db.codeStatus.value).toBe('active');
    expect(db.claimParams).toEqual([]);
  });

  it('已有异代理绑定 ⇒ 11006 邀请码无效', async () => {
    const db = makeDb({
      u1: { agent_id: 'old', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() },
    });
    const { svc } = makeService(db);
    await expect(
      svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码无效' });
    expect(db.codeStatus.value).toBe('active');
  });

  it('并发快照竞态（第十三批）：码行 used 分支当前读复查同 ownerId 绑定', async () => {
    const consumed = async (result: string): Promise<number> => {
      const metric = metricsRegistry().getSingleMetric('agent_invite_consumed_total') as {
        get: () => Promise<{ values: Array<{ labels: Record<string, string>; value: number }> }>;
      };
      const snap = await metric.get();
      return snap.values.find((v) => v.labels.result === result)?.value ?? 0;
    };
    expect(BIND_AGENT_SELECT_FOR_UPDATE_SQL).toBe(
      'SELECT `agent_id` FROM `agent_bindings` WHERE `owner_id` = ? FOR UPDATE',
    );
    const row = {
      phone_hash: 'x',
      phone_masked: '138****0000',
      source: 'signup',
      bound_at: new Date(),
    };

    // 同代理：预检快照盲 ⇒ 锁码行读到 used ⇒ 当前读见同代理绑定 ⇒ already_bound 且计数 already_bound。
    {
      const db = makeDb({ u1: { agent_id: 'a', ...row } }, 'active', {
        codeStatus: 'used',
        snapshotBlindOwners: ['u1'],
      });
      const before = await consumed('already_bound');
      const usedBefore = await consumed('used');
      await expect(
        makeService(db).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
      ).resolves.toEqual({ status: 'already_bound' });
      expect(db.codeStatus.value).toBe('used');
      expect(db.claimParams).toEqual([]);
      expect(db.history).toEqual([]);
      expect(await consumed('already_bound')).toBe(before + 1);
      expect(await consumed('used')).toBe(usedBefore);
    }

    // 异代理：当前读见异代理绑定 ⇒ 11006 邀请码无效 + 计 invalid。
    {
      const db = makeDb({ u1: { agent_id: 'old', ...row } }, 'active', {
        codeStatus: 'used',
        snapshotBlindOwners: ['u1'],
      });
      const before = await consumed('invalid');
      await expect(
        makeService(db).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
      ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码无效' });
      expect(db.claimParams).toEqual([]);
      expect(await consumed('invalid')).toBe(before + 1);
    }

    // 无绑定：当前读无行 ⇒ 仍 11006 已被使用 + 计 used。
    {
      const db = makeDb({}, 'active', { codeStatus: 'used' });
      const before = await consumed('used');
      await expect(
        makeService(db).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
      ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '邀请码已被使用' });
      expect(await consumed('used')).toBe(before + 1);
    }
  });

  it('INSERT IGNORE 落败同代理分支补计 already_bound（第十三批）', async () => {
    const metric = metricsRegistry().getSingleMetric('agent_invite_consumed_total') as {
      get: () => Promise<{ values: Array<{ labels: Record<string, string>; value: number }> }>;
    };
    const consumed = async (result: string): Promise<number> =>
      (await metric.get()).values.find((v) => v.labels.result === result)?.value ?? 0;
    const db = makeDb(
      {
        u1: {
          agent_id: 'a',
          phone_hash: 'x',
          phone_masked: '138****0000',
          source: 'signup',
          bound_at: new Date(),
        },
      },
      'active',
      { codeStatus: 'active', snapshotBlindOwners: ['u1'] },
    );
    const before = await consumed('already_bound');
    await expect(
      makeService(db).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).resolves.toEqual({ status: 'already_bound' });
    expect(await consumed('already_bound')).toBe(before + 1);
  });

  it('绑定写失败 ⇒ 事务回滚，码仍 active', async () => {
    const db = makeDb({}, 'active', { failBindingInsert: true });
    await expect(
      makeService(db).svc.bindFromSignup({ ownerId: 'u1', code: 'ABCD2345', phone: '13800000000' }),
    ).rejects.toThrow('insert failed');
    expect(db.codeStatus.value).toBe('active');
    expect(db.bindings.size).toBe(0);
  });
});

describe('AgentBindingsService：管理改绑/解绑/批量', () => {
  it('改绑：更新 agent + history + audit', async () => {
    const db = makeDb({
      u1: { agent_id: 'old', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() },
    });
    const { svc } = makeService(db);
    const res = await svc.rebind({ ownerId: 'u1', agentId: 'new', phone: '13800000001', actor: 'admin', reason: '纠错' });
    expect(res).toEqual({ action: 'rebind' });
    expect(db.bindings.get('u1')!.agent_id).toBe('new');
    expect(db.bindings.get('u1')!.phone_hash).toBe(hmacPhone('13800000001'));
    expect(db.history.some((h) => h.action === 'rebind')).toBe(true);
    expect(db.audit.some((a) => a.action === 'agent.binding.rebind')).toBe(true);
  });

  it('目标代理冻结 ⇒ 拒绝', async () => {
    const db = makeDb({}, 'frozen');
    const { svc } = makeService(db);
    await expect(
      svc.rebind({ ownerId: 'u1', agentId: 'new', phone: '13800000001', actor: 'admin', reason: 'x' }),
    ).rejects.toThrow(/冻结/);
  });

  it('解绑：删除 + history；无绑定 ⇒ 拒绝', async () => {
    const db = makeDb({
      u1: { agent_id: 'old', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() },
    });
    const { svc } = makeService(db);
    await svc.unbind({ ownerId: 'u1', actor: 'admin', reason: '离职' });
    expect(db.bindings.has('u1')).toBe(false);
    expect(db.history.some((h) => h.action === 'unbind')).toBe(true);
    await expect(svc.unbind({ ownerId: 'u1', actor: 'admin', reason: 'x' })).rejects.toThrow(/没有绑定/);
  });

  it('批量改绑：dryRun 返回人数；执行后搬移并写 history/audit', async () => {
    const db = makeDb({
      u1: { agent_id: 'from', phone_hash: 'x', phone_masked: '138****0000', source: 'signup', bound_at: new Date() },
      u2: { agent_id: 'from', phone_hash: 'y', phone_masked: '138****0001', source: 'signup', bound_at: new Date() },
    });
    const { svc } = makeService(db);
    await expect(
      svc.bulkRebind({ fromAgentId: 'from', toAgentId: 'to', dryRun: true, actor: 'admin', reason: 'r' }),
    ).resolves.toEqual({ moved: 2, dryRun: true });
    await expect(
      svc.bulkRebind({ fromAgentId: 'from', toAgentId: 'to', dryRun: false, actor: 'admin', reason: 'r' }),
    ).resolves.toEqual({ moved: 2, dryRun: false });
    expect([...db.bindings.values()].every((b) => b.agent_id === 'to')).toBe(true);
    expect(db.history.filter((h) => h.action === 'rebind')).toHaveLength(2);
    expect(db.audit.some((a) => a.action === 'agent.binding.bulk_rebind')).toBe(true);
  });

  it('批量改绑：源=目标 拒绝', async () => {
    const db = makeDb();
    const { svc } = makeService(db);
    await expect(
      svc.bulkRebind({ fromAgentId: 'a', toAgentId: 'a', dryRun: true, actor: 'admin', reason: 'r' }),
    ).rejects.toThrow(/不能相同/);
  });

  it('批量改绑：目标在**批次之间**被冻结 ⇒ 后续批次拒绝（r3 Minor #7）', async () => {
    const initial: Record<string, BindRow> = {};
    for (let i = 0; i < 501; i += 1) {
      initial[`u${String(i).padStart(4, '0')}`] = {
        agent_id: 'from',
        phone_hash: 'x',
        phone_masked: '138****0000',
        source: 'signup',
        bound_at: new Date(),
      };
    }
    const statusRef = { value: 'active' };
    const db = makeDb(initial, statusRef);
    const { svc } = makeService(db);
    // 第一批 500 条完成后把目标冻结 ⇒ 第二批的批次内复核必须拒绝。
    const originalQuery = db.manager.query;
    let chunkQueries = 0;
    db.manager.query = (async (sql: string, params?: unknown[]) => {
      const out = await originalQuery(sql, params);
      if (sql.includes('SELECT `owner_id` FROM `agent_bindings` WHERE `agent_id`')) {
        chunkQueries += 1;
        if (chunkQueries === 1) statusRef.value = 'frozen';
      }
      return out;
    }) as typeof db.manager.query;

    await expect(
      svc.bulkRebind({
        fromAgentId: 'from',
        toAgentId: 'to',
        dryRun: false,
        actor: 'admin',
        reason: 'r',
        limit: 1000,
      }),
    ).rejects.toThrow(/已冻结/);
    const moved = [...db.bindings.values()].filter((b) => b.agent_id === 'to').length;
    const left = [...db.bindings.values()].filter((b) => b.agent_id === 'from').length;
    expect(moved).toBe(500);
    expect(left).toBe(1);
  });
});
