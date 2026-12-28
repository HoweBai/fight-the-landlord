/**
 * 麻将数牌/吃牌语音 cue 选择（纯映射，不含规则判定）。
 *
 * 素材来自幼麟棋牌 `nv/`：筒=21–29、条=1–9、万=11–19（幼麟牌序为筒/条/万）。
 * 字牌（风/箭，含红中）无对应语音素材 ⇒ null（调用方静默/回落）。
 */
import type { Tile } from '@fight-the-landlord/protocol';
import type { CueName } from './cues';

const WAN: readonly CueName[] = [
  'MjVoiceWan1', 'MjVoiceWan2', 'MjVoiceWan3', 'MjVoiceWan4', 'MjVoiceWan5',
  'MjVoiceWan6', 'MjVoiceWan7', 'MjVoiceWan8', 'MjVoiceWan9',
];
const TONG: readonly CueName[] = [
  'MjVoiceTong1', 'MjVoiceTong2', 'MjVoiceTong3', 'MjVoiceTong4', 'MjVoiceTong5',
  'MjVoiceTong6', 'MjVoiceTong7', 'MjVoiceTong8', 'MjVoiceTong9',
];
const TIAO: readonly CueName[] = [
  'MjVoiceTiao1', 'MjVoiceTiao2', 'MjVoiceTiao3', 'MjVoiceTiao4', 'MjVoiceTiao5',
  'MjVoiceTiao6', 'MjVoiceTiao7', 'MjVoiceTiao8', 'MjVoiceTiao9',
];

export function mahjongTileVoiceCue(
  tile: Pick<Tile, 's' | 'r'> | null | undefined,
): CueName | null {
  if (!tile || !Number.isInteger(tile.r) || tile.r < 1 || tile.r > 9) return null;
  if (tile.s === 0) return WAN[tile.r - 1] ?? null;
  if (tile.s === 1) return TONG[tile.r - 1] ?? null;
  if (tile.s === 2) return TIAO[tile.r - 1] ?? null;
  return null;
}

export function mahjongMeldVoiceCue(kind: string): CueName | null {
  return kind === 'chi' ? 'MjVoiceChi' : null;
}
