import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect, vi } from 'vitest';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { BankRulesStore } from './bank-rules/utils/bank-rules.store';
import { MemoryStorage, NOW, mkRule, testId } from './bank-rules/utils/bank-rules.test-utils';
import { RuleEditorComponent } from './bank-rules/rule-editor/rule-editor.component';
import { RuleBulkMenuComponent } from './bank-rules/rule-menu/rule-bulk-menu.component';
import { emptyPreview } from './bank-rules/utils/rule-preview';
import { RulesManagerData, RulesManagerDialogComponent } from './bank-rules/rules-manager/rules-manager-dialog.component';
import { CreateEntryService } from './create-entry/services/create-entry.service';
import { MatchOverlayBarComponent } from './match-overlay/match-overlay-bar/match-overlay-bar.component';
import { MatchRowActionComponent } from './match-overlay/match-row-action/match-row-action.component';
import { MatchSuggestionsComponent } from './match-overlay/match-suggestions/match-suggestions.component';

// Phase 4C-FIX: pure counts are shown without decimals (the company has 3 by default).
const ONE_K = 1234;   // reads "1,234", never "1,234.000"

/** Echo texts, so a test reads exactly what was put into each placeholder. */
const ECHO = {
  BANKING_OVERVIEW: {
    BANK_RULES: {
      PREVIEW: { RESULT: 'result {{matches}}|{{total}}|{{notInBooks}};', RUNNING: 'running {{done}}|{{total}};', INCOMPLETE: 'incomplete {{done}}|{{total}};' },
      LIST: { MATCHES: 'matches {{matches}}|{{wins}}|{{notInBooks}};', ALSO_LATER: 'later {{count}};' },
      NOTICE: { DROPPED: 'dropped {{count}};' },
      IMPORT: { ACCEPTED: 'accepted {{count}};', REJECTED: 'rejected {{count}};', RESULT: 'resulting {{count}};', OVERFLOW: 'overflow {{count}};', DUPLICATES: 'duplicates {{count}};', REPLACE_ACK: 'replace {{count}};' },
      OFFER: { PAUSED: 'paused {{count}};', CHECKING: 'checking {{done}}|{{total}};' },
    },
  },
};

const setup = (providers: unknown[] = []) => {
  TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' }), ...(providers as never[])] });
  const t = TestBed.inject(TranslateService);
  t.setTranslation('en', ECHO);
  t.use('en');
};
const noDecimals = (text: string) => expect(text).not.toMatch(/\d\.0+/);

describe('counts have no decimals: rules manager', () => {
  const make = async () => {
    const storage = new MemoryStorage();
    const rule = mkRule({ id: 'a', name: 'A', match: { text: 'pos' } });
    storage.setItem('invo:bank-rules:v2:co:emp:acc', JSON.stringify({ v: 2, rev: 1, dp: 3, rules: [rule, { junk: true }] }));
    const store = new BankRulesStore({ scope: () => ({ companyId: 'co', employeeId: 'emp', accountId: 'acc' }), dp: () => 3, storage: () => storage, now: () => new Date(NOW), newId: testId });
    const data: RulesManagerData = { store, lines: () => ({ subjects: [{ description: 'pos', minor: 1, side: 'debit' }], notInBooks: [true] }), dp: 3 };
    setup([
      { provide: MODAL_DATA, useValue: data }, { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
      { provide: CreateEntryService, useValue: { getAccounts: vi.fn(async () => []), getTaxes: vi.fn(async () => []) } },
    ]);
    const fixture = TestBed.createComponent(RulesManagerDialogComponent);
    fixture.detectChanges();
    await new Promise(r => setTimeout(r, 30));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { c: fixture.componentInstance, fixture, el, text: () => { fixture.detectChanges(); return el.textContent ?? ''; } };
  };

  it('dropped, matches / acts on / still not in books, also matched by later rules', async () => {
    const m = await make();
    expect(m.text()).toContain('dropped 1;');
    m.c.listPreview.set({ ...emptyPreview(1, ONE_K), processed: ONE_K, done: true, matches: [ONE_K], wins: [1000], winsNotInBooks: [7], alsoLater: [ONE_K] });
    expect(m.text()).toContain('matches 1,234|1,000|7;');
    expect(m.text()).toContain('later 1,234;');
  });

  it('progress while running and when it stopped early', async () => {
    const m = await make();
    m.c.listPreview.set({ ...emptyPreview(1, 5000), processed: ONE_K, done: false });
    expect(m.text()).toContain('running 1,234|5,000;');
    m.c.listPreview.set({ ...emptyPreview(1, 5000), processed: ONE_K, done: false, incomplete: true });
    expect(m.text()).toContain('incomplete 1,234|5,000;');
  });

  it('the import report: accepted, rejected, resulting, overflow, duplicates and the replace confirmation', async () => {
    const m = await make();
    m.c.openImport();
    const rule = mkRule({ id: 'a', name: 'A', match: { text: 'pos' } });
    const accepted = Array.from({ length: 101 }, (_, i) => ({ ...rule, id: `n${i}` }));   // over the cap, and all alike
    m.c.importReport.set({ accepted, rejected: [{ index: 0, issues: [] }, { index: 1, issues: [] }], rescaled: false, fileError: null });
    const t = m.text();
    expect(t).toContain('accepted 101;');
    expect(t).toContain('rejected 2;');
    expect(t).toContain('resulting 100;');
    expect(t).toMatch(/overflow \d+;/);
    expect(t).toMatch(/duplicates \d+;/);
    m.c.setImportMode('replace');
    expect(m.text()).toContain('replace 1;');
  });
});

describe('counts have no decimals: rule editor preview', () => {
  it('matches of total, still not in books, progress and stopped early', () => {
    setup();
    const fixture = TestBed.createComponent(RuleEditorComponent);
    fixture.componentRef.setInput('dp', 3);
    fixture.componentRef.setInput('lines', { subjects: [{ description: 'pos', minor: 1, side: 'debit' }], notInBooks: [true] });
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.name.set('n'); c.text.set('pos'); c.offset.set({ id: 'e1', name: 'Bank' });
    const text = () => { fixture.detectChanges(); return (fixture.nativeElement as HTMLElement).querySelector('.re-preview')!.textContent ?? ''; };
    text();
    expect(c.check().rule).toBeTruthy();
    c.preview.set({ ...emptyPreview(1, 5000), processed: ONE_K, done: false, matches: [ONE_K], winsNotInBooks: [7] });
    expect(text()).toContain('result 1,234|5,000|7;');
    expect(text()).toContain('running 1,234|5,000;');
    c.preview.set({ ...emptyPreview(1, 5000), processed: ONE_K, done: false, incomplete: true });
    expect(text()).toContain('incomplete 1,234|5,000;');
    noDecimals(text());
  });
});

describe('counts have no decimals: "Create all from rule" menu', () => {
  it('the lines per rule, the paused rules and the checking progress', () => {
    setup();
    const rule = mkRule({ id: 'a', name: 'POS' });
    const offers = {
      groups: signal([{ rule, index: 0, rowIds: Array.from({ length: ONE_K }, (_, i) => `${i}`) }]),
      pausedRules: signal([rule, rule]),
      state: signal({ incomplete: true, processed: ONE_K, total: 5000 }),
    };
    const fixture = TestBed.createComponent(RuleBulkMenuComponent);
    fixture.componentRef.setInput('offers', offers);
    fixture.componentRef.setInput('flow', { busy: () => false });
    fixture.detectChanges();
    expect(fixture.componentInstance.items()[0].label).toBe('POS (1,234)');
    const t = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(t).toContain('paused 2;');
    expect(t).toContain('checking 1,234|5,000;');
  });
});

describe('counts have no decimals: match overlay', () => {
  it('the bar: manual, vetoed, dismissed, dropped, fee and mismatched counts', () => {
    setup();
    const info = { idle: false, groups: [], manualGroups: 11, vetoed: 12, dismissed: 13, stale: 14, feeGroups: 15, mismatched: ONE_K, unsigned: false };
    const fixture = TestBed.createComponent(MatchOverlayBarComponent);
    fixture.componentRef.setInput('overlay', { info: () => info });
    fixture.componentRef.setInput('result', {});
    fixture.detectChanges();
    const t = ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
    for (const part of ['11 BANKING', '12 BANKING', '13 BANKING', '14 BANKING', '15 BANKING', '1,234 BANKING']) expect(t).toContain(part);
    noDecimals(t);
  });

  for (const shape of ['1:n', 'n:1'] as const) {
    it(`the ${shape} badge of a matched row`, () => {
      setup([{ provide: ModalService, useValue: { open: vi.fn() } }]);
      const group = { id: 'g', shape, origin: 'manual', ledger: [1, 2, 3], statement: [1, 2, 3, 4], difference: 0, sideMismatch: false, taggedElsewhere: false };
      const fixture = TestBed.createComponent(MatchRowActionComponent);
      fixture.componentRef.setInput('overlay', { info: () => ({ idle: false }), groupOf: () => group });
      fixture.componentRef.setInput('result', {});
      fixture.componentRef.setInput('row', {});
      fixture.componentRef.setInput('mode', 'matched');
      fixture.componentRef.setInput('pair', {});
      fixture.detectChanges();
      const t = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(t).toMatch(shape === '1:n' ? /SHAPE_ONE_TO_MANY\s+3(?!\.)/ : /SHAPE_MANY_TO_ONE\s+4(?!\.)/);
      noDecimals(t);
    });
  }

  it('the "Suggested groups (N)" heading', () => {
    setup();
    const suggestions = [{ id: 's', shape: '1:n', spreadDays: 0, statement: [], ledger: [], statementSide: 'credit', ledgerSide: 'debit', statementTotal: 0, ledgerTotal: 0, difference: 0 }];
    const fixture = TestBed.createComponent(MatchSuggestionsComponent);
    fixture.componentRef.setInput('overlay', { info: () => ({ idle: false }), suggestions: () => ({ suggestions, truncated: {} }), afterDecimal: 3 });
    fixture.componentRef.setInput('result', {});
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('.msg-title')).nativeElement.textContent).toContain('(1)');
  });
});
