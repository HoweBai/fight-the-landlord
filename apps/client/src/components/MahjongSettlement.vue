<script setup lang="ts">
/**
 * 四川麻将结算面板（完整版）。
 *
 * 只渲染服务端 `MahjongSettlementResult` 的字段。**一个数都不算**。
 */
import { computed, ref } from 'vue';
import { isHongzhongVariant, isXlchFlow, tileLabel, type MahjongMeldView, type MahjongScoreEvent, type MahjongSettlementResult, type Tile } from '@fight-the-landlord/protocol';
import { useGameStore } from '../stores/game';
import { GOLD_FREEZE_MS, useGoldColumnFreeze } from '../composables/useGoldColumnFreeze';
import Panel from './Panel.vue';
import MahjongTile from './table/mahjong/MahjongTile.vue';
import { fanIconSrc, huTypeIconSrc } from '../game/ui-icons';

const props = defineProps<{
  settlement: MahjongSettlementResult;
  settlementReceivedAt?: number;
}>();

const emit = defineEmits<{ (e: 'again'): void; (e: 'back'): void }>();
const store = useGameStore();

/** 默认折叠，点击详情按钮才展开手牌区。 */
const expandedSeats = ref<Set<number>>(new Set());
function toggleSeat(seat: number): void {
  const set = expandedSeats.value;
  if (set.has(seat)) {
    set.delete(seat);
  } else {
    set.add(seat);
  }
  expandedSeats.value = new Set(set);
}
function hasDetail(seat: number): boolean {
  return (
    revealedHandBySeat.value.has(seat) ||
    (meldsBySeatMap.value.get(seat)?.length ?? 0) > 0 ||
    huazhu.value.has(seat)
  );
}

/** 事件明细默认折叠，点击公式行末尾的详情按钮才展开。 */
const eventsExpanded = ref(false);
function toggleEvents(): void {
  eventsExpanded.value = !eventsExpanded.value;
}
const hasEvents = computed(() => eventLines.value.length > 0);

const showGold = computed(
  () => store.settlementBalances !== null || Object.keys(store.seatBalances).length > 0,
);
const goldFreezeDelayMs =
  props.settlementReceivedAt === undefined
    ? GOLD_FREEZE_MS
    : Math.min(
        GOLD_FREEZE_MS,
        Math.max(0, GOLD_FREEZE_MS - (Date.now() - props.settlementReceivedAt)),
      );
const goldFrozen = useGoldColumnFreeze({
  active: showGold,
  arrived: computed(() => store.settlementBalances !== null),
  delayMs: goldFreezeDelayMs,
});
function goldCell(seat: number): string {
  const balances = store.settlementBalances;
  if (balances !== null) {
    const value = balances[seat];
    return value === undefined ? '—' : String(value);
  }
  return '结算中…';
}
/** 锁定态（余额未达且进入 5s 定格窗口）才显示锁图标；到达后永不加锁。 */
function goldCellLocked(): boolean {
  return store.settlementBalances === null && goldFrozen.value;
}

const rows = computed(() =>
  [...props.settlement.scoreChanges].sort((a, b) => a.seat - b.seat),
);
const winners = computed(() => new Set(props.settlement.winnerSeats));
const huazhu = computed(() => new Set(props.settlement.huazhuSeats));

/** 血流成河：差异化展示一律按 `isXlchFlow` 门控（xzdd/缺省 = 零变化）。 */
const isXlch = computed(() => isXlchFlow(props.settlement.variant));
const isHz = computed(() => isHongzhongVariant(props.settlement.variant ?? 'xzdd'));
const isTdh = computed(() => props.settlement.variant === 'tdh');
const isSx = computed(() => props.settlement.variant === 'sx');
const isErmj = computed(() => props.settlement.variant === 'ermj');

interface HuDisplay {
  /** 番型项（保留原始 item 文本，如 `平胡+1`；icon 为空串表示未知番型只渲染文字）。 */
  fanItems: Array<{ name: string; icon: string }>;
  /** 无 items 时的文本回落（`N 番` / `得分 N`）。 */
  fanText: string;
  type: { label: string; icon: string } | null;
}

/**
 * 每人胡牌逐条展示（血流可多次胡，D15/§4.8.2）。
 *
 * `fanDetails` 与 `events` 的 hu 条目都是**逐条 hu 事件**（服务端同一事件账派生，
 * 顺序一致）⇒ 按座位分组、同座按到达顺序逐条配对；xzdd 只有一条（与旧 Map 单值等价）。
 * 这里不合并、不覆盖 —— 旧实现的 `Map.set` 会把同座第二胡的番型/小标顶掉。
 */
const huEntriesBySeat = computed(() => {
  const fansBySeat = new Map<
    number,
    Array<Pick<HuDisplay, 'fanItems' | 'fanText'>>
  >();
  for (const d of props.settlement.fanDetails) {
    const entry =
      d.items.length > 0
        ? {
            fanItems: d.items.map((name) => ({ name, icon: fanIconSrc(name) })),
            fanText: '',
          }
        : {
            fanItems: [],
            fanText: isSx.value ? `得分 ${d.fan}` : `${d.fan} 番`,
          };
    const list = fansBySeat.get(d.seat) ?? [];
    list.push(entry);
    fansBySeat.set(d.seat, list);
  }

  /** 胡牌类型小标：自摸 / 点炮 / 抢杠（抢杠用 items 里含"抢杠胡"关键字推导）。 */
  const typesBySeat = new Map<number, Array<{ label: string; icon: string }>>();
  for (const e of props.settlement.events) {
    if (e.kind !== 'hu') continue;
    const rob = e.items.some((item) => item.includes('抢杠胡'));
    const type = rob
      ? { label: '抢杠胡', icon: huTypeIconSrc('抢杠胡') }
      : e.fromSeat === null
        ? { label: '自摸', icon: huTypeIconSrc('自摸') }
        : { label: '点炮', icon: huTypeIconSrc('点炮') };
    const list = typesBySeat.get(e.seat) ?? [];
    list.push(type);
    typesBySeat.set(e.seat, list);
  }

  const map = new Map<number, HuDisplay[]>();
  for (const seat of new Set([...fansBySeat.keys(), ...typesBySeat.keys()])) {
    const fans = fansBySeat.get(seat) ?? [];
    const types = typesBySeat.get(seat) ?? [];
    const entries: HuDisplay[] = [];
    for (let i = 0; i < Math.max(fans.length, types.length); i += 1) {
      const fan = fans[i] ?? { fanItems: [], fanText: '' };
      entries.push({ fanItems: fan.fanItems, fanText: fan.fanText, type: types[i] ?? null });
    }
    map.set(seat, entries);
  }
  return map;
});

/** 亮牌数据：胡牌者 + 花猪（若有 lackSuit），其他未胡者省略。 */
const revealedHandBySeat = computed(() => {
  const map = new Map<number, { tiles: Tile[]; huTile: Tile }>();
  for (const h of props.settlement.revealedHands ?? []) {
    map.set(h.seat, { tiles: h.tiles, huTile: h.huTile });
  }
  return map;
});

/** 副露按座位索引。 */
const meldsBySeatMap = computed(() => {
  const map = new Map<number, MahjongMeldView[]>();
  for (const m of props.settlement.meldsBySeat ?? []) {
    map.set(m.seat, m.melds);
  }
  return map;
});

/** 定缺花色按座位索引。 */
const lackSuitBySeat = computed(() => {
  const arr = props.settlement.lackSuits ?? [];
  return (seat: number): number | null => arr[seat] ?? null;
});

function nameOf(seat: number): string {
  if (seat === store.mySeat) return '我';
  return store.seatNickname(seat) || `玩家${seat}`;
}
function isMe(seat: number): boolean {
  return seat === store.mySeat;
}

const myHeadline = computed<{ won: boolean; delta: number; huazhu: boolean } | null>(() => {
  const mine = store.mySeat;
  if (mine === null) return null;
  const row = props.settlement.scoreChanges.find((r) => r.seat === mine);
  if (!row) return null;
  return {
    won: row.delta > 0,
    delta: row.delta,
    huazhu: huazhu.value.has(mine),
  };
});

/**
 * 截断明细（血流成河 T31 / D12b）的**唯一**展示来源：
 *  - `game.balances` 到达后以 store 的 `settlementWrittenOff` 为准（服务端事实）；
 *  - 消息未到/旧服务端无 `writtenOff` 键（store 为 `null`）⇒ 回落规则级
 *    `settlement.writtenOff`（协议现值恒空——**不编造**）。
 * ⚠️ 规则级与 store 只渲染这一份，不得两处同时列出（"只显示一处"）。
 */
const writtenOffEntries = computed(() =>
  store.settlementWrittenOff ?? props.settlement.writtenOff,
);
function writtenOffLine(w: { seat: number; amount: number; reason: string }): string {
  if (w.reason === 'flowerPigBurn') return `花猪余额不足少扣 ${w.amount}`;
  if (w.reason === 'insufficientBalance') return `座位 ${w.seat} 因余额不足少付 ${w.amount}`;
  // 规则级 `writtenOff.reason` 类型是 string（现值恒空）；未知原因不硬套「余额不足」。
  return `座位 ${w.seat} 少付 ${w.amount}（${w.reason}）`;
}

/** 事件摘要（纯展示映射；不重算金额）。截断明细合并进同一份事件明细。 */
const eventLines = computed<string[]>(() => {
  const lines: string[] = [];
  if (props.settlement.maResult && props.settlement.maResult.tiles.length > 0) {
    lines.push(`买马牌：${props.settlement.maResult.tiles.map((t) => tileLabel(t)).join(' ')}`);
  }
  const evs: MahjongScoreEvent[] = props.settlement.events;
  for (const e of evs) {
    switch (e.kind) {
      case 'gang':
        lines.push(
          `杠：${nameOf(e.seat)} ${e.gang === 'concealed' ? '暗杠' : e.gang === 'added' ? '补杠' : '直杠'} +${e.payers.reduce((a, p) => a + p.amount, 0)}`,
        );
        break;
      case 'hu': {
        const rob = e.items.some((item) => item.includes('抢杠胡'));
        lines.push(
          `胡：${nameOf(e.seat)} ${e.items.length > 0 ? e.items.join('+') : (isSx.value ? `得分 ${e.fan}` : `${e.fan} 番`)}${rob ? '（抢杠胡）' : e.fromSeat === null ? '（自摸）' : `（点炮 ${nameOf(e.fromSeat)}）`}`,
        );
        break;
      }
      case 'chajiao':
        lines.push(`查叫：${nameOf(e.fromSeat)} → ${nameOf(e.toSeat)} ${e.amount}`);
        break;
      case 'transfer':
        lines.push(`呼叫转移：${nameOf(e.fromSeat)} → ${nameOf(e.toSeat)} ${e.amount}`);
        break;
      case 'refund':
        lines.push(
          `${e.reason === 'drawRefund' ? '流局退杠' : '退税'}：${nameOf(e.fromSeat)} 退回 ${e.toSeats.map((t) => `${nameOf(t.seat)} ${t.amount}`).join('、')}`,
        );
        break;
      case 'ma':
        lines.push(`买马：${nameOf(e.seat)} 中 ${e.hitCount} 马 +${e.payers.reduce((a, p) => a + p.amount, 0)}`);
        break;
      case 'huazhu':
        lines.push(`花猪：${nameOf(e.seat)} ${e.mode === 'burn48' ? '罚 48 归系统' : `付 ${e.payees.length} 家 各 ${e.amount}`}`);
        break;
      default:
        break;
    }
  }
  // D12b：截断明细与事件同列逐条展示（合并进事件明细，不另起区块）。
  for (const w of writtenOffEntries.value) lines.push(writtenOffLine(w));
  return lines;
});

/** 结束原因精确文本（§4.8.2：xlch 用「牌墙摸完 / 荒庄」；xzdd 既有文案零变化）。 */
const endText = computed(() => {
  const r = props.settlement.endReason;
  if (isTdh.value || isSx.value || isErmj.value) {
    return r === 'win' ? '胡牌' : '流局（黄庄）';
  }
  if (isXlch.value) {
    return props.settlement.liuju ? '荒庄' : '牌墙摸完';
  }
  if (r === 'threeWinners') return '三家胡牌';
  if (r === 'wallEmptyWithHu') return '摸最后一张自摸';
  return props.settlement.liuju ? '荒庄（牌墙摸空）' : '牌墙摸空';
});

/** 规则摘要：底分 / 封顶 / 自摸模式 / 花猪模式（xlch 额外带玩法文案）。 */
const rulesSummary = computed(() => {
  const r = props.settlement;
  const parts: string[] = [];
  if (isHz.value) parts.push(isXlch.value ? '红中血流成河' : '红中血战到底');
  else if (isXlch.value) parts.push('血流成河');
  if (isTdh.value) parts.push('广东推倒胡');
  if (isSx.value) parts.push('山西麻将');
  if (isErmj.value) parts.push('二人麻将');
  parts.push(`底分 ${r.baseScore}`);
  if (r.rulesPreset && r.rulesPreset !== 'tuidaohu' && r.rulesPreset !== 'shanxi' && r.rulesPreset !== 'ermj') {
    if (r.rulesPreset === 'chengdu') parts.push('成都预设');
    else if (r.rulesPreset === 'chengdu_hz') parts.push('成都红中预设');
    else parts.push(r.rulesPreset);
  }
  return parts.join(' · ');
});
</script>

<template>
  <Panel class="mj-settlement anim-mj-settlement-in" variant="blue">
    <view class="mj-settlement__head">
      <view class="mj-settlement__ribbon">
        <text class="mj-settlement__title">结算</text>
      </view>
    </view>

    <text class="mj-settlement__headline">
      <template v-if="myHeadline !== null">
        <template v-if="myHeadline.huazhu">花猪 </template>
        <template v-else>{{ myHeadline.won ? '你赢了' : '你输了' }} </template>
        {{ myHeadline.delta > 0 ? `+${myHeadline.delta}` : myHeadline.delta }}
      </template>
      <template v-else>本局结束</template>
    </text>

    <wd-divider />

    <view class="mj-settlement__table">
      <view class="mj-settlement__tr mj-settlement__tr--head">
        <text class="mj-settlement__th mj-settlement__th--name">昵称</text>
        <text class="mj-settlement__th mj-settlement__th--fan">{{ isErmj ? '番种' : isSx ? '牌型/点数' : '番型' }}</text>
        <text class="mj-settlement__th mj-settlement__th--delta">分差</text>
        <text v-if="showGold" class="mj-settlement__th mj-settlement__th--gold">金币</text>
        <text class="mj-settlement__th mj-settlement__th--action">操作</text>
      </view>

      <template v-for="(row, i) in rows" :key="row.seat">
        <view
          class="mj-settlement__row anim-mj-settlement-row"
          :class="{
            'mj-settlement__row--me': isMe(row.seat),
            'mj-settlement__row--winner': winners.has(row.seat),
          }"
          :style="{ '--ftl-delay': `${i * 35}ms` }"
        >
          <view class="mj-settlement__row-name-wrap">
            <text class="mj-settlement__row-name">{{ nameOf(row.seat) }}<template v-if="huazhu.has(row.seat)">（花猪）</template></text>
          </view>
          <view class="mj-settlement__row-fan-wrap">
            <!-- 一人多胡逐条列出（D15）：每行一条 hu 事件，番型 + 自摸/点炮小标成对出现。 -->
            <template
              v-for="(hu, hi) in huEntriesBySeat.get(row.seat) ?? []"
              :key="`hu-${row.seat}-${hi}`"
            >
              <view
                v-if="hu.fanItems.length > 0"
                class="mj-settlement__row-fan mj-settlement__row-fan--icons"
              >
                <template v-for="(item, ii) in hu.fanItems" :key="`fan-${ii}`">
                  <text v-if="ii > 0" class="mj-settlement__fan-sep">+</text>
                  <image
                    v-if="item.icon"
                    class="mj-settlement__fan-icon"
                    :src="item.icon"
                    mode="aspectFit"
                  />
                  <text class="mj-settlement__fan-name">{{ item.name }}</text>
                </template>
              </view>
              <text v-else-if="hu.fanText" class="mj-settlement__row-fan">{{ hu.fanText }}</text>
              <view v-if="hu.type" class="mj-settlement__hu-type">
                <image
                  v-if="hu.type.icon"
                  class="mj-settlement__hu-type-icon"
                  :src="hu.type.icon"
                  mode="aspectFit"
                />
                <text>{{ hu.type.label }}</text>
              </view>
            </template>
          </view>
          <text
            class="mj-settlement__delta"
            :class="row.delta >= 0 ? 'mj-settlement__delta--pos' : 'mj-settlement__delta--neg'"
            >{{ row.delta > 0 ? `+${row.delta}` : String(row.delta) }}</text
          >
          <view
            v-if="showGold"
            class="mj-settlement__gold"
            :aria-label="goldCellLocked() ? '结算中' : undefined"
          >
            <image
              v-if="goldCellLocked()"
              class="mj-settlement__gold-lock"
              src="/static/ui/icon-lock.png"
              mode="aspectFit"
              aria-hidden="true"
            />
            <text>{{ goldCell(row.seat) }}</text>
          </view>
          <view class="mj-settlement__action-wrap">
            <button
              v-if="hasDetail(row.seat)"
              type="button"
              class="mj-settlement__detail-btn"
              :class="{ 'mj-settlement__detail-btn--expanded': expandedSeats.has(row.seat) }"
              @click="toggleSeat(row.seat)"
            >
              {{ expandedSeats.has(row.seat) ? '收起' : '详情' }}
            </button>
            <text v-else class="mj-settlement__no-detail">—</text>
          </view>
        </view>

        <!-- 亮牌区：胡牌者 + 花猪。默认折叠，点击详情按钮才展开。 -->
        <view v-if="expandedSeats.has(row.seat)" class="mj-settlement__hand">
          <!-- 胡牌者手牌（含胡牌张高亮） -->
          <template v-if="revealedHandBySeat.get(row.seat)">
            <text class="mj-settlement__hand-label">
              {{ nameOf(row.seat) }} 的手牌 <text class="mj-settlement__hand-hint">（{{ revealedHandBySeat.get(row.seat)!.tiles.length }} 张）</text>
            </text>
            <view class="mj-settlement__hand-row">
              <MahjongTile
                v-for="(t, idx) in revealedHandBySeat.get(row.seat)!.tiles"
                :key="`t-${idx}`"
                :tile="t"
                size="sm"
                direction="my"
                :class="{ 'mj-tile--hu': t.s === revealedHandBySeat.get(row.seat)!.huTile.s && t.r === revealedHandBySeat.get(row.seat)!.huTile.r }"
              />
            </view>
          </template>
          <!-- 花猪缺门牌定位提示 -->
          <text v-if="huazhu.has(row.seat)" class="mj-settlement__huazhu-hint">
            定缺花色：{{ lackSuitBySeat(row.seat) === 0 ? '万' : lackSuitBySeat(row.seat) === 1 ? '筒' : '条' }}
          </text>
          <!-- 副露（所有有副露的玩家都显示） -->
          <template v-if="meldsBySeatMap.get(row.seat)?.length">
            <text class="mj-settlement__hand-label">副露</text>
            <view class="mj-settlement__melds">
              <template v-for="(meld, mi) in meldsBySeatMap.get(row.seat)" :key="`m-${mi}`">
                <MahjongTile v-for="(t, ti) in meld.tiles" :key="`mt-${mi}-${ti}`" :tile="t" size="sm" direction="my" />
                <text v-if="mi < meldsBySeatMap.get(row.seat)!.length - 1" class="mj-settlement__meld-sep">+</text>
              </template>
            </view>
          </template>
        </view>
      </template>
    </view>

    <view class="mj-settlement__formula">
      <text class="mj-settlement__formula-text">
        {{ rulesSummary }} · {{ endText }}
        <template v-if="settlement.rakeTotal > 0"> · 抽水 {{ settlement.rakeTotal }}</template>
      </text>
      <button
        v-if="hasEvents"
        type="button"
        class="mj-settlement__events-toggle"
        :class="{ 'mj-settlement__events-toggle--expanded': eventsExpanded }"
        @click="toggleEvents"
      >
        {{ eventsExpanded ? '收起' : '详情' }}
      </button>
    </view>

    <view v-if="eventsExpanded && eventLines.length > 0" class="mj-settlement__events">
      <text v-for="(line, i) in eventLines" :key="`ev-${i}`" class="mj-settlement__event">
        {{ line }}
      </text>
    </view>

    <view class="mj-settlement__actions">
      <button
        type="button"
        class="btn btn--primary mj-settlement__again mj-settlement__again--redgold"
        @click="emit('again')"
      >
        再来一局
      </button>
      <button type="button" class="btn mj-settlement__lobby" @click="emit('back')">
        返回大厅
      </button>
    </view>
  </Panel>
</template>

<style scoped lang="scss">
@import "../styles/animations.scss";

.mj-settlement {
  display: flex;
  flex-direction: column;
  gap: $ftl-space-3;
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 2;
  width: $ftl-settlement-w;
  max-width: calc(100% - #{$ftl-space-6});
  height: fit-content;
  max-height: calc(100% - #{$ftl-space-6});
  margin: auto;
  padding: $ftl-space-6;
  overflow-y: auto;
}
.mj-settlement__head {
  display: flex;
  align-items: center;
  justify-content: center;
}
.mj-settlement__ribbon {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: $ftl-space-2 $ftl-space-9;
  border-radius: $ftl-radius-sm;
  background-color: $ftl-color-accent;
  background-clip: padding-box;
  border-style: solid;
  border-color: transparent;
  border-width: 16px $ftl-ribbon-slice-x 12px $ftl-ribbon-slice-x;
  border-image: $ftl-art-settlement-ribbon 36 225 27 221 fill stretch;
  color: $ftl-color-on-primary;
}
.mj-settlement__title {
  font-size: $ftl-font-lg;
  font-weight: 600;
  position: relative;
  top: -8px;
}
.mj-settlement__headline {
  display: block;
  margin: $ftl-space-3 0;
  color: $ftl-color-accent;
  font-size: $ftl-font-xxl;
  font-weight: 700;
  line-height: 1.25;
  text-align: center;
}

.mj-settlement__table {
  display: flex;
  flex-direction: column;
  width: 100%;
  margin: $ftl-space-4 auto;
}
.mj-settlement__tr {
  display: flex;
  gap: $ftl-space-4;
  align-items: center;
}
.mj-settlement__tr--head {
  padding: $ftl-space-3 $ftl-space-5;
  border-radius: $ftl-radius-sm $ftl-radius-sm 0 0;
  background: rgba(255, 255, 255, 0.15);
  border-bottom: $ftl-hairline solid rgba(255, 255, 255, 0.15);
}
.mj-settlement__th {
  flex: 1 1 0;
  color: $ftl-gf-ink;
  font-size: $ftl-font-sm;
  font-weight: 600;
}
.mj-settlement__th--name,
.mj-settlement__row-name {
  text-align: left;
}
.mj-settlement__th--fan,
.mj-settlement__row-fan,
.mj-settlement__th--delta,
.mj-settlement__delta {
  text-align: center;
}
.mj-settlement__th--gold {
  text-align: right;
}
.mj-settlement__gold {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  text-align: right;
}
.mj-settlement__gold-lock {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
}
.mj-settlement__th--action {
  flex: 0 0 auto;
  width: 64px;
  text-align: center;
}
.mj-settlement__row {
  box-sizing: border-box;
  display: flex;
  gap: $ftl-space-4;
  align-items: center;
  padding: $ftl-space-4 $ftl-space-5;
  background: rgba(255, 255, 255, 0.12);
  font-size: $ftl-font-md;
  border-bottom: $ftl-hairline solid rgba(255, 255, 255, 0.08);
}
.mj-settlement__row:last-child {
  border-bottom: none;
  border-radius: 0 0 $ftl-radius-sm $ftl-radius-sm;
}
.mj-settlement__row-name-wrap,
.mj-settlement__row-fan,
.mj-settlement__delta,
.mj-settlement__gold {
  flex: 1 1 0;
}
.mj-settlement__row-name-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  min-width: 0;
}
.mj-settlement__row--me {
  background: rgba($ftl-color-gold, 0.12);
  box-shadow: inset 0 0 0 $ftl-hairline $ftl-color-gold-deep;
}
.mj-settlement__row--winner .mj-settlement__row-name {
  color: $ftl-color-gold-light;
}
.mj-settlement__row-name {
  color: $ftl-color-on-primary;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-settlement__row-fan {
  font-size: $ftl-font-sm;
  color: rgba($ftl-color-on-primary, 0.75);
}
.mj-settlement__row-fan-wrap {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.mj-settlement__row-fan--icons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 2px;
  max-width: 100%;
  line-height: 1.2;
}
.mj-settlement__fan-icon {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
}
.mj-settlement__fan-sep {
  color: rgba($ftl-color-on-primary, 0.45);
}
.mj-settlement__hu-type {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 11px;
  color: rgba($ftl-color-gold, 0.85);
  letter-spacing: 0.5px;
}
.mj-settlement__hu-type-icon {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
}
.mj-settlement__hand {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: $ftl-space-3 $ftl-space-5;
  margin: 0 $ftl-space-4;
  background: rgba(0, 0, 0, 0.2);
  border-radius: 0 0 $ftl-radius-sm $ftl-radius-sm;
  border-bottom: $ftl-hairline solid rgba(255, 255, 255, 0.06);
}
.mj-settlement__hand-label {
  font-size: 12px;
  color: rgba($ftl-color-on-primary, 0.65);
  font-weight: 500;
}
.mj-settlement__hand-hint {
  font-size: 11px;
  color: rgba($ftl-color-on-primary, 0.4);
}
.mj-settlement__hand-row {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  align-items: center;
}
.mj-settlement__hand-row .mj-tile--hu {
  box-shadow: 0 0 0 2px $ftl-color-gold, 0 0 8px rgba($ftl-color-gold, 0.6);
  transform: translateY(-2px);
}
.mj-settlement__huazhu-hint {
  font-size: 12px;
  color: rgba($ftl-color-danger, 0.85);
  font-weight: 500;
}
.mj-settlement__melds {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  align-items: center;
}
.mj-settlement__meld-sep {
  font-size: 12px;
  color: rgba($ftl-color-on-primary, 0.4);
  margin: 0 2px;
}
.mj-settlement__delta {
  font-weight: 600;
}
.mj-settlement__delta--pos {
  color: $ftl-color-gold;
}
.mj-settlement__delta--neg {
  color: $ftl-color-danger;
}
.mj-settlement__gold {
  color: $ftl-color-on-primary;
  font-weight: 600;
}
.mj-settlement__action-wrap {
  flex: 0 0 auto;
  width: 64px;
  display: flex;
  justify-content: center;
  align-items: center;
}
.mj-settlement__detail-btn {
  box-sizing: border-box;
  padding: 4px 12px;
  border-radius: $ftl-radius-sm;
  background: rgba($ftl-color-accent, 0.25);
  border: $ftl-hairline solid rgba($ftl-color-accent, 0.55);
  color: $ftl-color-accent;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.mj-settlement__detail-btn:active {
  background: rgba($ftl-color-accent, 0.45);
  transform: scale(0.96);
}
.mj-settlement__detail-btn--expanded {
  background: rgba($ftl-color-gold, 0.2);
  border-color: rgba($ftl-color-gold, 0.6);
  color: $ftl-color-gold-light;
}
.mj-settlement__no-detail {
  font-size: 14px;
  color: rgba($ftl-color-on-primary, 0.3);
}

.mj-settlement__formula {
  display: flex;
  align-items: center;
  gap: $ftl-space-3;
  box-sizing: border-box;
  padding: $ftl-space-3 $ftl-space-5;
  border-radius: $ftl-radius-sm;
  background: $ftl-color-info-bg;
  color: $ftl-color-text-secondary;
  font-size: $ftl-font-sm;
  line-height: 1.4;
}
.mj-settlement__formula-text {
  flex: 1 1 auto;
  min-width: 0;
}
.mj-settlement__events-toggle {
  flex: 0 0 auto;
  box-sizing: border-box;
  padding: 3px 10px;
  border-radius: $ftl-radius-sm;
  background: rgba($ftl-color-accent, 0.2);
  border: $ftl-hairline solid rgba($ftl-color-accent, 0.5);
  color: $ftl-color-accent;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.mj-settlement__events-toggle:active {
  transform: scale(0.96);
}
.mj-settlement__events-toggle--expanded {
  background: rgba($ftl-color-gold, 0.2);
  border-color: rgba($ftl-color-gold, 0.6);
  color: $ftl-color-gold-light;
}
.mj-settlement__events {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: $ftl-space-2 $ftl-space-4;
  border-radius: $ftl-radius-sm;
  background: rgba(0, 0, 0, 0.18);
}
.mj-settlement__event {
  font-size: $ftl-font-sm;
  color: rgba($ftl-color-on-primary, 0.8);
  line-height: 1.4;
}

.mj-settlement__actions {
  display: flex;
  gap: $ftl-space-4;
  margin-top: $ftl-space-3;
}
.mj-settlement__actions .btn {
  flex: 1 1 0;
}

.btn {
  @include ftl-btn;
  border-color: rgba(160, 170, 190, 0.5);
  border-radius: $ftl-radius-md;
  background: linear-gradient(180deg, rgba(120, 130, 150, 0.35), rgba(80, 90, 110, 0.5));
  color: rgba($ftl-color-on-primary, 0.7);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.25), inset 0 2px 0 rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(10px);
  transition: transform 0.1s, box-shadow 0.1s, border-color 0.15s;
  background-image: none;
  &:hover {
    border-color: $ftl-gf-gold-light;
    color: $ftl-gf-ink;
  }
  &:active {
    transform: translateY(2px);
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.3);
  }
}
.btn--primary {
  border-color: $ftl-color-gold-deep;
  background: $ftl-color-gold;
  color: $ftl-color-on-primary;
  border-radius: $ftl-radius-md;
  box-shadow:
    0 6px 0 $ftl-color-gold-deep,
    0 8px 20px rgb(255 152 0 / 0.45),
    inset 0 2px 0 rgb(255 255 255 / 0.6),
    inset 0 -2px 0 rgb(0 0 0 / 0.1);
  transition: transform 0.1s, box-shadow 0.1s;
  background-image: none;
  &:hover {
    transform: translateY(-2px);
  }
  &:active {
    transform: translateY(4px);
    box-shadow:
      0 2px 0 $ftl-color-gold-deep,
      0 4px 8px rgb(255 152 0 / 0.35),
      inset 0 2px 4px rgba(0, 0, 0, 0.2);
  }
}

/**
 * 红金皮肤 Task 4：主按钮「再来一局」红金态（v4 §3 只要求主按钮 + 行错峰）。
 * 写在 `.btn--primary` 之后：同权重后置即压过金色主态；background 简写同时
 * 重置 `background-image`（贴图）—— 与全仓主按钮「不带贴图」的纪律一致。
 */
.mj-settlement__again--redgold {
  border: $ftl-hairline solid $ftl-color-mj-edge;
  background: linear-gradient(180deg, $ftl-color-mj-status, $ftl-color-mj-gold);
  color: $ftl-color-mj-ink;
  box-shadow: 0 4px 0 $ftl-color-mj-edge, 0 6px 16px rgba($ftl-color-mj-gold, .35);
  /*
   * 交互态必须写进本规则（Task 4 收口）：
   *  - `.btn:hover` 会把字色压成 on-primary 85% 灰白、描边压成灰蓝，浅金底上不可读；
   *  - `.btn--primary:active` 会把阴影换回旧金/deep 色。
   * 同权重（0,2,0）下后置规则胜出 —— 本规则在 `.btn`/`.btn--primary` 之后，故直接覆盖。
   */
  &:hover {
    color: $ftl-color-mj-ink;
    border-color: $ftl-color-mj-edge;
  }
  &:active {
    color: $ftl-color-mj-ink;
    border-color: $ftl-color-mj-edge;
    box-shadow: 0 2px 0 $ftl-color-mj-edge, 0 4px 10px rgba($ftl-color-mj-gold, .3);
  }
}
</style>
