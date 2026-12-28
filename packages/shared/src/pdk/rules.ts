/**
 * 跑得快规则默认值/校验的唯一实现 re-export。
 * 真源在 `packages/protocol/src/pdk/rules.ts`：config-service 只依赖 protocol，
 * 不能反向依赖 shared；shared 这里只做稳定导入路径。
 */
export {
  DEFAULT_PDK_RULES,
  PDK_AIRPLANE_WINGS,
  PDK_RULES_KEYS,
  parsePdkRules,
  isPdkRulesConfig,
} from '@fight-the-landlord/protocol';
export type { PdkAirplaneWings, PdkRulesConfig } from '@fight-the-landlord/protocol';
