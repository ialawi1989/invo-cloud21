import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

import { ApiService } from '@core/http/services/api.service';
import { serverMessageOfBody } from '../../services/server-message';
import type { BankRule, RulesEnvelope } from '../models/bank-rules.types';
import type { RemoteLoad, RemoteSave, ServerRuleIssue } from '../models/rules-store.types';

/** No answer reached us: a write may or may not have happened. */
const NO_ANSWER = new Set([0, 408, 502, 503, 504]);

const envelopeOf = (res: unknown): RulesEnvelope | null => {
  const e = (res as { data?: { envelope?: unknown } } | null)?.data?.envelope as Partial<RulesEnvelope> | undefined;
  return e && typeof e.rev === 'number' && Number.isSafeInteger(e.rev) && e.rev >= 0 && typeof e.dp === 'number' && Array.isArray(e.rules)
    ? (e as RulesEnvelope) : null;
};
const refusedBody = (body: unknown): boolean => (body as { success?: unknown } | null)?.success === false;
/** A 404 or 5xx means the server cannot do this now, whatever its body says. Another status with `success:false` is a refusal. */
const answeredRefusal = (e: unknown): boolean =>
  e instanceof HttpErrorResponse && e.status !== 404 && e.status < 500 && !NO_ANSWER.has(e.status) && refusedBody(e.error);

/** The two saved-bank-rules calls. Every outcome is turned into a value: neither method throws. */
@Injectable({ providedIn: 'root' })
export class BankRulesApi {
  private api = inject(ApiService);

  async load(accountId: string): Promise<RemoteLoad> {
    try {
      const res = await this.api.request<unknown>(this.api.get(`accounts/getBankRules/${encodeURIComponent(accountId)}`));
      if (refusedBody(res)) return { kind: 'refused', message: serverMessageOfBody(res) };
      const envelope = envelopeOf(res);
      return envelope ? { kind: 'ok', envelope } : { kind: 'unreachable' };
    } catch (e) {
      return answeredRefusal(e) ? { kind: 'refused', message: serverMessageOfBody((e as HttpErrorResponse).error) } : { kind: 'unreachable' };
    }
  }

  /** One attempt, never retried here. */
  async save(accountId: string, expectedRev: number, rules: readonly BankRule[]): Promise<RemoteSave> {
    try {
      const res = await this.api.request<unknown>(this.api.post('accounts/saveBankRules', { accountId, expectedRev, rules }));
      const data = (res as { data?: { conflict?: unknown; issues?: unknown } } | null)?.data;
      const envelope = envelopeOf(res);
      if (refusedBody(res)) {
        if (data?.conflict === true && envelope) return { kind: 'conflict', envelope };
        const message = serverMessageOfBody(res);
        return Array.isArray(data?.issues) ? { kind: 'invalid', issues: data.issues as ServerRuleIssue[], message } : { kind: 'refused', message };
      }
      return (res as { success?: unknown } | null)?.success === true && envelope ? { kind: 'saved', envelope } : { kind: 'unknown' };
    } catch (e) {
      if (answeredRefusal(e)) return { kind: 'refused', message: serverMessageOfBody((e as HttpErrorResponse).error) };
      if (e instanceof HttpErrorResponse && !NO_ANSWER.has(e.status)) return { kind: 'unreachable' };
      return { kind: 'unknown' };
    }
  }
}
