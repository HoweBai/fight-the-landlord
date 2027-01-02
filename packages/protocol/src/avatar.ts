/**
 * 玩家预设头像（2026-12-29）：**头像 ID 的唯一真源**。
 *
 * 服务端 `users.avatar` 只存这里的预置 ID（`preset_01`…`preset_64`），素材由客户端
 * 主包 `static/avatars/<id>.png` 提供。前后端校验、房间下发、渲染回落全部引用本文件。
 */
export const AVATAR_PRESET_COUNT = 64;

export const AVATAR_PRESET_IDS = [
  'preset_01',
  'preset_02',
  'preset_03',
  'preset_04',
  'preset_05',
  'preset_06',
  'preset_07',
  'preset_08',
  'preset_09',
  'preset_10',
  'preset_11',
  'preset_12',
  'preset_13',
  'preset_14',
  'preset_15',
  'preset_16',
  'preset_17',
  'preset_18',
  'preset_19',
  'preset_20',
  'preset_21',
  'preset_22',
  'preset_23',
  'preset_24',
  'preset_25',
  'preset_26',
  'preset_27',
  'preset_28',
  'preset_29',
  'preset_30',
  'preset_31',
  'preset_32',
  'preset_33',
  'preset_34',
  'preset_35',
  'preset_36',
  'preset_37',
  'preset_38',
  'preset_39',
  'preset_40',
  'preset_41',
  'preset_42',
  'preset_43',
  'preset_44',
  'preset_45',
  'preset_46',
  'preset_47',
  'preset_48',
  'preset_49',
  'preset_50',
  'preset_51',
  'preset_52',
  'preset_53',
  'preset_54',
  'preset_55',
  'preset_56',
  'preset_57',
  'preset_58',
  'preset_59',
  'preset_60',
  'preset_61',
  'preset_62',
  'preset_63',
  'preset_64',
] as const;

export type AvatarPresetId = (typeof AVATAR_PRESET_IDS)[number];

const AVATAR_PRESET_SET: ReadonlySet<string> = new Set(AVATAR_PRESET_IDS);

/** 是否为合法预置头像 ID（白名单精确匹配）。 */
export function isAvatarPresetId(v: unknown): v is AvatarPresetId {
  return typeof v === 'string' && AVATAR_PRESET_SET.has(v);
}

/** 输出归一：合法 ID 原样返回，其余（null/空串/存量脏值/任意串）一律 `null`。 */
export function normalizeAvatarId(v: unknown): AvatarPresetId | null {
  return isAvatarPresetId(v) ? v : null;
}
