import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import {
  CLIENT_CONFIG_KEYS,
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_DDZ_RULES,
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_ERMJ_RULES,
  DEFAULT_ERMJ_RULES_INPUT,
  DEFAULT_PDK_RULES,
  DEFAULT_TUIDAOHU_RULES,
  DEFAULT_SHANXI_RULES,
  ErrCode,
  mahjongRulesClientView,
} from '@fight-the-landlord/protocol';
import { makeService, seedDb, startHttpProbe } from './helpers/config-probe';

/**
 * `GET /api/config` —— 玩家客户端的配置子集（规格 §2.4 / C7 的单测半边）。
 *
 * 判据写死：`data` 的键集**恰好** `CLIENT_CONFIG_KEYS`（记牌器收费片起 = 二十键；「顺手把内部键暴露
 * 进子集」是最像正确答案的错实现）；`version` = **全局** MAX（每键 version 的最大值 —— 不是
 * 子集几键的 MAX，也不是 last-write）；值形状与客户端 `ClientConfig` 一致。
 *
 * ⚠️ 本端点**不吃** `X-Admin`（它是玩家面；管理 guard 只挂在 `/api/admin/*`）——
 * 用例显式断言这一点，防「把 guard 顺手加到整个服务上」。
 */

describe('GET /api/config（C7 半边）', () => {
  /**
   * 代理分润（r3 Critical #1）：登录前公开启动配置。只允许两个键——不得把其余配置
   * 顺手暴露进无令牌面（网关 PUBLIC_PATHS 精确放行）。
   */
  it('GET /api/config/boot：只回 version + agentInviteEnabled + agentInviteRequired（公开启动面）', async () => {
    const probe = await startHttpProbe(makeService(seedDb()).svc);
    try {
      const res = await probe.get('/api/config/boot');
      expect(res.status).toBe(200);
      expect(res.body.code).toBe(ErrCode.OK);
      expect(Object.keys(res.body.data).sort()).toEqual([
        'agentInviteEnabled',
        'agentInviteRequired',
        'version',
      ]);
      expect(typeof res.body.data.version).toBe('number');
      expect(typeof res.body.data.agentInviteEnabled).toBe('boolean');
      expect(typeof res.body.data.agentInviteRequired).toBe('boolean');
      expect(res.body.data.agentInviteRequired).toBe(false);
    } finally {
      await probe.close();
    }
  }, 20000);

  it('子集键集**恰好** CLIENT_CONFIG_KEYS（二十三键）；200 + code 0', async () => {    const probe = await startHttpProbe(makeService(seedDb()).svc);
    try {
      const res = await probe.get('/api/config');

      expect(res.status).toBe(200);
      expect(res.body.code).toBe(ErrCode.OK);
      expect(Object.keys(res.body.data).sort()).toEqual([...CLIENT_CONFIG_KEYS].sort());
      expect([...CLIENT_CONFIG_KEYS].sort()).toEqual([
        'agentInviteEnabled',
        'agentInviteRequired',
        'baseScoreLevels',
        'cardCounterEnabled',
        'cardCounterPricePerGameCoins',
        'cardCounterPricePerHourCoins',
        'coinPerYuan',
        'entryMultiplier',
        'freeRoomEnabled',
        'friendRoomEnabled',
        'games',
        'goldRoomEnabled',
        'rechargeEnabled',
        'rechargePackages',
        'reliefAdpid',
        'reliefEnabled',
        'reliefThresholdCoins',
        'version',
        'withdrawDailyMaxCoins',
        'withdrawEnabled',
        'withdrawMaxCoinsPerOrder',
        'withdrawMinCoins',
        'withdrawReAuthEnabled',
      ]);
    } finally {
      await probe.close();
    }
  }, 20000);

  it('agent.inviteRequired 缺行/坏值 ⇒ false（不 500）', async () => {
    for (const value of [undefined, 'yes', 1, null]) {
      const { svc, db } = makeService(seedDb());
      if (value === undefined) db.rows.delete('agent.inviteRequired');
      else db.rows.set('agent.inviteRequired', { value, version: 2, updatedAt: 'x', updatedBy: 'x' });
      const probe = await startHttpProbe(svc);
      try {
        expect((await probe.get('/api/config')).body.data.agentInviteRequired).toBe(false);
      } finally {
        await probe.close();
      }
    }
  });

  it('games：ddz 恒开/3 人/旧档位；pdk 开关与人数闸跟随配置，档位取新键', async () => {
    const { svc, db } = makeService(seedDb());
    const probe = await startHttpProbe(svc);
    const defaultMahjongLevels = [
      { name: '休闲场', baseScore: 15, entryFeePercent: 0 },
      { name: '标准场', baseScore: 80, entryFeePercent: 0 },
      { name: '竞技场', baseScore: 480, entryFeePercent: 0 },
      { name: '豪侠场', baseScore: 1200, entryFeePercent: 0 },
    ];
    const defaultRulesView = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.games).toEqual({
        doudizhu: {
          enabled: true,
          supportedPlayerCounts: [3],
          defaultPlayerCount: 3,
          baseScoreLevels: body.data.baseScoreLevels,
          freeRoomEnabled: true,
          goldRoomEnabled: true,
          friendRoomEnabled: false,
          entryMultiplier: 10,
          ddzRules: { ...DEFAULT_DDZ_RULES },
          ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES },
        },
        mahjong: {
          enabled: false, // 总闸（种子 false）&& xzdd.enabled
          supportedPlayerCounts: [4],
          defaultPlayerCount: 4,
          baseScoreLevels: defaultMahjongLevels,
          freeRoomEnabled: false,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          entryMultiplier: 10,
          mahjongRules: defaultRulesView,
          variants: {
            xzdd: {
              enabled: false,
              supportedPlayerCounts: [4],
              entryMultiplier: 10,
              baseScoreLevels: defaultMahjongLevels,
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              exchangeThreeSelectable: false,
              mahjongRules: defaultRulesView,
            },
            xlch: {
              enabled: false,
              supportedPlayerCounts: [4],
              entryMultiplier: 10,
              baseScoreLevels: defaultMahjongLevels,
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              exchangeThreeSelectable: false,
              mahjongRules: defaultRulesView,
            },
            xzdd_hz: {
              enabled: false,
              supportedPlayerCounts: [4],
              entryMultiplier: 10,
              baseScoreLevels: defaultMahjongLevels,
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              exchangeThreeSelectable: false,
              mahjongRules: mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES),
            },
            xlch_hz: {
              enabled: false,
              supportedPlayerCounts: [4],
              entryMultiplier: 10,
              baseScoreLevels: defaultMahjongLevels,
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              exchangeThreeSelectable: false,
              mahjongRules: mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES),
            },
            tdh: {
              enabled: false,
              supportedPlayerCounts: [4],
              entryMultiplier: 10,
              baseScoreLevels: defaultMahjongLevels,
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              mahjongRules: mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES),
            },
            sx: {
              enabled: false,
              supportedPlayerCounts: [4],
              entryMultiplier: 10,
              baseScoreLevels: defaultMahjongLevels,
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              mahjongRules: mahjongRulesClientView(DEFAULT_SHANXI_RULES),
            },
            ermj: {
              enabled: false,
              entryMultiplier: 10,
              baseScoreLevels: defaultMahjongLevels,
              freeRoomEnabled: false,
              goldRoomEnabled: false,
              friendRoomEnabled: false,
              mahjongRules: mahjongRulesClientView(DEFAULT_ERMJ_RULES),
            },
          },
        },
        paodekuai: {
          enabled: false,
          supportedPlayerCounts: [3],
          defaultPlayerCount: 3,
          baseScoreLevels: [
            { name: '休闲场', baseScore: 15, entryFeePercent: 0 },
            { name: '标准场', baseScore: 80, entryFeePercent: 0 },
            { name: '竞技场', baseScore: 480, entryFeePercent: 0 },
            { name: '豪侠场', baseScore: 1200, entryFeePercent: 0 },
          ],
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          friendRoomEnabled: false,
          entryMultiplier: 10,
          pdkRules: { ...DEFAULT_PDK_RULES },
        },
      });

      // 打开玩法与 2/4 人闸 ⇒ supportedPlayerCounts 收窄/放开的唯一真源是配置
      db.rows.set('game.paodekuai.enabled', { value: true, version: 2, updatedAt: 'admin', updatedBy: 'admin' });
      db.rows.set('game.paodekuai.twoPlayerEnabled', {
        value: true,
        version: 2,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body: afterTwo } = await probe.get('/api/config');
      expect(afterTwo.data.games.paodekuai.supportedPlayerCounts).toEqual([2, 3]);

      db.rows.set('game.paodekuai.nonThreePlayerEnabled', {
        value: true,
        version: 2,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body: after } = await probe.get('/api/config');
      expect(after.data.games.paodekuai.enabled).toBe(true);
      expect(after.data.games.paodekuai.supportedPlayerCounts).toEqual([2, 3, 4]);

      // 只开 4 人：2 人仍收窄（两键互不影响）
      db.rows.set('game.paodekuai.twoPlayerEnabled', {
        value: false,
        version: 3,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body: afterFour } = await probe.get('/api/config');
      expect(afterFour.data.games.paodekuai.supportedPlayerCounts).toEqual([3, 4]);
      // 旧字段仍是斗地主档位（不迁移、不双写）
      expect(after.data.baseScoreLevels).toEqual(body.data.baseScoreLevels);

      // 斗地主 2 人竞技版：默认 [3]；开闸 [2,3]；关闸 [3]（不影响总开关）
      db.rows.set('game.doudizhu.twoPlayerEnabled', {
        value: true,
        version: 2,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body: ddzTwoOn } = await probe.get('/api/config');
      expect(ddzTwoOn.data.games.doudizhu.supportedPlayerCounts).toEqual([2, 3]);
      db.rows.set('game.doudizhu.twoPlayerEnabled', {
        value: false,
        version: 3,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body: ddzTwoOff } = await probe.get('/api/config');
      expect(ddzTwoOff.data.games.doudizhu.supportedPlayerCounts).toEqual([3]);

      // 斗地主开关：显式 false ⇒ 隐藏；缺键 ⇒ 默认 true（旧库兼容）
      db.rows.set('game.doudizhu.enabled', {
        value: false,
        version: 2,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body: ddzOff } = await probe.get('/api/config');
      expect(ddzOff.data.games.doudizhu.enabled).toBe(false);
      db.rows.delete('game.doudizhu.enabled');
      const { body: ddzMissing } = await probe.get('/api/config');
      expect(ddzMissing.data.games.doudizhu.enabled).toBe(true);
    } finally {
      await probe.close();
    }
  });

  it('games.mahjong.variants：对称两变体、enabled 与总闸合成、顶层镜像 xzdd（顶层键集不动）', async () => {
    const { svc, db } = makeService(seedDb());
    const set = (key: string, value: unknown) =>
      db.rows.set(key, { value, version: 2, updatedAt: 'admin', updatedBy: 'admin' });
    const xzddLevels = [{ name: '血战档', baseScore: 20, entryFeePercent: 0 }];
    const xlchLevels = [{ name: '血流档', baseScore: 30, entryFeePercent: 0 }];
    set('game.mahjong.enabled', true); // 域总闸开
    set('game.mahjong.xzdd.enabled', true);
    set('game.mahjong.xzdd.entryMultiplier', 25);
    set('game.levels.mahjong.xzdd', xzddLevels);
    set('game.mahjong.xzdd.freeRoomEnabled', true);
    set('game.mahjong.xzdd.goldRoomEnabled', true);
    set('game.mahjong.xzdd.friendRoomEnabled', false);
    set('game.mahjong.xlch.enabled', false); // 血流保持暗上线
    set('game.mahjong.xlch.entryMultiplier', 40);
    set('game.levels.mahjong.xlch', xlchLevels);
    set('game.mahjong.xlch.freeRoomEnabled', false);
    set('game.mahjong.xlch.goldRoomEnabled', false);
    set('game.mahjong.xlch.friendRoomEnabled', false);
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      const cfg = body.data;

      // 顶层 = 总闸 && xzdd，档位/场次/倍率镜像 xzdd（旧客户端继续按血战工作）
      expect(cfg.games.mahjong.enabled).toBe(true);
      expect(cfg.games.mahjong.baseScoreLevels).toEqual(xzddLevels);
      expect(cfg.games.mahjong.entryMultiplier).toBe(25);
      expect(cfg.games.mahjong.freeRoomEnabled).toBe(true);
      expect(cfg.games.mahjong.goldRoomEnabled).toBe(true);
      expect(cfg.games.mahjong.friendRoomEnabled).toBe(false);
      // 对称两变体：enabled 已与总闸合成（xzdd 开 ⇒ true；xlch 暗上线 ⇒ false）
      expect(cfg.games.mahjong.variants?.xzdd).toMatchObject({
        enabled: true,
        entryMultiplier: 25,
        baseScoreLevels: xzddLevels,
        freeRoomEnabled: true,
        goldRoomEnabled: true,
        friendRoomEnabled: false,
      });
      expect(cfg.games.mahjong.variants?.xlch).toMatchObject({
        enabled: false,
        entryMultiplier: 40,
        baseScoreLevels: xlchLevels,
        freeRoomEnabled: false,
        goldRoomEnabled: false,
        friendRoomEnabled: false,
      });
      expect(Object.keys(cfg.games.mahjong.variants ?? {})).toEqual(['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']);
      // 变体视图只属于麻将（其余玩法不加键）
      expect(cfg.games.doudizhu).not.toHaveProperty('variants');
      expect(cfg.games.paodekuai).not.toHaveProperty('variants');
      // 顶层键集不动（variants 不进 `/api/config` 顶层）
      expect(Object.keys(cfg)).toHaveLength(23);

      // D3：总闸关 ⇒ 两变体 enabled 一起合成 false（顶层同 false）
      set('game.mahjong.enabled', false);
      const { body: off } = await probe.get('/api/config');
      expect(off.data.games.mahjong.enabled).toBe(false);
      expect(off.data.games.mahjong.variants?.xzdd?.enabled).toBe(false);
      expect(off.data.games.mahjong.variants?.xlch?.enabled).toBe(false);
    } finally {
      await probe.close();
    }
  }, 20000);

  it('exchangeThreeSelectable：成都四变体下发（默认 false / true / 坏值 fail-safe）；tdh/sx 不出现', async () => {
    const { svc, db } = makeService(seedDb());
    const set = (key: string, value: unknown) =>
      db.rows.set(key, { value, version: 2, updatedAt: 'admin', updatedBy: 'admin' });
    set('game.mahjong.enabled', true);
    set('game.mahjong.xzdd.enabled', true);
    set('game.mahjong.xzdd.exchangeThreeSelectable', true);
    set('game.mahjong.xlch.exchangeThreeSelectable', 'yes');
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      const variants = body.data.games.mahjong.variants;
      expect(variants.xzdd.exchangeThreeSelectable).toBe(true);
      expect(variants.xlch.exchangeThreeSelectable).toBe(false);
      expect(variants.xzdd_hz.exchangeThreeSelectable).toBe(false);
      expect(variants.xlch_hz.exchangeThreeSelectable).toBe(false);
      expect(variants.tdh).not.toHaveProperty('exchangeThreeSelectable');
      expect(variants.sx).not.toHaveProperty('exchangeThreeSelectable');
    } finally {
      await probe.close();
    }
  }, 20000);

  it('variants 缺键/坏值 ⇒ fail-safe：xzdd enabled 缺省开、xlch 暗上线、倍率回落 xzdd（→10）、恒下发、不 500', async () => {
    const { svc, db } = makeService(seedDb());
    // 未迁移库形态：变体键缺行 ⇒ xzdd enabled 缺省 true（默认变体）、xlch enabled 缺省 false
    for (const key of [
      'game.mahjong.xzdd.enabled',
      'game.mahjong.xlch.enabled',
      'game.mahjong.xlch.entryMultiplier',
    ]) {
      db.rows.delete(key);
    }
    db.rows.set('game.mahjong.enabled', {
      value: true,
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    // xlch 倍率缺键 ⇒ 回落 xzdd 倍率（合法 ⇒ 跟随）
    db.rows.set('game.mahjong.xzdd.entryMultiplier', {
      value: 25,
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.games.mahjong.variants?.xzdd?.enabled).toBe(true);
      expect(body.data.games.mahjong.variants?.xlch).toMatchObject({
        enabled: false,
        entryMultiplier: 25,
      });
      expect(Object.keys(body.data).sort()).toEqual([...CLIENT_CONFIG_KEYS].sort());

      // 存在但非法：enabled 非 boolean ⇒ false（kill-switch）；倍率越界 ⇒ 代码默认 10（不回退别的键）
      db.rows.set('game.mahjong.xzdd.enabled', { value: 'yes', version: 3, updatedAt: 'x', updatedBy: 'x' });
      db.rows.set('game.mahjong.xlch.enabled', { value: 'yes', version: 3, updatedAt: 'x', updatedBy: 'x' });
      db.rows.set('game.mahjong.xlch.entryMultiplier', { value: 0, version: 3, updatedAt: 'x', updatedBy: 'x' });
      const { body: bad } = await probe.get('/api/config');
      expect(bad.data.games.mahjong.variants?.xzdd?.enabled).toBe(false);
      expect(bad.data.games.mahjong.variants?.xlch).toMatchObject({
        enabled: false,
        entryMultiplier: 10,
      });
    } finally {
      await probe.close();
    }
  }, 20000);

  it('缺行兜底：新记牌器键缺失 ⇒ 回退旧键 true', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.delete('game.doudizhu.cardCounterEnabled');
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.cardCounterEnabled).toBe(true);
    } finally {
      await probe.close();
    }
  });

  it('缺行兜底：新价格键缺失 ⇒ 回退旧键 10/100', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.delete('game.doudizhu.cardCounterPricePerGameCoins');
    db.rows.delete('game.doudizhu.cardCounterPricePerHourCoins');
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.cardCounterPricePerGameCoins).toBe(10);
      expect(body.data.cardCounterPricePerHourCoins).toBe(100);
    } finally {
      await probe.close();
    }
  });

  it('ad.reliefAdpid 以 number 形态读出（真栈 TypeORM 双解析）⇒ 出站仍下发 string（uni-ad 契约）', async () => {
    // 真栈实测（2026-10-18 测试服）：JSON 列存的是**字符串**，但 TypeORM 对「形如数字的 JSON
    // 字符串」做二次 `JSON.parse` ⇒ `"1948867796"` 被读成 number 1948867796。协议
    // (`parseConfigValue`) 与 uni-ad (`adpid: string`) 都要求 string ⇒ 出站边界必须归一回字符串。
    // 假库直接放 number，模拟真栈读路径的形态（而不是模拟写入 —— 写入侧由 protocol 的严格类型拦）。
    const { svc, db } = makeService(seedDb());
    db.rows.set('ad.reliefAdpid', { value: 1948867796, version: 2, updatedAt: 'admin', updatedBy: 'admin' });
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.reliefAdpid).toBe('1948867796');
    } finally {
      await probe.close();
    }
  });

  it('逐键值：baseScoreLevels 逐字来自库（{name, baseScore}[]）、开关/比率/限额 = 种子逐字、version 是 number', async () => {
    const probe = await startHttpProbe(makeService(seedDb()).svc);
    try {
      const { body } = await probe.get('/api/config');

      expect(body.data.baseScoreLevels).toEqual([
        { name: '休闲场', baseScore: 15 },
        { name: '标准场', baseScore: 80 },
        { name: '竞技场', baseScore: 480 },
        { name: '豪侠场', baseScore: 1200 },
      ]);
      expect(body.data.friendRoomEnabled).toBe(false); // 裁决 8：默认关（fail-safe 方向）
      // 金币场四键 + 门槛倍率：种子逐字（§1.1）
      expect(body.data.freeRoomEnabled).toBe(true); // 免费场保持现状开
      expect(body.data.goldRoomEnabled).toBe(true); // 默认开（2026-10-04 用户裁决；原暗上线）
      expect(body.data.cardCounterEnabled).toBe(true); // 记牌器片：保持现状（后台可关）
      expect(body.data.cardCounterPricePerGameCoins).toBe(10); // 记牌器收费片：首发单局价
      expect(body.data.cardCounterPricePerHourCoins).toBe(100); // 记牌器收费片：首发包时价
      expect(body.data.reliefEnabled).toBe(false); // 救助默认关
      expect(body.data.reliefThresholdCoins).toBe(150); // 平台级绝对门槛
      expect(body.data.entryMultiplier).toBe(10); // 门槛 = 底分 × 10
      // 支付七键：种子逐字（支付片 §2.5 第 26–32 键；⚙️11 裸名）
      expect(body.data.rechargeEnabled).toBe(false); // 暗上线
      expect(body.data.withdrawEnabled).toBe(false); // 暗上线
      expect(body.data.coinPerYuan).toBe(100); // 1 元 = 100 金币
      expect(body.data.rechargePackages).toEqual([6, 30, 68, 128, 328]); // 档位（元）
      expect(body.data.withdrawMinCoins).toBe(1000);
      expect(body.data.withdrawMaxCoinsPerOrder).toBe(50000);
      expect(body.data.withdrawDailyMaxCoins).toBe(100000);
      // 广告片：adpid 种子 = 空串（未配置 ⇒ 救助入口不渲染；string 种子首例）
      expect(body.data.reliefAdpid).toBe('');
      expect(typeof body.data.version).toBe('number');
    } finally {
      await probe.close();
    }
  });

  it('🔴 残留旧键行不泄漏：库里仍有旧键 ⇒ /api/config 仍二十三键、无 entryFeePercents', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.set('currency.entryFeePercents', {
      value: [{ baseScore: 15, percent: 10 }],
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(Object.keys(body.data)).toHaveLength(23);
      expect('entryFeePercents' in body.data).toBe(false);
      // 档位表照常下发（残留旧键不影响玩家面）。
      expect(body.data.baseScoreLevels).toHaveLength(4);
    } finally {
      await probe.close();
    }
  });

  it('🔴 坏档位表（非数组/坏元素）⇒ baseScoreLevels []，且仍是 200（不 500）', async () => {
    for (const value of [{}, 'x', [{ name: 'X', baseScore: '15' }]]) {
      const { svc, db } = makeService(seedDb());
      db.rows.set('game.levels.doudizhu', {
        value,
        version: 2,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const probe = await startHttpProbe(svc);
      try {
        const res = await probe.get('/api/config');
        expect(res.status, `值 ${JSON.stringify(value)}`).toBe(200);
        expect(res.body.data.baseScoreLevels).toEqual([]);
      } finally {
        await probe.close();
      }
    }
  });

  it('version = **全局** MAX（非子集键的 version 也要算进来 —— 判别「只对子集取 MAX」的错实现）', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.get('robot.reclaimIntervalMs')!.version = 9; // 非子集键，最高
    db.rows.get('game.levels.doudizhu')!.version = 2;
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');

      expect(body.data.version).toBe(9);
    } finally {
      await probe.close();
    }
  });

  it('不泄漏内部键：出站 JSON 里没有任何 170 键键名（外层恰好二十三键 + 值域检查）', async () => {
    const probe = await startHttpProbe(makeService(seedDb()).svc);
    try {
      const text = JSON.stringify((await probe.get('/api/config')).body);

      for (const internalKey of [
        'robot.',
        'room.matchScan',
        'room.autostart',
        'room.reap',
        'ruleFallback',
        'skillDistribution',
        'modelBySkill',
        'record.',
        'currency.',
        'risk.',
        'pay.',
        'ad.',
        // 两变体内部键是**内部键**（客户端经 `games.mahjong.variants` 消费；
        // 客户端视图里只有变体名与字段名，不含完整内部键名）
        'game.mahjong.xzdd.',
        'game.mahjong.xlch.',
        'game.mahjong.tdh.',
        'game.mahjong.sx.',
        'game.levels.mahjong.',
      ]) {
        expect(text, internalKey).not.toContain(internalKey);
      }
    } finally {
      await probe.close();
    }
  });

  it('不吃 X-Admin：玩家面不带管理头照常 200（guard 只挂 /api/admin/*）', async () => {
    const probe = await startHttpProbe(makeService(seedDb()).svc);
    try {
      expect((await probe.get('/api/config')).status).toBe(200);
    } finally {
      await probe.close();
    }
  });

  it('每次查库、不缓存：连续两次请求 ⇒ 假库被查两次（「改了要重启」的错实现会红）', async () => {
    const { svc, repo } = makeService(seedDb());
    const probe = await startHttpProbe(svc);
    try {
      await probe.get('/api/config');
      await probe.get('/api/config');

      expect(repo.find).toHaveBeenCalledTimes(2);
    } finally {
      await probe.close();
    }
  });

  it('缺行兜底 = 形状恒二十三键 + 与种子一致的默认（空表 / 逐键见断言）—— 行缺失不得改子集形状', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.delete('game.levels.doudizhu');
    db.rows.delete('game.baseScoreLevels');
    db.rows.delete('game.doudizhu.friendRoomEnabled');
    db.rows.delete('room.friendRoomEnabled');
    // 金币场六键全删 ⇒ 兜底方向逐键（§2.4 缺键语义落到服务端兜底）
    db.rows.delete('game.doudizhu.freeRoomEnabled');
    db.rows.delete('game.doudizhu.goldRoomEnabled');
    db.rows.delete('room.freeRoomEnabled');
    db.rows.delete('room.goldRoomEnabled');
    db.rows.delete('currency.reliefEnabled');
    db.rows.delete('game.doudizhu.entryMultiplier');
    db.rows.delete('currency.entryMultiplier');
    // 支付七键全删 ⇒ 兜底方向逐键（钱面 fail-safe：开关说不清就不开、档位不凭空造）
    db.rows.delete('pay.rechargeEnabled');
    db.rows.delete('pay.withdrawEnabled');
    db.rows.delete('pay.coinPerYuan');
    db.rows.delete('pay.rechargePackages');
    db.rows.delete('pay.withdrawMinCoins');
    db.rows.delete('pay.withdrawMaxCoinsPerOrder');
    db.rows.delete('pay.withdrawDailyMaxCoins');
    // 广告片第 41 键删除 ⇒ 兜底方向 fail 方向空串（未配置 ⇒ 不渲染入口）
    db.rows.delete('ad.reliefAdpid');
    const probe = await startHttpProbe(svc);
    try {
      const { status, body } = await probe.get('/api/config');

      expect(status).toBe(200);
      expect(Object.keys(body.data).sort()).toEqual([...CLIENT_CONFIG_KEYS].sort());
      expect(body.data.baseScoreLevels).toEqual([]); // 既有空表语义
      expect(body.data.friendRoomEnabled).toBe(false); // fail-safe：未知 ⇒ 关
      expect(body.data.freeRoomEnabled).toBe(true); // 与种子一致：免费场保持现状开
      expect(body.data.goldRoomEnabled).toBe(true); // 与种子一致：默认开（原「说不清就不开」经 2026-10-04 裁决翻转）
      expect(body.data.reliefEnabled).toBe(false); // 说不清就不开
      expect(body.data.entryMultiplier).toBe(10); // 与种子一致：门槛提示退回初始倍率
      expect(body.data.rechargeEnabled).toBe(false); // 说不清就不开（钱面 fail-safe）
      expect(body.data.withdrawEnabled).toBe(false); // 说不清就不开（钱面 fail-safe）
      expect(body.data.coinPerYuan).toBe(100); // 与种子一致
      expect(body.data.rechargePackages).toEqual([]); // 空档位（与 baseScoreLevels 空表同向：钱的事不凭空造档位）
      expect(body.data.withdrawMinCoins).toBe(1000); // 与种子一致
      expect(body.data.withdrawMaxCoinsPerOrder).toBe(50000); // 与种子一致
      expect(body.data.withdrawDailyMaxCoins).toBe(100000); // 与种子一致
      expect(body.data.reliefAdpid).toBe(''); // fail 方向空串（未配置 ⇒ 救助入口不渲染）
    } finally {
      await probe.close();
    }
  });

  it('平行化回退：斗地主新键缺失 ⇒ 顶层与 games 读旧键；档位也回退旧表', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.set('room.freeRoomEnabled', { value: false, version: 2, updatedAt: 'x', updatedBy: 'x' });
    db.rows.set('room.goldRoomEnabled', { value: false, version: 2, updatedAt: 'x', updatedBy: 'x' });
    db.rows.set('room.friendRoomEnabled', { value: true, version: 2, updatedAt: 'x', updatedBy: 'x' });
    db.rows.set('currency.entryMultiplier', { value: 7, version: 2, updatedAt: 'x', updatedBy: 'x' });
    db.rows.set('game.baseScoreLevels', {
      value: [{ name: '旧表', baseScore: 20 }],
      version: 2,
      updatedAt: 'x',
      updatedBy: 'x',
    });
    for (const key of [
      'game.doudizhu.freeRoomEnabled',
      'game.doudizhu.goldRoomEnabled',
      'game.doudizhu.friendRoomEnabled',
      'game.doudizhu.entryMultiplier',
      'game.levels.doudizhu',
    ]) {
      db.rows.delete(key);
    }
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.freeRoomEnabled).toBe(false);
      expect(body.data.goldRoomEnabled).toBe(false);
      expect(body.data.friendRoomEnabled).toBe(true);
      expect(body.data.entryMultiplier).toBe(7);
      expect(body.data.baseScoreLevels).toEqual([{ name: '旧表', baseScore: 20 }]);
      expect(body.data.games.doudizhu.freeRoomEnabled).toBe(false);
      expect(body.data.games.doudizhu.goldRoomEnabled).toBe(false);
      expect(body.data.games.doudizhu.friendRoomEnabled).toBe(true);
      expect(body.data.games.doudizhu.entryMultiplier).toBe(7);
      expect(body.data.games.doudizhu.baseScoreLevels).toEqual([{ name: '旧表', baseScore: 20 }]);
    } finally {
      await probe.close();
    }
  });

  it('平行化回退：跑得快新键缺失 ⇒ 保守默认（免费开、金币关、好友房关、门槛 10）', async () => {
    const { svc, db } = makeService(seedDb());
    for (const key of [
      'game.paodekuai.freeRoomEnabled',
      'game.paodekuai.goldRoomEnabled',
      'game.paodekuai.friendRoomEnabled',
      'game.paodekuai.entryMultiplier',
    ]) {
      db.rows.delete(key);
    }
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.games.paodekuai.freeRoomEnabled).toBe(true);
      expect(body.data.games.paodekuai.goldRoomEnabled).toBe(false);
      expect(body.data.games.paodekuai.friendRoomEnabled).toBe(false);
      expect(body.data.games.paodekuai.entryMultiplier).toBe(10);
    } finally {
      await probe.close();
    }
  });

  it('reliefThresholdCoins：坏值 ⇒ null（恒下发），合法值 ⇒ number', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.set('currency.reliefThresholdCoins', {
      value: '300',
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    const probe = await startHttpProbe(svc);
    try {
      const bad = await probe.get('/api/config');
      expect('reliefThresholdCoins' in bad.body.data).toBe(true);
      expect(bad.body.data.reliefThresholdCoins).toBeNull();

      db.rows.set('currency.reliefThresholdCoins', {
        value: 300,
        version: 3,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const good = await probe.get('/api/config');
      expect(good.body.data.reliefThresholdCoins).toBe(300);
    } finally {
      await probe.close();
    }
  });

  it('新 int 键存在但越界 ⇒ 代码默认，不回退旧键（门槛/价格同口径）', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.set('game.doudizhu.entryMultiplier', {
      value: 0,
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    db.rows.set('currency.entryMultiplier', {
      value: 7,
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    db.rows.set('game.doudizhu.cardCounterPricePerGameCoins', {
      value: -1,
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    db.rows.set('game.cardCounterPricePerGameCoins', {
      value: 20,
      version: 2,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.entryMultiplier).toBe(10);
      expect(body.data.games.doudizhu.entryMultiplier).toBe(10);
      expect(body.data.cardCounterPricePerGameCoins).toBe(10);
    } finally {
      await probe.close();
    }
  });

  it('game.mahjong.xzdd.rules 合法 ⇒ 顶层镜像与 variants.xzdd 都下发客户端白名单视图', async () => {
    const { svc } = makeService(seedDb());
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.games.mahjong.mahjongRules).toEqual(
        mahjongRulesClientView(DEFAULT_CHENGDU_RULES),
      );
      expect(body.data.games.mahjong.mahjongRules).not.toHaveProperty('claimWindowMs');
      expect(body.data.games.mahjong.mahjongRules).not.toHaveProperty('preset');
      // 变体级规则同源（xzdd）；xlch 的规则独立（种子相同）
      expect(body.data.games.mahjong.variants?.xzdd?.mahjongRules).toEqual(
        mahjongRulesClientView(DEFAULT_CHENGDU_RULES),
      );
      expect(body.data.games.mahjong.variants?.xlch?.mahjongRules).toEqual(
        mahjongRulesClientView(DEFAULT_CHENGDU_RULES),
      );
    } finally {
      await probe.close();
    }
  }, 20000);

  it('rules 缺失/null/{}/坏值 ⇒ 不下发 mahjongRules（不 500）', async () => {
    for (const value of [undefined, null, {}, { nope: 1 }, { fanCap: 99 }]) {
      const { svc, db } = makeService(seedDb());
      if (value === undefined) db.rows.delete('game.mahjong.xzdd.rules');
      else db.rows.set('game.mahjong.xzdd.rules', { value, version: 2, updatedAt: 'x', updatedBy: 'x' });
      const probe = await startHttpProbe(svc);
      try {
        const { body } = await probe.get('/api/config');
        expect(body.data.games.mahjong).not.toHaveProperty('mahjongRules');
        expect(body.data.games.mahjong.variants?.xzdd).not.toHaveProperty('mahjongRules');
      } finally {
        await probe.close();
      }
    }
  }, 20000);
});

describe('games.mahjong.variants.sx（山西麻将配置下发）', () => {
  it('sx 对称字段/规则视图/档位/倍率；顶层与其它变体形状不变', async () => {
    const { svc, db } = makeService(seedDb());
    const set = (key: string, value: unknown) =>
      db.rows.set(key, { value, version: 3, updatedAt: 'admin', updatedBy: 'admin' });
    const levels = [{ name: '山西档', baseScore: 25, entryFeePercent: 0 }];
    set('game.mahjong.enabled', true);
    set('game.mahjong.sx.enabled', true);
    set('game.mahjong.sx.entryMultiplier', 30);
    set('game.levels.mahjong.sx', levels);
    set('game.mahjong.sx.freeRoomEnabled', true);
    set('game.mahjong.sx.goldRoomEnabled', false);
    set('game.mahjong.sx.friendRoomEnabled', true);
    set('game.mahjong.sx.rules', { preset: 'shanxi', sx: { tingMode: 'required' } });
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(Object.keys(body.data)).toHaveLength(23);
      expect(Object.keys(body.data.games.mahjong.variants ?? {})).toEqual(['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']);
      expect(body.data.games.mahjong.variants.sx).toMatchObject({
        enabled: true,
        entryMultiplier: 30,
        baseScoreLevels: levels,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
      });
      expect(body.data.games.mahjong.variants.sx.mahjongRules?.sx?.tingMode).toBe('required');
      expect(body.data.games.mahjong.variants.sx.mahjongRules?.sx?.lackMode).toBe('none');
    } finally {
      await probe.close();
    }
  });

  it('sx 规则错 preset ⇒ 不下发 mahjongRules（静态回退）；缺 sx 键 ⇒ enabled false/倍率 10', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.set('game.mahjong.sx.rules', {
      value: { preset: 'chengdu' },
      version: 3,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    db.rows.delete('game.mahjong.sx.enabled');
    db.rows.delete('game.mahjong.sx.entryMultiplier');
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      const sx = body.data.games.mahjong.variants.sx;
      expect(sx.enabled).toBe(false);
      expect(sx.entryMultiplier).toBe(10);
      expect(sx).not.toHaveProperty('mahjongRules');
    } finally {
      await probe.close();
    }
  });
});


describe('games.mahjong.variants.xzdd_hz/xlch_hz（红中变体配置）', () => {
  it('六槽顺序；enabled 按自身键与总闸合成、缺键 false；缺键规则默认 hz（112 张）；倍率读自身键', async () => {
    const { svc, db } = makeService(seedDb());
    const set = (key: string, value: unknown) =>
      db.rows.set(key, { value, version: 3, updatedAt: 'admin', updatedBy: 'admin' });
    set('game.mahjong.enabled', true);
    set('game.mahjong.xzdd_hz.enabled', true);
    set('game.mahjong.xlch_hz.enabled', true);
    set('game.mahjong.xzdd_hz.entryMultiplier', 25);
    // 删除 xlch_hz.rules 验证缺键默认 hz 规则
    db.rows.delete('game.mahjong.xlch_hz.rules');
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(Object.keys(body.data.games.mahjong.variants ?? {})).toEqual([
        'xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj',
      ]);
      expect(body.data.games.mahjong.variants.xzdd_hz).toMatchObject({
        enabled: true,
        entryMultiplier: 25,
      });
      expect(body.data.games.mahjong.variants.xzdd_hz.mahjongRules?.hz).toBeDefined();
      expect(body.data.games.mahjong.variants.xlch_hz).toMatchObject({
        enabled: true,
        entryMultiplier: 10,
      });
      expect(body.data.games.mahjong.variants.xlch_hz.mahjongRules?.hz?.fan?.goldenWaitMode).toBe(
        'natural',
      );
      // 缺键默认 false
      db.rows.delete('game.mahjong.xzdd_hz.enabled');
      const missing = await probe.get('/api/config');
      expect(missing.body.data.games.mahjong.variants.xzdd_hz.enabled).toBe(false);
      // 总闸关 ⇒ 合成 false
      set('game.mahjong.enabled', false);
      const off = await probe.get('/api/config');
      expect(off.body.data.games.mahjong.variants.xlch_hz.enabled).toBe(false);
    } finally {
      await probe.close();
    }
  });

  it('hz 规则坏 preset ⇒ 不下发 mahjongRules；缺 hz 键也拒绝', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.set('game.mahjong.xzdd_hz.rules', {
      value: { preset: 'chengdu' },
      version: 3, updatedAt: 'admin', updatedBy: 'admin',
    });
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      expect(body.data.games.mahjong.variants.xzdd_hz).not.toHaveProperty('mahjongRules');
    } finally {
      await probe.close();
    }
  });
});

describe('GET /api/config：pdkRules / ddzRules（好友房规则表单基线）', () => {
  it('pdkRules 随现有跑得快配置键变化；坏值 ⇒ 不下发（客户端回落默认）', async () => {
    const { svc, db } = makeService(seedDb());
    const probe = await startHttpProbe(svc);
    try {
      db.rows.set('game.paodekuai.multiplierCap', {
        value: 32,
        version: 2,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body } = await probe.get('/api/config');
      expect(body.data.games.paodekuai.pdkRules).toEqual({
        ...DEFAULT_PDK_RULES,
        multiplierCap: 32,
      });
      expect(body.data.games.doudizhu.ddzRules).toEqual({ ...DEFAULT_DDZ_RULES });

      db.rows.set('game.paodekuai.multiplierCap', {
        value: 9999,
        version: 3,
        updatedAt: 'admin',
        updatedBy: 'admin',
      });
      const { body: bad } = await probe.get('/api/config');
      expect(bad.code).toBe(ErrCode.OK);
      expect(bad.data.games.paodekuai).not.toHaveProperty('pdkRules');
      expect(bad.data.games.doudizhu.ddzRules).toEqual({ ...DEFAULT_DDZ_RULES });
    } finally {
      await probe.close();
    }
  });
});


describe('games.mahjong.variants.ermj（二人麻将配置下发）', () => {
  it('默认关闭：variants.ermj enabled=false、rules 视图含 ermj 默认 12 字段、supportedPlayerCounts 收窄为 [4]', async () => {
    const probe = await startHttpProbe(makeService(seedDb()).svc);
    try {
      const { body } = await probe.get('/api/config');
      const mahjong = body.data.games.mahjong;
      expect(mahjong.supportedPlayerCounts).toEqual([4]);
      expect(mahjong.variants.ermj.enabled).toBe(false);
      expect(mahjong.variants.ermj.mahjongRules).toEqual(
        mahjongRulesClientView(DEFAULT_ERMJ_RULES),
      );
      expect(mahjong.variants.ermj.mahjongRules.ermj).toEqual(DEFAULT_ERMJ_RULES_INPUT.ermj);
    } finally {
      await probe.close();
    }
  });

  it('开启生效：enabled 随总闸+变体开关合成，supportedPlayerCounts=[2,4]；规范化完整配置与 4 键输入均可读', async () => {
    const { svc, db } = makeService(seedDb());
    const set = (key: string, value: unknown) =>
      db.rows.set(key, { value, version: 4, updatedAt: 'admin', updatedBy: 'admin' });
    const levels = [{ name: '二人档', baseScore: 20, entryFeePercent: 0 }];
    const normalizedRules = {
      ...DEFAULT_ERMJ_RULES,
      claimWindowMs: 7000,
      ermj: { ...DEFAULT_ERMJ_RULES.ermj!, minFanToHu: 2, allowChi: false },
    };
    set('game.mahjong.enabled', true);
    set('game.mahjong.ermj.enabled', true);
    set('game.mahjong.ermj.entryMultiplier', 30);
    set('game.levels.mahjong.ermj', levels);
    set('game.mahjong.ermj.freeRoomEnabled', true);
    set('game.mahjong.ermj.friendRoomEnabled', true);
    set('game.mahjong.ermj.rules', normalizedRules);
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      const mahjong = body.data.games.mahjong;
      expect(mahjong.supportedPlayerCounts).toEqual([2, 4]);
      expect(mahjong.variants.ermj).toMatchObject({
        enabled: true,
        entryMultiplier: 30,
        baseScoreLevels: levels,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
      });
      expect(mahjong.variants.ermj.mahjongRules.ermj?.minFanToHu).toBe(2);
      expect(mahjong.variants.ermj.mahjongRules.ermj?.allowChi).toBe(false);
      expect(mahjong.variants.ermj).not.toHaveProperty('exchangeThreeSelectable');

      // 4 键规范输入（admin PUT 形态）同样可读
      set('game.mahjong.ermj.rules', {
        ...DEFAULT_ERMJ_RULES_INPUT,
        ermj: { ...DEFAULT_ERMJ_RULES_INPUT.ermj, minFanToHu: 9 },
      });
      const second = await probe.get('/api/config');
      expect(second.body.data.games.mahjong.variants.ermj.mahjongRules.ermj?.minFanToHu).toBe(9);
      expect(second.body.data.games.mahjong.supportedPlayerCounts).toEqual([2, 4]);

      // 总闸关 ⇒ ermj.enabled=false 且 2 人能力收回
      set('game.mahjong.enabled', false);
      const off = await probe.get('/api/config');
      expect(off.body.data.games.mahjong.variants.ermj.enabled).toBe(false);
      expect(off.body.data.games.mahjong.supportedPlayerCounts).toEqual([4]);

      // 变体开关关（总闸开）⇒ 同样收窄
      set('game.mahjong.enabled', true);
      set('game.mahjong.ermj.enabled', false);
      const offVariant = await probe.get('/api/config');
      expect(offVariant.body.data.games.mahjong.variants.ermj.enabled).toBe(false);
      expect(offVariant.body.data.games.mahjong.supportedPlayerCounts).toEqual([4]);
    } finally {
      await probe.close();
    }
  });

  it('ermj 规则坏 preset/缺 ermj · 缺键也归类 fail-safe（不下发规则视图 / enabled=false）', async () => {
    const { svc, db } = makeService(seedDb());
    db.rows.set('game.mahjong.ermj.rules', {
      value: { preset: 'chengdu' },
      version: 3,
      updatedAt: 'admin',
      updatedBy: 'admin',
    });
    db.rows.delete('game.mahjong.ermj.enabled');
    const probe = await startHttpProbe(svc);
    try {
      const { body } = await probe.get('/api/config');
      const ermj = body.data.games.mahjong.variants.ermj;
      expect(ermj.enabled).toBe(false);
      expect(ermj).not.toHaveProperty('mahjongRules');
      expect(body.data.games.mahjong.supportedPlayerCounts).toEqual([4]);
    } finally {
      await probe.close();
    }
  });
});
