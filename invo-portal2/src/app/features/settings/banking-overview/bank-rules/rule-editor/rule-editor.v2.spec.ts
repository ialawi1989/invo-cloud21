import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { RuleLinesSnapshot } from '../utils/rule-lines';
import { PREVIEW_DELAY_MS, RuleEditorComponent } from './rule-editor.component';

const LINES: RuleLinesSnapshot = {
  subjects: [
    { description: 'POS settlement', reference: 'TRX-100', minor: 1000, side: 'debit' },
    { description: 'POS settlement', reference: 'INV-7', minor: 1000, side: 'debit' },
    { description: 'POS settlement', reference: '', minor: 1000, side: 'debit' },
    { description: 'ATM cash', reference: 'TRX-200', minor: 1000, side: 'debit' },
  ],
  notInBooks: [true, true, true, true],
};

const make = (lines: RuleLinesSnapshot = LINES) => {
  TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
  const fixture = TestBed.createComponent(RuleEditorComponent);
  fixture.componentRef.setInput('dp', 3);
  fixture.componentRef.setInput('lines', lines);
  fixture.componentRef.setInput('expenseAccounts', [{ id: 'e1', name: 'Bank charges' }]);
  fixture.detectChanges();
  const ed = fixture.componentInstance;
  ed.name.set('R');
  ed.offset.set({ id: 'e1', name: 'Bank charges' });
  fixture.detectChanges();
  return { fixture, ed, el: fixture.nativeElement as HTMLElement };
};
const waitPreview = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await new Promise(r => setTimeout(r, PREVIEW_DELAY_MS + 120));
  await fixture.whenStable();
  fixture.detectChanges();
};

describe('RuleEditorComponent: the reference condition and the word list (Phase 4B)', () => {
  it('has a reference field with its own mode toggle, after the description', () => {
    const { el } = make();
    const fields = Array.from(el.querySelectorAll('input.re-input')).map(i => i.getAttribute('name'));
    expect(fields.indexOf('text')).toBeGreaterThanOrEqual(0);
    expect(fields.indexOf('reference')).toBeGreaterThan(fields.indexOf('text'));
    expect(el.querySelectorAll('app-segmented-toggle').length).toBeGreaterThanOrEqual(4);   // description mode, reference mode, side, type
    expect(el.textContent).toContain('FORM.REFERENCE_HINT');
    expect(el.querySelector('input[name="reference"]')!.getAttribute('dir')).toBe('auto');
  });

  it('the description condition explains the word list: the delimiter, the AND, the limit', () => {
    const { el } = make();
    expect(el.textContent).toContain('FORM.WORDS_HINT');
    expect(el.textContent).toContain('FORM.WORD_COUNT');
  });

  it('the live count follows what is typed: distinct words only, empties and repeats not counted', () => {
    const { fixture, ed, el } = make();
    ed.text.set('card | fee | | Card');
    ed.refText.set('trx');
    fixture.detectChanges();
    expect(ed.descWords()).toBe(2);
    expect(ed.refWords()).toBe(1);
    expect(el.querySelector('.re-count')!.textContent).toContain('FORM.WORD_COUNT');
  });

  it('six words: the count turns into a warning and the form says too many words; five are fine', () => {
    const { fixture, ed, el } = make();
    ed.touch(ed.text, 'a1 | b2 | c3 | d4 | e5');
    fixture.detectChanges();
    expect(ed.check().errors).toEqual([]);
    expect(el.querySelector('.re-count--over')).toBeNull();
    ed.touch(ed.text, 'a1 | b2 | c3 | d4 | e5 | f6');
    fixture.detectChanges();
    expect(ed.check().errors.map(e => e.code)).toEqual(['TOO_MANY_WORDS']);
    expect(el.querySelector('.re-count--over')).not.toBeNull();
    expect(el.textContent).toContain('ERR.TOO_MANY_WORDS');
  });

  it('the word list is for "contains" only: a pattern mode shows no word hint, and | stays a pattern character', () => {
    const { fixture, ed, el } = make();
    ed.touch(ed.mode, 'pattern');
    ed.touch(ed.text, 'zain|mobily');
    fixture.detectChanges();
    expect(el.querySelectorAll('.re-count').length).toBe(1);                  // only the reference block (still "contains")
    expect(ed.check().errors).toEqual([]);
    expect(ed.check().rule!.match.text).toBe('zain|mobily');
  });

  it('a reference alone is a valid rule; neither is refused with the text error under the description', () => {
    const { fixture, ed, el } = make();
    ed.touch(ed.refText, 'TRX');
    fixture.detectChanges();
    expect(ed.check().errors).toEqual([]);
    expect(ed.check().rule!.match).toMatchObject({ text: '', reference: { mode: 'contains', text: 'TRX' } });
    ed.touch(ed.refText, '');
    fixture.detectChanges();
    expect(ed.check().rule).toBeNull();
    expect(ed.errorKeys('text')).toEqual(['BANKING_OVERVIEW.BANK_RULES.ERR.TEXT_EMPTY']);
    expect(el.textContent).toContain('ERR.TEXT_EMPTY');
  });

  it('both conditions are saved together, and the saved input carries the reference as plain data', () => {
    const { fixture, ed } = make();
    let saved: Record<string, unknown> | null = null;
    ed.save.subscribe(v => { saved = v; });
    ed.touch(ed.text, 'pos');
    ed.touch(ed.refMode, 'pattern');
    ed.touch(ed.refText, '^trx-\\d+');
    fixture.detectChanges();
    ed.submit();
    expect((saved as unknown as { match: Record<string, unknown> }).match).toMatchObject({ text: 'pos', reference: { mode: 'pattern', text: '^trx-\\d+' } });
  });

  it('a reference pattern is checked as the description pattern is: the error shows under the reference', () => {
    const { fixture, ed } = make();
    ed.touch(ed.text, 'pos');
    ed.touch(ed.refMode, 'pattern');
    ed.touch(ed.refText, '(a+)+b');
    fixture.detectChanges();
    expect(ed.check().rule).toBeNull();
    expect(ed.errorKeys('reference')).toEqual(['BANKING_OVERVIEW.BANK_RULES.ERR.PATTERN_UNSAFE']);
    expect(ed.errorKeys('text')).toEqual([]);
  });

  it('editing a rule that has a reference fills the form from it', () => {
    const { fixture, ed } = make();
    fixture.componentRef.setInput('rule', {
      id: 'x', name: 'Has ref', enabled: true,
      match: { mode: 'contains', text: 'pos | fee', reference: { mode: 'pattern', text: '^trx' }, side: 'any', minMinor: null, maxMinor: null },
      action: { type: 'expense', offsetAccount: { id: 'e1', name: 'Bank charges' }, description: null, vatTaxId: null },
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    });
    fixture.detectChanges();
    expect(ed.text()).toBe('pos | fee');
    expect(ed.refMode()).toBe('pattern');
    expect(ed.refText()).toBe('^trx');
  });

  it('the preview counts through the same matcher with the new conditions (reference included)', async () => {
    const { fixture, ed, el } = make();
    ed.touch(ed.text, 'pos');
    ed.touch(ed.refText, 'trx');
    await waitPreview(fixture);
    expect(ed.preview()).toMatchObject({ total: 4, done: true });
    expect(ed.preview()!.matches).toEqual([1]);                              // only "POS settlement" WITH a TRX reference
    expect(ed.preview()!.samples[0]).toEqual(['POS settlement']);
    expect(el.textContent).toContain('PREVIEW.RESULT');
  });

  it('a line without a reference is never counted for a reference rule', async () => {
    const { fixture, ed } = make();
    ed.touch(ed.text, '');
    ed.touch(ed.refMode, 'pattern');
    ed.touch(ed.refText, '^.+');
    await waitPreview(fixture);
    expect(ed.preview()!.matches).toEqual([3]);                              // 3 lines have a reference, the empty one does not
  });

  it('several words in the preview: all of them are needed', async () => {
    const { fixture, ed } = make();
    ed.touch(ed.text, 'pos | settlement');
    await waitPreview(fixture);
    expect(ed.preview()!.matches).toEqual([3]);
    ed.touch(ed.text, 'pos | atm');
    await waitPreview(fixture);
    expect(ed.preview()!.matches).toEqual([0]);
  });
});
