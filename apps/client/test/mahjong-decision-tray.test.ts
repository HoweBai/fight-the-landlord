import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type {
  MahjongClaimOption,
  MahjongExchangeResult,
  Tile,
} from '@fight-the-landlord/protocol';
import MahjongDecisionTray from '../src/components/table/mahjong/MahjongDecisionTray.vue';
import { stripComments } from './helpers/source-scan';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

const base = {
  mode: 'claim' as 'claim' | 'rob' | 'exchange' | 'exchangeWait' | 'lack' | 'lackWait',
  options: [] as MahjongClaimOption[],
  busy: false,
  caption: '',
  selectedTiles: [] as Tile[],
  selectedCount: 0,
  exchangeReady: false,
  recommendedSuit: null as 0 | 1 | 2 | null,
  exchangeResult: null as MahjongExchangeResult | null,
  exchangeAllowRedDragon: false,
  submittedCount: 0,
  waitingCount: 0,
  u: 1,
  hud: 1,
};
type Props = typeof base;

function mountTray(over: Partial<Props> = {}) {
  return mount(MahjongDecisionTray, { props: { ...base, ...over } });
}

const src = readFileSync('src/components/table/mahjong/MahjongDecisionTray.vue', 'utf8');
const code = stripComments(src);
const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

describe('MahjongDecisionTray（v21）', () => {
  it('claim：按 server options 顺序渲染 胡/杠/碰/过，带缩略图、主/弱化样式、anim-claim-pulse', async () => {
    const opts: MahjongClaimOption[] = [
      { claim: 'hu', tile: t(0, 5), fan: 2 },
      { claim: 'gang', tile: t(0, 5) },
      { claim: 'peng', tile: t(0, 5) },
      { claim: 'pass' },
    ];
    const w = mountTray({ mode: 'claim', options: opts, caption: '甲 打出 万5 · 请响应' });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--claim');
    expect(w.find('.mj-tray__caption').text()).toBe('甲 打出 万5 · 请响应');
    const btns = w.findAll('.mj-tray__btn');
    expect(btns.map((b) => b.text())).toEqual(['胡', '杠', '碰', '过']);
    expect(btns.every((b) => b.classes().includes('anim-claim-pulse'))).toBe(true);
    expect(btns[0]!.classes()).toContain('mj-tray__btn--primary');
    expect(btns[1]!.classes()).toContain('mj-tray__btn--gang');
    expect(btns[3]!.classes()).toContain('mj-tray__btn--pass');
    // 胡/杠/碰带 20×30 牌面缩略图（u=1）；过不带
    expect(btns[0]!.find('.mj-tile').attributes('src')).toContain('/my/wan-5.png');
    expect(btns[0]!.find('.mj-tile').attributes('style')).toContain('width: 20px');
    expect(btns[0]!.find('.mj-tile').attributes('style')).toContain('height: 30px');
    expect(btns[1]!.find('.mj-tile').exists()).toBe(true);
    expect(btns[2]!.find('.mj-tile').exists()).toBe(true);
    expect(btns[3]!.find('.mj-tile').exists()).toBe(false);

    await btns[2]!.trigger('click');
    expect(w.emitted('claim')?.[0]).toEqual([opts[2]]);
    await btns[3]!.trigger('click');
    expect(w.emitted('pass')).toHaveLength(1);
  });

  it('claim 强制胡（无 pass 选项）：不渲染「过」；busy 禁用全部按钮', async () => {
    const opts: MahjongClaimOption[] = [
      { claim: 'hu', tile: t(0, 5) },
      { claim: 'peng', tile: t(0, 5) },
    ];
    const forced = mountTray({ mode: 'claim', options: opts });
    expect(forced.findAll('.mj-tray__btn').map((b) => b.text())).toEqual(['胡', '碰']);
    expect(forced.findAll('.mj-tray__btn').some((b) => b.text() === '过')).toBe(false);

    const busy = mountTray({ mode: 'claim', options: opts, busy: true });
    for (const b of busy.findAll('.mj-tray__btn')) {
      expect(b.attributes('disabled')).toBeDefined();
    }
    await busy.findAll('.mj-tray__btn')[0]!.trigger('click');
    expect(busy.emitted('claim')).toBeUndefined();
  });

  it('rob 模式：caption 呈现抢杠文案 + 选项渲染', () => {
    const opts: MahjongClaimOption[] = [{ claim: 'hu', tile: t(0, 5) }];
    const w = mountTray({
      mode: 'rob',
      options: opts,
      caption: '抢杠胡 · 来自 甲 的杠牌',
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--rob');
    expect(w.find('.mj-tray__caption').text()).toBe('抢杠胡 · 来自 甲 的杠牌');
    expect(w.findAll('.mj-tray__btn')).toHaveLength(1);
    expect(w.findAll('.mj-tray__btn')[0]!.text()).toBe('胡');
  });

  it('exchange 副标题按 exchangeAllowRedDragon 切换（默认/true）', () => {
    const off = mountTray({
      mode: 'exchange',
      exchangeAllowRedDragon: false,
      selectedTiles: [t(0, 1), t(0, 2)],
      selectedCount: 2,
    });
    expect(off.text()).toContain('选 3 张同花色的牌');
    expect(off.text()).not.toContain('红中可补花色');
    const on = mountTray({
      mode: 'exchange',
      exchangeAllowRedDragon: true,
      selectedTiles: [t(0, 1), t(0, 2)],
      selectedCount: 2,
    });
    expect(on.text()).toContain('选 3 张同花色牌（红中可补花色）');
  });

  it('exchange 选择：3 槽预览、已选 x/3、确认按钮仅 3 同花可点、busy 禁用', async () => {
    const w = mountTray({
      mode: 'exchange',
      selectedTiles: [t(0, 1), t(0, 2)],
      selectedCount: 2,
      exchangeReady: false,
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--exchange');
    expect(w.text()).toContain('换三张');
    expect(w.text()).toContain('选 3 张同花色的牌');
    const slots = w.findAll('.mj-tray__slot');
    expect(slots).toHaveLength(3);
    expect(slots[0]!.find('.mj-tile').attributes('src')).toContain('/my/wan-1.png');
    expect(slots[1]!.find('.mj-tile').attributes('src')).toContain('/my/wan-2.png');
    expect(slots[2]!.find('.mj-tile').exists()).toBe(false);
    const confirm = w.find('.mj-tray__confirm');
    expect(confirm.text()).toContain('确认交换');
    expect(confirm.text()).toContain('已选 2/3');
    expect(confirm.attributes('disabled')).toBeDefined();
    await confirm.trigger('click');
    expect(w.emitted('exchange')).toBeUndefined();

    const ready = mountTray({
      mode: 'exchange',
      selectedTiles: [t(0, 1), t(0, 2), t(0, 3)],
      selectedCount: 3,
      exchangeReady: true,
    });
    const ok = ready.find('.mj-tray__confirm');
    expect(ok.attributes('disabled')).toBeUndefined();
    await ok.trigger('click');
    expect(ready.emitted('exchange')).toHaveLength(1);

    const busy = mountTray({
      mode: 'exchange',
      selectedTiles: [t(0, 1), t(0, 2), t(0, 3)],
      selectedCount: 3,
      exchangeReady: true,
      busy: true,
    });
    expect(busy.find('.mj-tray__confirm').attributes('disabled')).toBeDefined();
  });

  it('exchangeWait：已提交等待文案 + 已交 4-activeSeats.length/4，无按钮', () => {
    const w = mountTray({ mode: 'exchangeWait', submittedCount: 2 });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--exchangeWait');
    expect(w.find('.mj-tray__wait').text()).toBe('已提交，等待其他玩家… (已交 2/4)');
    expect(w.findAll('.mj-tray__btn')).toHaveLength(0);
    expect(w.find('.mj-tray__confirm').exists()).toBe(false);
  });

  it('lack：exchangeResult 顶部摘要（方向方位 + 3 张牌面）；三圆钮 66px 颜色类/推荐标；点击 emit lack', async () => {
    const w = mountTray({
      mode: 'lack',
      recommendedSuit: 1,
      exchangeResult: { direction: 'clockwise', myPick: [t(0, 1), t(0, 2), t(0, 3)] },
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--lack');
    const summary = w.find('.mj-tray__summary');
    expect(summary.exists()).toBe(true);
    expect(summary.classes()).toContain('mj-tray__summary--compact');
    expect(summary.text()).toContain('换给下家 · 我的 3 张换出牌');
    const sumTiles = summary.findAll('.mj-tile');
    expect(sumTiles).toHaveLength(3);
    expect(sumTiles[0]!.attributes('style')).toContain('width: 16px');
    expect(sumTiles[0]!.attributes('style')).toContain('height: 24px');
    expect(w.find('.mj-tray__lack-head').text()).toContain('请定缺');
    expect(w.text()).toContain('请定缺 — 选择你要缺的花色');
    const buttons = w.findAll('.mj-tray__lack-btn');
    expect(buttons).toHaveLength(3);
    expect(buttons.map((b) => b.text().replace('推荐', '').trim())).toEqual(['万', '筒', '条']);
    expect(buttons[0]!.classes()).toContain('mj-tray__lack-btn--wan');
    expect(buttons[1]!.classes()).toContain('mj-tray__lack-btn--tong');
    expect(buttons[2]!.classes()).toContain('mj-tray__lack-btn--tiao');
    expect(buttons[1]!.classes()).toContain('mj-tray__lack-btn--rec');
    expect(buttons[1]!.text()).toContain('推荐');
    expect(buttons[0]!.classes()).not.toContain('mj-tray__lack-btn--rec');
    await buttons[2]!.trigger('click');
    expect(w.emitted('lack')?.[0]).toEqual([2]);
  });

  it('lack：无 exchangeResult 时省略摘要行；方向 label 上家/对家', () => {
    const none = mountTray({ mode: 'lack', exchangeResult: null });
    expect(none.find('.mj-tray__summary').exists()).toBe(false);
    expect(none.text()).toContain('请定缺');
    const up = mountTray({
      mode: 'lack',
      exchangeResult: { direction: 'counterclockwise', myPick: [t(1, 1), t(1, 2), t(1, 3)] },
    });
    expect(up.find('.mj-tray__summary').text()).toContain('换给上家');
    const opp = mountTray({
      mode: 'lack',
      exchangeResult: { direction: 'opposite', myPick: [t(2, 1), t(2, 2), t(2, 3)] },
    });
    expect(opp.find('.mj-tray__summary').text()).toContain('换给对家');
    // 定缺源按钮禁用 / busy
    const busy = mountTray({ mode: 'lack', busy: true });
    for (const b of busy.findAll('.mj-tray__lack-btn')) {
      expect(b.attributes('disabled')).toBeDefined();
    }
  });

  it('lackWait：摘要（若有）+ 未定 n/4 文案，无按钮', () => {
    const w = mountTray({
      mode: 'lackWait',
      waitingCount: 2,
      exchangeResult: { direction: 'opposite', myPick: [t(2, 1), t(2, 2), t(2, 3)] },
    });
    expect(w.find('.mj-tray').classes()).toContain('mj-tray--lackWait');
    expect(w.find('.mj-tray__summary').text()).toContain('换给对家');
    expect(w.find('.mj-tray__wait').text()).toBe('等待其他玩家定缺 (未定 2/4)');
    expect(w.findAll('.mj-tray__lack-btn')).toHaveLength(0);
  });

  it('源码闸：无计时器 / 裸 hex / 裸 1px；设计尺寸走 --mj-u；anim-decision-in 根类；面板底不透明 ≥0.98', () => {
    expect(code).not.toMatch(/setTimeout|setInterval/);
    expect(code).not.toContain('infinite');
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
      const lh = /line-height:\s*([^;]+);/.exec(line);
      if (lh) expect(lh[1]!.trim(), `line-height 无单位：${line}`).toMatch(/^-?[\d.]+$/);
    }
    expect(style).toContain('var(--mj-u');
    expect(style).toMatch(/\.mj-tray\s*\{[^}]*background:\s*rgba\(\$ftl-color-mj-lacquer,\s*0\.98[5-9]/);
    expect(code).toContain('anim-decision-in');
    expect(code).toContain('anim-claim-pulse');
    expect(style).toMatch(
      /\.mj-tray__btn\s*\{[^}]*height:\s*calc\(56px \* var\(--mj-u, 1\) \* var\(--mj-hs-tray, 1\)\)/,
    );
    expect(style).toMatch(
      /\.mj-tray__btn\s*\{[^}]*min-width:\s*calc\(84px \* var\(--mj-u, 1\) \* var\(--mj-hs-tray, 1\)\)/,
    );
    expect(style).toMatch(/\.mj-tray__btn\s*\{[^}]*min-height:\s*0/);
    expect(style).toMatch(/\.mj-tray__lack-btn\s*\{[^}]*min-height:\s*0/);
    // lack 态预算：head 34u 固定 + gap 2u + 66*lack 圆钮
    expect(style).toMatch(/\.mj-tray__lack-head\s*\{[^}]*height:\s*calc\(34px \* var\(--mj-u, 1\)\)/);
    expect(style).toMatch(/\.mj-tray__lack-row\s*\{[^}]*margin-top:\s*0/);
    expect(style).toMatch(
      /\.mj-tray__lack-btn\s*\{[^}]*width:\s*calc\(66px \* var\(--mj-u, 1\) \* var\(--mj-hs-lack, 1\)\)/,
    );
  });

  it('HUD CSS：root padding4/14 gap2u；tray/ lack 分档；confirm56；exchange-row gap 仅 u；lack rec 内侧 bottom', () => {
    const flat = style.replace(/\s+/g, ' ');
    const root = /\.mj-tray\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(root).toContain('gap: calc(2px * var(--mj-u, 1))');
    expect(root).toContain('padding: calc(4px * var(--mj-u, 1)) calc(14px * var(--mj-u, 1))');
    const tray = 'var(--mj-hs-tray, 1)';
    const lack = 'var(--mj-hs-lack, 1)';
    const confirm = /\.mj-tray__confirm\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(confirm).toContain(`height: calc(56px * var(--mj-u, 1) * ${tray})`);
    expect(confirm).toContain(`min-width: calc(116px * var(--mj-u, 1) * ${tray})`);
    expect(confirm).toContain(`font-size: calc(15px * var(--mj-u, 1) * ${tray})`);
    const confirmSub = /\.mj-tray__confirm-sub\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(confirmSub).toContain(`calc(10px * var(--mj-u, 1) * ${tray})`);
    const row = /\.mj-tray__exchange-row\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(row).toContain('gap: calc(12px * var(--mj-u, 1))');
    expect(row).not.toContain('--mj-hs');
    const slot = /\.mj-tray__slot\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(slot).toContain(`width: calc(40px * var(--mj-u, 1) * ${tray})`);
    expect(slot).toContain(`height: calc(58px * var(--mj-u, 1) * ${tray})`);
    const caption = /\.mj-tray__caption\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(caption).toContain(`calc(13px * var(--mj-u, 1) * ${tray})`);
    const title = /\.mj-tray__title\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(title).toContain(`calc(17px * var(--mj-u, 1) * ${tray})`);
    const subtitle = /\.mj-tray__subtitle\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(subtitle).toContain(`calc(12px * var(--mj-u, 1) * ${tray})`);
    const lackTitle = /\.mj-tray__lack-head\s+\.mj-tray__title\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(lackTitle).toContain(`calc(14px * var(--mj-u, 1) * ${lack})`);
    const lackBtn = /\.mj-tray__lack-btn\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(lackBtn).toContain(`width: calc(66px * var(--mj-u, 1) * ${lack})`);
    expect(lackBtn).toContain(`height: calc(66px * var(--mj-u, 1) * ${lack})`);
    expect(lackBtn).toContain(`font-size: calc(26px * var(--mj-u, 1) * ${lack})`);
    const lackRec = /\.mj-tray__lack-rec\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(lackRec).toContain('top: auto');
    expect(lackRec).toContain(`bottom: calc(4px * var(--mj-u, 1) * ${lack})`);
    expect(lackRec).toContain(`calc(11px * var(--mj-u, 1) * ${lack})`);
    const lackRoot = /\.mj-tray--lack\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(lackRoot).toContain('padding-top: 0');
    expect(lackRoot).toContain('padding-bottom: 0');
    const summaryText = /\.mj-tray__summary-text\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(summaryText).toContain(`calc(11px * var(--mj-u, 1) * ${lack})`);
    const wait = /\.mj-tray__wait\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(wait).toContain(`calc(15px * var(--mj-u, 1) * ${tray})`);
    expect(flat).toMatch(
      /\.mj-tray--lack\s+\.mj-tray__wait[\s\S]{0,160}?calc\(15px \* var\(--mj-u, 1\) \* var\(--mj-hs-lack, 1\)\)/,
    );
    // head 高度不乘 hs
    const head = /\.mj-tray__lack-head\s*\{([^}]*)\}/.exec(style)![1]!.replace(/\s+/g, ' ');
    expect(head).toContain('height: calc(34px * var(--mj-u, 1))');
    expect(head).not.toContain('--mj-hs');
  });

  it('hud props → tile scaled：claim/exchange 用 min(hud,1.4)，lack/lackWait 用 min(hud,1.2)；非法→1', () => {
    const opts: MahjongClaimOption[] = [{ claim: 'hu', tile: t(0, 5) }];
    const claim14 = mountTray({ mode: 'claim', options: opts, hud: 1.4 });
    const claimTile = claim14.find('.mj-tray__btn .mj-tile');
    expect(claimTile.attributes('style')).toContain('width: 28px');
    expect(claimTile.attributes('style')).toContain('height: 42px');
    const claimDefault = mountTray({ mode: 'claim', options: opts });
    expect(claimDefault.find('.mj-tray__btn .mj-tile').attributes('style')).toContain('width: 20px');

    const exchange = mountTray({
      mode: 'exchange',
      selectedTiles: [t(0, 1), t(0, 2), t(0, 3)],
      selectedCount: 3,
      hud: 1.4,
    });
    const slotTile = exchange.find('.mj-tray__slot .mj-tile');
    expect(slotTile.attributes('style')).toContain('width: 50.4px');
    expect(slotTile.attributes('style')).toContain('height: 75.6px');

    const lack14 = mountTray({
      mode: 'lack',
      hud: 1.4,
      exchangeResult: { direction: 'clockwise', myPick: [t(0, 1), t(0, 2), t(0, 3)] },
    });
    const lackTile = lack14.find('.mj-tray__summary .mj-tile');
    expect(lackTile.attributes('style')).toContain('width: 19.2px');
    expect(lackTile.attributes('style')).toContain('height: 28.8px');

    const lackWait14 = mountTray({
      mode: 'lackWait',
      hud: 1.4,
      exchangeResult: { direction: 'clockwise', myPick: [t(0, 1), t(0, 2), t(0, 3)] },
    });
    expect(lackWait14.find('.mj-tray__summary .mj-tile').attributes('style')).toContain(
      'width: 19.2px',
    );

    for (const bad of [Number.NaN, 0, 0.5, -2, '1.4' as unknown as number, Number.POSITIVE_INFINITY]) {
      const w = mountTray({ mode: 'claim', options: opts, hud: bad });
      const tile = w.find('.mj-tray__btn .mj-tile');
      expect(tile.attributes('style'), String(bad)).toContain('width: 20px');
      expect(tile.attributes('style'), String(bad)).toContain('height: 30px');
    }
    const clamped = mountTray({ mode: 'claim', options: opts, hud: 99 });
    expect(clamped.find('.mj-tray__btn .mj-tile').attributes('style')).toContain('width: 28px');
  });
});

describe('MahjongDecisionTray：胡选项 aria-label 保留番数', () => {
  it('带 fan 的胡选项 aria-label 为「胡·N番」；无 fan 回落按钮文案', () => {
    const w = mountTray({
      mode: 'claim',
      options: [
        { claim: 'hu', tile: t(0, 3), fan: 8 },
        { claim: 'hu', tile: t(0, 4) },
        { claim: 'peng', tile: t(0, 3) },
        { claim: 'pass' },
      ],
    });
    const btns = w.findAll('.mj-tray__btn');
    expect(btns[0]!.attributes('aria-label')).toBe('胡·8番');
    expect(btns[1]!.attributes('aria-label')).toBe('胡');
    expect(btns[2]!.attributes('aria-label')).toBe('碰');
    expect(btns[3]!.attributes('aria-label')).toBe('过');
  });
});
