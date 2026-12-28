import type {
  MahjongChajiaoAllSameState,
  MahjongDirectGangMode,
  MahjongExchangeDirection,
  MahjongGangTransfer,
  MahjongHuazhuMode,
  MahjongHuazhuPayees,
  MahjongOptionalFans,
  MahjongPassHuMode,
  MahjongRefundOnDraw,
  MahjongRulesConfig,
  MahjongScoringPolicy,
  MahjongSelfDrawMode,
} from './rules';
import type { TdhRulesConfig } from './tdh-rules';
import type { SxRulesConfig } from './sx-rules';
import type { HzRulesConfig } from './hz-rules';
import type { ErmjRulesConfig } from './ermj-rules';

export interface MahjongRulesClientView {
  scoringPolicy: MahjongScoringPolicy;
  fanBase: 0 | 1;
  fanCap: number;
  fanTable: Record<string, number>;
  additiveFanTable: Record<string, number>;
  optionalFans: MahjongOptionalFans;
  rootIncludesKong: boolean;
  selfDrawMode: MahjongSelfDrawMode;
  minFanToHu: number;
  exchangeThreeEnabled: boolean;
  exchangeDirection: MahjongExchangeDirection;
  lastFourForcedHu: boolean;
  passHuMode: MahjongPassHuMode;
  directGangMode: MahjongDirectGangMode;
  gangTransfer: MahjongGangTransfer;
  refundOnDraw: MahjongRefundOnDraw;
  huazhuMode: MahjongHuazhuMode;
  huazhuPayees: MahjongHuazhuPayees;
  chajiaoEnabled: boolean;
  chajiaoAllSameState: MahjongChajiaoAllSameState;
  /** 广东推倒胡轻开关（仅 `preset='tuidaohu'` 时存在，避免旧变体视图键集变化）。 */
  tdh?: TdhRulesConfig;
  /** 山西麻将统一配置（仅 `preset='shanxi'` 时存在）。 */
  sx?: SxRulesConfig;
  /** 红中麻将统一配置（仅 `preset='chengdu_hz'` 时存在）。 */
  hz?: HzRulesConfig;
  /** 二人麻将规则（仅 `preset='ermj'` 时存在）。 */
  ermj?: ErmjRulesConfig;
}

export const MAHJONG_RULES_CLIENT_KEYS = [
  'scoringPolicy', 'fanBase', 'fanCap', 'fanTable', 'additiveFanTable',
  'optionalFans', 'rootIncludesKong', 'selfDrawMode', 'minFanToHu',
  'exchangeThreeEnabled', 'exchangeDirection', 'lastFourForcedHu',
  'passHuMode', 'directGangMode', 'gangTransfer', 'refundOnDraw',
  'huazhuMode', 'huazhuPayees', 'chajiaoEnabled', 'chajiaoAllSameState',
] as const;

export function mahjongRulesClientView(rules: MahjongRulesConfig): MahjongRulesClientView {
  return {
    scoringPolicy: rules.scoringPolicy,
    fanBase: rules.fanBase,
    fanCap: rules.fanCap,
    fanTable: { ...rules.fanTable },
    additiveFanTable: { ...rules.additiveFanTable },
    optionalFans: { ...rules.optionalFans },
    rootIncludesKong: rules.rootIncludesKong,
    selfDrawMode: rules.selfDrawMode,
    minFanToHu: rules.minFanToHu,
    exchangeThreeEnabled: rules.exchangeThreeEnabled,
    exchangeDirection: rules.exchangeDirection,
    lastFourForcedHu: rules.lastFourForcedHu,
    passHuMode: rules.passHuMode,
    directGangMode: rules.directGangMode,
    gangTransfer: rules.gangTransfer,
    refundOnDraw: rules.refundOnDraw,
    huazhuMode: rules.huazhuMode,
    huazhuPayees: rules.huazhuPayees,
    chajiaoEnabled: rules.chajiaoEnabled,
    chajiaoAllSameState: rules.chajiaoAllSameState,
    ...(rules.tdh
      ? {
          tdh: {
            ...rules.tdh,
            gangScores: { ...rules.tdh.gangScores },
            multipliers: { ...rules.tdh.multipliers },
            fanTable: { ...rules.tdh.fanTable },
          },
        }
      : {}),
    ...(rules.sx
      ? {
          sx: {
            ...rules.sx,
            gangScores: { ...rules.sx.gangScores },
            multipliers: { ...rules.sx.multipliers },
            fanTable: { ...rules.sx.fanTable },
          },
        }
      : {}),
    ...(rules.hz
      ? {
          hz: {
            hongzhong: { ...rules.hz.hongzhong },
            wildcard: { ...rules.hz.wildcard },
            fan: { ...rules.hz.fan },
            other: { ...rules.hz.other },
          },
        }
      : {}),
    ...(rules.ermj
      ? {
          ermj: {
            ...rules.ermj,
            gangScores: { ...rules.ermj.gangScores },
          },
        }
      : {}),
  };
}
