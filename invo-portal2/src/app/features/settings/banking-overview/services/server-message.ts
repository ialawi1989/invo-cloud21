import { HttpErrorResponse } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { ApiErrorException } from '@core/http/services/api.service';

/** A write that the server ANSWERED: `ok` false means it refused, and `message` is its text, as received (clean it with `presentServerMessage`). */
export interface ServerResult { ok: boolean; message: string }

/** Reads the answer of a write. A body without `success:false` is a success (the same test the boolean methods apply). */
export function resultOf(res: unknown): ServerResult {
  const b = res as { success?: unknown; msg?: unknown; message?: unknown } | null | undefined;
  const ok = !!b?.success;
  return { ok, message: ok ? '' : String(b?.msg ?? b?.message ?? '') };
}

/**
 * What the server says when it refuses a request, made safe to show.
 *
 * The backend answers a refusal as `ResponseData(false, message)` (HTTP 200, `success:false`, text in `msg`) or, for some paths, as an
 * HTTP error whose body carries the same fields. This file turns that text into something a user can read:
 *  - a message the backend is known to send is shown in the user's language (`BANKING_OVERVIEW.SERVER_MESSAGES.*`);
 *  - any other message is shown as received, cleaned (line breaks and control characters become spaces, no bidi overrides) and cut to 300 characters;
 *  - text that is not a message (a stack trace, an HTML error page, a raw object, the browser's "Http failure response ...") is dropped,
 *    so the caller falls back to its generic text.
 *
 * It never decides WHETHER a request was answered: that stays with `classifyHttpError` / the callers. `serverMessageOfError` returns ''
 * for "no answer" (network, timeout, gateway) so such a failure is never shown as a refusal.
 */
export const MAX_SERVER_MESSAGE = 300;

const PREFIX = 'BANKING_OVERVIEW.SERVER_MESSAGES.';

/** Messages the backend is known to send (matched ignoring case, spacing and a final full stop). Value = key under PREFIX. */
const KNOWN: Record<string, string> = {
  'reconciliation not found': 'RECONCILIATION_NOT_FOUND',
  'account not found': 'ACCOUNT_NOT_FOUND',
  'reconciliation transaction not found': 'TRANSACTION_NOT_FOUND',
  'reconciliation date already used': 'DATE_ALREADY_USED',
  'reconciliation date alreade used': 'DATE_ALREADY_USED',           // the backend's own spelling on the edit path
  'please select transactions to reconcile': 'SELECT_TRANSACTIONS',
  'only latest reconciliation can be edited': 'ONLY_LATEST',
  "not allowed to create new reconciliation while other reconciliation is 'in progress'": 'OTHER_IN_PROGRESS',
  'error in saving reconciliation': 'SAVE_ERROR',
  'not permitted to use reconciliation files': 'FILES_NOT_PERMITTED',
  'not permitted to view bank reconciliations': 'VIEW_NOT_PERMITTED',
  'not permitted to change bank reconciliations': 'CHANGE_NOT_PERMITTED',
  'some rules are not valid': 'RULES_INVALID',
  'at most 100 rules can be saved': 'RULES_TOO_MANY',
  'the rules are too large to save': 'RULES_TOO_LARGE',
  'these rules were changed by someone else. reload them and try again': 'RULES_CONFLICT',
  'banking document storage is not available right now. please contact your administrator': 'FILES_UNAVAILABLE',
};

/** Every i18n key suffix a known message can map to (the i18n check and the specs use this). */
export const KNOWN_MESSAGE_KEYS: readonly string[] = [...new Set(Object.values(KNOWN))];

const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;
const BIDI_CONTROL = /[\u202A-\u202E\u2066-\u2069]/g;
// "at fn (/path/file.js:12:3)", "at /path/file.js:12:3", node_modules: a path with a line:column. A plain time such as "at 10:30:45" is not one.
const STACK = /(^|\s)at\s+[^\s(]+\s*\([^)]*[\/\\.][^)]*:\d+:\d+\)|node_modules|\bat\s+\S*[\/\\.][^\s:]*:\d+:\d+\b/;
const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);

const normal = (s: string): string => s.replace(/\s+/g, ' ').trim().replace(/\.$/, '').toLowerCase();

/** A message that is safe to show, or '' when `raw` is not a usable message. Never throws. */
export function cleanServerMessage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  if (STACK.test(raw)) return '';                                       // a stack trace is never shown, whatever else it says
  const text = raw.replace(CONTROL, ' ').replace(BIDI_CONTROL, '').trim();
  if (!text) return '';
  if (text.startsWith('<')) return '';                                  // an HTML error page from a gateway
  if (/^http failure response/i.test(text)) return '';                  // the browser's own text, not the server's
  if (text === '[object Object]') return '';
  const chars = Array.from(text);                                       // by code point: never cuts an emoji or surrogate pair in half
  return chars.length > MAX_SERVER_MESSAGE ? chars.slice(0, MAX_SERVER_MESSAGE - 1).join('') + '…' : text;
}

/** The message text of a response body: `msg`, `message`, `error` (text or `{ message }`), or a plain-text body. */
export function serverMessageOfBody(body: unknown): string {
  if (!body) return '';
  if (typeof body === 'string') return cleanServerMessage(body);
  if (typeof body !== 'object') return '';
  const b = body as { msg?: unknown; message?: unknown; error?: unknown };
  const first = b.msg ?? b.message ?? (typeof b.error === 'string' ? b.error : (b.error as { message?: unknown } | null | undefined)?.message);
  return cleanServerMessage(first);
}

/** Statuses that mean "no usable answer": the same set `classifyHttpError` treats as unknown. Their text is never shown as a refusal. */
const NO_ANSWER = new Set([0, 408, 502, 503, 504]);

/**
 * The server's message carried by a thrown error, or '' when there is none or the request had no answer.
 *  - an HTTP error: only the response BODY's message (never `e.message`, which is the browser's "Http failure response ...");
 *  - an error thrown from a refusal (`ApiErrorException`, or a plain `Error` a service threw with the server's text): its message;
 *  - anything else (a TypeError from our own code, a DOMException, a string, an object): ''.
 */
export function serverMessageOfError(e: unknown): string {
  if (e instanceof HttpErrorResponse) return NO_ANSWER.has(e.status) ? '' : serverMessageOfBody(e.error);
  if (e instanceof ApiErrorException) return cleanServerMessage(e.message);
  if (e instanceof Error && e.constructor === Error) return cleanServerMessage(e.message);
  return '';
}

/** `raw` ready to show: translated when it is a message the backend is known to send, else cleaned as received. '' when unusable. */
export function presentServerMessage(translate: TranslateService, raw: unknown): string {
  const text = cleanServerMessage(raw);
  if (!text) return '';
  const key = KNOWN[normal(text)];
  if (!key) return text;
  const full = PREFIX + key;
  const translated = translate.instant(full);
  return translated && translated !== full ? String(translated) : text;     // a missing translation never shows a bare key
}

/** For the second line of a toast, which has no `dir` of its own: the text is isolated so an Arabic or English message cannot reorder its neighbours. */
export function isolateForToast(text: string): string | undefined {
  return text ? FSI + text + PDI : undefined;
}

/** The detail line of an error toast for a refusal that came back as `raw`, or undefined to show the generic line alone. */
export function toastDetail(translate: TranslateService, raw: unknown): string | undefined {
  return isolateForToast(presentServerMessage(translate, raw));
}
