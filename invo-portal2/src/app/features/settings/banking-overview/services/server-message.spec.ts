import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, it, expect, beforeEach } from 'vitest';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { ApiErrorException } from '@core/http/services/api.service';
import en from '../i18n/en.json';
import ar from '../i18n/ar.json';
import {
  KNOWN_MESSAGE_KEYS, MAX_SERVER_MESSAGE, cleanServerMessage, isolateForToast, presentServerMessage, resultOf,
  serverMessageOfBody, serverMessageOfError, toastDetail,
} from './server-message';

const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);

describe('server-message: cleanServerMessage', () => {
  it('keeps an ordinary message as it is, and trims it', () => {
    expect(cleanServerMessage('  Total must be Greater than Zero  ')).toBe('Total must be Greater than Zero');
    expect(cleanServerMessage('رقم المرجع مستخدم')).toBe('رقم المرجع مستخدم');
  });

  it('is one line: line breaks, tabs and control characters become spaces (the words are kept)', () => {
    const out = cleanServerMessage('first\r\nsecond\tthird' + String.fromCharCode(0) + 'fourth');
    expect(out).toBe('first  second third fourth');
    expect(/[\u0000-\u001F]/.test(out)).toBe(false);
  });

  it('removes bidi override / isolate controls, which could reorder the text around it', () => {
    const text = 'Paid ' + String.fromCharCode(0x202e) + '123' + String.fromCharCode(0x2066) + ' done' + String.fromCharCode(0x2069);
    expect(cleanServerMessage(text)).toBe('Paid 123 done');
  });

  it('cuts to 300 characters including the ellipsis, and exactly 300 is untouched', () => {
    const exactly = 'a'.repeat(MAX_SERVER_MESSAGE);
    expect(cleanServerMessage(exactly)).toBe(exactly);
    const long = cleanServerMessage('b'.repeat(MAX_SERVER_MESSAGE + 1));
    expect(Array.from(long).length).toBe(MAX_SERVER_MESSAGE);
    expect(long.endsWith('…')).toBe(true);
  });

  it('never cuts a character in half (emoji count as one)', () => {
    const smiley = String.fromCodePoint(0x1f600);
    const out = cleanServerMessage(smiley.repeat(MAX_SERVER_MESSAGE + 5));
    expect(Array.from(out).length).toBe(MAX_SERVER_MESSAGE);
    expect(out.slice(0, -1)).toBe(smiley.repeat(MAX_SERVER_MESSAGE - 1));        // no lone surrogate before the ellipsis
  });

  it('drops text that is not a message: stack traces, HTML pages, the browser\'s own text, raw objects', () => {
    expect(cleanServerMessage('Error: boom\n    at Object.run (/srv/app/dist/repo.js:120:15)\n    at next (/srv/node_modules/x/y.js:1:2)')).toBe('');
    expect(cleanServerMessage('failed at /srv/app/dist/repo.js:120:15')).toBe('');
    expect(cleanServerMessage('<html><body>Bad Gateway</body></html>')).toBe('');
    expect(cleanServerMessage('Http failure response for http://x/y: 500 Internal Server Error')).toBe('');
    expect(cleanServerMessage('[object Object]')).toBe('');
    expect(cleanServerMessage('   ')).toBe('');
  });

  it('a time of day in a real message is not mistaken for a stack trace', () => {
    expect(cleanServerMessage('Statement posted at 10:30:45 (UTC)')).toBe('Statement posted at 10:30:45 (UTC)');
    expect(cleanServerMessage('Please look at line (10:30:45)')).toBe('Please look at line (10:30:45)');
  });

  it('only text is a message: objects, arrays, numbers and nothing are not', () => {
    for (const v of [{ msg: 'x' }, ['x'], 42, null, undefined, true]) expect(cleanServerMessage(v)).toBe('');
  });

  it('leaves markup as text for the template to escape (it is never turned into HTML here)', () => {
    expect(cleanServerMessage('Name "A" & <b>B</b> failed')).toBe('Name "A" & <b>B</b> failed');
  });
});

describe('server-message: where the text is found', () => {
  it('reads msg, then message, then error (text or { message }), or a plain-text body', () => {
    expect(serverMessageOfBody({ success: false, msg: 'A' })).toBe('A');
    expect(serverMessageOfBody({ message: 'B' })).toBe('B');
    expect(serverMessageOfBody({ error: 'C' })).toBe('C');
    expect(serverMessageOfBody({ error: { message: 'D' } })).toBe('D');
    expect(serverMessageOfBody('E')).toBe('E');
    expect(serverMessageOfBody({ success: false })).toBe('');
    expect(serverMessageOfBody({ msg: { nested: 'x' } })).toBe('');
    expect(serverMessageOfBody(null)).toBe('');
  });

  it('an HTTP error the server ANSWERED gives the body\'s message, never the browser\'s "Http failure response" text', () => {
    const e = new HttpErrorResponse({ status: 400, statusText: 'Bad Request', url: 'http://x/y', error: { success: false, msg: 'Reconciliation not found' } });
    expect(e.message).toContain('Http failure response');
    expect(serverMessageOfError(e)).toBe('Reconciliation not found');
    expect(serverMessageOfError(new HttpErrorResponse({ status: 500, error: '<html>oops</html>' }))).toBe('');
    expect(serverMessageOfError(new HttpErrorResponse({ status: 500, error: null }))).toBe('');
  });

  it('NO ANSWER (network, timeout, gateway) carries no message even if the body has text: it is never shown as a refusal', () => {
    for (const status of [0, 408, 502, 503, 504]) {
      expect(serverMessageOfError(new HttpErrorResponse({ status, error: { msg: 'Reconciliation not found' } }))).toBe('');
    }
  });

  it('an error thrown from a refusal keeps its words; our own code errors and odd values show nothing', () => {
    expect(serverMessageOfError(new Error('Account not found'))).toBe('Account not found');
    expect(serverMessageOfError(new ApiErrorException('Account not found'))).toBe('Account not found');
    expect(serverMessageOfError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe('');
    expect(serverMessageOfError(new DOMException('aborted', 'AbortError'))).toBe('');
    expect(serverMessageOfError('boom')).toBe('');
    expect(serverMessageOfError({ message: 'x' })).toBe('');
    expect(serverMessageOfError(undefined)).toBe('');
  });

  it('resultOf: success true is ok; success false (HTTP 200) is a refusal with its text; a body with no success flag is not ok', () => {
    expect(resultOf({ success: true, data: {} })).toEqual({ ok: true, message: '' });
    expect(resultOf({ success: false, msg: 'Reconciliation not found' })).toEqual({ ok: false, message: 'Reconciliation not found' });
    expect(resultOf({ success: false, message: 'M' })).toEqual({ ok: false, message: 'M' });
    expect(resultOf({ success: false })).toEqual({ ok: false, message: '' });
    expect(resultOf(null)).toEqual({ ok: false, message: '' });
  });
});

describe('server-message: showing it', () => {
  let translate: TranslateService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
    translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { BANKING_OVERVIEW: { SERVER_MESSAGES: { RECONCILIATION_NOT_FOUND: 'Translated: reconciliation missing', DATE_ALREADY_USED: 'Translated: date used' } } });
    translate.use('en');
  });

  it('a known backend message is translated, ignoring case, spacing, a final full stop, and the backend\'s own spelling slip', () => {
    expect(presentServerMessage(translate, 'Reconciliation not found')).toBe('Translated: reconciliation missing');
    expect(presentServerMessage(translate, '  reconciliation   NOT found. ')).toBe('Translated: reconciliation missing');
    expect(presentServerMessage(translate, 'Reconciliation Date Already Used')).toBe('Translated: date used');
    expect(presentServerMessage(translate, 'Reconciliation Date Alreade Used')).toBe('Translated: date used');
  });

  it('an unknown message is shown as received (cleaned), never mapped by guesswork', () => {
    expect(presentServerMessage(translate, 'Invalid  Payment Amount  for INV-1')).toBe('Invalid  Payment Amount  for INV-1');
    expect(presentServerMessage(translate, 'Reconciliation not found for account 7')).toBe('Reconciliation not found for account 7');
  });

  it('a known message whose translation is missing shows the server text, never a bare key', () => {
    const out = presentServerMessage(translate, 'Account not found');
    expect(out).toBe('Account not found');
    expect(out).not.toContain('SERVER_MESSAGES');
  });

  it('nothing usable gives \'\' so the caller shows its generic text', () => {
    expect(presentServerMessage(translate, '')).toBe('');
    expect(presentServerMessage(translate, undefined)).toBe('');
    expect(presentServerMessage(translate, '<html></html>')).toBe('');
  });

  it('the toast detail is isolated (so Arabic or English text cannot reorder its neighbours), and absent when there is no message', () => {
    expect(toastDetail(translate, 'Reconciliation not found')).toBe(FSI + 'Translated: reconciliation missing' + PDI);
    expect(toastDetail(translate, 'مرحبا')).toBe(FSI + 'مرحبا' + PDI);
    expect(toastDetail(translate, '')).toBeUndefined();
    expect(isolateForToast('')).toBeUndefined();
  });

  it('a message of any length is cut before it reaches the toast', () => {
    const detail = toastDetail(translate, 'x'.repeat(5000))!;
    expect(Array.from(detail).length).toBe(MAX_SERVER_MESSAGE + 2);                 // the text plus the two isolate characters
  });
});

describe('server-message: the translations exist', () => {
  const dig = (o: unknown, path: string[]): unknown => path.reduce<unknown>((a, k) => (a as Record<string, unknown> | undefined)?.[k], o);

  it('every known message has a real English and Arabic text', () => {
    for (const k of KNOWN_MESSAGE_KEYS) {
      for (const bundle of [en, ar]) {
        const v = dig(bundle, ['BANKING_OVERVIEW', 'SERVER_MESSAGES', k]);
        expect(typeof v === 'string' && v.trim().length > 0, `${k}`).toBe(true);
      }
    }
    const arText = String(dig(ar, ['BANKING_OVERVIEW', 'SERVER_MESSAGES', 'RECONCILIATION_NOT_FOUND']));
    expect(/[\u0600-ۿ]/.test(arText)).toBe(true);
  });
});
