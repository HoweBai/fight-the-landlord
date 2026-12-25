/**
 * 协议同意记录（D24，纯客户端）：storage key `ftl.legal.consent`。
 * 版本变化需重新确认；未命中/解析失败视为未同意（fail closed）。
 */
import { LEGAL_VERSION } from './documents';

export const LEGAL_CONSENT_KEY = 'ftl.legal.consent';

export interface LegalConsent {
  version: string;
  acceptedAt: number;
  userId: string;
}

function hasUni(): boolean {
  return typeof uni !== 'undefined';
}

export function loadConsent(): LegalConsent | null {
  if (!hasUni()) return null;
  try {
    const raw = uni.getStorageSync(LEGAL_CONSENT_KEY);
    if (typeof raw !== 'string' || raw === '') return null;
    const parsed = JSON.parse(raw) as Partial<LegalConsent>;
    if (
      typeof parsed.version !== 'string' ||
      typeof parsed.acceptedAt !== 'number' ||
      typeof parsed.userId !== 'string'
    ) {
      return null;
    }
    return { version: parsed.version, acceptedAt: parsed.acceptedAt, userId: parsed.userId };
  } catch {
    return null;
  }
}

export function hasConsent(userId: string): boolean {
  const c = loadConsent();
  return c !== null && c.version === LEGAL_VERSION && c.userId === userId;
}

export function recordConsent(userId: string): void {
  if (!hasUni()) return;
  const value: LegalConsent = {
    version: LEGAL_VERSION,
    acceptedAt: Date.now(),
    userId,
  };
  try {
    uni.setStorageSync(LEGAL_CONSENT_KEY, JSON.stringify(value));
  } catch {
    // 持久化失败不阻断登录
  }
}

export function clearConsentFor(userId: string): void {
  const c = loadConsent();
  if (c !== null && c.userId === userId && c.version !== LEGAL_VERSION) {
    // 版本过期：保留记录但 hasConsent 会返回 false，等待重新同意覆盖
  }
}
