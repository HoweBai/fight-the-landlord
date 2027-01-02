import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ProxyGateway } from '../src/gateway/proxy.gateway';
import {
  SESSION_REVOCATION_REDIS_FACTORY,
  SessionRevocationSubscriber,
} from '../src/gateway/session-revocation.subscriber';

/**
 * 回归闸（2027-01-02 测试服部署实测）：
 *
 * `proxy.gateway.ts` 曾**值导入** `session-revocation.subscriber.ts` 的 `REVOCATION_AT_MIN_MS`，
 * 而后者又值导入 `ProxyGateway`。CommonJS 产物里先加载 `proxy.gateway` 时，
 * `SessionRevocationSubscriber` 的 `design:paramtypes[0]` 被求值为 `undefined` ⇒
 * `Nest can't resolve dependencies of the SessionRevocationSubscriber (?)`，真容器启动即崩；
 * 直接 new 类或实例化控制器的单测全绿、只有容器装配暴露。
 *
 * 本文件按 `app.module.ts` 的导入序（ProxyGateway 在前）静态导入，复现并钉住：
 *  ① Nest 容器能解析 `SessionRevocationSubscriber` 的第 0 个依赖（ProxyGateway）；
 *  ② `proxy.gateway.ts` 不得再以值导入 `session-revocation.subscriber`。
 */
describe('SessionRevocationSubscriber 容器装配（循环依赖回归）', () => {
  it('ProxyGateway 先加载后，Nest 容器仍能解析 SessionRevocationSubscriber(ProxyGateway, factory)', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        { provide: ProxyGateway, useValue: { kickUserForRevocation: () => 0 } },
        { provide: SESSION_REVOCATION_REDIS_FACTORY, useValue: () => ({}) as never },
        SessionRevocationSubscriber,
      ],
    }).compile();
    expect(moduleRef.get(SessionRevocationSubscriber)).toBeInstanceOf(SessionRevocationSubscriber);
    await moduleRef.close();
  });

  it('源码闸：proxy.gateway.ts 不值导入 session-revocation.subscriber', () => {
    const proxySrc = readFileSync(
      resolve(__dirname, '../src/gateway/proxy.gateway.ts'),
      'utf8',
    );
    const valueImport = /import\s*\{[^}]*REVOCATION_AT_MIN_MS[^}]*\}\s*from\s*['"]\.\/session-revocation\.subscriber['"]/;
    expect(proxySrc).not.toMatch(valueImport);
    // 常量移到无依赖的 constants 模块（subscriber 仍可 re-export 保持既有导入面）
    const constantsSrc = readFileSync(
      resolve(__dirname, '../src/gateway/session-revocation.constants.ts'),
      'utf8',
    );
    expect(constantsSrc).toContain('export const REVOCATION_AT_MIN_MS = 1_000_000_000_000;');
  });
});
