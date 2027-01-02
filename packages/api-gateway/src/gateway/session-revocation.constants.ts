/**
 * 会话撤销事件的纯常量（无任何内部依赖）。
 *
 * 为什么单独成文件（2027-01-02 测试服部署实测）：
 * `proxy.gateway.ts` 曾值导入 `session-revocation.subscriber.ts` 的 `REVOCATION_AT_MIN_MS`，
 * 而 subscriber 又值导入 `ProxyGateway` ⇒ CommonJS 下先加载 proxy 时 subscriber 的
 * `design:paramtypes[0]` 求值为 `undefined`，Nest 容器启动即崩（单测直接 new 类看不见）。
 * 把常量移到这里后：proxy → constants（无依赖），subscriber → proxy / constants，循环消失。
 */

/** 第十三批：`at` 合法下限（epoch ms；拒绝秒级/0 误值导致网关跳过全部踢线）。 */
export const REVOCATION_AT_MIN_MS = 1_000_000_000_000;
