/** 二人麻将 52 番种命中判定与不计关系（微乐官方表）。 */
import { tileType, type Tile } from '@fight-the-landlord/protocol';
import type { ErmjDecomposition } from './hu';

export const ERMJ_FAN_KEYS = [
  // 1 番（9）
  'bianZhang',
  'kanZhang',
  'danDiaoJiang',
  'yaoJiuKe',
  'mingGang',
  'lianLiu',
  'ziMo',
  'laoShaoFu',
  'yiBanGao',
  // 2 番（10）
  'siGuiYi',
  'menQianQing',
  'shuangAnKe',
  'jianKe',
  'anGang',
  'duanYao',
  'buQiuRen',
  'quanDaiYao',
  'huJueZhang',
  'shuangMingGang',
  // 6 番（5）
  'shuangAnGang',
  'shuangJianKe',
  'hunYiSe',
  'pengPengHu',
  'quanQiuRen',
  // 8 番（3）
  'qiangGangHu',
  'gangShangKaiHua',
  'haiDiLaoYue',
  // 12 番（3）
  'sanFengKe',
  'xiaoYuWu',
  'daYuWu',
  // 16 番（3）
  'qingLong',
  'sanAnKe',
  'yiSeSanBuGao',
  // 24 番（4）
  'qiDui',
  'qingYiSe',
  'yiSeSanTongShun',
  'yiSeSanJieGao',
  // 32 番（3）
  'hunYaoJiu',
  'sanGang',
  'yiSeSiBuGao',
  // 48 番（2）
  'yiSeSiTongShun',
  'yiSeSiJieGao',
  // 64 番（5）
  'ziYiSe',
  'xiaoSiXi',
  'xiaoSanYuan',
  'siAnKe',
  'yiSeShuangLongHui',
  // 88 番（5）
  'daSiXi',
  'daSanYuan',
  'lianQiDui',
  'siGang',
  'jiuLianBaoDeng',
] as const;

export type ErmjFanKey = (typeof ERMJ_FAN_KEYS)[number];

export const ERMJ_FAN_LABELS: Readonly<Record<ErmjFanKey, string>> = Object.freeze({
  bianZhang: '边张',
  kanZhang: '坎张',
  danDiaoJiang: '单吊将',
  yaoJiuKe: '幺九刻',
  mingGang: '明杠',
  lianLiu: '连六',
  ziMo: '自摸',
  laoShaoFu: '老少副',
  yiBanGao: '一般高',
  siGuiYi: '四归一',
  menQianQing: '门前清',
  shuangAnKe: '双暗刻',
  jianKe: '箭刻',
  anGang: '暗杠',
  duanYao: '断幺',
  buQiuRen: '不求人',
  quanDaiYao: '全带幺',
  huJueZhang: '胡绝张',
  shuangMingGang: '双明杠',
  shuangAnGang: '双暗杠',
  shuangJianKe: '双箭刻',
  hunYiSe: '混一色',
  pengPengHu: '碰碰胡',
  quanQiuRen: '全求人',
  qiangGangHu: '抢杠胡',
  gangShangKaiHua: '杠上开花',
  haiDiLaoYue: '海底捞月',
  sanFengKe: '三风刻',
  xiaoYuWu: '小于五',
  daYuWu: '大于五',
  qingLong: '清龙',
  sanAnKe: '三暗刻',
  yiSeSanBuGao: '一色三步高',
  qiDui: '七对',
  qingYiSe: '清一色',
  yiSeSanTongShun: '一色三同顺',
  yiSeSanJieGao: '一色三节高',
  hunYaoJiu: '混幺九',
  sanGang: '三杠',
  yiSeSiBuGao: '一色四步高',
  yiSeSiTongShun: '一色四同顺',
  yiSeSiJieGao: '一色四节高',
  ziYiSe: '字一色',
  xiaoSiXi: '小四喜',
  xiaoSanYuan: '小三元',
  siAnKe: '四暗刻',
  yiSeShuangLongHui: '一色双龙会',
  daSiXi: '大四喜',
  daSanYuan: '大三元',
  lianQiDui: '连七对',
  siGang: '四杠',
  jiuLianBaoDeng: '九莲宝灯',
});

export const ERMJ_FAN_VALUES: Readonly<Record<ErmjFanKey, number>> = Object.freeze({
  bianZhang: 1,
  kanZhang: 1,
  danDiaoJiang: 1,
  yaoJiuKe: 1,
  mingGang: 1,
  lianLiu: 1,
  ziMo: 1,
  laoShaoFu: 1,
  yiBanGao: 1,
  siGuiYi: 2,
  menQianQing: 2,
  shuangAnKe: 2,
  jianKe: 2,
  anGang: 2,
  duanYao: 2,
  buQiuRen: 2,
  quanDaiYao: 2,
  huJueZhang: 2,
  shuangMingGang: 2,
  shuangAnGang: 6,
  shuangJianKe: 6,
  hunYiSe: 6,
  pengPengHu: 6,
  quanQiuRen: 6,
  qiangGangHu: 8,
  gangShangKaiHua: 8,
  haiDiLaoYue: 8,
  sanFengKe: 12,
  xiaoYuWu: 12,
  daYuWu: 12,
  qingLong: 16,
  sanAnKe: 16,
  yiSeSanBuGao: 16,
  qiDui: 24,
  qingYiSe: 24,
  yiSeSanTongShun: 24,
  yiSeSanJieGao: 24,
  hunYaoJiu: 32,
  sanGang: 32,
  yiSeSiBuGao: 32,
  yiSeSiTongShun: 48,
  yiSeSiJieGao: 48,
  ziYiSe: 64,
  xiaoSiXi: 64,
  xiaoSanYuan: 64,
  siAnKe: 64,
  yiSeShuangLongHui: 64,
  daSiXi: 88,
  daSanYuan: 88,
  lianQiDui: 88,
  siGang: 88,
  jiuLianBaoDeng: 88,
});

/** 不计关系：命中 key 时剔除列表内的其它命中。 */
export const ERMJ_FAN_EXCLUSIONS: Readonly<Partial<Record<ErmjFanKey, readonly ErmjFanKey[]>>> = Object.freeze({
  buQiuRen: ['menQianQing', 'ziMo'],
  qiangGangHu: ['huJueZhang', 'haiDiLaoYue'],
  gangShangKaiHua: ['ziMo'],
  haiDiLaoYue: ['ziMo'],
  qiDui: ['danDiaoJiang'],
  lianQiDui: ['qingYiSe', 'qiDui', 'buQiuRen', 'danDiaoJiang'],
  jiuLianBaoDeng: ['qingYiSe', 'menQianQing', 'buQiuRen', 'yaoJiuKe'],
  yiSeShuangLongHui: ['qingYiSe', 'yiBanGao', 'laoShaoFu'],
  siGang: ['sanGang', 'shuangMingGang', 'shuangAnGang', 'mingGang', 'anGang', 'danDiaoJiang'],
  sanGang: ['shuangMingGang', 'shuangAnGang', 'mingGang', 'anGang'],
  shuangMingGang: ['mingGang'],
  shuangAnGang: ['shuangAnKe', 'anGang'],
  shuangAnKe: [],
  sanAnKe: ['shuangAnKe'],
  siAnKe: ['pengPengHu', 'menQianQing', 'buQiuRen', 'sanAnKe', 'shuangAnKe'],
  daSanYuan: ['shuangJianKe', 'jianKe'],
  xiaoSanYuan: ['shuangJianKe', 'jianKe'],
  shuangJianKe: ['jianKe'],
  sanFengKe: ['yaoJiuKe'],
  xiaoSiXi: ['sanFengKe', 'yaoJiuKe'],
  daSiXi: ['sanFengKe', 'pengPengHu', 'yaoJiuKe'],
  ziYiSe: ['pengPengHu', 'hunYaoJiu', 'quanDaiYao', 'yaoJiuKe'],
  hunYaoJiu: ['pengPengHu', 'yaoJiuKe', 'quanDaiYao'],
  yiSeSiTongShun: ['yiSeSanTongShun', 'yiBanGao'],
  yiSeSanTongShun: ['yiBanGao'],
  yiSeSiJieGao: ['yiSeSanJieGao', 'pengPengHu'],
  yiSeSiBuGao: ['yiSeSanBuGao', 'lianLiu', 'laoShaoFu'],
  qingLong: ['lianLiu', 'laoShaoFu'],
  quanQiuRen: ['danDiaoJiang'],
});

export type ErmjWinKind = 'selfDraw' | 'discard' | 'robKong';

export interface ErmjFanContext {
  winKind: ErmjWinKind;
  /** 杠后补牌成胡（杠上开花）。 */
  winAfterKong: boolean;
  /** 和牌张为最后一张可摸牌（海底捞月）。 */
  haiDi: boolean;
  /** 胡绝张（调用方按明示牌计算；抢杠胡时会被排除）。 */
  huJueZhang: boolean;
  winTile: Tile;
  /** 仅计算结构番（听牌 maxFan 用）：剔除自摸/门前清/不求人/抢杠/杠上开花/海底/胡绝张。 */
  structuralOnly?: boolean;
}

const HONOR_START = 27;
const WIND_START = 27;
const DRAGON_START = 31;
const CONTEXT_KEYS: readonly ErmjFanKey[] = [
  'ziMo',
  'menQianQing',
  'buQiuRen',
  'qiangGangHu',
  'gangShangKaiHua',
  'haiDiLaoYue',
  'huJueZhang',
];

type WaitTag = 'bian' | 'kan' | 'dan';

function waitTagFor(decomp: ErmjDecomposition, winTile: Tile): WaitTag | null {
  if (decomp.family !== 'standard') return null;
  if (decomp.special === 'sevenPairs' || decomp.special === 'lianQiDui') return null;
  const wt = tileType(winTile);
  const tags = new Set<'dan' | 'bian' | 'kan' | 'twoSided' | 'other'>();
  if (decomp.pair === wt && wt >= 0) tags.add('dan');
  for (const set of decomp.sets) {
    if (!set.concealed) continue;
    if (set.kind === 'chow') {
      const c = set.type;
      if (wt < c || wt > c + 2) continue;
      if (c === 0 && wt === 2) tags.add('bian');
      else if (c === 6 && wt === 6) tags.add('bian');
      else if (wt === c + 1) tags.add('kan');
      else tags.add('twoSided');
    } else if (set.type === wt) {
      tags.add('other');
    }
  }
  if (tags.size === 0) return null;
  if (tags.has('twoSided') || tags.has('other')) return null;
  if (tags.has('dan')) return 'dan';
  if (tags.has('kan')) return 'kan';
  if (tags.has('bian')) return 'bian';
  return null;
}

function hasRunOf3(starts: number[], step: 1 | 2): boolean {
  for (let i = 0; i < starts.length; i += 1) {
    for (let j = i + 1; j < starts.length; j += 1) {
      if (starts[j]! - starts[i]! !== step) continue;
      for (let k = j + 1; k < starts.length; k += 1) {
        if (starts[k]! - starts[j]! === step) return true;
      }
    }
  }
  return false;
}

function hasRunOf4(starts: number[], step: 1 | 2): boolean {
  for (let i = 0; i < starts.length; i += 1) {
    for (let j = i + 1; j < starts.length; j += 1) {
      if (starts[j]! - starts[i]! !== step) continue;
      for (let k = j + 1; k < starts.length; k += 1) {
        if (starts[k]! - starts[j]! !== step) continue;
        for (let l = k + 1; l < starts.length; l += 1) {
          if (starts[l]! - starts[k]! === step) return true;
        }
      }
    }
  }
  return false;
}

/** 计算单个分解命中番种（含结构/上下文；不应用不计关系剔除）。 */
export function computeErmjFanHits(decomp: ErmjDecomposition, ctx: ErmjFanContext): Set<ErmjFanKey> {
  const hit = new Set<ErmjFanKey>();
  const add = (k: ErmjFanKey): void => {
    hit.add(k);
  };
  const special = decomp.special;
  const all = decomp.allCounts;
  const isStandard = decomp.family === 'standard';
  const sets = decomp.sets;
  const chows = sets.filter((s) => s.kind === 'chow');
  const chowStarts = chows.map((s) => s.type).sort((a, b) => a - b);
  const pungs = sets.filter((s) => s.kind !== 'chow');
  const kongSets = sets.filter((s) => s.kind === 'kong');
  const anGangN = kongSets.filter((s) => s.concealed && s.gangKind === 'angang').length;
  const mingGangN = kongSets.filter((s) => !s.concealed).length;
  // 暗刻口径：弃牌/抢杠胡成的那副刻子属于「明刻」（手牌在和牌前只有 2 张 ⇒ 该刻子靠和牌张补成），
  // 不得计入 双暗刻/三暗刻/四暗刻；自摸成刻仍是暗刻。若和牌前已有 3 张（和牌张是第 4 张），
  // 该刻子无需和牌张即可成立 ⇒ 仍算暗刻。
  const winType = tileType(ctx.winTile);
  const preWinCounts = [...decomp.concealedCounts];
  if (ctx.winKind !== 'selfDraw') {
    const i = winType >= 0 && winType < preWinCounts.length ? winType : -1;
    if (i >= 0 && preWinCounts[i]! > 0) preWinCounts[i]! -= 1;
  }
  const exposedWinPung =
    ctx.winKind !== 'selfDraw' &&
    winType >= 0 &&
    preWinCounts[winType] === 2 &&
    sets.some((set) => set.concealed && set.kind === 'pung' && set.type === winType);
  const closedKeN =
    sets.filter((s) => s.concealed && (s.kind === 'pung' || s.kind === 'kong')).length -
    (exposedWinPung ? 1 : 0);
  const windKeN = pungs.filter((s) => s.type >= WIND_START && s.type < DRAGON_START).length;
  const dragonKeN = pungs.filter((s) => s.type >= DRAGON_START && s.type <= 33).length;
  const pair = decomp.pair;
  const noMelds = sets.every((s) => s.concealed);
  const waitTag = waitTagFor(decomp, ctx.winTile);

  let wanCount = 0;
  let honorCount = 0;
  let otherCount = 0;
  for (let i = 0; i < 34; i += 1) {
    const c = all[i]!;
    if (c === 0) continue;
    if (i < 9) wanCount += c;
    else if (i >= HONOR_START) honorCount += c;
    else otherCount += c;
  }

  // 1 番
  if (waitTag === 'bian') add('bianZhang');
  if (waitTag === 'kan') add('kanZhang');
  if (waitTag === 'dan') add('danDiaoJiang');
  if (pungs.some((s) => s.type === 0 || s.type === 8 || s.type >= HONOR_START)) add('yaoJiuKe');
  if (mingGangN >= 1) add('mingGang');
  if (chowStarts.some((a) => chowStarts.includes(a + 3))) add('lianLiu');
  if (ctx.winKind === 'selfDraw') add('ziMo');
  if (chowStarts.includes(0) && chowStarts.includes(6)) add('laoShaoFu');
  if (new Set(chowStarts).size < chowStarts.length) add('yiBanGao');

  // 2 番
  if (isStandard) {
    const kongTypes = new Set(kongSets.map((s) => s.type));
    for (let t = 0; t < 34; t += 1) {
      if (all[t] === 4 && !kongTypes.has(t)) {
        add('siGuiYi');
        break;
      }
    }
  }
  if (noMelds && (ctx.winKind === 'discard' || ctx.winKind === 'robKong')) add('menQianQing');
  if (closedKeN >= 2) add('shuangAnKe');
  if (dragonKeN >= 1) add('jianKe');
  if (anGangN >= 1) add('anGang');
  if (wanCount > 0 && honorCount === 0 && otherCount === 0 && all[0] === 0 && all[8] === 0) add('duanYao');
  if (noMelds && ctx.winKind === 'selfDraw') add('buQiuRen');
  if (isStandard && sets.length === 4) {
    const pairOk = pair === 0 || pair === 8 || (pair !== null && pair >= HONOR_START);
    const setsOk = sets.every((s) =>
      s.kind === 'chow'
        ? s.type === 0 || s.type === 6
        : s.type === 0 || s.type === 8 || s.type >= HONOR_START,
    );
    if (pairOk && setsOk) add('quanDaiYao');
  }
  if (ctx.huJueZhang) add('huJueZhang');
  if (mingGangN >= 2) add('shuangMingGang');

  // 6 番
  if (anGangN >= 2) add('shuangAnGang');
  if (dragonKeN >= 2) add('shuangJianKe');
  if (wanCount > 0 && honorCount > 0 && otherCount === 0) add('hunYiSe');
  if (isStandard && sets.length === 4 && pungs.length === 4) add('pengPengHu');
  if (isStandard && sets.length === 4 && sets.every((s) => !s.concealed) && waitTag === 'dan' && ctx.winKind !== 'selfDraw') {
    add('quanQiuRen');
  }

  // 8 番
  if (ctx.winKind === 'robKong') add('qiangGangHu');
  if (ctx.winAfterKong && ctx.winKind === 'selfDraw') add('gangShangKaiHua');
  if (ctx.haiDi) add('haiDiLaoYue');

  // 12 番
  if (windKeN >= 3) add('sanFengKe');
  if (wanCount > 0 && honorCount === 0 && otherCount === 0) {
    const onlyLow = all.every((c, t) => c === 0 || (t >= 0 && t <= 3));
    const onlyHigh = all.every((c, t) => c === 0 || (t >= 5 && t <= 8));
    if (onlyLow) add('xiaoYuWu');
    if (onlyHigh) add('daYuWu');
  }

  // 16 番
  if (chowStarts.includes(0) && chowStarts.includes(3) && chowStarts.includes(6)) add('qingLong');
  if (closedKeN >= 3) add('sanAnKe');
  if (hasRunOf3(chowStarts, 1) || hasRunOf3(chowStarts, 2)) add('yiSeSanBuGao');

  // 24 番
  if (special === 'sevenPairs') add('qiDui');
  if (wanCount > 0 && honorCount === 0 && otherCount === 0) add('qingYiSe');
  {
    const counts = new Map<number, number>();
    for (const s of chowStarts) counts.set(s, (counts.get(s) ?? 0) + 1);
    if ([...counts.values()].some((n) => n >= 3)) add('yiSeSanTongShun');
  }
  {
    const wanPungs = pungs.filter((s) => s.type >= 0 && s.type <= 8).map((s) => s.type);
    const has3 = [0, 1, 2, 3, 4, 5, 6].some(
      (a) => wanPungs.includes(a) && wanPungs.includes(a + 1) && wanPungs.includes(a + 2),
    );
    if (has3) add('yiSeSanJieGao');
  }

  // 32 番
  if (isStandard && sets.length === 4 && pungs.length === 4) {
    const allYaoJiu = all.every((c, t) => c === 0 || t === 0 || t === 8 || t >= HONOR_START);
    if (allYaoJiu) add('hunYaoJiu');
  }
  if (kongSets.length >= 3) add('sanGang');
  if (hasRunOf4(chowStarts, 1) || hasRunOf4(chowStarts, 2)) add('yiSeSiBuGao');

  // 48 番
  {
    const counts = new Map<number, number>();
    for (const s of chowStarts) counts.set(s, (counts.get(s) ?? 0) + 1);
    if ([...counts.values()].some((n) => n >= 4)) add('yiSeSiTongShun');
  }
  {
    const wanPungs = pungs.filter((s) => s.type >= 0 && s.type <= 8).map((s) => s.type);
    const has4 = [0, 1, 2, 3, 4, 5].some(
      (a) => wanPungs.includes(a) && wanPungs.includes(a + 1) && wanPungs.includes(a + 2) && wanPungs.includes(a + 3),
    );
    if (has4) add('yiSeSiJieGao');
  }

  // 64 番
  if (honorCount > 0 && wanCount === 0 && otherCount === 0) add('ziYiSe');
  if (windKeN === 3 && pair !== null && pair >= WIND_START && pair < DRAGON_START) add('xiaoSiXi');
  if (dragonKeN === 2 && pair !== null && pair >= DRAGON_START && pair <= 33) add('xiaoSanYuan');
  if (isStandard && sets.length === 4 && closedKeN === 4) add('siAnKe');
  if (isStandard && sets.length === 4 && pair === 4) {
    const s = [...chowStarts];
    if (s.length === 4 && s[0] === 0 && s[1] === 0 && s[2] === 6 && s[3] === 6) add('yiSeShuangLongHui');
  }

  // 88 番
  if (windKeN === 4) add('daSiXi');
  if (dragonKeN === 3) add('daSanYuan');
  if (special === 'lianQiDui') add('lianQiDui');
  if (isStandard && kongSets.length === 4) add('siGang');
  if (special === 'jiuLian') add('jiuLianBaoDeng');

  if (ctx.structuralOnly) {
    for (const k of CONTEXT_KEYS) hit.delete(k);
    // 听牌 maxFan 只计与和牌张/方式无关的结构番：边张/坎张/单吊将依赖和牌张 ⇒ 一并剔除。
    hit.delete('bianZhang');
    hit.delete('kanZhang');
    hit.delete('danDiaoJiang');
  }
  return hit;
}

/**
 * 应用不计关系：从命中集合中剔除被更高番种排除的项。
 *
 * 按番值降序结算：**被排除的番种不再施加它自己的不计关系**（如 连七对/九莲/四暗刻
 * 排除「不求人」后，不再连带排除「不求人」本来不计的「自摸」——自摸独立可计）。
 */
export function applyErmjExclusions(hits: Set<ErmjFanKey>): Set<ErmjFanKey> {
  const order = [...hits].sort((a, b) => ERMJ_FAN_VALUES[b] - ERMJ_FAN_VALUES[a]);
  const out = new Set<ErmjFanKey>();
  const suppressed = new Set<ErmjFanKey>();
  for (const k of order) {
    if (suppressed.has(k)) continue;
    out.add(k);
    const ex = ERMJ_FAN_EXCLUSIONS[k];
    if (!ex) continue;
    for (const e of ex) {
      if (e !== k) suppressed.add(e);
    }
  }
  // 同番值排除（如 不求人→门前清）可能先加入再被后序同值项排除 ⇒ 统一收口剔除。
  for (const s of suppressed) out.delete(s);
  return out;
}
