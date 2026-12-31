/**
 * slice-39：麻将两变体**完整平行配置**（2026-12-05 spec §9.1 的 11 个场景 + 真栈迁移升级夹具）。
 *
 * ─── 覆盖（spec §9.1 逐条）──────────────────────────────────────────────────
 *  ① 配置快照：23 麻将键 + `risk.predicate.sameIp/sameDevice` 整份保存/还原（slice-36/38 纪律：
 *     同机 4 账号匹配必须临时关谓词；收尾按**快照原值**还原并 GET 自证）。
 *  ② 独立开关：xzdd 关 ⇒ xlch 仍可匹配/开局；xlch 关 ⇒ xzdd 正常；总闸关 ⇒ `/api/config`
 *     两变体卡隐藏（合成 `enabled=false`）、两变体新入口 12012、**存量票暂停/保留**（不 12007）。
 *  ③ 独立档位/门槛：两变体不同 `baseScoreLevels`（xzdd 无 1200 档 ⇒ 10001 / xlch 有 ⇒ 可入）；
 *     金币门槛 = 底分 × **各自**倍率（同一余额 500：xzdd 需 800 拒 / xlch 需 300 过）；
 *     第九批：机器人水位 top = **本房底分** × 各自倍率（低档探针 base=15：xzdd top=150
 *     target∈[172,299] / xlch top=300 target∈[345,502]，两段互斥金额区间 + 清空 idle 池
 *     构造；旧「档位最大分×倍率」口径已废弃）。
 *  ④ 独立场次/补位/好友房：xzdd 免费关 / xlch 免费开（12010 vs 入队）；好友房 REST 建房
 *     （12006 vs 0）· 入座（12006 vs 0）· 列表**逐房**过滤（xlch 房可见 / xzdd 房隐藏）；
 *     补位开关独立（xzdd 单人票只收 `match.wait_prompt` / xlch 单人票 90s 内补 3 机器人开局）。
 *  ⑤ 独立规则番表：**只改 xzdd** 番值（pingHu 2）+ 封顶（fanCap 1）；xlch 保持独立规则
 *     （fanCap 6 / fanBase 0 为「同型结算可判别」的基线——见下方「⑤ 的判别力」）；两变体金币局
 *     的 `game.deal.mahjongRules` 快照各自不同、`/api/config` 规则视图各自不同；同型胡局
 *     结算**必然不同**（xzdd 任何胡的倍率恒 = 1；xlch 任何胡的倍率 = 2^fan ≥ 2）。
 *  ⑥ 独立抽水/SBR：xlch 抽水(30%) ≠ xzdd(10%)；结算/`currency_ops.burned_rake`/余额零和逐座
 *     精确一致（`Σdelta = -(rake + burn)`）；SBR 按变体：xzdd rules=sbr + `sbrGoldEnabled=false`
 *     ⇒ 金币开局**连续失败并取消**（10007 警告、无 `room.matched`、票清空）；置 true ⇒ 同批人
 *     可开局且会话规则快照 = sbr/burn48。
 *  ⑦ 队列隔离：xzdd 5 段 / xlch 6 段键、同底分互不串、meta 形状；**xzdd 关闸**后存量 xzdd 票
 *     在 30s 补位窗口后 12007，而同轮 xlch 票仍留队（闸只作用于关着的变体）。
 *  ⑧ 旧客户端镜像：`/api/config` 顶层 `games.mahjong` 字段 = `variants.xzdd`（`enabled` 为
 *     `总闸 && xzdd.enabled`）；`variants` 两套；顶层键集仍恰 `CLIENT_CONFIG_KEYS`（23）；
 *     整份响应无内部键（`game.mahjong.*` / `game.levels.mahjong` / 两个旧 xlch 键）泄漏。
 *  ⑨ admin：`/api/admin/config` 恰 **148** 键（2026-12-18 起含山西麻将 11 键）（与 protocol `CONFIG_KEYS` 精确相等）、旧 12 键
 *     缺席、两变体 rules/levels 在位（静态 admin UI 探针 = D1/D2，不在本 Node 片里跑）。
 *  ⑩ 真栈迁移升级夹具：mysqldump 整表快照 → seed 旧 12 键**非默认值**（rules 以 **JSON 字符串**
 *     形态入库 = `normalizeDbJson` 的字符串形态）→ 删 22 新键 + `migrations_config` 迁移行 →
 *     `docker restart ftl-config-service` → 断言 up 逐值（xzdd/xlch、xlch.enabled 强制 false、
 *     新键 version = 迁移前 globalMax、旧键消失、master 键不动、行登记恢复）→ 反向 SQL 执行
 *     migration.down 的等价 INSERT/DELETE（不依赖 TypeORM CLI）→ 断言旧键恢复/22 新键消失/
 *     回填 version = 全局 MAX+1 → **恢复整表 dump + 再重启 config-service**（后续切片看到种子）。
 *  ⑪ 半成品 `variants.xlch`（只有 `enabled`/`entryMultiplier`）：**只做 API 形状断言**（半成品只含
 *     合同内可选键、缺档位表=客户端判不可玩；客户端 DOM 渲染在 client 测试，不在本 Node 片里跑）。
 *
 * ─── ⑤ 的判别力（为什么 xlch 也改 fanBase）──────────────────────────────────
 * 「同一牌型两局结算不同」若只靠「xzdd 改番值 + 随便一局」是概率判据：胡牌牌型随机，改的番值
 * 未必出现。本片改用**结构性必然**：xzdd `fanCap=1, fanBase=1` ⇒ 任何胡的倍率恒 `2^0 = 1`；
 * xlch `fanBase=0, fanCap=6` ⇒ 任何胡的倍率 `2^fan ≥ 2`。两局各至少一胡时「同型结算必然不同」
 * 是确定性的；fanTable.pingHu=2 的改动仍只落在 xzdd（/api/config 视图逐值断言）。
 * 胡本身仍是概率（keep-connection 出牌启发式把单局成胡率提到 ~95%，见 slice-38 文件头），
 * 故每局最多 4 次重开；4 局全零胡 = **硬失败**（不是跳过）。
 *
 * ─── 时长预算 ───────────────────────────────────────────────────────────────
 * 迁移夹具 2 次 config-service 重启（~40s）；两枚金币机器人探针各含 30s 补位窗口；两金币局
 * 各放宽到 10 分钟专用预算；SBR 负对照要等 5 次开局尝试取消（~30s）。整片预计 6–10 分钟。
 *
 * ─── 副作用与还原 ───────────────────────────────────────────────────────────
 * 配置：23 麻将键 + 2 谓词整份快照/还原（finally 兜底 + GET 读数自证）。资金：dev 栈管理面
 * 注资（金币局 4 人、机器人池、探针账号）；机器人 idle 池在探针前被**清零**（构造 ensure 的
 * 确定水位证据；机器人余额属测试基础设施，不还原）。真库：迁移夹具整表 dump/restore。
 * 探针/金币局留下的房间交给 trustee 自走，不影响后续夹具（slice-38 同例）。
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  CLIENT_CONFIG_KEYS,
  CONFIG_KEYS,
  ErrCode,
  type MahjongAction,
  type MahjongPlayerView,
  type MahjongRulesConfig,
  type MahjongScoreEvent,
  type MahjongVariant,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  assertNoLeak,
  Checks,
  ConformanceError,
  fieldSetViolations,
  info,
  sleep,
  step,
} from '../lib/assert';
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
  assertMustDiscard,
  currentMahjongView,
  mahjongMatchPayload,
  startMahjongRoom,
  type MahjongRoom,
} from '../lib/mahjong-driver';
import { mysqlExec, mysqlNum, mysqlRows, mysqlText } from '../lib/mysql';
import { redisRaw, redisReplyText } from '../lib/redis';

// ────────────────────────────────────────────────────────────────────────────
// 常量
// ────────────────────────────────────────────────────────────────────────────

const REPO_ROOT = resolve(__dirname, '../../../..');

const VARIANTS: readonly MahjongVariant[] = ['xzdd', 'xlch'];
/** S1 红中变体（暗上线；不并入迁移夹具的旧两变体 22 键集）。 */
const HZ_VARIANTS: readonly MahjongVariant[] = ['xzdd_hz', 'xlch_hz'];
const HZ_CONFIG_KEYS = HZ_VARIANTS.flatMap((v) => [
  `game.mahjong.${v}.enabled`,
  `game.mahjong.${v}.freeRoomEnabled`,
  `game.mahjong.${v}.goldRoomEnabled`,
  `game.mahjong.${v}.friendRoomEnabled`,
  `game.mahjong.${v}.freeBotFillEnabled`,
  `game.mahjong.${v}.goldBotFillEnabled`,
  `game.mahjong.${v}.entryMultiplier`,
  `game.mahjong.${v}.rakePercent`,
  `game.mahjong.${v}.sbrGoldEnabled`,
  `game.mahjong.${v}.rules`,
  `game.levels.mahjong.${v}`,
]);

/** 域总闸（两变体共用；spec §4.2 保留的唯一旧键）。 */
const MASTER_KEY = 'game.mahjong.enabled';

/** 每变体 10 个 `game.mahjong.<v>.<field>` 键 + 1 个 `game.levels.mahjong.<v>`。 */
const VARIANT_FIELDS = [
  'enabled',
  'freeRoomEnabled',
  'goldRoomEnabled',
  'friendRoomEnabled',
  'freeBotFillEnabled',
  'goldBotFillEnabled',
  'entryMultiplier',
  'rakePercent',
  'sbrGoldEnabled',
  'rules',
] as const;

const MAHJONG_CONFIG_KEYS: readonly string[] = [
  MASTER_KEY,
  ...VARIANTS.flatMap((variant) => [
    ...VARIANT_FIELDS.map((field) => `game.mahjong.${variant}.${field}`),
    `game.levels.mahjong.${variant}`,
  ]),
];

/** 迁移（1799000000000）删除的 12 个旧共用键（spec §4.2 逐字）。 */
const OLD_SHARED_FIELDS = [
  'freeRoomEnabled',
  'goldRoomEnabled',
  'friendRoomEnabled',
  'freeBotFillEnabled',
  'goldBotFillEnabled',
  'entryMultiplier',
  'rakePercent',
  'sbrGoldEnabled',
  'rules',
] as const;

const OLD_MAHJONG_KEYS: readonly string[] = [
  ...OLD_SHARED_FIELDS.map((field) => `game.mahjong.${field}`),
  'game.mahjong.xlchEnabled',
  'game.mahjong.xlchEntryMultiplier',
  'game.levels.mahjong',
];

/** 迁移的类名 / 时间戳（`migrations_config` 的登记行）。 */
const MIGRATION_NAME = 'MahjongVariantConfigSplit1799000000000';
const MIGRATION_TIMESTAMP = 1_799_000_000_000;

/** slice-36 纪律：同机 4 个 conformance 账号匹配，两个谓词必须临时关闭。 */
const RISK_PREDICATE_KEYS = ['risk.predicate.sameIp', 'risk.predicate.sameDevice'] as const;

/** 场景 ③ 的判别档位/倍率：xzdd 无 1200 档；两变体门槛/水位可判别。 */
const LEVELS_XZDD = [
  { name: 'E2血战-休闲', baseScore: 15, entryFeePercent: 0 },
  { name: 'E2血战-标准', baseScore: 80, entryFeePercent: 0 },
];
const LEVELS_XLCH = [
  { name: 'E2血流-休闲', baseScore: 15, entryFeePercent: 0 },
  { name: 'E2血流-豪侠', baseScore: 1200, entryFeePercent: 0 },
];
const MULT_XZDD = 10;
const MULT_XLCH = 20;
/** 金币门槛判别值（场景 ③）：xzdd 80×10=800；xlch 15×20=300。 */
const BASE_GOLD_XZDD = 80;
const BASE_GOLD_XLCH = 15;
/**
 * 第九批：机器人水位探针底分（两变体都取非最高档 15 —— 证明按**本房底分**×倍率，
 * 而非「最高档 × 倍率」）：xzdd 15×10=150 / xlch 15×20=300（target 区间互斥）。
 */
const TOP_BASE_XZDD = 15;
const TOP_BASE_XLCH = 15;
const TOP_XZDD = TOP_BASE_XZDD * MULT_XZDD;
const TOP_XLCH = TOP_BASE_XLCH * MULT_XLCH;
const TARGET_XZDD_MIN = Math.floor(TOP_XZDD * 1.15);
const TARGET_XZDD_MAX = Math.floor(TOP_XZDD * 1.15) + Math.floor(TOP_XZDD * 0.2) + 97;
const TARGET_XLCH_MIN = Math.floor(TOP_XLCH * 1.15);
const TARGET_XLCH_MAX = Math.floor(TOP_XLCH * 1.15) + Math.floor(TOP_XLCH * 0.2) + 97;

/** 场景 ⑤ 的规则（只有 xzdd 改番值/封顶；xlch 的 fanBase=0 是判别基线，见文件头）。 */
const RULES_XZDD = {
  preset: 'chengdu',
  fanCap: 1,
  fanBase: 1,
  fanTable: { pingHu: 2 },
};
const RULES_XLCH = {
  preset: 'chengdu',
  fanCap: 6,
  fanBase: 0,
};

/** 场景 ⑥ 的抽水（两变体不同）与金币局资金。 */
const RAKE_XZDD = 10;
const RAKE_XLCH = 30;
const GOLD_FUNDS = 100_000;

/** 金币局驱动预算（xlch 必打满整墙；keep-connection 策略下本机实测 ~1–2 分钟）。 */
const DRIVE_TIMEOUT_MS = 600_000;
/** 好局重试上限（与 slice-38 同口径：单局成胡率 ~95%，4 局全零胡 = 硬失败）。 */
const GAME_ATTEMPTS = 4;

/** 迁移夹具 seed 的旧 12 键（非默认值；rules 以 JSON 字符串入库覆盖 normalizeDbJson）。 */
const MIGRATION_OLD_RULES = {
  preset: 'sbr',
  rulesVersion: 2,
  fanBase: 0,
  fanCap: 3,
  exchangeThreeEnabled: false,
};
const LEVELS_MIGRATION = [
  { name: 'E2迁移-标准', baseScore: 95, entryFeePercent: 5 },
  { name: 'E2迁移-豪侠', baseScore: 770, entryFeePercent: 0 },
];

const RUN_TAG = `${Date.now().toString(36).toUpperCase().slice(-4)}${Math.floor(Math.random() * 1296)
  .toString(36)
  .toUpperCase()
  .padStart(2, '0')}`;
let aidSeq = 0;
const AID = (s: string): string => `s39-${RUN_TAG}-${aidSeq++}-${s}`;

// ────────────────────────────────────────────────────────────────────────────
// 纯函数（导出供单测；不 import 服务端源码 —— 独立 oracle）
// ────────────────────────────────────────────────────────────────────────────

/** 键序无关的 JSON 文本（管理面回读比对用：MySQL JSON 可能重排对象键）。 */
export function stableJson(value: unknown): string {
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

/** 迁移夹具 seed 的旧 12 键（JS 值形态）。 */
export interface MigrationOldInput {
  freeRoomEnabled: unknown;
  goldRoomEnabled: unknown;
  friendRoomEnabled: unknown;
  freeBotFillEnabled: unknown;
  goldBotFillEnabled: unknown;
  entryMultiplier: unknown;
  rakePercent: unknown;
  sbrGoldEnabled: unknown;
  rules: unknown;
  levels: unknown;
  xlchEnabled: unknown;
  xlchEntryMultiplier: unknown;
}

/**
 * migration `up` 的**期望输出**（22 个新键的完整键名 → 值）。
 *
 * 口径 = `packages/config-service/src/migrations/1799000000000-MahjongVariantConfigSplit.ts`：
 *  - 两变体复制旧共用 9 字段 + 档位；
 *  - `xzdd.enabled=true`、`xlch.enabled=false`（**强制暗上线，不继承旧 `xlchEnabled`**）；
 *  - `xlch.entryMultiplier = 旧 xlchEntryMultiplier`（夹具给全 12 键，不测 fallback）；
 *  - `rules` 原样（夹具以 JSON 字符串入库；migration `normalizeDbJson` 解析后写对象）。
 */
export function expectedUpConfigValues(old: MigrationOldInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const variant of VARIANTS) {
    out[`game.mahjong.${variant}.enabled`] = variant === 'xzdd';
    for (const field of OLD_SHARED_FIELDS) {
      out[`game.mahjong.${variant}.${field}`] =
        variant === 'xlch' && field === 'entryMultiplier'
          ? old.xlchEntryMultiplier
          : old[field];
    }
    out[`game.levels.mahjong.${variant}`] = old.levels;
  }
  return out;
}

/**
 * migration `down` 的**期望输出**（12 个旧键的完整键名 → 值）。
 *
 * 口径 = 迁移 `down`：旧共用 9 字段 + 档位取 `xzdd.*`；`xlchEnabled` 取 `xlch.enabled`；
 * `xlchEntryMultiplier` 取 `xlch.entryMultiplier`。
 */
export function expectedDownConfigValues(upValues: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of OLD_SHARED_FIELDS) {
    out[`game.mahjong.${field}`] = upValues[`game.mahjong.xzdd.${field}`];
  }
  out['game.levels.mahjong'] = upValues['game.levels.mahjong.xzdd'];
  out['game.mahjong.xlchEnabled'] = upValues['game.mahjong.xlch.enabled'];
  out['game.mahjong.xlchEntryMultiplier'] = upValues['game.mahjong.xlch.entryMultiplier'];
  return out;
}

/**
 * 抽水期望（room-service `computeMahjongSettlement` 逐字）：抽水只对**事件后正收益**计，
 * 逐座 `floor(delta × rakePercent / 100)`，抽走部分进 burn.rake、不重新分配。
 * 前提 = 无余额截断（本片四座预充 10 万，任何单局支付远低于该值）。
 */
export function expectedRakeTotal(
  scoreChanges: ReadonlyArray<{ seat: number; delta: number }>,
  rakePercent: number,
): number {
  let total = 0;
  for (const change of scoreChanges) {
    if (change.delta <= 0) continue;
    total += Math.floor((change.delta * rakePercent) / 100);
  }
  return total;
}

/**
 * 每座钱包净变动期望（无截断前提）：`结算净额 − 该座抽水 − 该座花猪 burn`。
 * 零和口径：`Σ期望 = −(rakeTotal + burnTotal)`（事件账本身零和）。
 */
export function expectedWalletDeltaBySeat(
  scoreChanges: ReadonlyArray<{ seat: number; delta: number }>,
  rakePercent: number,
  burn: ReadonlyArray<{ seat: number; amount: number }>,
): Map<number, number> {
  const burnBySeat = new Map<number, number>();
  for (const b of burn) burnBySeat.set(b.seat, (burnBySeat.get(b.seat) ?? 0) + b.amount);
  const out = new Map<number, number>();
  for (const change of scoreChanges) {
    const rake = change.delta > 0 ? Math.floor((change.delta * rakePercent) / 100) : 0;
    out.set(change.seat, change.delta - rake - (burnBySeat.get(change.seat) ?? 0));
  }
  return out;
}

/**
 * 胡事件的番/倍率/付款额违例（独立 oracle；只读结算事件 + 本变体规则参数）。
 *
 * 规则链（shared `scoring.ts` + `actions.ts`）：`fan ≤ fanCap`；
 * `multiplier = 2^max(0, fan − fanBase)`；每个付款人 `amount = multiplier×base
 * （+ selfDrawBonusBase×base，自摸且 selfDrawMode ∈ {addBase,addPoint} 时为 +1 倍底）`。
 */
export function huEventViolations(
  events: ReadonlyArray<MahjongScoreEvent>,
  opts: { fanCap: number; fanBase: number; baseScore: number },
): string[] {
  const out: string[] = [];
  for (const event of events) {
    if (event.kind !== 'hu') continue;
    if (!(event.fan <= opts.fanCap)) {
      out.push(`seat ${event.seat} fan ${event.fan} > cap ${opts.fanCap}`);
    }
    const expectedMultiplier = 2 ** Math.max(0, event.fan - opts.fanBase);
    if (event.multiplier !== expectedMultiplier) {
      out.push(
        `seat ${event.seat} multiplier ${event.multiplier} != ${expectedMultiplier}（fan ${event.fan} fanBase ${opts.fanBase}）`,
      );
    }
    const base = expectedMultiplier * opts.baseScore;
    for (const payer of event.payers) {
      if (payer.amount !== base && payer.amount !== base + opts.baseScore) {
        out.push(
          `payer seat ${payer.seat} amount ${payer.amount} ∉ {${base}, ${base + opts.baseScore}}（seat ${event.seat} fan ${event.fan}）`,
        );
      }
    }
  }
  return out;
}

/** 半成品 `variants.xlch` 的字段违例：只允许 `ClientGameVariantConfig` 的可选键（多键即红）。 */
export function halfVariantViolations(
  half: Record<string, unknown>,
  allowedKeys: readonly string[],
): string[] {
  return Object.keys(half)
    .filter((key) => !allowedKeys.includes(key))
    .map((key) => `多 ${key}`);
}

/** `ClientGameVariantConfig` 的 wire 键集（protocol §7.1；全部可选）。 */
export const VARIANT_WIRE_KEYS = [
  'enabled',
  'supportedPlayerCounts',
  'entryMultiplier',
  'baseScoreLevels',
  'freeRoomEnabled',
  'goldRoomEnabled',
  'friendRoomEnabled',
  'exchangeThreeSelectable',
  'mahjongRules',
] as const;

// ────────────────────────────────────────────────────────────────────────────
// 小工具：配置 / Redis / 管理资金 / docker
// ────────────────────────────────────────────────────────────────────────────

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

async function putConfigOrThrow(admin: string, key: string, value: unknown): Promise<void> {
  const res = await adminPutConfig(key, value, admin);
  if (res.body?.code !== ErrCode.OK) {
    throw new ConformanceError(`PUT ${key}=${JSON.stringify(value)} 失败：HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
}

/** 23 麻将键 + 2 谓词的快照（任一键缺失 ⇒ 立即失败 = 迁移没跑）。 */
async function snapshotConfig(
  admin: string,
): Promise<{ values: Map<string, unknown>; versions: Map<string, number>; globalVersion: number }> {
  const cfg = await readAdminConfig(admin);
  const values = new Map<string, unknown>();
  const versions = new Map<string, number>();
  for (const key of [...MAHJONG_CONFIG_KEYS, ...RISK_PREDICATE_KEYS]) {
    const entry = cfg.config[key];
    if (entry === undefined) {
      throw new ConformanceError(`管理面配置缺键 ${key}（config-service 迁移未跑？）`);
    }
    values.set(key, entry.value);
    versions.set(key, entry.version);
  }
  return { values, versions, globalVersion: cfg.version };
}

/** 整份快照还原（新令牌避开管理写桶）+ GET 读数逐键自证。 */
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
  info(`整份配置已还原（${snapshot.size} 键，GET 读数逐键一致）`);
}

function redisText(args: string[]): string {
  const reply = redisRaw(args);
  if (reply.status !== 0) {
    throw new ConformanceError(`redis-cli ${args.join(' ')} 失败：${redisReplyText(reply) || '（无输出）'}`);
  }
  return redisReplyText(reply);
}

function redisLines(args: string[]): string[] {
  return redisText(args).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/** 管理面单笔调账（slice-18/38 同形；`ownerType` 缺省 = user）。返回 balanceAfter。 */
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
      reason: `slice39 ${RUN_TAG}`,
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

/** 补足到 `target`（已足额 ⇒ 零调用；唯一 actionId 防副作用重放）。 */
async function topUpTo(admin: string, ownerId: string, target: number, why: string): Promise<number> {
  const current = await adminBalance(admin, ownerId);
  if (current >= target) return current;
  const after = await adminAdjust(admin, ownerId, target - current, AID(`topup-${why}`));
  if (after < target) throw new ConformanceError(`补足 ${ownerId} 到 ${target} 后余额仍为 ${after}`);
  return after;
}

/** 机器人池（ensure 的付款方）注资。 */
async function ensureRobotPool(admin: string, target: number): Promise<void> {
  const pool = await adminBalance(admin, 'robot-pool');
  if (pool < target) {
    await adminAdjust(admin, 'robot-pool', target - pool, AID('pool-topup'), 'robot');
    info(`robot-pool 注资 ${target - pool}（余额 ${pool} → ≥${target}）`);
  }
}

/** 机器人服务固定池键（mahjong 无旧别名；见 robot-service `botPoolKey`）。 */
const MAHJONG_BOT_POOL_KEY = 'bot:pool:mahjong';

/**
 * 把 idle 麻将机器人余额清零（构造「ensure 必然发生」的水位证据）。
 *
 * 第九批 ensure 语义：余额 `< refillLine` 补到 target、`> recallLine` 回收至 target、带内跳过。
 * 脏栈里机器人可能带着上一局的带内余额（≥ refillLine 且 ≤ recallLine ⇒ ensure 跳过）⇒
 * 不先清零，探针读到的余额无法判别 `target` 区间。清零 = 测试基建动作（机器人余额不是
 * 任何断言的真源）。
 * ⚠️ 管理写桶 30 次/5 分钟按**令牌**：超过 20 次写就换一枚新令牌。
 */
async function drainIdleMahjongBots(adminIn: string, why: string): Promise<{ admin: string; drained: number; seen: number }> {
  let admin = adminIn;
  const botIds = redisLines(['ZRANGE', MAHJONG_BOT_POOL_KEY, '0', '-1']);
  let writes = 0;
  let drained = 0;
  for (const botId of botIds) {
    const balance = await adminBalance(admin, botId);
    if (balance <= 0) continue;
    if (writes >= 20) {
      admin = await adminLogin();
      writes = 0;
    }
    await adminAdjust(admin, botId, -balance, AID(`drain-${why}-${botId}`), 'robot');
    writes += 1;
    drained += 1;
  }
  info(`idle 麻将机器人清零（${why}）：池内 ${botIds.length} 个，实际清 ${drained} 个`);
  return { admin, drained, seen: botIds.length };
}

/** `docker inspect <container> --format {{.State.Health.Status}}` 的有界等待。 */
async function waitContainerHealthy(
  container: string,
  timeoutMs: number,
): Promise<{ ok: boolean; last: string }> {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  await sleep(1_500);
  for (;;) {
    const res = spawnSync('docker', ['inspect', container, '--format', '{{.State.Health.Status}}'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 20_000,
    });
    last = `${(res.stdout ?? '').trim() || (res.stderr ?? '').trim()}`;
    if (last === 'healthy') return { ok: true, last };
    if (Date.now() >= deadline) return { ok: false, last };
    await sleep(1_000);
  }
}

/** 容器日志尾部（迁移失败的归因材料）。 */
function dockerLogsTail(container: string, lines = 25): string {
  const res = spawnSync('docker', ['logs', '--tail', String(lines), container], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 20_000,
  });
  return `${(res.stdout ?? '')}${(res.stderr ?? '')}`.trim();
}

/**
 * `docker restart ftl-config-service` → 容器 healthy → 管理面登录可用。
 *
 * config-service 在**启动时**跑迁移（`migrationsRun: true`）⇒ healthy 即迁移已完成。
 * ⚠️ 健康后**最多两次**登录尝试：admin 登录失败桶 5 次/5 分钟（按 IP），不能在重启窗口
 * 里打满（打满后 5 分钟内所有管理登录 429）。
 */
async function restartConfigService(): Promise<void> {
  const res = spawnSync('docker', ['restart', 'ftl-config-service'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (res.status !== 0) {
    throw new ConformanceError(
      `docker restart ftl-config-service 失败（exit ${res.status}）：` +
        `${`${res.stderr ?? ''}${res.stdout ?? ''}`.trim().split('\n').slice(-3).join(' / ')}`,
    );
  }
  const health = await waitContainerHealthy('ftl-config-service', 120_000);
  if (!health.ok) {
    throw new ConformanceError(
      `ftl-config-service 重启后 120s 未 healthy（最后一次 ${health.last}）；日志尾部=` +
        dockerLogsTail('ftl-config-service'),
    );
  }
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await adminLogin();
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await sleep(1_500);
    }
  }
  throw new ConformanceError(
    `config-service healthy 后管理登录仍失败（两次）：${lastError}；日志尾部=` +
      dockerLogsTail('ftl-config-service'),
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 迁移夹具：真库 dump / seed / up / down / 恢复
// ────────────────────────────────────────────────────────────────────────────

/**
 * 迁移夹具的整表 dump（`runSlice39` finally 的兜底把手）。
 *
 * 夹具中途抛错（迁移/断言/重启失败）时，finally 用它把 `platform_config` 恢复成切片前的
 * 样子并重启 config-service —— 迁移夹具是**破坏性构造**，失败也不得把构造态留给后续切片。
 * 夹具成功收尾（整表恢复 + 重启 + 自证）后置回 `null`。
 */
let migrationFixtureDump: string | null = null;

/** `mysqldump platform_config` 的完整 SQL 文本（含 updated_at/updated_by/version）。 */
function dumpPlatformConfig(): string {  const res = spawnSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'mysql',
      'sh',
      '-c',
      'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --default-character-set=utf8mb4 ' +
        '--no-create-info --skip-add-locks --skip-triggers --set-gtid-purged=OFF "$MYSQL_DATABASE" platform_config',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 },
  );
  if (res.status !== 0) {
    throw new ConformanceError(
      `mysqldump platform_config 失败（exit ${res.status}）：` +
        `${(res.stderr ?? '').trim().split('\n').slice(-3).join(' / ')}`,
    );
  }
  return String(res.stdout ?? '');
}

/** MySQL 字符串字面量的最小转义（我们的值全是 JSON 文本：无反引号、单引号需转义）。 */
function sqlString(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/**
 * 场景 ⑩ 的真栈迁移升级夹具。
 *
 * 断言面（spec §5.4 逐条）：
 *  - up：两变体 22 键逐值（含 xlch.enabled **强制 false**、xlch 倍率取旧专属键）；
 *    旧 12 键消失；新键 version = 迁移前 globalMax、全局 version 不下降；
 *    **JSON 字符串形态**的旧 rules 被 `normalizeDbJson` 解析为对象（不是二次编码）；
 *    `migrations_config` 行被重新登记；域总闸键 value/version 未被触碰。
 *  - down（等价反向 SQL，不依赖 TypeORM CLI）：旧 12 键逐值恢复、22 新键消失、回填 version =
 *    down 前全局 MAX + 1。
 *  - 收尾：恢复整表 dump（连 updated_at/updated_by）→ 再重启 config-service → GET 自证
 *    25 键 value/version 与切片刻的初始快照逐键一致。
 */
async function runMigrationFixture(
  checks: Checks,
  snapshot: { values: Map<string, unknown>; versions: Map<string, number>; globalVersion: number },
): Promise<void> {
  step('⑩ 真栈迁移升级夹具：seed 旧 12 键非默认值 → 删 22 新键 + 迁移行 → 重启 config-service → up 逐值/version → 反向 SQL down → 恢复整表并重启');

  // ── 0) 整表快照（mysqldump）+ 前置自证 ─────────────────────────────────
  const dump = dumpPlatformConfig();
  checks.that(dump.includes('INSERT INTO'), '⑩ 已取得 platform_config 整表 mysqldump 快照');
  migrationFixtureDump = dump; // finally 兜底恢复的把手（成功收尾会清空）
  const beforeCount = mysqlNum('SELECT COUNT(*) FROM `platform_config`');
  checks.eq(beforeCount, CONFIG_KEYS.length, '⑩ 迁移前 platform_config 恰全量 CONFIG_KEYS 键（170）');
  const masterVersion = mysqlNum(
    "SELECT `version` FROM `platform_config` WHERE `key`='game.mahjong.enabled'",
  );
  mysqlExec("UPDATE `platform_config` SET `value`='true' WHERE `key`='game.mahjong.enabled'");

  // ── 1) seed 旧 12 键（非默认值；rules 以 JSON **字符串**入库）────────────
  const oldRulesJson = JSON.stringify(MIGRATION_OLD_RULES);
  const oldLevelsJson = JSON.stringify(LEVELS_MIGRATION);
  mysqlExec(
    'INSERT INTO `platform_config` (`key`,`value`,`version`,`updated_at`,`updated_by`) VALUES ' +
      `('game.mahjong.freeRoomEnabled', 'true', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.goldRoomEnabled', 'false', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.friendRoomEnabled', 'true', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.freeBotFillEnabled', 'false', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.goldBotFillEnabled', 'true', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.entryMultiplier', '25', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.rakePercent', '7', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.sbrGoldEnabled', 'true', 1, NOW(3), 'e2-fixture'),` +
      // JSON 字符串（double-encoded）：migration 的 normalizeDbJson 必须解析它。
      `('game.mahjong.rules', CAST(JSON_QUOTE(${sqlString(oldRulesJson)}) AS JSON), 1, NOW(3), 'e2-fixture'),` +
      `('game.levels.mahjong', ${sqlString(oldLevelsJson)}, 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.xlchEnabled', 'true', 1, NOW(3), 'e2-fixture'),` +
      `('game.mahjong.xlchEntryMultiplier', '40', 1, NOW(3), 'e2-fixture')`,
  );
  checks.eq(
    mysqlText("SELECT JSON_TYPE(`value`) FROM `platform_config` WHERE `key`='game.mahjong.rules'"),
    'STRING',
    '⑩ 旧 rules 以 JSON 字符串形态入库（覆盖 normalizeDbJson 字符串形态）',
  );
  checks.eq(
    mysqlText("SELECT JSON_TYPE(`value`) FROM `platform_config` WHERE `key`='game.levels.mahjong'"),
    'ARRAY',
    '⑩ 旧档位以 JSON 数组形态入库（对照形态）',
  );

  // ── 2) 删除 22 新键 + migrations_config 迁移行 ──────────────────────────
  const newKeyList = MAHJONG_CONFIG_KEYS.filter((key) => key !== MASTER_KEY)
    .map((key) => sqlString(key))
    .join(',');
  mysqlExec(`DELETE FROM \`platform_config\` WHERE \`key\` IN (${newKeyList})`);
  checks.eq(
    mysqlNum(
      `SELECT COUNT(*) FROM \`platform_config\` WHERE \`key\` IN (${newKeyList})`,
    ),
    0,
    '⑩ 22 个新键已删除（模拟迁移前旧库）',
  );
  const migrationRows = mysqlNum(
    `SELECT COUNT(*) FROM \`migrations_config\` WHERE \`timestamp\`=${MIGRATION_TIMESTAMP}`,
  );
  checks.eq(migrationRows, 1, '⑩ migrations_config 有目标迁移行（重启前）');
  checks.eq(
    mysqlText(
      `SELECT \`name\` FROM \`migrations_config\` WHERE \`timestamp\`=${MIGRATION_TIMESTAMP}`,
    ),
    MIGRATION_NAME,
    '⑩ 迁移行 name 与类名逐字一致',
  );
  mysqlExec(`DELETE FROM \`migrations_config\` WHERE \`timestamp\`=${MIGRATION_TIMESTAMP}`);
  checks.eq(
    mysqlNum(`SELECT COUNT(*) FROM \`migrations_config\` WHERE \`timestamp\`=${MIGRATION_TIMESTAMP}`),
    0,
    '⑩ 迁移行已删除（下次启动会重跑）',
  );

  // ── 3) 迁移前 globalMax（重启前后不变；新键 version 期望值）──────────────
  const globalMaxPre = mysqlNum('SELECT COALESCE(MAX(`version`),0) FROM `platform_config`');
  checks.that(globalMaxPre >= 1, `⑩ 迁移前 globalMax ≥ 1（实测 ${globalMaxPre}）`);

  // ── 4) 重启触发迁移 ─────────────────────────────────────────────────────
  await restartConfigService();
  checks.ok('⑩ config-service 重启后 healthy（启动期迁移已执行）');

  // ── 5) up 断言（管理面直读 = config-service 每次查库）──────────────────
  let admin = await adminLogin();
  const up = await readAdminConfig(admin);
  const upKeys = Object.keys(up.config);
  checks.eq(upKeys.length, CONFIG_KEYS.length, '⑩ up 后 platform_config 恰全量 CONFIG_KEYS 键（170）');
  const expectedUp = expectedUpConfigValues({
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
    freeBotFillEnabled: false,
    goldBotFillEnabled: true,
    entryMultiplier: 25,
    rakePercent: 7,
    sbrGoldEnabled: true,
    rules: MIGRATION_OLD_RULES,
    levels: LEVELS_MIGRATION,
    xlchEnabled: true,
    xlchEntryMultiplier: 40,
  });
  const upValueMismatch: string[] = [];
  for (const [key, value] of Object.entries(expectedUp)) {
    const actual = up.config[key]?.value;
    if (stableJson(actual) !== stableJson(value)) {
      upValueMismatch.push(`${key}: actual=${JSON.stringify(actual)} expected=${JSON.stringify(value)}`);
    }
  }
  checks.eq(upValueMismatch.length, 0, `⑩ up 22 键逐值正确（不符=${upValueMismatch.join(' | ') || '0'}）`);
  checks.eq(up.config['game.mahjong.xzdd.enabled']?.value, true, '⑩ up：xzdd.enabled=true');
  checks.eq(
    up.config['game.mahjong.xlch.enabled']?.value,
    false,
    '⑩ up：xlch.enabled=false（强制暗上线，不继承旧 xlchEnabled=true）',
  );
  checks.eq(
    up.config['game.mahjong.xlch.entryMultiplier']?.value,
    40,
    '⑩ up：xlch.entryMultiplier = 旧 xlchEntryMultiplier（40）',
  );
  checks.that(
    typeof up.config['game.mahjong.xzdd.rules']?.value === 'object' &&
      up.config['game.mahjong.xzdd.rules']?.value !== null &&
      !Array.isArray(up.config['game.mahjong.xzdd.rules']?.value),
    '⑩ up：xzdd.rules 是 JSON 对象（normalizeDbJson 解析了字符串形态）',
  );
  const oldStillThere = OLD_MAHJONG_KEYS.filter((key) => up.config[key] !== undefined);
  checks.eq(
    oldStillThere.length,
    0,
    `⑩ up：旧 12 键全部消失（残留=${oldStillThere.join(',') || '0'}）`,
  );
  const versionMismatch = Object.keys(expectedUp).filter(
    (key) => up.config[key]?.version !== globalMaxPre,
  );
  checks.eq(
    versionMismatch.length,
    0,
    `⑩ up：22 新键 version = 迁移前 globalMax=${globalMaxPre}（不符=${versionMismatch.join(',') || '0'}）`,
  );
  checks.that(
    up.version >= globalMaxPre,
    `⑩ up：全局 version 不下降（${up.version} ≥ ${globalMaxPre}）`,
  );
  checks.eq(
    up.config[MASTER_KEY]?.value,
    true,
    '⑩ up：域总闸 game.mahjong.enabled 未被迁移触碰（value）',
  );
  checks.eq(
    up.config[MASTER_KEY]?.version,
    masterVersion,
    '⑩ up：域总闸 game.mahjong.enabled 未被迁移触碰（version）',
  );
  checks.eq(
    mysqlNum(`SELECT COUNT(*) FROM \`migrations_config\` WHERE \`timestamp\`=${MIGRATION_TIMESTAMP}`),
    1,
    '⑩ up：migrations_config 行已重新登记（迁移确实重跑）',
  );

  // ── 6) down 等价反向 SQL（照 migration.down：旧键 ODKU、version=全局 MAX+1、删新键）──
  const upValuesForDown = Object.fromEntries(
    Object.entries(expectedUp).map(([key, value]) => [key, value]),
  );
  const expectedDown = expectedDownConfigValues(upValuesForDown);
  const globalMaxDown = mysqlNum('SELECT COALESCE(MAX(`version`),0) FROM `platform_config`');
  const downVersion = globalMaxDown + 1;
  const oldInsert = Object.entries(expectedDown)
    .map(([key, value]) => `(${sqlString(key)}, ${sqlString(JSON.stringify(value))}, ${downVersion}, NOW(3), 'e2-down')`)
    .join(',');
  mysqlExec(
    'INSERT INTO `platform_config` (`key`,`value`,`version`,`updated_at`,`updated_by`) VALUES ' +
      oldInsert +
      ' ON DUPLICATE KEY UPDATE `value`=VALUES(`value`), `version`=VALUES(`version`), `updated_at`=NOW(3), `updated_by`=VALUES(`updated_by`)',
  );
  mysqlExec(`DELETE FROM \`platform_config\` WHERE \`key\` IN (${newKeyList})`);
  admin = await adminLogin();
  const down = await readAdminConfig(admin);
  checks.eq(
    Object.keys(down.config).length,
    CONFIG_KEYS.length - 10,
    `⑩ down 后 platform_config 恰 ${CONFIG_KEYS.length - 10} 键（CONFIG_KEYS − 22 + 12；sx 11 键与红中两变体 22 键不被旧迁移删除）`,
  );
  const downValueMismatch = Object.entries(expectedDown).filter(
    ([key, value]) => stableJson(down.config[key]?.value) !== stableJson(value),
  );
  checks.eq(
    downValueMismatch.length,
    0,
    `⑩ down：旧 12 键逐值恢复（不符=${downValueMismatch.map(([k]) => k).join(',') || '0'}）`,
  );
  const downVersionMismatch = Object.keys(expectedDown).filter(
    (key) => down.config[key]?.version !== downVersion,
  );
  checks.eq(
    downVersionMismatch.length,
    0,
    `⑩ down：旧键回填 version = 全局 MAX+1 = ${downVersion}（不符=${downVersionMismatch.join(',') || '0'}）`,
  );
  checks.eq(down.config['game.mahjong.xlchEnabled']?.value, false, '⑩ down：xlchEnabled 从 xlch.enabled 回填 = false');
  checks.eq(
    down.config['game.mahjong.xlchEntryMultiplier']?.value,
    40,
    '⑩ down：xlchEntryMultiplier 从 xlch.entryMultiplier 回填 = 40',
  );
  const downNewStill = MAHJONG_CONFIG_KEYS.filter(
    (key) => key !== MASTER_KEY && down.config[key] !== undefined,
  );
  checks.eq(
    downNewStill.length,
    0,
    `⑩ down：22 个新键全部消失（残留=${downNewStill.join(',') || '0'}）`,
  );
  checks.eq(down.config[MASTER_KEY]?.value, true, '⑩ down：域总闸键保持不变');

  // ── 7) 恢复整表 dump（连 updated_at/updated_by）→ 再重启 → GET 自证 ─────
  mysqlExec(`DELETE FROM \`platform_config\`;\n${dump}`);
  checks.eq(
    mysqlNum('SELECT COUNT(*) FROM `platform_config`'),
    beforeCount,
    `⑩ 整表快照已恢复（行数 ${beforeCount}）`,
  );
  await restartConfigService();
  checks.ok('⑩ 恢复快照后 config-service 再次 healthy');
  admin = await adminLogin();
  const restoredCfg = await readAdminConfig(admin);
  checks.eq(
    Object.keys(restoredCfg.config).length,
    beforeCount,
    `⑩ 恢复后管理面键数 = 快照行数（${beforeCount}）`,
  );
  const restoreMismatch: string[] = [];
  for (const [key, value] of snapshot.values) {
    const now = restoredCfg.config[key];
    if (stableJson(now?.value) !== stableJson(value) || now?.version !== snapshot.versions.get(key)) {
      restoreMismatch.push(
        `${key}: now=${JSON.stringify(now?.value)}@${String(now?.version)} prev=${JSON.stringify(value)}@${String(snapshot.versions.get(key))}`,
      );
    }
  }
  checks.eq(
    restoreMismatch.length,
    0,
    `⑩ 恢复后 23+2 键 value/version 与切片刻初始快照逐键一致（不符=${restoreMismatch.join(' | ') || '0'}）`,
  );
  checks.eq(
    restoredCfg.version,
    snapshot.globalVersion,
    `⑩ 恢复后全局 version = 切片刻初始值（${snapshot.globalVersion}）`,
  );
  migrationFixtureDump = null; // 成功恢复 ⇒ 撤除 finally 兜底
}

// ────────────────────────────────────────────────────────────────────────────
// slice-local 麻将策略/驱动（独立 oracle：只读本人视图；xzdd/xlch 共用 keep-connection）
// ────────────────────────────────────────────────────────────────────────────

/** 本座位是否已胡（仅 xlch 是血流语义；xzdd 视图 variant='xzdd' ⇒ 恒 false）。 */
function seatIsHued(view: MahjongPlayerView): boolean {
  return view.variant === 'xlch' && view.huInfos.some((h) => h.seat === view.seat);
}

/**
 * keep-connection 启发式（slice-38 同款，本次**两变体共用**）：对子 +6×同张数、相邻 +3、
 * 隔张 +1，打「最孤立」的一张。xzdd 也用它把单局成胡率从「被动 hand[0]」的 ~13–18% 提到
 * ~95% —— 否则「两变体同型结算不同」的判据会变成概率抽奖（见文件头）。
 */
function pickKeepConnectionTile(hand: readonly Tile[]): Tile {
  if (hand.length === 0) throw new ConformanceError('麻将 oracle：行动者手牌为空（对局应已结束）');
  const counts = new Map<string, number>();
  for (const t of hand) counts.set(`${t.s}-${t.r}`, (counts.get(`${t.s}-${t.r}`) ?? 0) + 1);
  let best: Tile = hand[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const t of hand) {
    let score = 0;
    for (const u of hand) {
      if (u === t || u.s !== t.s) continue;
      const d = Math.abs(u.r - t.r);
      const same = counts.get(`${u.s}-${u.r}`) ?? 1;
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

/** 出牌优先级：缺门牌 >（xlch 已胡者的 lastDrawTile）> keep-connection（两变体共用）。 */
function pickParallelDiscard(view: MahjongPlayerView): Tile {
  const lack = view.lackSuits[view.seat];
  if (lack !== null) {
    const lackTile = view.hand.find((t) => t.s === lack);
    if (lackTile) return { ...lackTile };
  }
  if (seatIsHued(view) && view.lastDrawTile) return { ...view.lastDrawTile };
  return pickKeepConnectionTile(view.hand);
}

/** 响应窗口「胡 >（非 hued）碰 > 过」；play 窗口「能自摸就胡，否则按 `pickParallelDiscard`」。 */
function chooseParallelAction(view: MahjongPlayerView): MahjongAction | null {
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
    return { type: 'discard', tile: pickParallelDiscard(view) };
  }
  return null;
}

interface DriveOutcome {
  actions: number;
  finished: any;
  settlement: any;
  settlementEnvelope: any;
  finalViews: MahjongPlayerView[];
}

/** 把一局从 `game.deal` 驱到 `game.finished` + `game.settlement`（4 真人；两变体共用）。 */
async function driveParallelGame(
  room: MahjongRoom,
  options: { label: string; timeoutMs: number },
): Promise<DriveOutcome> {
  const sent = new Set<string>();
  const deadline = Date.now() + options.timeoutMs;
  let actions = 0;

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
          const action = chooseParallelAction(view);
          if (!action) return;
          const key = `${view.windowId ?? 'x'}:${view.version}:${view.seat}`;
          if (sent.has(key)) return;
          sent.add(key);
          const ack = await client.send('game.play', { mahjong: action }, view.version, view.windowId);
          if (ack.code === ErrCode.OK) {
            actions += 1;
            return;
          }
          if (
            ack.code === ErrCode.VERSION_CONFLICT ||
            ack.code === ErrCode.NOT_YOUR_TURN ||
            ack.code === ErrCode.RATE_LIMITED
          ) {
            sent.delete(key);
            // WS 限流档 = 20 条/5s（按 socket）—— 测试自己的重发风暴要退避到窗口外。
            await sleep(ack.code === ErrCode.RATE_LIMITED ? 5_100 : 80);
            return;
          }
          throw new ConformanceError(
            `${client.label} 麻将动作 ${action.type} 被拒：code=${ack.code} message=${JSON.stringify(ack.message)}`,
          );
        }),
      );
    }
    await sleep(40);
  }

  const finished = finishedOn();
  if (!finished) throw new ConformanceError(`${options.label}：${options.timeoutMs}ms 内未结束`);
  let settlementEnvelope: any;
  for (let i = 0; i < 100 && settlementEnvelope === undefined; i += 1) {
    for (const client of room.clients) {
      const msg = client.last('game.settlement');
      if (msg) {
        settlementEnvelope = msg;
        break;
      }
    }
    if (settlementEnvelope === undefined) await sleep(100);
  }
  if (settlementEnvelope === undefined) {
    throw new ConformanceError(`${options.label}：结束后 10s 内未收到 game.settlement`);
  }
  return {
    actions,
    finished,
    settlement: settlementEnvelope.payload,
    settlementEnvelope,
    finalViews: room.clients
      .map((c) => currentMahjongView(c))
      .filter((v): v is MahjongPlayerView => v !== undefined),
  };
}

// ────────────────────────────────────────────────────────────────────────────
// 匹配/等待助手
// ────────────────────────────────────────────────────────────────────────────

/**
 * 轮询 `room.match` 直至观测到期望 code（用于「配置缓存生效」的行为探针）。
 *
 *  - 观测到 OK/ALREADY_IN_QUEUE 但期望不是它 ⇒ 立刻退队（不留干扰票）；
 *  - RATE_LIMITED ⇒ 退避 5.1s（WS 档 20 条/5s）；
 *  - 期望 OK 时**保留**票由调用方退队。
 */
async function waitMatchCode(
  client: HarnessClient,
  payload: Record<string, unknown>,
  want: number,
  what: string,
  timeoutMs = 45_000,
): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  let last = -1;
  for (;;) {
    const ack = await client.send('room.match', payload);
    last = ack.code;
    if (last === want) return last;
    if (last === ErrCode.RATE_LIMITED) {
      await sleep(5_100);
      continue;
    }
    if (last === ErrCode.OK || last === ErrCode.ALREADY_IN_QUEUE) {
      await client.send('room.unmatch', {});
      await sleep(300);
    }
    if (Date.now() >= deadline) {
      throw new ConformanceError(`${what}：${timeoutMs}ms 内未观测到期望 code=${want}（最后一次 ${last}）`);
    }
    await sleep(700);
  }
}

/** 轮询 14003，要求文案含 `needed`（证明门槛锁的是「底分 × 该变体倍率」）。 */
async function waitThreshold(
  client: HarnessClient,
  payload: Record<string, unknown>,
  needed: number,
  what: string,
  timeoutMs = 45_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastCode = -1;
  let lastMessage: unknown = '';
  for (;;) {
    const ack = await client.send('room.match', payload);
    lastCode = ack.code;
    lastMessage = ack.message;
    if (lastCode === ErrCode.E_ENTRY_THRESHOLD && String(lastMessage ?? '').includes(String(needed))) {
      return;
    }
    if (lastCode === ErrCode.OK || lastCode === ErrCode.ALREADY_IN_QUEUE) {
      await client.send('room.unmatch', {});
      await sleep(300);
    }
    if (lastCode === ErrCode.RATE_LIMITED) await sleep(5_100);
    if (Date.now() >= deadline) {
      throw new ConformanceError(
        `${what}：${timeoutMs}ms 内未观测到 14003（需 ${needed}）；最后一次 code=${lastCode} message=${JSON.stringify(lastMessage)}`,
      );
    }
    await sleep(700);
  }
}

/** `currency_ops` 的结算销毁三列（burn-on-op 片起：`burned_residue/burned_rake/burned_penalty`）。 */
interface SettleOpBurn {
  burnedResidue: number;
  burnedRake: number;
  /** `NULL` = 本局无花猪罚分（结算不传 `penalty` 键）；0 = 显式结算过且为 0。 */
  burnedPenalty: number | null;
}

async function waitSettleOp(actionId: string, timeoutMs = 20_000): Promise<SettleOpBurn> {
  const escaped = actionId.replace(/'/g, "''");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const rows = mysqlRows(
      `SELECT \`burned_residue\`, \`burned_rake\`, \`burned_penalty\` ` +
        `FROM \`currency_ops\` WHERE \`action_id\`='${escaped}' LIMIT 1`,
    );
    const row = rows[0];
    if (row !== undefined && row.length === 3) {
      const numOrNull = (text: string): number | null => (text === 'NULL' ? null : Number(text));
      const residue = numOrNull(row[0]!);
      const rake = numOrNull(row[1]!);
      if (residue === null || rake === null) {
        throw new ConformanceError(
          `currency_ops 行 ${actionId} 的 burned_residue/rake 为 NULL（期望新结算行两列非空）`,
        );
      }
      return { burnedResidue: residue, burnedRake: rake, burnedPenalty: numOrNull(row[2]!) };
    }
    if (Date.now() >= deadline) {
      throw new ConformanceError(`currency_ops 未在 ${timeoutMs}ms 内出现 action_id=${actionId}`);
    }
    await sleep(500);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 机器人水位探针（金币场 1 真人 + 3 机器人；ensure 已在 room.matched 前完成）
// ────────────────────────────────────────────────────────────────────────────

interface RobotProbeResult {
  roomCode: string;
  bots: Record<string, string>;
  balances: Map<string, number>;
}

async function goldRobotProbe(
  checks: Checks,
  options: {
    label: string;
    userIndex: number;
    baseScore: number;
    variant?: 'xlch';
    top: number;
    expectedMin: number;
    expectedMax: number;
    what: string;
  },
): Promise<RobotProbeResult> {
  let admin = await adminLogin();
  await ensureRobotPool(admin, 200_000);
  const user = await registerUser(options.userIndex);
  await topUpTo(admin, user.id, 1_000, `probe-${options.label}`);
  // 清空 idle 池 ⇒ 被 acquire 的机器人余额为 0 ⇒ ensure 必然补到该变体 target。
  // ⚠️ 放在 match 前**最后一刻**（缩小「他房释放高余额机器人」的竞态窗口）；清零可能换
  // 令牌（写桶），之后的管理面调用必须用返回的令牌。
  admin = (await drainIdleMahjongBots(admin, options.label)).admin;
  const client = await HarnessClient.connect(`S39P-${options.label}`, user);
  try {
    const ack = await client.send(
      'room.match',
      mahjongMatchPayload({ mode: 'gold', baseScore: options.baseScore, variant: options.variant }),
    );
    if (ack.code !== ErrCode.OK) {
      throw new ConformanceError(`${options.what}：room.match code=${ack.code} ${JSON.stringify(ack.message)}`);
    }
    const matched = await client.waitFor('room.matched', 120_000);
    const roomCode = matched.payload.roomCode as string;
    checks.eq(
      matched.payload.variant,
      options.variant ?? 'xzdd',
      `${options.what}：room.matched.variant`,
    );
    const bots = readRoomBots(roomCode);
    const botIds = Object.values(bots);
    checks.eq(botIds.length, 3, `${options.what}：机器人恰 3 席（${JSON.stringify(bots)}）`);
    const balances = new Map<string, number>();
    for (const botId of botIds) {
      const balance = await adminBalance(admin, botId);
      balances.set(botId, balance);
      checks.that(
        balance >= options.expectedMin && balance <= options.expectedMax,
        `${options.what}：机器人 ${botId} 余额 ∈ [${options.expectedMin}, ${options.expectedMax}]（top=${options.top}；实测 ${balance}）`,
      );
    }
    return { roomCode, bots, balances };
  } finally {
    client.close();
    await sleep(300);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 金币局：规则/番表 + 抽水（场景 ⑤⑥ 共用一局）
// ────────────────────────────────────────────────────────────────────────────

interface RakeGameEvidence {
  room: MahjongRoom;
  out: DriveOutcome;
  preBalances: Map<number, number>;
  postBalances: Map<number, number>;
  huEvents: Array<Extract<MahjongScoreEvent, { kind: 'hu' }>>;
  firstDeal: MahjongPlayerView;
}

/**
 * 打一局 4 真人金币局并核验：规则快照按变体 / 胡的番-倍率-付款额按该变体规则 /
 * 抽水逐座 + `currency_ops` 三列 + 余额零和（`Σdelta = −(rake + burn)`）。
 *
 * 「好局」= 结算至少一个**正分座位**（抽水 > 0 的前提）；最多 `GAME_ATTEMPTS` 次重开，
 * 全失败 = 硬失败（不是跳过）。规则快照断言只在好局上记录一次（重开不乘条数）。
 */
async function playRakeGame(
  checks: Checks,
  options: {
    label: string;
    variant: MahjongVariant;
    baseScore: number;
    rules: { fanCap: number; fanBase: number; pingHu: number };
    rakePercent: number;
    what: string;
  },
): Promise<RakeGameEvidence> {
  for (let attempt = 1; attempt <= GAME_ATTEMPTS; attempt += 1) {
    // 每轮换管理令牌：注资 4 笔 + 后续调账要留写桶余量（30/5min/令牌）。
    const admin = await adminLogin();
    const users: HarnessUser[] = [];
    for (let i = 0; i < 4; i += 1) users.push(await registerUser(300 + attempt * 10 + i));
    for (const [i, user] of users.entries()) {
      await topUpTo(admin, user.id, GOLD_FUNDS, `${options.label}-a${attempt}-${i}`);
    }
    const preBalances = new Map<number, number>();
    let room: MahjongRoom | null = null;
    try {
      room = await startMahjongRoom(`S39G-${options.label}${attempt}`, {
        mode: 'gold',
        baseScore: options.baseScore,
        users,
        variant: options.variant === 'xlch' ? 'xlch' : undefined,
      });
      // 结算前余额（入座后、结算前；本片台费率为 0 ⇒ 开局收费不掺入）。
      for (const [seat, client] of room.bySeat) {
        preBalances.set(seat, await adminBalance(admin, client.user.id));
      }
      const out = await driveParallelGame(room, {
        label: `${options.what} 第 ${attempt} 局`,
        timeoutMs: DRIVE_TIMEOUT_MS,
      });
      const scoreChanges = (out.settlement.scoreChanges as Array<{ seat: number; delta: number }>);
      const huEventsNow = out.settlement.events.filter(
        (e: MahjongScoreEvent): e is Extract<MahjongScoreEvent, { kind: 'hu' }> => e.kind === 'hu',
      );
      const hasPositive = scoreChanges.some((c) => c.delta > 0);
      info(
        `${options.what} 第 ${attempt} 局：endReason=${String(out.finished.payload?.endReason)} ` +
          `hu=${huEventsNow.length} 正分座=` +
          `${scoreChanges.filter((c) => c.delta > 0).map((c) => c.seat).join(',') || '0'} 动作=${out.actions}`,
      );
      if (!hasPositive || huEventsNow.length === 0) {
        info(
          `${options.what} 第 ${attempt} 局零正分或无胡（无法验抽水/规则）—— 在 ${GAME_ATTEMPTS} 次预算内重开`,
        );
        continue;
      }

      // ── 好局：规则快照（按变体）──────────────────────────────────────
      const deal = room.deals[0]!;
      const dealRules = deal.mahjongRules as MahjongRulesConfig;
      checks.eq(dealRules.fanCap, options.rules.fanCap, `${options.what}：game.deal.mahjongRules.fanCap = ${options.rules.fanCap}`);
      checks.eq(dealRules.fanBase, options.rules.fanBase, `${options.what}：game.deal.mahjongRules.fanBase = ${options.rules.fanBase}`);
      checks.eq(
        (dealRules.fanTable as Record<string, number>).pingHu,
        options.rules.pingHu,
        `${options.what}：game.deal.mahjongRules.fanTable.pingHu = ${options.rules.pingHu}`,
      );

      // ── 胡事件：番/倍率/付款额（独立 oracle）─────────────────────────
      const huEvents = out.settlement.events.filter(
        (e: MahjongScoreEvent): e is Extract<MahjongScoreEvent, { kind: 'hu' }> => e.kind === 'hu',
      );
      checks.that(huEvents.length >= 1, `${options.what}：结算至少一次胡事件（实测 ${huEvents.length}）`);
      const huViolations = huEventViolations(huEvents, {
        fanCap: options.rules.fanCap,
        fanBase: options.rules.fanBase,
        baseScore: options.baseScore,
      });
      checks.eq(
        huViolations.length,
        0,
        `${options.what}：每次胡的番/倍率/付款额符合该变体规则（违例=${huViolations.join(' | ') || '0'}）`,
      );

      // ── 零和 + 抽水/销毁/余额（逐座精确）───────────────────────────
      checks.eq(
        scoreChanges.reduce((a, c) => a + c.delta, 0),
        0,
        `${options.what}：scoreChanges 零和`,
      );
      checks.eq(out.settlement.variant, options.variant, `${options.what}：settlement.variant`);
      checks.eq(
        (out.settlement.rakeTotal as number),
        0,
        `${options.what}：规则级 rakeTotal 恒 0（抽水只在 room-service 资金面）`,
      );
      const burn = out.settlement.burn as Array<{ seat: number; amount: number; reason: string }>;
      const expectedRake = expectedRakeTotal(scoreChanges, options.rakePercent);
      const expectedBurn = burn.reduce((a, b) => a + b.amount, 0);
      checks.that(expectedRake > 0, `${options.what}：抽水期望 > 0（实测 ${expectedRake}）`);

      const settlementVersion = Number(out.settlementEnvelope.version);
      const actionId = `settle:${room.roomCode}:${settlementVersion}`;
      const op = await waitSettleOp(actionId);
      checks.eq(op.burnedRake, expectedRake, `${options.what}：currency_ops.burned_rake = ${expectedRake}`);
      checks.eq(op.burnedResidue, 0, `${options.what}：currency_ops.burned_residue = 0`);
      if (expectedBurn > 0) {
        checks.eq(op.burnedPenalty, expectedBurn, `${options.what}：currency_ops.burned_penalty = burn 合计 ${expectedBurn}`);
      } else {
        checks.that(
          op.burnedPenalty === null || op.burnedPenalty === 0,
          `${options.what}：无花猪 burn ⇒ burned_penalty 为空/0（实测 ${String(op.burnedPenalty)}）`,
        );
      }

      let balancesMsg: any;
      for (let i = 0; i < 100 && balancesMsg === undefined; i += 1) {
        for (const client of room.clients) {
          const msg = client.last('game.balances');
          if (msg) {
            balancesMsg = msg;
            break;
          }
        }
        if (balancesMsg === undefined) await sleep(100);
      }
      if (balancesMsg === undefined) throw new ConformanceError(`${options.what}：结算后 10s 内未收到 game.balances`);
      checks.eq(
        (balancesMsg.payload?.writtenOff as unknown[] | undefined)?.length ?? 0,
        0,
        `${options.what}：预充 10 万 ⇒ 无截断（writtenOff 空）`,
      );
      const postBalances = new Map<number, number>(
        ((balancesMsg.payload?.balances as Array<{ seat: number; balance: number }>) ?? []).map(
          (b) => [b.seat, b.balance],
        ),
      );
      const expectedDeltas = expectedWalletDeltaBySeat(scoreChanges, options.rakePercent, burn);
      for (const [seat, expectedDelta] of expectedDeltas) {
        const pre = preBalances.get(seat);
        const post = postBalances.get(seat);
        if (pre === undefined || post === undefined) {
          throw new ConformanceError(`${options.what}：座位 ${seat} 缺结算前/后余额（pre=${String(pre)} post=${String(post)}）`);
        }
        checks.eq(post - pre, expectedDelta, `${options.what}：seat ${seat} 钱包变动 = 结算净额 − 抽水 − burn`);
      }
      const sumDelta = [...expectedDeltas.values()].reduce((a, b) => a + b, 0);
      checks.eq(
        sumDelta,
        -(expectedRake + expectedBurn),
        `${options.what}：钱包零和 Σdelta = −(rake+burn)`,
      );

      return { room, out, preBalances, postBalances, huEvents, firstDeal: deal };
    } finally {
      for (const client of room?.clients ?? []) {
        try {
          client.close();
        } catch {
          /* 收尾不看单个 close */
        }
      }
      await sleep(300); // 释放网关 per-IP 并发 WS 名额
    }
  }
  throw new ConformanceError(
    `${options.what}：${GAME_ATTEMPTS} 次金币局均无正分座位（无法验抽水/同型结算）`,
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 场景阶段
// ────────────────────────────────────────────────────────────────────────────

/** 场景 ②：独立开关（xzdd 关 / xlch 关 / 总闸关）。 */
async function phaseIndependentSwitches(checks: Checks, openClients: HarnessClient[]): Promise<void> {
  step('② 独立开关：xzdd 关 ⇒ xlch 仍可匹配/开局；xlch 关 ⇒ xzdd 正常；总闸关 ⇒ 两卡隐藏 / 新入口 12012 / 存量票暂停保留');
  const admin = await adminLogin();
  await putConfigOrThrow(admin, MASTER_KEY, true);
  for (const variant of VARIANTS) {
    await putConfigOrThrow(admin, `game.mahjong.${variant}.enabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.freeRoomEnabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.freeBotFillEnabled`, false);
  }
  await sleep(5_000);

  const probeUser = await registerUser(220);
  const probe = await HarnessClient.connect('S39SW-P', probeUser);
  openClients.push(probe);
  // ⚠️ 网关限**单 IP 并发 WS 5**：本阶段的探针/存量票客户端必须在阶段收尾关闭，
  // 否则后续 4 真人局（+本阶段残留 2 条）会撞 10006/websocket error（run 47496025941 实证）。
  let ticketClient: HarnessClient | null = null;
  try {
    // ── xzdd 关：xlch 仍可匹配/开局 ──────────────────────────────────
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.enabled', false);
    await waitMatchCode(probe, mahjongMatchPayload(), ErrCode.GAME_UNAVAILABLE, '② xzdd 关后新 xzdd 匹配');
    checks.ok('② xzdd 关：新 xzdd 匹配 ⇒ 12012');
    const xlchUsers = [await registerUser(221), await registerUser(222), await registerUser(223), await registerUser(224)];
    const xlchRoom = await startMahjongRoom('S39SW-X', { users: xlchUsers, variant: 'xlch' });
    checks.that(
      xlchRoom.matched.every((m) => m?.variant === 'xlch'),
      `② xzdd 关时 xlch 仍可匹配（room.matched.variant 全为 xlch）`,
    );
    checks.eq(xlchRoom.deals[0]?.variant, 'xlch', '② xzdd 关时 xlch 仍可开局（game.deal.variant=xlch）');
    checks.eq(xlchRoom.deals[0]?.hand.length, 13, '② xzdd 关时 xlch 开局 13 张');
    assertNoLeak(xlchRoom.deals[0], '② xzdd 关时的 xlch deal');
    for (const client of xlchRoom.clients) client.close();
    await sleep(300);

    // ── xlch 关：xzdd 正常 ──────────────────────────────────────────
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.enabled', true);
    await putConfigOrThrow(admin, 'game.mahjong.xlch.enabled', false);
    await waitMatchCode(probe, mahjongMatchPayload({ variant: 'xlch' }), ErrCode.GAME_UNAVAILABLE, '② xlch 关后新 xlch 匹配');
    checks.ok('② xlch 关：新 xlch 匹配 ⇒ 12012');
    await waitMatchCode(probe, mahjongMatchPayload(), ErrCode.OK, '② xlch 关后 xzdd 匹配照常');
    checks.ok('② xlch 关：xzdd 匹配照常');
    checks.eq((await probe.send('room.unmatch', {})).code, ErrCode.OK, '② xzdd 探针退队');
    // ⚠️ xlch 房与 xzdd 房必须用**不同账号**：上一局仍在打，房间在局者会被 12011 拦截。
    const xzddUsers = [await registerUser(226), await registerUser(227), await registerUser(228), await registerUser(229)];
    const xzddRoom = await startMahjongRoom('S39SW-Z', { users: xzddUsers });
    checks.that(
      xzddRoom.matched.every((m) => m?.variant === 'xzdd'),
      '② xlch 关时 xzdd 仍可匹配（room.matched.variant 全为 xzdd）',
    );
    checks.eq(xzddRoom.deals[0]?.variant, 'xzdd', '② xlch 关时 xzdd 仍可开局（game.deal.variant=xzdd）');
    for (const client of xzddRoom.clients) client.close();
    await sleep(300);

    // ── 总闸关：两卡隐藏 / 新入口 12012 / 存量票暂停保留 ──────────────
    await putConfigOrThrow(admin, 'game.mahjong.xlch.enabled', true);
    await sleep(2_000);
    const ticketUser = await registerUser(225);
    const ticket = await HarnessClient.connect('S39SW-T', ticketUser);
    ticketClient = ticket;
    openClients.push(ticket);
    const ticketAck = await ticket.send('room.match', mahjongMatchPayload());
    checks.eq(ticketAck.code, ErrCode.OK, '② 总闸关前的存量票已入队（构造）');
    await putConfigOrThrow(admin, MASTER_KEY, false);
    const clientCfg = await getJson<{ games: { mahjong: any } }>('/api/config', ticketUser.accessToken);
    checks.eq(clientCfg.body?.code, ErrCode.OK, '② 总闸关：/api/config 可读');
    const mahjongCfg = clientCfg.body?.data?.games?.mahjong;
    checks.eq(mahjongCfg?.enabled, false, '② 总闸关：顶层 games.mahjong.enabled=false（旧客户端卡隐藏）');
    checks.eq(mahjongCfg?.variants?.xzdd?.enabled, false, '② 总闸关：variants.xzdd.enabled=false（合成）');
    checks.eq(mahjongCfg?.variants?.xlch?.enabled, false, '② 总闸关：variants.xlch.enabled=false（合成）');
    checks.eq(
      mahjongCfg?.variants?.xlch?.freeRoomEnabled,
      true,
      '② 总闸关只合成 enabled=false，不改写场次键本身',
    );
    await waitMatchCode(probe, mahjongMatchPayload(), ErrCode.GAME_UNAVAILABLE, '② 总闸关后新 xzdd 匹配');
    await waitMatchCode(probe, mahjongMatchPayload({ variant: 'xlch' }), ErrCode.GAME_UNAVAILABLE, '② 总闸关后新 xlch 匹配');
    checks.ok('② 总闸关：两变体新入口均 12012');
    await sleep(12_000); // 2+ 个扫描周期
    checks.that(
      redisText(['ZSCORE', 'match:queue:random:mahjong:4:15:global', ticketUser.id]).length > 0,
      '② 总闸关：存量 xzdd 票仍留在队列（暂停/保留，不清理）',
    );
    checks.that(
      !ticket.received.some(
        (r) => r.type === 'system.error' && r.message?.payload?.code === ErrCode.MATCH_TIMEOUT,
      ),
      '② 总闸关：存量票未收到 12007（暂停而非失败）',
    );
    checks.eq((await ticket.send('room.unmatch', {})).code, ErrCode.OK, '② 存量票自行退队');
    await putConfigOrThrow(admin, MASTER_KEY, true);
    await sleep(1_000);
  } finally {
    // 阶段收尾：两条探针 socket 都关掉 + 等网关释放 per-IP 名额（后续阶段常开 4 真人才到上限）。
    ticketClient?.close();
    probe.close();
    await sleep(300);
  }
}

/** 场景 ③：独立档位/门槛 + 机器人水位 top 按各自档位×倍率。 */
async function phaseLevelsThresholdsRobotTop(
  checks: Checks,
  openClients: HarnessClient[],
): Promise<void> {
  step('③ 独立档位/门槛：xzdd 档位=[15,80] / xlch=[15,1200]；金币门槛=底分×各自倍率；机器人 top=各自档位最大分×各自倍率');
  const admin = await adminLogin();
  await putConfigOrThrow(admin, MASTER_KEY, true);
  for (const variant of VARIANTS) {
    await putConfigOrThrow(admin, `game.mahjong.${variant}.enabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.goldRoomEnabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.goldBotFillEnabled`, true);
  }
  await putConfigOrThrow(admin, 'game.levels.mahjong.xzdd', LEVELS_XZDD);
  await putConfigOrThrow(admin, 'game.levels.mahjong.xlch', LEVELS_XLCH);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.entryMultiplier', MULT_XZDD);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.entryMultiplier', MULT_XLCH);
  await sleep(6_000);

  const user = await registerUser(230);
  const client = await HarnessClient.connect('S39TH', user);
  openClients.push(client);
  try {
    await waitThreshold(
      client,
      mahjongMatchPayload({ mode: 'gold', baseScore: BASE_GOLD_XZDD }),
      BASE_GOLD_XZDD * MULT_XZDD,
      '③ 0 余额 xzdd 金币(80)',
    );
    checks.ok(`③ 0 余额 xzdd 金币(80) ⇒ 14003（文案含 ${BASE_GOLD_XZDD * MULT_XZDD}）`);
    await waitThreshold(
      client,
      mahjongMatchPayload({ mode: 'gold', baseScore: BASE_GOLD_XLCH, variant: 'xlch' }),
      BASE_GOLD_XLCH * MULT_XLCH,
      '③ 0 余额 xlch 金币(15)',
    );
    checks.ok(`③ 0 余额 xlch 金币(15) ⇒ 14003（文案含 ${BASE_GOLD_XLCH * MULT_XLCH}）`);

    await topUpTo(admin, user.id, 500, 'thr-500');
    // 500：xzdd 需 800 ⇒ 拒；xlch 需 300 ⇒ 过 —— 同一余额区分两变体门槛。
    await waitThreshold(
      client,
      mahjongMatchPayload({ mode: 'gold', baseScore: BASE_GOLD_XZDD }),
      BASE_GOLD_XZDD * MULT_XZDD,
      '③ 500 余额 xzdd 金币(80)',
    );
    const xlchPass = await client.send(
      'room.match',
      mahjongMatchPayload({ mode: 'gold', baseScore: BASE_GOLD_XLCH, variant: 'xlch' }),
    );
    checks.eq(xlchPass.code, ErrCode.OK, '③ 500 余额：xzdd 仍 14003 而 xlch（需 300）可入 —— 门槛=底分×各自倍率');
    checks.eq((await client.send('room.unmatch', {})).code, ErrCode.OK, '③ xlch 门槛探针退队');

    await topUpTo(admin, user.id, BASE_GOLD_XZDD * MULT_XZDD, 'thr-800');
    await waitMatchCode(
      client,
      mahjongMatchPayload({ mode: 'gold', baseScore: BASE_GOLD_XZDD }),
      ErrCode.OK,
      '③ 800 余额 xzdd 金币(80)',
    );
    checks.eq((await client.send('room.unmatch', {})).code, ErrCode.OK, '③ 800 余额 xzdd 可入（门槛=80×10）');

    // 档位表按变体：xzdd 表没有 1200 ⇒ 10001；xlch 表有 ⇒ 可入队。
    // ⚠️ 顺序契约：金币门槛（14003）在 `assertKnownBaseScore` **之前** —— 未知底分只有
    // 「余额已过门槛」时才会走到档位表校验。故先补到 max(1200×10, 1200×20)=24000。
    await topUpTo(admin, user.id, 1200 * MULT_XLCH, 'level-24000');
    await waitMatchCode(
      client,
      mahjongMatchPayload({ mode: 'gold', baseScore: 1200 }),
      ErrCode.BAD_PARAM,
      '③ xzdd 档位表不含 1200（xlch 专属档）⇒ 10001',
    );
    checks.ok('③ xzdd 档位表不含 1200（xlch 专属档）⇒ 10001（门槛已过，档位表拒绝）');
    await waitMatchCode(
      client,
      mahjongMatchPayload({ mode: 'gold', baseScore: 1200, variant: 'xlch' }),
      ErrCode.OK,
      '③ xlch 档位表含 1200 ⇒ 金币可入（两变体各认各表）',
    );
    checks.ok('③ xlch 档位表含 1200 ⇒ 金币可入（两变体各认各表）');
    checks.eq((await client.send('room.unmatch', {})).code, ErrCode.OK, '③ 1200 档探针退队');
  } finally {
    client.close();
    await sleep(300);
  }

  step('③ 机器人水位：清空 idle 池后探针 —— 本房底分×倍率：xzdd 15×10=150 / xlch 15×20=300（金额区间互斥）');
  const xzddBots = await goldRobotProbe(checks, {
    label: 'TOPZ',
    userIndex: 231,
    baseScore: TOP_BASE_XZDD,
    top: TOP_XZDD,
    expectedMin: TARGET_XZDD_MIN,
    expectedMax: TARGET_XZDD_MAX,
    what: '③ 机器人 xzdd 水位',
  });
  checks.that(
    [...xzddBots.balances.values()].every((b) => b < TARGET_XLCH_MIN),
    '③ xzdd 探针机器人余额全部 < xlch 水位下限（证伪「借读 xlch 倍率/底分」）',
  );
  const xlchBots = await goldRobotProbe(checks, {
    label: 'TOPX',
    userIndex: 232,
    baseScore: TOP_BASE_XLCH,
    variant: 'xlch',
    top: TOP_XLCH,
    expectedMin: TARGET_XLCH_MIN,
    expectedMax: TARGET_XLCH_MAX,
    what: '③ 机器人 xlch 水位',
  });
  checks.that(
    [...xlchBots.balances.values()].every((b) => b >= TARGET_XLCH_MIN),
    '③ xlch 探针机器人余额全部 ≥ xlch 水位下限（读 xlch 的本房底分×倍率）',
  );
  info(`③ 机器人水位探针房：${xzddBots.roomCode} / ${xlchBots.roomCode}（留作自走）`);
}

/** 场景 ④：独立场次/好友房/补位。 */
async function phaseSessionsBotFillFriendRooms(
  checks: Checks,
  openClients: HarnessClient[],
): Promise<void> {
  step('④ 独立场次/好友房/补位：xzdd 免费关 / xlch 免费开；好友房建房/入座/列表按变体；补位开关独立');
  const admin = await adminLogin();
  await putConfigOrThrow(admin, MASTER_KEY, true);
  for (const variant of VARIANTS) {
    await putConfigOrThrow(admin, `game.mahjong.${variant}.enabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.friendRoomEnabled`, true);
  }
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.freeRoomEnabled', false);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.freeRoomEnabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.freeBotFillEnabled', false);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.freeBotFillEnabled', true);
  await sleep(6_000);

  const hostZ = await registerUser(240);
  const hostX = await registerUser(241);
  const outsiderX = await registerUser(242);
  const outsiderZ = await registerUser(243);

  // ── 免费场开关：xzdd 免费关 ⇒ 12010；xlch 免费开 ⇒ 可入队 ─────────────
  const freeProbe = await registerUser(244);
  const freeClient = await HarnessClient.connect('S39FREE', freeProbe);
  openClients.push(freeClient);
  try {
    await waitMatchCode(
      freeClient,
      mahjongMatchPayload(),
      ErrCode.ROOM_MODE_DISABLED,
      '④ xzdd 免费场关后新 xzdd 匹配',
    );
    checks.ok('④ xzdd 免费关：新 xzdd 随机匹配 ⇒ 12010');
    await waitMatchCode(
      freeClient,
      mahjongMatchPayload({ variant: 'xlch' }),
      ErrCode.OK,
      '④ xlch 免费开：新 xlch 随机匹配可入队',
    );
    checks.ok('④ xlch 免费开：新 xlch 随机匹配可入队');
    checks.eq((await freeClient.send('room.unmatch', {})).code, ErrCode.OK, '④ xlch 免费探针退队');

    // ── 好友房建房（两变体）────────────────────────────────────────────
    // ⚠️ 建房放在这里（免费场检查之后、好友房关闸之前）：手动房 20–30s 后补位自走 ⇒
    // 房间寿命越短，「入座正路」越不受 AUTO_START 竞态影响。
    const createFriendRoom = async (
      token: string,
      variant: 'xzdd' | 'xlch',
      what: string,
    ): Promise<{ code: string; variant?: string }> => {
      const deadline = Date.now() + 45_000;
      for (;;) {
        const res = await postJson<{ code: string; variant?: string }>(
          '/api/rooms',
          { mode: 'practice', gameType: 'mahjong', playerCount: 4, variant },
          token,
        );
        if (res.body?.code === ErrCode.OK && typeof res.body.data?.code === 'string') {
          return res.body.data;
        }
        if (Date.now() >= deadline) {
          throw new ConformanceError(
            `${what}：45s 内建不出好友房（配置缓存未生效？最后一次 HTTP ${res.status} ${JSON.stringify(res.body)}）`,
          );
        }
        await sleep(1_000);
      }
    };
    const xzddCreated = await createFriendRoom(hostZ.accessToken, 'xzdd', '④ xzdd 好友房');
    checks.eq(xzddCreated.variant, 'xzdd', '④ xzdd 好友房 RoomInfo.variant=xzdd');
    const xzddRoomCode = xzddCreated.code;
    const xlchCreated = await createFriendRoom(hostX.accessToken, 'xlch', '④ xlch 好友房');
    checks.eq(xlchCreated.variant, 'xlch', '④ xlch 好友房 RoomInfo.variant=xlch');
    const xlchRoomCode = xlchCreated.code;
    checks.ok('④ 两变体好友房均可建房（好友房开关开）');

    // 入座正路（两开关都开）：xlch 房 REST join 成功（REST 路径不做 WS 变体相等校验）。
    const joinX = await postJson(
      `/api/rooms/${xlchRoomCode}/join`,
      { gameType: 'mahjong', variant: 'xlch' },
      outsiderX.accessToken,
    );
    checks.eq(joinX.body?.code, ErrCode.OK, '④ 开关开：xlch 好友房 REST 入座成功');

    // ── 好友房开关独立：xzdd 关 ⇒ 建房 12006 / 入座 12006；xlch 不受影响 ──
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.friendRoomEnabled', false);
    const createDeadline = Date.now() + 45_000;
    let closedCreate = -1;
    for (;;) {
      const res = await postJson(
        '/api/rooms',
        { mode: 'practice', gameType: 'mahjong', playerCount: 4, variant: 'xzdd' },
        outsiderZ.accessToken,
      );
      closedCreate = res.body?.code ?? -2;
      if (closedCreate === ErrCode.FRIEND_ROOM_FAILED) break;
      if (closedCreate === ErrCode.OK) {
        // 缓存尚未切换：让探针房自生自灭（手动房 40s 回收/补位自走），退避重试。
        await sleep(1_000);
      } else if (Date.now() >= createDeadline) {
        break;
      } else {
        await sleep(1_000);
      }
    }
    checks.eq(closedCreate, ErrCode.FRIEND_ROOM_FAILED, '④ xzdd 好友房关：建房 ⇒ 12006');
    const closedJoin = await postJson(
      `/api/rooms/${xzddRoomCode}/join`,
      { gameType: 'mahjong', variant: 'xzdd' },
      outsiderZ.accessToken,
    );
    checks.eq(closedJoin.body?.code, ErrCode.FRIEND_ROOM_FAILED, '④ xzdd 好友房关：REST 入座 ⇒ 12006（房已建也不放行）');
    const outsiderX2 = await registerUser(247);
    const stillXlch = await postJson(
      `/api/rooms/${xlchRoomCode}/join`,
      { gameType: 'mahjong', variant: 'xlch' },
      outsiderX2.accessToken,
    );
    checks.eq(stillXlch.body?.code, ErrCode.OK, '④ xzdd 好友房关不误伤 xlch：xlch 房仍可入座');

    // 列表逐房过滤：xzdd 房隐藏、xlch 房可见（服务端缓存生效有界轮询）。
    const listDeadline = Date.now() + 45_000;
    let xzddListed = true;
    let xlchListed = false;
    for (;;) {
      const list = await getJson<Array<{ code: string; variant?: string }>>(
        '/api/rooms?gameType=mahjong',
        freeProbe.accessToken,
      );
      const items = list.body?.data ?? [];
      xzddListed = items.some((room) => room.code === xzddRoomCode);
      xlchListed = items.some((room) => room.code === xlchRoomCode && room.variant === 'xlch');
      if (!xzddListed && xlchListed) break;
      if (Date.now() >= listDeadline) break;
      await sleep(1_000);
    }
    checks.eq(xzddListed, false, '④ 好友房列表：xzdd 房隐藏（该房变体开关=false）');
    checks.eq(xlchListed, true, '④ 好友房列表：xlch 房可见（逐房谓词不入口一刀切）');
  } finally {
    freeClient.close();
    await sleep(300);
  }

  // ── 补位开关独立：xzdd 单人票只收等待提示；xlch 单人票 90s 内补 3 机器人开局 ──
  step('④ 补位开关：xzdd freeBotFill=false 的单人票只收 match.wait_prompt；xlch freeBotFill=true 的同轮票补 3 机器人开局');
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.freeRoomEnabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.freeBotFillEnabled', false);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.freeBotFillEnabled', true);
  await ensureRobotPool(admin, 200_000);
  await sleep(6_000);
  const waitUserZ = await registerUser(245);
  const waitUserX = await registerUser(246);
  const waitClientZ = await HarnessClient.connect('S39BF-Z', waitUserZ);
  const waitClientX = await HarnessClient.connect('S39BF-X', waitUserX);
  openClients.push(waitClientZ, waitClientX);
  try {
    await waitMatchCode(
      waitClientZ,
      mahjongMatchPayload(),
      ErrCode.OK,
      '④ 补位对照：xzdd 单人票入队（等 xzdd 免费场开关生效）',
    );
    await waitMatchCode(
      waitClientX,
      mahjongMatchPayload({ variant: 'xlch' }),
      ErrCode.OK,
      '④ 补位对照：xlch 单人票入队',
    );
    checks.ok('④ 补位对照：两变体单人票均已入队');
    const [promptMsg, matchedX] = await Promise.all([
      waitClientZ.waitFor('match.wait_prompt', 90_000),
      waitClientX.waitFor('room.matched', 120_000, (m: any) => m?.payload?.variant === 'xlch'),
    ]);
    checks.that(typeof promptMsg.payload?.message === 'string', '④ xzdd 补位关：单人票只收到友好等待提示（不被机器人撮合）');
    checks.that(waitClientZ.last('room.matched') === undefined, '④ xzdd 补位关：未收到 room.matched（没有机器人开局）');
    checks.that(
      redisText(['ZSCORE', 'match:queue:random:mahjong:4:15:global', waitUserZ.id]).length > 0,
      '④ xzdd 补位关：票仍在队列（等待提示不终止匹配）',
    );
    checks.eq(matchedX.payload?.variant, 'xlch', '④ xlch 补位开：单人票被 3 机器人补满并 room.matched');
    const botIds = Object.values(readRoomBots(matchedX.payload?.roomCode as string));
    checks.eq(botIds.length, 3, '④ xlch 补位开局恰 3 席机器人');
    checks.eq((await waitClientZ.send('room.unmatch', {})).code, ErrCode.OK, '④ xzdd 等待票退队');
  } finally {
    waitClientZ.close();
    waitClientX.close();
    await sleep(300);
  }
}

/** 场景 ⑦：队列隔离 + 变体关闸存量票 12007。 */
async function phaseQueueIsolation(checks: Checks, openClients: HarnessClient[]): Promise<void> {
  step('⑦ 队列隔离：xzdd 5 段 vs xlch 6 段键、同底分互不串；xzdd 关闸 ⇒ 存量票 30s 窗口 12007、同轮 xlch 票留队');
  const admin = await adminLogin();
  for (const variant of VARIANTS) {
    await putConfigOrThrow(admin, MASTER_KEY, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.enabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.freeRoomEnabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.freeBotFillEnabled`, false);
  }
  await sleep(5_000);

  const BASE = 15;
  const xzddKey = `match:queue:random:mahjong:4:${BASE}:global`;
  const xlchKey = `match:queue:random:mahjong:xlch:4:${BASE}:global`;
  const userZ = await registerUser(250);
  const userX = await registerUser(251);
  const clientZ = await HarnessClient.connect('S39Q-Z', userZ);
  const clientX = await HarnessClient.connect('S39Q-X', userX);
  openClients.push(clientZ, clientX);
  try {
    await waitMatchCode(clientZ, mahjongMatchPayload({ baseScore: BASE }), ErrCode.OK, '⑦ xzdd 票入队');
    checks.ok('⑦ xzdd 票入队 code');
    await waitMatchCode(
      clientX,
      mahjongMatchPayload({ baseScore: BASE, variant: 'xlch' }),
      ErrCode.OK,
      '⑦ xlch 票入队',
    );
    checks.ok('⑦ xlch 票入队 code');
    checks.that(redisText(['ZSCORE', xzddKey, userZ.id]).length > 0, '⑦ xzdd 票在 5 段键');
    checks.that(redisText(['ZSCORE', xlchKey, userX.id]).length > 0, '⑦ xlch 票在 6 段键');
    checks.eq(redisText(['ZSCORE', xzddKey, userX.id]), '', '⑦ 负对照：xlch 票不在 xzdd 5 段键（同底分不串）');
    checks.eq(redisText(['ZSCORE', xlchKey, userZ.id]), '', '⑦ 负对照：xzdd 票不在 xlch 6 段键');
    checks.eq(redisText(['HGET', `match:meta:${userX.id}`, 'variant']), 'xlch', '⑦ xlch 票 meta.variant=xlch');
    checks.eq(redisText(['HGET', `match:meta:${userZ.id}`, 'variant']), '', '⑦ xzdd 票 meta 不写 variant（旧形状）');
    checks.eq(redisText(['HGET', `match:meta:${userX.id}`, 'queueKey']), xlchKey, '⑦ xlch 票 meta.queueKey=6 段键');
    checks.eq(redisText(['HGET', `match:meta:${userZ.id}`, 'queueKey']), xzddKey, '⑦ xzdd 票 meta.queueKey=5 段键');

    // 关 xzdd ⇒ 存量 xzdd 票经 30s 补位窗口 12007；xlch 票同轮留队。
    await putConfigOrThrow(admin, 'game.mahjong.xzdd.enabled', false);
    const timeoutMsg = await clientZ.waitFor(
      'system.error',
      60_000,
      (m: any) => m?.payload?.code === ErrCode.MATCH_TIMEOUT,
    );
    checks.eq(timeoutMsg.payload.code, ErrCode.MATCH_TIMEOUT, '⑦ xzdd 关闸：存量票 30s 补位窗口后 ⇒ 12007');
    checks.eq(redisText(['ZSCORE', xzddKey, userZ.id]), '', '⑦ 12007 后存量 xzdd 票已出队');
    checks.eq(redisText(['EXISTS', `match:meta:${userZ.id}`]), '0', '⑦ 12007 后 xzdd match:meta 已清');
    checks.that(
      redisText(['ZSCORE', xlchKey, userX.id]).length > 0,
      '⑦ 关闸只作用于 xzdd：同轮 xlch 票仍在 6 段队列（不被连坐）',
    );
    checks.that(
      !clientX.received.some(
        (r) => r.type === 'system.error' && r.message?.payload?.code === ErrCode.MATCH_TIMEOUT,
      ),
      '⑦ xlch 票未收到 12007（闸按变体隔离）',
    );
    checks.eq((await clientX.send('room.unmatch', {})).code, ErrCode.OK, '⑦ xlch 票退队');
    checks.eq(redisText(['ZSCORE', xlchKey, userX.id]), '', '⑦ 退队后 6 段键零残留');

    await putConfigOrThrow(admin, 'game.mahjong.xzdd.enabled', true);
    await waitMatchCode(clientZ, mahjongMatchPayload({ baseScore: BASE }), ErrCode.OK, '⑦ 恢复 xzdd 后的新匹配');
    checks.eq((await clientZ.send('room.unmatch', {})).code, ErrCode.OK, '⑦ 恢复探针退队');
    checks.ok('⑦ 恢复闸后 xzdd 匹配重新可入队');
  } finally {
    clientZ.close();
    clientX.close();
    await sleep(300);
  }
}

/** 场景 ⑤⑥：独立规则番表（同型结算不同）+ 独立抽水/SBR。 */
async function phaseRulesRakeSbr(checks: Checks, openClients: HarnessClient[]): Promise<void> {
  step('⑤ 独立规则番表：只改 xzdd 番值/封顶（pingHu=2、fanCap=1）⇒ /api/config 规则视图按变体；两变体金币局规则快照各自不同、同型结算必然不同');
  const admin = await adminLogin();
  await putConfigOrThrow(admin, MASTER_KEY, true);
  for (const variant of VARIANTS) {
    await putConfigOrThrow(admin, `game.mahjong.${variant}.enabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.goldRoomEnabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.goldBotFillEnabled`, false);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.freeRoomEnabled`, true);
    await putConfigOrThrow(admin, `game.mahjong.${variant}.friendRoomEnabled`, true);
  }
  await putConfigOrThrow(admin, 'game.levels.mahjong.xzdd', LEVELS_XZDD);
  await putConfigOrThrow(admin, 'game.levels.mahjong.xlch', LEVELS_XLCH);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.entryMultiplier', MULT_XZDD);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.entryMultiplier', MULT_XLCH);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.rakePercent', RAKE_XZDD);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.rakePercent', RAKE_XLCH);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.rules', RULES_XZDD);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.rules', RULES_XLCH);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.sbrGoldEnabled', false);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.sbrGoldEnabled', false);
  await sleep(6_000);

  // /api/config 规则视图按变体（客户端消费面）。
  const cfgUser = await registerUser(260);
  const cfg = await getJson<{ games: { mahjong: any } }>('/api/config', cfgUser.accessToken);
  const xzddView = cfg.body?.data?.games?.mahjong?.variants?.xzdd?.mahjongRules;
  const xlchView = cfg.body?.data?.games?.mahjong?.variants?.xlch?.mahjongRules;
  checks.eq(xzddView?.fanCap, 1, '⑤ /api/config：variants.xzdd.mahjongRules.fanCap=1（xzdd 专属改动）');
  checks.eq(xzddView?.fanBase, 1, '⑤ /api/config：variants.xzdd.mahjongRules.fanBase=1');
  checks.eq(xzddView?.fanTable?.pingHu, 2, '⑤ /api/config：variants.xzdd.mahjongRules.fanTable.pingHu=2（改番值）');
  checks.eq(xlchView?.fanCap, 6, '⑤ /api/config：variants.xlch.mahjongRules.fanCap=6（xlch 不动）');
  checks.eq(xlchView?.fanBase, 0, '⑤ /api/config：variants.xlch.mahjongRules.fanBase=0（判别基线）');
  checks.eq(xlchView?.fanTable?.pingHu, 1, '⑤ /api/config：variants.xlch.mahjongRules.fanTable.pingHu=1（xlch 不动）');
  checks.eq(
    stableJson(cfg.body?.data?.games?.mahjong?.mahjongRules),
    stableJson(xzddView),
    '⑤ /api/config：顶层 games.mahjong.mahjongRules 镜像 xzdd 规则视图',
  );

  const xzddGame = await playRakeGame(checks, {
    label: 'RZ',
    variant: 'xzdd',
    baseScore: BASE_GOLD_XZDD,
    rules: { fanCap: 1, fanBase: 1, pingHu: 2 },
    rakePercent: RAKE_XZDD,
    what: '⑤⑥ xzdd 金币局',
  });
  const xlchGame = await playRakeGame(checks, {
    label: 'RX',
    variant: 'xlch',
    baseScore: BASE_GOLD_XLCH,
    rules: { fanCap: 6, fanBase: 0, pingHu: 1 },
    rakePercent: RAKE_XLCH,
    what: '⑤⑥ xlch 金币局',
  });

  // 同型结算不同：xzdd 封顶 1 番 ⇒ 任何胡的倍率恒 1；xlch 任何胡的倍率 ≥ 2。
  const xzddMults = xzddGame.huEvents.map((e) => e.multiplier);
  const xlchMults = xlchGame.huEvents.map((e) => e.multiplier);
  checks.eq(Math.max(...xzddMults), 1, '⑤ xzdd（fanCap=1）所有胡的倍率恒 = 1');
  checks.that(Math.min(...xlchMults) >= 2, `⑤ xlch（fanBase=0）所有胡的倍率 ≥ 2（实测最小 ${Math.min(...xlchMults)}）`);
  checks.that(
    Math.min(...xlchMults) > Math.max(...xzddMults),
    '⑤ 同型结算不同：xlch 的最小胡倍率 > xzdd 的最大胡倍率（规则数据驱动，不是牌型巧合）',
  );
  // 两变体规则快照形状相同（同一套 17+ 字段），值各自不同 —— 「同形状不同值」。
  const xzddRuleShape = Object.keys(xzddGame.firstDeal.mahjongRules as unknown as Record<string, unknown>).sort();
  const xlchRuleShape = Object.keys(xlchGame.firstDeal.mahjongRules as unknown as Record<string, unknown>).sort();
  checks.eq(
    JSON.stringify(xzddRuleShape),
    JSON.stringify(xlchRuleShape),
    '⑤ 两变体 game.deal.mahjongRules 的键形状完全一致（同形状）',
  );

  // ── 场景 ⑥ SBR 按变体：xzdd rules=sbr + sbrGoldEnabled=false ⇒ 金币开局连续失败取消 ──
  step('⑥ SBR 按变体：xzdd rules=sbr + sbrGoldEnabled=false ⇒ 金币开局失败取消（10007 警告、无 room.matched、票清空）；置 true ⇒ 同型可开局且会话规则=sbr/burn48');
  const sbrAdmin = await adminLogin();
  await putConfigOrThrow(sbrAdmin, 'game.mahjong.xzdd.rules', { preset: 'sbr' });
  await putConfigOrThrow(sbrAdmin, 'game.mahjong.xzdd.sbrGoldEnabled', false);
  await sleep(6_000);
  const sbrUsers = [await registerUser(261), await registerUser(262), await registerUser(263), await registerUser(264)];
  for (const [i, user] of sbrUsers.entries()) {
    await topUpTo(sbrAdmin, user.id, 1_000, `sbr-off-${i}`);
  }
  const sbrClients: HarnessClient[] = [];
  try {
    for (const [i, user] of sbrUsers.entries()) {
      sbrClients.push(await HarnessClient.connect(`S39SBR${i}`, user));
    }
    openClients.push(...sbrClients);
    for (const client of sbrClients) {
      const ack = await client.send(
        'room.match',
        mahjongMatchPayload({ mode: 'gold', baseScore: BASE_GOLD_XZDD }),
      );
      if (ack.code !== ErrCode.OK) {
        throw new ConformanceError(`⑥ SBR 负对照入队失败：${client.label} code=${ack.code} ${JSON.stringify(ack.message)}`);
      }
    }
    const warnings = await Promise.all(
      sbrClients.map((client) =>
        client.waitFor('system.warning', 90_000, (m: any) => m?.payload?.code === ErrCode.UPSTREAM_UNAVAILABLE),
      ),
    );
    checks.that(
      warnings.every((m) => typeof m?.payload?.message === 'string' && m.payload.message.length > 0),
      '⑥ SBR 关：四名玩家均收到 10007 system.warning（开局失败已取消，文案非空）',
    );
    // 2026-12-06 裁决 A：`failPdkStart(sbr_gold_off, fatal:true)` —— 配置长期不可开局 ⇒
    // **一次终局**取消（不进入 5 次重试），与变体关闸同形；文案必须是「已取消」而非「正在重试」。
    checks.that(
      warnings.every(
        (m) => typeof m?.payload?.message === 'string' && m.payload.message.includes('已取消'),
      ),
      '⑥ SBR 关：10007 文案为「已取消」（fatal 一次终局，不是「正在重试」）',
    );
    checks.that(
      sbrClients.every((client) => client.last('room.matched') === undefined),
      '⑥ SBR 关：没有任何客户端收到 room.matched（金币 sbr 房未开局）',
    );
    // fatal 取消走 `onSeats` 清票（与 pdk 预算耗尽 / 变体关闸同一路径）⇒ 票与 match:meta
    // 都必须归零；否则匹配扫描器会在 claim TTL 后重新成组，回到「无限 10007 + 孤儿房」。
    const sbrGoldQueueKey = `match:queue:gold:mahjong:4:${BASE_GOLD_XZDD}:global`;
    const sbrClearDeadline = Date.now() + 30_000;
    let sbrQueueCleared = false;
    let sbrMetaCleared = false;
    for (;;) {
      const queued = sbrClients.filter(
        (client) => redisText(['ZSCORE', sbrGoldQueueKey, client.user.id]).length > 0,
      ).length;
      const metas = sbrClients.filter(
        (client) => redisText(['EXISTS', `match:meta:${client.user.id}`]) !== '0',
      ).length;
      if (queued === 0 && metas === 0) {
        sbrQueueCleared = true;
        sbrMetaCleared = true;
        break;
      }
      if (Date.now() >= sbrClearDeadline) break;
      await sleep(500);
    }
    checks.that(sbrQueueCleared, '⑥ SBR 关（fatal 取消）：四张票已从金币队列清空');
    checks.that(sbrMetaCleared, '⑥ SBR 关（fatal 取消）：四份 match:meta 已清空');
    await sleep(3_000); // 再观察一个成组窗口：终局取消后不得出现 room.matched
    checks.that(
      sbrClients.every((client) => client.last('room.matched') === undefined),
      '⑥ SBR 关：取消后的观察窗内仍无 room.matched',
    );
    // 退队收尾（fatal 已清票；unmatch 幂等兜底，避免给后续阶段留残留）。
    for (const client of sbrClients) {
      checks.eq((await client.send('room.unmatch', {})).code, ErrCode.OK, `⑥ SBR 探针退队（${client.label}）`);
    }
    const clearDeadline = Date.now() + 30_000;
    let cleared = false;
    for (;;) {
      const remaining = sbrClients.filter((client) =>
        redisText(['ZSCORE', sbrGoldQueueKey, client.user.id]).length > 0,
      ).length;
      if (remaining === 0) {
        cleared = true;
        break;
      }
      if (Date.now() >= clearDeadline) break;
      await sleep(500);
    }
    checks.that(cleared, '⑥ SBR 探针退队后金币队列零残留');
  } finally {
    for (const client of sbrClients) client.close();
    await sleep(300);
  }

  // 正对照：置 sbrGoldEnabled=true ⇒ 同型金币局可开局，且会话规则快照 = sbr/burn48。
  await putConfigOrThrow(sbrAdmin, 'game.mahjong.xzdd.sbrGoldEnabled', true);
  await sleep(6_000);
  const sbrUsers2 = [await registerUser(265), await registerUser(266), await registerUser(267), await registerUser(268)];
  for (const [i, user] of sbrUsers2.entries()) {
    await topUpTo(sbrAdmin, user.id, 1_000, `sbr-on-${i}`);
  }
  const sbrRoom = await startMahjongRoom('S39SBRON', {
    mode: 'gold',
    baseScore: BASE_GOLD_XZDD,
    users: sbrUsers2,
  });
  checks.that(
    sbrRoom.matched.every((m) => m?.variant === 'xzdd'),
    '⑥ SBR 开：同型 xzdd 金币局可开局（room.matched.variant 全为 xzdd）',
  );
  const sbrRules = sbrRoom.deals[0]?.mahjongRules as MahjongRulesConfig;
  checks.eq(sbrRules?.preset, 'sbr', '⑥ SBR 开：会话规则快照 preset=sbr');
  checks.eq(sbrRules?.huazhuMode, 'burn48', '⑥ SBR 开：会话规则快照 huazhuMode=burn48');
  for (const client of sbrRoom.clients) client.close();
  await sleep(300);
}

/** 场景 ⑧⑨⑪：旧客户端镜像 / admin 键面 / 半成品 variants。 */
async function phaseMirrorAdminHalf(checks: Checks): Promise<void> {
  step('⑧ 旧客户端镜像：/api/config 顶层 games.mahjong = xzdd；variants 两套；顶层 23 键；无内部键泄漏');
  const admin = await adminLogin();
  await putConfigOrThrow(admin, MASTER_KEY, true);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.enabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.enabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.freeRoomEnabled', false);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.freeRoomEnabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.goldRoomEnabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.goldRoomEnabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xzdd.friendRoomEnabled', true);
  await putConfigOrThrow(admin, 'game.mahjong.xlch.friendRoomEnabled', true);
  await sleep(1_000);

  const user = await registerUser(270);
  const cfgRes = await getJson<any>('/api/config', user.accessToken);
  checks.eq(cfgRes.body?.code, ErrCode.OK, '⑧ /api/config 可读');
  const data = cfgRes.body!.data;
  const mahjong = data.games.mahjong;
  const xzdd = mahjong.variants?.xzdd;
  const xlch = mahjong.variants?.xlch;
  checks.that(xzdd !== undefined && xlch !== undefined, '⑧ /api/config：variants 同时交付 xzdd 与 xlch');
  checks.eq(mahjong.enabled, true, '⑧ 顶层 games.mahjong.enabled = 总闸 && xzdd.enabled = true');
  checks.eq(xzdd.enabled, true, '⑧ variants.xzdd.enabled=true');
  checks.eq(xlch.enabled, true, '⑧ variants.xlch.enabled=true');
  checks.eq(mahjong.freeRoomEnabled, false, '⑧ 顶层 freeRoomEnabled 镜像 xzdd=false（不是 xlch 的 true）');
  checks.eq(xzdd.freeRoomEnabled, false, '⑧ variants.xzdd.freeRoomEnabled=false');
  checks.eq(xlch.freeRoomEnabled, true, '⑧ variants.xlch.freeRoomEnabled=true（两变体互不覆盖）');
  checks.eq(mahjong.goldRoomEnabled, xzdd.goldRoomEnabled, '⑧ 顶层 goldRoomEnabled = variants.xzdd');
  checks.eq(mahjong.friendRoomEnabled, xzdd.friendRoomEnabled, '⑧ 顶层 friendRoomEnabled = variants.xzdd');
  checks.eq(mahjong.entryMultiplier, xzdd.entryMultiplier, '⑧ 顶层 entryMultiplier = variants.xzdd');
  checks.eq(xzdd.entryMultiplier, MULT_XZDD, `⑧ variants.xzdd.entryMultiplier=${MULT_XZDD}`);
  checks.eq(xlch.entryMultiplier, MULT_XLCH, `⑧ variants.xlch.entryMultiplier=${MULT_XLCH}`);
  checks.eq(
    stableJson(mahjong.baseScoreLevels),
    stableJson(xzdd.baseScoreLevels),
    '⑧ 顶层 baseScoreLevels = variants.xzdd.baseScoreLevels（镜像血战）',
  );
  checks.eq(
    stableJson(mahjong.mahjongRules),
    stableJson(xzdd.mahjongRules),
    '⑧ 顶层 mahjongRules = variants.xzdd.mahjongRules（镜像血战）',
  );
  checks.eq(xlch.mahjongRules?.fanCap, 6, '⑧ variants.xlch 带自己的规则视图（fanCap=6）');

  const topLevelViolations = fieldSetViolations(Object.keys(data).sort(), [...CLIENT_CONFIG_KEYS].sort());
  checks.eq(
    topLevelViolations.length,
    0,
    `⑧ /api/config 顶层键集恰 CLIENT_CONFIG_KEYS（23 键；违例=${topLevelViolations.join(',') || '0'}）`,
  );
  const text = JSON.stringify(data);
  const internalLeaks = ['"game.mahjong.', '"game.levels.mahjong', 'xlchEnabled', 'xlchEntryMultiplier'].filter(
    (needle) => text.includes(needle),
  );
  checks.eq(internalLeaks.length, 0, `⑧ /api/config 无内部键泄漏（命中=${internalLeaks.join(',') || '0'}）`);
  checks.that(
    ['enabled', 'baseScoreLevels', 'freeRoomEnabled', 'goldRoomEnabled', 'friendRoomEnabled', 'entryMultiplier'].every(
      (key) => key in mahjong,
    ),
    '⑧ 顶层 games.mahjong 保留旧客户端消费的 6 个字段',
  );

  step(`⑨ admin：/api/admin/config 恰 ${CONFIG_KEYS.length} 键（= protocol CONFIG_KEYS）、旧 12 键缺席、两变体 rules/levels 在位`);
  const adminCfg = await readAdminConfig(admin);
  const adminKeys = Object.keys(adminCfg.config);
  checks.eq(adminKeys.length, CONFIG_KEYS.length, `⑨ 管理面配置恰 ${CONFIG_KEYS.length} 键`);
  const keyViolations = fieldSetViolations(adminKeys, [...CONFIG_KEYS]);
  checks.eq(keyViolations.length, 0, `⑨ 管理面键集 = protocol CONFIG_KEYS（违例=${keyViolations.join(',') || '0'}）`);
  const oldHits = OLD_MAHJONG_KEYS.filter((key) => key in adminCfg.config);
  checks.eq(oldHits.length, 0, `⑨ 旧 12 键缺席（命中=${oldHits.join(',') || '0'}）`);
  for (const variant of [...VARIANTS, ...HZ_VARIANTS]) {
    checks.that(
      typeof adminCfg.config[`game.mahjong.${variant}.rules`]?.value === 'object' &&
        adminCfg.config[`game.mahjong.${variant}.rules`]?.value !== null,
      `⑨ ${variant} 规则键在位且为对象`,
    );
    checks.that(
      Array.isArray(adminCfg.config[`game.levels.mahjong.${variant}`]?.value),
      `⑨ ${variant} 档位键在位且为数组`,
    );
  }
  checks.that(Number.isInteger(adminCfg.version) && adminCfg.version > 0, '⑨ 管理面全局 version 是正整数');

  step('⑪ 半成品 variants.xlch（旧服务端只给 enabled/entryMultiplier）：API 形状断言（客户端 DOM 在 client 测试）');
  const half = {
    enabled: xlch.enabled,
    entryMultiplier: xlch.entryMultiplier,
  };
  const halfViolations = halfVariantViolations(half, VARIANT_WIRE_KEYS);
  checks.eq(halfViolations.length, 0, `⑪ 半成品 xlch 只含合同内可选键（违例=${halfViolations.join(',') || '0'}）`);
  checks.that(!('baseScoreLevels' in half), '⑪ 半成品 xlch 缺档位表（客户端据此判不可玩；DOM 由 client 测试覆盖）');
  checks.that(!('mahjongRules' in half), '⑪ 半成品 xlch 缺规则视图（客户端不得以空档位渲染）');
  checks.that(
    VARIANT_WIRE_KEYS.every((key) => key in xlch),
    '⑪ 现网服务端交付的 xlch 是完整形态（含 baseScoreLevels/mahjongRules/三场次）',
  );
  checks.that(Array.isArray(xlch.baseScoreLevels) && xlch.baseScoreLevels.length > 0, '⑪ 现网 xlch 档位表非空');
  checks.eq(
    stableJson(Object.keys(xlch).sort()),
    stableJson([...VARIANT_WIRE_KEYS].sort()),
    '⑪ 现网 xlch 的 wire 键集 = ClientGameVariantConfig 合同',
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 主用例
// ────────────────────────────────────────────────────────────────────────────

export async function runSlice39(): Promise<{ passed: string[] }> {
  const checks = new Checks();
  const openClients: HarnessClient[] = [];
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

  let admin = await adminLogin();
  const initialCfg = await readAdminConfig(admin);
  const snapshot = await snapshotConfig(admin);
  const initialSnapshot = {
    values: snapshot.values,
    versions: snapshot.versions,
    globalVersion: initialCfg.version,
  };

  try {
    // ══════════════════════════════════════════════════════════════════════
    // ① 配置快照与 /api/config 形状（场景 1 的前半 + 场景 8/9/11 的基础面）
    // ══════════════════════════════════════════════════════════════════════
    step('① 配置快照：23 麻将键 + 2 风控谓词键逐键在位；/api/config 两变体形状');
    checks.eq(
      snapshot.values.size,
      MAHJONG_CONFIG_KEYS.length + RISK_PREDICATE_KEYS.length,
      '① 快照键数 = 23 麻将键 + 2 风控谓词',
    );
    checks.eq(MAHJONG_CONFIG_KEYS.length, 23, '① 麻将键常量为 23（域总闸 + 两变体各 11）');
    checks.eq(
      typeof snapshot.values.get(MASTER_KEY),
      'boolean',
      '① 域总闸 game.mahjong.enabled 是布尔',
    );
    for (const variant of VARIANTS) {
      checks.eq(
        typeof snapshot.values.get(`game.mahjong.${variant}.enabled`),
        'boolean',
        `① ${variant}.enabled 是布尔（迁移种子）`,
      );
      checks.eq(
        typeof snapshot.values.get(`game.mahjong.${variant}.entryMultiplier`),
        'number',
        `① ${variant}.entryMultiplier 是数字`,
      );
      checks.that(
        Array.isArray(snapshot.values.get(`game.levels.mahjong.${variant}`)),
        `① ${variant} 档位表是数组`,
      );
      checks.that(
        typeof snapshot.values.get(`game.mahjong.${variant}.rules`) === 'object',
        `① ${variant} 规则是对象`,
      );
    }
    for (const key of RISK_PREDICATE_KEYS) {
      checks.eq(typeof snapshot.values.get(key), 'boolean', `① 风控谓词 ${key} 是布尔`);
    }
    const shapeCfg = await getJson<any>('/api/config', (await registerUser(210)).accessToken);
    checks.eq(shapeCfg.body?.code, ErrCode.OK, '① /api/config 可读');
    checks.that(
      shapeCfg.body?.data?.games?.mahjong?.variants?.xzdd !== undefined &&
        shapeCfg.body?.data?.games?.mahjong?.variants?.xlch !== undefined,
      '① /api/config 同时交付 variants.xzdd 与 variants.xlch',
    );
    for (const variant of HZ_VARIANTS) {
      checks.eq(
        shapeCfg.body?.data?.games?.mahjong?.variants?.[variant]?.enabled,
        false,
        `① /api/config ${variant}.enabled=false（种子暗上线）`,
      );
      checks.that(
        shapeCfg.body?.data?.games?.mahjong?.variants?.[variant]?.mahjongRules?.hz !== undefined,
        `① /api/config ${variant} 规则视图含 hz（缺键默认 hz）`,
      );
    }
    for (const key of HZ_CONFIG_KEYS) {
      checks.that(initialCfg.config[key] !== undefined, `① 管理面存在红中键 ${key}`);
    }
    for (const variant of HZ_VARIANTS) {
      checks.eq(initialCfg.config[`game.mahjong.${variant}.enabled`]?.value, false, `① ${variant}.enabled 种子 false`);
      checks.that(
        (initialCfg.config[`game.mahjong.${variant}.rules`]?.value as { preset?: string })?.preset === 'chengdu_hz',
        `① ${variant}.rules preset=chengdu_hz`,
      );
      checks.that(
        Array.isArray(initialCfg.config[`game.levels.mahjong.${variant}`]?.value),
        `① ${variant} 档位表是数组`,
      );
    }

    // ══════════════════════════════════════════════════════════════════════
    // ⑩ 真栈迁移升级夹具（最先跑：后续场景全部建立在「迁移态恢复原样」之上）
    // ══════════════════════════════════════════════════════════════════════
    await runMigrationFixture(checks, initialSnapshot);

    // 迁移夹具的两次重启之后：换新管理令牌；临时关闭风控谓词（同机 4 账号匹配）。
    admin = await adminLogin();
    for (const key of RISK_PREDICATE_KEYS) await putConfigOrThrow(admin, key, false);

    await phaseIndependentSwitches(checks, openClients);
    await phaseLevelsThresholdsRobotTop(checks, openClients);
    await phaseSessionsBotFillFriendRooms(checks, openClients);
    await phaseQueueIsolation(checks, openClients);
    await phaseRulesRakeSbr(checks, openClients);
    await phaseMirrorAdminHalf(checks);

    step('收尾：23 麻将键 + 2 风控谓词按快照原值还原 + GET 读数自证');
    await restoreConfig(snapshot.values);
    restored = true;
    return { passed: checks.passed };
  } finally {
    closeAll();
    if (migrationFixtureDump !== null) {
      // 迁移夹具未走到成功收尾：用整表 dump 兜底恢复 DB + 重启（失败也要试一次还原 25 键）。
      try {
        info('迁移夹具未完成收尾：用整表 dump 兜底恢复 platform_config 并重启 config-service');
        mysqlExec(`DELETE FROM \`platform_config\`;\n${migrationFixtureDump}`);
        await restartConfigService();
        migrationFixtureDump = null;
      } catch (err) {
        info(`迁移夹具兜底恢复失败（需人工核对 platform_config/migrations_config）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (!restored) {
      try {
        await restoreConfig(snapshot.values);
      } catch (err) {
        info(`收尾兜底还原失败（手工核对 23+2 键）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
}
