/**
 * 座位卡金币条用的紧凑金额格式（纯展示，不改数据）：
 * - `< 10000`：千分位原样；
 * - `1万 ≤ a < 100万`：「万」两位小数；
 * - `100万 ≤ a < 1亿`：「万」取整（避免 5 位以上数字溢出 64 宽金币条）；
 * - `≥ 1亿`：「亿」两位小数；
 * - 进位：取整/四舍五入达到 10000 万 ⇒ `1.00亿`；
 * - 非有限数 →「—」；`-0` 规整为 `0`。
 */
export function formatCompactAmount(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const n = Math.round(value);
  if (n === 0) return '0';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a < 10000) return `${sign}${a.toLocaleString('en-US')}`;
  if (a < 1e8) {
    const manExact = a / 10000;
    if (manExact < 100) {
      const two = manExact.toFixed(2);
      if (Number(two) >= 100) return `${sign}${Math.round(manExact)}万`;
      return `${sign}${two}万`;
    }
    const rounded = Math.round(manExact);
    if (rounded >= 10000) return `${sign}${(a / 1e8).toFixed(2)}亿`;
    return `${sign}${rounded}万`;
  }
  return `${sign}${(a / 1e8).toFixed(2)}亿`;
}
