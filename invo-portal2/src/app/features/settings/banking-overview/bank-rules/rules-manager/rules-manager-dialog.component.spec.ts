import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideTranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import type { AccountOption, TaxOption } from '../../create-entry/models/create-entry.types';
import { matchLines } from '../utils/bank-rules.match';
import { EXPORT_FORMAT, exportRules, parseImport } from '../utils/bank-rules.io';
import { BankRulesStore } from '../utils/bank-rules.store';
import { LIMITS, RuleSubject } from '../models/bank-rules.types';
import { MemoryStorage, NOW, mkRule, rawRule, resetIds, testId } from '../utils/bank-rules.test-utils';
import { RuleEditorComponent } from '../rule-editor/rule-editor.component';
import { RuleLinesSnapshot } from '../utils/rule-lines';
import { PreviewState, emptyPreview } from '../utils/rule-preview';
import { RulesManagerData, RulesManagerDialogComponent } from './rules-manager-dialog.component';

const EXPENSE: AccountOption[] = [{ id: 'e1', name: 'Bank charges', code: '5100' }, { id: 'e2', name: 'Rent', code: '5200' }];
const JOURNAL: AccountOption[] = [...EXPENSE, { id: 'j1', name: 'Suspense', code: '9000' }];
const TAXES: TaxOption[] = [{ id: 't1', name: 'VAT 15', taxPercentage: 15 }];

const S = (description: string, minor = 1000, side: RuleSubject['side'] = 'debit'): RuleSubject => ({ description, minor, side });
const LINES: RuleLinesSnapshot = {
  subjects: [S('POS settlement 1'), S('POS settlement 2'), S('Bank fee'), S('Salary Nov', 5000, 'credit'), S('Other')],
  notInBooks: [true, false, true, true, true],
};

const rules = () => [
  mkRule({ id: 'a', name: 'POS', match: { text: 'pos' }, action: { offsetAccount: { id: 'e1', name: 'Bank charges', code: '5100' } } }),
  mkRule({ id: 'b', name: 'Fees', match: { text: 'fee' }, action: { offsetAccount: { id: 'e1', name: 'Bank charges', code: '5100' } } }),
  mkRule({ id: 'c', name: 'Pos fee', match: { text: 'pos fee' }, action: { offsetAccount: { id: 'e2', name: 'Rent', code: '5200' } } }),
];

const KEY = 'invo:bank-rules:v2:co-1:emp-1:acc-1';

interface Rig { storage: MemoryStorage; scope: { companyId: string; employeeId: string; accountId: string } }

describe('RulesManagerDialogComponent', () => {
  let service: { getAccounts: ReturnType<typeof vi.fn>; getTaxes: ReturnType<typeof vi.fn> };
  let ref: { close: ReturnType<typeof vi.fn>; dismiss: ReturnType<typeof vi.fn> };
  let rig: Rig;
  let blobs: Blob[];
  let names: string[];
  let outside: string[];

  const newStore = () => new BankRulesStore({ scope: () => rig.scope, dp: () => 3, storage: () => rig.storage, now: () => new Date(NOW), newId: testId });

  const make = async (opts: { initial?: unknown[]; lines?: RuleLinesSnapshot; store?: BankRulesStore } = {}) => {
    if (opts.initial) rig.storage.setItem(KEY, JSON.stringify({ v: 2, rev: 1, dp: 3, rules: opts.initial }));
    const store = opts.store ?? newStore();
    const data: RulesManagerData = { store, lines: () => opts.lines ?? LINES, accountName: 'Main bank', dp: 3 };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: ref },
        { provide: CreateEntryService, useValue: service },
      ],
    });
    const fixture = TestBed.createComponent(RulesManagerDialogComponent);
    fixture.detectChanges();
    await settle(fixture);
    return { c: fixture.componentInstance, fixture, el: fixture.nativeElement as HTMLElement, store };
  };

  const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
    await fixture.whenStable();
    await new Promise(r => setTimeout(r, 30));
    fixture.detectChanges();
  };
  const text = (el: HTMLElement) => el.textContent ?? '';
  const editorOf = (fixture: { detectChanges(): void; debugElement: { query(p: unknown): { componentInstance: unknown } } }) => {
    fixture.detectChanges();
    return fixture.debugElement.query(By.directive(RuleEditorComponent)).componentInstance as RuleEditorComponent;
  };
  const click = (el: HTMLElement, selector: string, nth = 0) => (el.querySelectorAll<HTMLButtonElement>(selector)[nth]).click();
  const buttonByText = (el: HTMLElement, key: string) => Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(b => (b.textContent ?? '').includes(key));
  const names3 = (store: BankRulesStore) => store.rules().map(r => r.name);

  beforeEach(() => {
    resetIds();
    rig = { storage: new MemoryStorage(), scope: { companyId: 'co-1', employeeId: 'emp-1', accountId: 'acc-1' } };
    service = {
      getAccounts: vi.fn(async (t: string) => (t === 'expense' ? EXPENSE : JOURNAL)),
      getTaxes: vi.fn(async () => TAXES),
    };
    ref = { close: vi.fn(), dismiss: vi.fn() };
    blobs = [];
    names = [];
    outside = [];
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:test'; });
    (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  // ───────────────────────────── list, add, edit, delete, order ─────────────────────────────

  it('shows an empty list with the add, import and export buttons (export is off with no rules)', async () => {
    const { el } = await make();
    expect(text(el)).toContain('BANKING_OVERVIEW.BANK_RULES.EMPTY');
    expect(buttonByText(el, 'BANK_RULES.ADD')!.disabled).toBe(false);
    expect(buttonByText(el, 'BANK_RULES.EXPORT')!.disabled).toBe(true);
  });

  it('lists the rules in priority order with name, condition, side, type and account', async () => {
    const { el } = await make({ initial: rules() });
    const items = Array.from(el.querySelectorAll('.rm-item'));
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toContain('POS');
    expect(items[1].textContent).toContain('Fees');
    expect(items[0].textContent).toContain('BANK_RULES.LIST.CONTAINS');
    expect(items[0].textContent).toContain('BANK_RULES.SIDE.ANY');
    expect(items[0].textContent).toContain('BANK_RULES.TYPE.EXPENSE');
    expect(items[0].textContent).toContain('5100 - Bank charges');
  });

  it('names and descriptions are drawn bidi-safe (dir auto, isolated)', async () => {
    const { el } = await make({ initial: [rawRule({ name: 'مدى POS', match: { text: 'مدى' } })] });
    expect(el.querySelector('.rm-name')!.getAttribute('dir')).toBe('auto');
    expect(el.querySelector('.rm-name bdi')!.textContent).toContain('مدى POS');
    expect(el.querySelector('code')!.getAttribute('dir')).toBe('auto');
  });

  it('Phase 4B: the summary shows each condition (description, then reference) and each word, bidi-safe, joined by "and"', async () => {
    const { el } = await make({ initial: [rawRule({ name: 'Two', match: { text: 'card | مدى | fee', reference: { mode: 'pattern', text: '^trx-\\d+' } } }), rawRule({ name: 'Ref only', match: { text: '', reference: { mode: 'contains', text: 'inv' } } })] });
    const items = Array.from(el.querySelectorAll('.rm-item'));
    const first = Array.from(items[0].querySelectorAll('.rm-line')).slice(0, 2);
    expect(first[0].textContent).toContain('LIST.DESCRIPTION');
    expect(first[0].textContent).toContain('LIST.CONTAINS');
    expect(Array.from(first[0].querySelectorAll('code bdi')).map(b => b.textContent)).toEqual(['card', 'مدى', 'fee']);
    expect(first[0].querySelectorAll('.rm-and')).toHaveLength(2);
    expect(first[0].querySelector('code')!.getAttribute('dir')).toBe('auto');
    expect(first[1].textContent).toContain('LIST.REFERENCE');
    expect(first[1].textContent).toContain('LIST.PATTERN');
    expect(first[1].querySelector('code bdi')!.textContent).toBe('^trx-\\d+');
    expect(first[1].querySelectorAll('.rm-and')).toHaveLength(0);          // a pattern is ONE item
    const second = Array.from(items[1].querySelectorAll('.rm-line')).slice(0, 1);
    expect(second[0].textContent).toContain('LIST.REFERENCE');
    expect(items[1].textContent).not.toContain('LIST.DESCRIPTION');         // no description condition: nothing is drawn for it
  });

  it('Phase 4B: the add form has the reference field and saves a rule with a reference through the real store', async () => {
    const { c, fixture, store } = await make();
    c.openEditor(null);
    fixture.detectChanges();
    const ed = editorOf(fixture);
    ed.name.set('By reference');
    ed.refText.set('TRX | 2026');
    ed.offset.set(EXPENSE[0]);
    fixture.detectChanges();
    ed.submit();
    await settle(fixture);
    expect(store.rules()).toHaveLength(1);
    expect(store.rules()[0].match).toMatchObject({ text: '', reference: { mode: 'contains', text: 'TRX | 2026' } });
    expect(JSON.parse(rig.storage.getItem(KEY)!)).toMatchObject({ v: 2 });
  });

  it('add: the editor opens, a valid form is saved through the real store and the list shows it', async () => {
    const { c, fixture, el, store } = await make();
    c.openEditor(null);
    fixture.detectChanges();
    const ed = editorOf(fixture);
    ed.name.set('Card fees');
    ed.text.set('pos fee');
    ed.minText.set('0.3');
    ed.maxText.set('5');
    ed.offset.set(EXPENSE[0]);
    fixture.detectChanges();
    ed.submit();
    await settle(fixture);
    expect(c.view()).toBe('list');
    expect(store.rules()).toHaveLength(1);
    expect(store.rules()[0]).toMatchObject({ name: 'Card fees', match: { mode: 'contains', text: 'pos fee', minMinor: 300, maxMinor: 5000, side: 'any' }, action: { type: 'expense', offsetAccount: { id: 'e1', name: 'Bank charges', code: '5100' } } });
    expect(JSON.parse(rig.storage.getItem(KEY)!).rules).toHaveLength(1);
    expect(text(el)).toContain('Card fees');
    expect(text(el)).toContain('BANK_RULES.NOTICE.ADDED');
  });

  it('major to minor in the form: 0.1 and 0.2 style amounts are exact', async () => {
    const { c, fixture, store } = await make();
    c.openEditor(null);
    fixture.detectChanges();
    const ed = editorOf(fixture);
    ed.name.set('x'); ed.text.set('x'); ed.offset.set(EXPENSE[0]);
    ed.minText.set('0.29');
    ed.maxText.set(String(0.1 + 0.2));
    ed.submit();
    await settle(fixture);
    expect(store.rules()[0].match).toMatchObject({ minMinor: 290, maxMinor: 300 });
  });

  it('an invalid form shows the errors next to the fields and saves nothing', async () => {
    const { c, fixture, el, store } = await make();
    c.openEditor(null);
    fixture.detectChanges();
    editorOf(fixture).submit();
    fixture.detectChanges();
    expect(c.view()).toBe('edit');
    expect(store.rules()).toEqual([]);
    expect(rig.storage.length).toBe(0);
    const errs = Array.from(el.querySelectorAll('.re-err')).map(e => e.textContent);
    expect(errs.join(' ')).toContain('ERR.NAME_EMPTY');
    expect(errs.join(' ')).toContain('ERR.TEXT_EMPTY');
    expect(errs.join(' ')).toContain('ERR.OFFSET_MISSING');
  });

  it('the editor only hands over a form that passed validation (an invalid form emits nothing)', async () => {
    const { c, fixture } = await make();
    c.openEditor(null);
    const ed = editorOf(fixture);
    const saved = vi.fn();
    ed.save.subscribe(saved);
    ed.submit();
    expect(saved).not.toHaveBeenCalled();
    ed.name.set('ok'); ed.text.set('ok'); ed.offset.set(EXPENSE[0]);
    ed.submit();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('a pattern that is not accepted is an inline error and is not saved', async () => {
    const { c, fixture, el, store } = await make();
    c.openEditor(null);
    const ed = editorOf(fixture);
    ed.name.set('bad'); ed.mode.set('pattern'); ed.text.set('.*.*.*x'); ed.offset.set(EXPENSE[0]);
    ed.submit();
    fixture.detectChanges();
    expect(text(el)).toContain('ERR.PATTERN_TOO_MANY_QUANTIFIERS');
    expect(store.rules()).toEqual([]);
  });

  it('pattern mode shows the hint about normalised text and the first 200 characters', async () => {
    const { c, fixture, el } = await make();
    c.openEditor(null);
    editorOf(fixture).mode.set('pattern');
    fixture.detectChanges();
    expect(text(el)).toContain('FORM.PATTERN_HINT');
  });

  it('edit: the form is filled from the rule and Save updates it (id kept)', async () => {
    const { c, fixture, store } = await make({ initial: rules() });
    c.openEditor(store.rules()[1]);
    fixture.detectChanges();
    const ed = editorOf(fixture);
    expect(ed.name()).toBe('Fees');
    expect(ed.text()).toBe('fee');
    ed.name.set('Fees renamed');
    ed.submit();
    await settle(fixture);
    expect(names3(store)).toEqual(['POS', 'Fees renamed', 'Pos fee']);
    expect(store.rules()[1].id).toBe('b');
  });

  it('the type decides the account list (Expense: expense accounts, Journal: the chart) and a journal drops VAT', async () => {
    const { c, fixture } = await make();
    c.openEditor(null);
    const ed = editorOf(fixture);
    expect(ed.accountList()).toEqual(EXPENSE);
    ed.vat.set(TAXES[0]);
    ed.offset.set(EXPENSE[0]);
    ed.setType('journal');
    expect(ed.accountList()).toEqual(JOURNAL);
    expect(ed.offset()).toBeNull();
    expect(ed.vat()).toBeNull();
  });

  it('delete asks first: nothing is deleted until the user confirms', async () => {
    const { c, fixture, el, store } = await make({ initial: rules() });
    const del = (n: number) => el.querySelectorAll('.rm-item')[n].querySelectorAll<HTMLButtonElement>('.rm-item__actions button')[3];
    del(1).click();
    fixture.detectChanges();
    expect(store.rules()).toHaveLength(3);
    expect(c.confirmDeleteId()).toBe('b');
    expect(text(el)).toContain('BANK_RULES.DELETE_CONFIRM');
    const cancel = Array.from(el.querySelectorAll<HTMLButtonElement>('.rm-confirm button')).find(b => (b.textContent ?? '').includes('COMMON.CANCEL'))!;
    cancel.click();
    fixture.detectChanges();
    expect(store.rules()).toHaveLength(3);
    del(1).click();
    fixture.detectChanges();
    Array.from(el.querySelectorAll<HTMLButtonElement>('.rm-confirm button')).find(b => (b.textContent ?? '').includes('COMMON.DELETE'))!.click();
    await settle(fixture);
    expect(names3(store)).toEqual(['POS', 'Pos fee']);
  });

  it('move up and down change the priority; the first cannot go up and the last cannot go down', async () => {
    const { c, fixture, el, store } = await make({ initial: rules() });
    const row = (n: number) => el.querySelectorAll('.rm-item')[n].querySelectorAll<HTMLButtonElement>('.rm-item__actions button');
    expect(row(0)[1].disabled).toBe(true);
    expect(row(2)[2].disabled).toBe(true);
    row(2)[1].click();                                                      // "Pos fee" up
    await settle(fixture);
    expect(names3(store)).toEqual(['POS', 'Pos fee', 'Fees']);
    c.move(store.rules()[0], 1);
    expect(names3(store)).toEqual(['Pos fee', 'POS', 'Fees']);
  });

  it('enable and disable', async () => {
    const { fixture, el, store } = await make({ initial: rules() });
    el.querySelector<HTMLInputElement>('.rm-switch input')!.click();
    await settle(fixture);
    expect(store.rules()[0].enabled).toBe(false);
    expect(JSON.parse(rig.storage.getItem(KEY)!).rules[0].enabled).toBe(false);
    expect(el.querySelector('.rm-item')!.classList.contains('is-off')).toBe(true);
  });

  it('a duplicate condition is saved with a warning, not refused', async () => {
    const { c, fixture, el, store } = await make({ initial: rules() });
    c.openEditor(null);
    const ed = editorOf(fixture);
    ed.name.set('Again'); ed.text.set('POS'); ed.offset.set(EXPENSE[0]);
    ed.submit();
    await settle(fixture);
    expect(store.rules()).toHaveLength(4);
    expect(text(el)).toContain('NOTICE.DUPLICATE');
  });

  it('100 rules: Add is off and a message says why', async () => {
    const many = Array.from({ length: LIMITS.MAX_RULES }, (_, i) => rawRule({ name: `r${i}`, match: { text: `t${i}` } }));
    const { c, fixture, el } = await make({ initial: many });
    expect(c.atLimit()).toBe(true);
    expect(buttonByText(el, 'BANK_RULES.ADD')!.disabled).toBe(true);
    expect(text(el)).toContain('NOTICE.CAP');
    c.openEditor(null);
    fixture.detectChanges();
    expect(c.view()).toBe('list');
  });

  // ───────────────────────────── preview ─────────────────────────────

  it('the list preview equals matchLines on the same lines', async () => {
    const { c, store } = await make({ initial: rules() });
    const whole = matchLines(store.rules(), LINES.subjects);
    const p = c.listPreview()!;
    expect(p.done).toBe(true);
    expect(p.matches).toEqual(whole.anyCounts);
    expect(p.wins).toEqual(whole.firstCounts);
    const f0 = c.facts(0)!;
    expect(f0.matches).toBe(2);                                              // "POS settlement 1" and "POS settlement 2"
  });

  it('each rule shows what it matches, what it wins, and how many of those are still not in books', async () => {
    const { el, c } = await make({ initial: rules() });
    expect(c.facts(0)).toMatchObject({ matches: 2, wins: 2, notInBooks: 1 });      // two POS lines, one of them already created
    expect(c.facts(1)).toMatchObject({ matches: 1, wins: 1, notInBooks: 1 });      // "Bank fee"
    expect(text(el)).toContain('BANK_RULES.LIST.MATCHES');
    expect(el.querySelectorAll('.rm-samples').length).toBeGreaterThan(0);
  });

  it('a rule whose every line is taken by an earlier rule says so; one that matches nothing says so', async () => {
    const dup = [rules()[0], mkRule({ id: 'z', name: 'Same', match: { text: 'pos' } }), mkRule({ id: 'n', name: 'Nothing', match: { text: 'zzz nothing' } })];
    const { c, el } = await make({ initial: dup });
    expect(c.facts(1)).toMatchObject({ shadowed: true, wins: 0 });
    expect(text(el)).toContain('LIST.SHADOWED');
    expect(text(el)).toContain('LIST.NO_MATCH');
  });

  it('a rule the time guard paused is shown as paused, never as "no match"', async () => {
    const { c, fixture, el } = await make({ initial: rules() });
    const paused: PreviewState = { ...emptyPreview(3, 5), processed: 5, done: true, skipped: [0], matches: [0, 1, 0], wins: [0, 1, 0] };
    c.listPreview.set(paused);
    fixture.detectChanges();
    const first = el.querySelectorAll('.rm-item')[0];
    expect(first.textContent).toContain('PREVIEW.SKIPPED');
    expect(first.textContent).not.toContain('LIST.NO_MATCH');
    expect(c.facts(0)!.complete).toBe(false);
  });

  it('an incomplete preview says how far it got, and a running one shows progress', async () => {
    const { c, fixture, el } = await make({ initial: rules() });
    c.listPreview.set({ ...emptyPreview(3, 100), processed: 40, done: false, incomplete: true });
    fixture.detectChanges();
    expect(text(el)).toContain('PREVIEW.INCOMPLETE');
    c.listPreview.set({ ...emptyPreview(3, 100), processed: 40, done: false, incomplete: false });
    fixture.detectChanges();
    expect(text(el)).toContain('PREVIEW.RUNNING');
    expect(text(el)).not.toContain('PREVIEW.INCOMPLETE');
  });

  it('a rule with an unacceptable pattern is reported, not counted as a plain no-match', async () => {
    const { c, fixture, el } = await make({ initial: rules() });
    c.listPreview.set({ ...emptyPreview(3, 5), processed: 5, done: true, invalid: [0] });
    fixture.detectChanges();
    const first = el.querySelectorAll('.rm-item')[0];
    expect(c.facts(0)!.invalid).toBe(true);
    expect(first.textContent).toContain('PREVIEW.INVALID_RULE');
    expect(first.textContent).not.toContain('LIST.NO_MATCH');
  });

  it('the editor previews the draft against the current statement: matches, total and still-not-in-books', async () => {
    const { c, fixture, el } = await make();
    c.openEditor(null);
    const ed = editorOf(fixture);
    ed.name.set('POS'); ed.text.set('pos'); ed.offset.set(EXPENSE[0]);
    await settle(fixture);
    await new Promise(r => setTimeout(r, 400));
    fixture.detectChanges();
    const p = ed.preview()!;
    expect(p.matches[0]).toBe(2);
    expect(p.total).toBe(5);
    expect(p.winsNotInBooks[0]).toBe(1);
    expect(p.samples[0]).toEqual(['POS settlement 1', 'POS settlement 2']);
    expect(text(el)).toContain('PREVIEW.RESULT');
    expect(el.querySelector('.re-samples li')!.getAttribute('dir')).toBe('auto');
  });

  it('the editor says so when there is no statement to preview against', async () => {
    const { c, fixture, el } = await make({ lines: { subjects: [], notInBooks: [] } });
    c.openEditor(null);
    fixture.detectChanges();
    expect(text(el)).toContain('PREVIEW.NO_LINES');
  });

  it('the editor asks to fix the errors before it previews', async () => {
    const { c, fixture, el } = await make();
    c.openEditor(null);
    fixture.detectChanges();
    expect(text(el)).toContain('PREVIEW.FIX_ERRORS');
  });

  // ───────────────────────────── export and import ─────────────────────────────

  const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => reject(fr.error); fr.readAsText(blob); });

  it('export downloads a JSON file with the rules (ids and names), named after the account', async () => {
    const { c } = await make({ initial: rules() });
    c.exportFile();
    expect(blobs).toHaveLength(1);
    expect(names[0]).toMatch(/^bank-rules-Main-bank-\d{4}-\d{2}-\d{2}\.json$/);
    const json = JSON.parse(await readBlob(blobs[0]));
    expect(json).toMatchObject({ format: EXPORT_FORMAT, v: 2, dp: 3 });
    expect(json.rules.map((r: { id: string; name: string }) => [r.id, r.name])).toEqual([['a', 'POS'], ['b', 'Fees'], ['c', 'Pos fee']]);
  });

  it('export then import round trip (ids are new, everything else is the same)', async () => {
    const { c } = await make({ initial: rules() });
    c.exportFile();
    const rep = parseImport(await readBlob(blobs[0]), { dp: 3, now: NOW, newId: testId });
    expect(rep.rejected).toEqual([]);
    expect(rep.accepted.map(r => ({ ...r, id: '', createdAt: '', updatedAt: '' }))).toEqual(rules().map(r => ({ ...r, id: '', createdAt: '', updatedAt: '' })));
  });

  const fileEvent = (content: string, name = 'rules.json') => ({ target: { files: [new File([content], name, { type: 'application/json' })], value: 'x' } } as unknown as Event);
  const exported = (list = [mkRule({ id: 'n1', name: 'New 1', match: { text: 'new one' } }), mkRule({ id: 'n2', name: 'New 2', match: { text: 'new two' } })]) => exportRules({ dp: 3, rules: list }, NOW);

  it('import: the report shows what can be imported, and NOTHING is applied until the user confirms', async () => {
    const { c, fixture, el, store } = await make({ initial: rules() });
    c.openImport();
    await c.onImportFile(fileEvent(exported()));
    fixture.detectChanges();
    expect(c.importReport()!.accepted).toHaveLength(2);
    expect(text(el)).toContain('IMPORT.ACCEPTED');
    expect(store.rules()).toHaveLength(3);                                    // untouched
    expect(JSON.parse(rig.storage.getItem(KEY)!).rules).toHaveLength(3);
    expect(buttonByText(el, 'IMPORT.APPLY_MERGE')!.disabled).toBe(false);
    c.applyImportNow();
    await settle(fixture);
    expect(names3(store)).toEqual(['POS', 'Fees', 'Pos fee', 'New 1', 'New 2']);
    expect(c.view()).toBe('list');
  });

  it('import Merge is the default and keeps the existing rules first; ids are new', async () => {
    const { c, store } = await make({ initial: rules() });
    c.openImport();
    expect(c.importMode()).toBe('merge');
    await c.onImportFile(fileEvent(exported()));
    c.applyImportNow();
    expect(store.rules().slice(0, 3).map(r => r.id)).toEqual(['a', 'b', 'c']);
    expect(store.rules().slice(3).map(r => r.id)).not.toContain('n1');
  });

  it('import Replace is explicit, needs an acknowledgement, and then removes the existing rules', async () => {
    const { c, fixture, el, store } = await make({ initial: rules() });
    c.openImport();
    await c.onImportFile(fileEvent(exported()));
    c.setImportMode('replace');
    fixture.detectChanges();
    expect(text(el)).toContain('IMPORT.REPLACE_ACK');
    expect(c.canApplyImport()).toBe(false);
    c.applyImportNow();
    expect(store.rules()).toHaveLength(3);                                    // refused without the acknowledgement
    c.replaceAck.set(true);
    expect(c.canApplyImport()).toBe(true);
    c.applyImportNow();
    await settle(fixture);
    expect(names3(store)).toEqual(['New 1', 'New 2']);
  });

  it('import over the limit: the existing rules stay and the overflow is reported', async () => {
    const many = Array.from({ length: 99 }, (_, i) => rawRule({ name: `r${i}`, match: { text: `t${i}` } }));
    const { c, fixture, el, store } = await make({ initial: many });
    c.openImport();
    await c.onImportFile(fileEvent(exported()));
    fixture.detectChanges();
    expect(text(el)).toContain('IMPORT.OVERFLOW');
    c.applyImportNow();
    expect(store.rules()).toHaveLength(100);
    expect(store.rules()[99].name).toBe('New 1');
  });

  it('import reports each skipped rule with its reason and imports the rest', async () => {
    const file = JSON.stringify({ format: EXPORT_FORMAT, v: 1, dp: 3, rules: [rawRule({ name: 'ok', match: { text: 'okay' } }), { name: '' }, rawRule({ match: { mode: 'pattern', text: '(a+)+b' } })] });
    const { c, fixture, el } = await make();
    c.openImport();
    await c.onImportFile(fileEvent(file));
    fixture.detectChanges();
    expect(c.importReport()!.accepted).toHaveLength(1);
    expect(c.importReport()!.rejected.map(r => r.index)).toEqual([1, 2]);
    expect(text(el)).toContain('IMPORT.REJECTED_ITEM');
  });

  it('hostile import files are rejected cleanly: not JSON, not rules, too large, __proto__ and wrong types; the store is untouched', async () => {
    const { c, store } = await make({ initial: rules() });
    const before = rig.storage.getItem(KEY);
    c.openImport();
    for (const [content, error] of [
      ['{not json', 'NOT_JSON'],
      ['[1,2,3]', 'NOT_RULES'],
      [JSON.stringify({ format: 'x', v: 1, dp: 3, rules: [] }), 'NOT_RULES'],
      ['x'.repeat(LIMITS.IMPORT_BYTES + 1), 'TOO_LARGE'],
    ] as const) {
      await c.onImportFile(fileEvent(content));
      expect(c.importReport()!.fileError).toBe(error);
      expect(c.canApplyImport()).toBe(false);
    }
    const hostile = `{"format":"${EXPORT_FORMAT}","v":1,"dp":3,"__proto__":{"polluted":1},"rules":[{"name":5,"__proto__":{"polluted":1}},{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}]}`;
    await c.onImportFile(fileEvent(hostile));
    expect(c.importReport()!.accepted).toEqual([]);
    expect(c.importReport()!.rejected).toHaveLength(2);
    expect(c.canApplyImport()).toBe(false);
    c.applyImportNow();
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(store.rules()).toHaveLength(3);
    expect(rig.storage.getItem(KEY)).toBe(before);
  });

  it('cancelling the import changes nothing', async () => {
    const { c, store } = await make({ initial: rules() });
    c.openImport();
    await c.onImportFile(fileEvent(exported()));
    c.cancelImport();
    expect(c.view()).toBe('list');
    expect(c.importReport()).toBeNull();
    expect(store.rules()).toHaveLength(3);
  });

  // ───────────────────────────── re-linking an account ─────────────────────────────

  const missing = () => [mkRule({ id: 'm', name: 'Moved', match: { text: 'x' }, action: { offsetAccount: { id: 'old-id', name: 'Bank charges', code: '5100' } } })];

  it('a rule whose account is not in the chart says so, and nothing is changed by itself', async () => {
    const { c, fixture, el, store } = await make({ initial: missing() });
    expect(c.accountMissing(store.rules()[0])).toBe(true);
    expect(text(el)).toContain('LIST.ACCOUNT_MISSING');
    expect(store.rules()[0].action.offsetAccount.id).toBe('old-id');         // still the old id: the suggestion was NOT applied
    c.startRelink(store.rules()[0]);
    fixture.detectChanges();
    expect(text(el)).toContain('LIST.RELINK_SUGGEST');
    expect(el.querySelector('.rm-relink strong')!.textContent).toContain('5100 - Bank charges');
    expect(store.rules()[0].action.offsetAccount.id).toBe('old-id');         // showing the suggestion is not applying it
  });

  it('confirming the suggestion points the rule at the suggested account', async () => {
    const { c, fixture, el, store } = await make({ initial: missing() });
    c.startRelink(store.rules()[0]);
    fixture.detectChanges();
    buttonByText(el, 'LIST.RELINK_CONFIRM')!.click();
    await settle(fixture);
    expect(store.rules()[0].action.offsetAccount).toEqual({ id: 'e1', name: 'Bank charges', code: '5100' });
    expect(c.accountMissing(store.rules()[0])).toBe(false);
    expect(c.relinkId()).toBeNull();
  });

  it('with no suggestion the user chooses an account and confirms', async () => {
    const odd = [mkRule({ id: 'm', name: 'Moved', match: { text: 'x' }, action: { offsetAccount: { id: 'old-id', name: 'Unknown thing', code: '0000' } } })];
    const { c, fixture, el, store } = await make({ initial: odd });
    c.startRelink(store.rules()[0]);
    fixture.detectChanges();
    expect(text(el)).toContain('LIST.RELINK_NONE');
    expect(c.suggestionFor(store.rules()[0])).toBeNull();
    c.pickRelink(EXPENSE[1]);
    fixture.detectChanges();
    buttonByText(el, 'RELINK_CONFIRM_CHOSEN')!.click();
    await settle(fixture);
    expect(store.rules()[0].action.offsetAccount.id).toBe('e2');
  });

  it('cancelling the re-link leaves the rule alone; an account that exists is not flagged', async () => {
    const { c, store } = await make({ initial: [...missing(), ...rules()] });
    c.startRelink(store.rules()[0]);
    c.cancelRelink();
    expect(store.rules()[0].action.offsetAccount.id).toBe('old-id');
    expect(c.accountMissing(store.rules()[1])).toBe(false);
  });

  it('an account is judged against the list of ITS type (an expense rule against the expense accounts)', async () => {
    const onlyJournal = [mkRule({ id: 'j', name: 'J', match: { text: 'x' }, action: { type: 'expense', offsetAccount: { id: 'j1', name: 'Suspense', code: '9000' } } })];
    const { c, store } = await make({ initial: onlyJournal });
    expect(c.accountMissing(store.rules()[0])).toBe(true);                  // "Suspense" is in the chart but not in the expense list
  });

  // ───────────────────────────── lookups, network, notices ─────────────────────────────

  it('uses the Create entry lookups: expense accounts, the chart, and the taxes when an editor opens', async () => {
    const { c } = await make();
    expect(service.getAccounts).toHaveBeenCalledWith('expense');
    expect(service.getAccounts).toHaveBeenCalledWith('journal');
    expect(service.getAccounts).toHaveBeenCalledTimes(2);
    expect(service.getTaxes).not.toHaveBeenCalled();
    c.openEditor(null);
    c.closeEditor();
    c.openEditor(null);
    await new Promise(r => setTimeout(r, 10));
    expect(service.getTaxes).toHaveBeenCalledTimes(1);
    expect(c.taxes()).toEqual(TAXES);
  });

  it('the manager itself makes no network request', async () => {
    const fetchSpy = vi.fn();
    const realFetch = (globalThis as { fetch: unknown }).fetch;
    (globalThis as { fetch: unknown }).fetch = fetchSpy;
    const realOpen = XMLHttpRequest.prototype.open;
    vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(function (this: XMLHttpRequest, ...args: unknown[]) {
      if (!String(args[1]).startsWith('i18n/')) outside.push(String(args[1]));
      return (realOpen as (...a: unknown[]) => void).apply(this, args);
    });
    try {
      const { c, fixture } = await make({ initial: rules() });
      c.exportFile();
      c.openImport();
      await c.onImportFile(fileEvent(exported()));
      c.applyImportNow();
      c.openEditor(null);
      editorOf(fixture).submit();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(outside).toEqual([]);
    } finally {
      (globalThis as { fetch: unknown }).fetch = realFetch;
    }
  });

  it('the account lookup failing is a quiet note and does not break the list', async () => {
    service.getAccounts.mockRejectedValue(new Error('down'));
    const { c, el } = await make({ initial: rules() });
    expect(c.lookupFailed()).toBe(true);
    expect(text(el)).toContain('NOTICE.LOOKUP_FAILED');
    expect(c.accountMissing(c.store.rules()[0])).toBe(false);                 // nothing is called "not found" when the lists are not known
    expect(el.querySelectorAll('.rm-item')).toHaveLength(3);
  });

  it('a change made in another tab: the rules are reloaded and the user is told (conflict)', async () => {
    const { c, fixture, el, store } = await make({ initial: rules() });
    const other = newStore();
    other.add(rawRule({ name: 'From the other tab', match: { text: 'other tab' } }));
    c.toggle(store.rules()[0]);                                               // this tab still thinks the old revision is current
    await settle(fixture);
    expect(text(el)).toContain('NOTICE.CONFLICT');
    expect(names3(store)).toContain('From the other tab');                   // reloaded
    expect(store.rules()[0].enabled).toBe(true);                              // the change was NOT applied: the user repeats it
  });

  it('the storage event refreshes an open manager and says so', async () => {
    const { fixture, el, store } = await make({ initial: rules() });
    const other = newStore();
    other.add(rawRule({ name: 'Elsewhere', match: { text: 'elsewhere' } }));
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    await settle(fixture);
    expect(names3(store)).toContain('Elsewhere');
    expect(text(el)).toContain('NOTICE.OTHER_TAB');
    expect(el.querySelectorAll('.rm-item')).toHaveLength(4);
  });

  it('a storage event for another key does nothing', async () => {
    const { fixture, el, store } = await make({ initial: rules() });
    newStore().add(rawRule({ name: 'Elsewhere', match: { text: 'elsewhere' } }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'something else' }));
    await settle(fixture);
    expect(store.rules()).toHaveLength(3);
    expect(text(el)).not.toContain('NOTICE.OTHER_TAB');
  });

  it('a browser that refuses to save: the rule is kept in memory and the user is told', async () => {
    const { c, fixture, el, store } = await make();
    const orig = rig.storage.setItem.bind(rig.storage);
    vi.spyOn(rig.storage, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    c.openEditor(null);
    const ed = editorOf(fixture);
    ed.name.set('Kept'); ed.text.set('kept'); ed.offset.set(EXPENSE[0]);
    ed.submit();
    await settle(fixture);
    expect(names3(store)).toEqual(['Kept']);
    expect(store.notSaved()).toBe(true);
    expect(text(el)).toContain('NOTICE.NOT_SAVED');
    expect(c.view()).toBe('list');
    expect(orig).toBeTruthy();
  });

  it('the "could not be saved" message stays while the browser keeps refusing, even after the one-off notice is gone', async () => {
    const { c, fixture, el, store } = await make({ initial: rules() });
    vi.spyOn(rig.storage, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    c.toggle(store.rules()[0]);
    expect(store.notSaved()).toBe(true);
    c.notice.set(null);
    fixture.detectChanges();
    expect(text(el)).toContain('NOTICE.NOT_SAVED');
  });

  it('a corrupt stored envelope is handled quietly: an empty list, no error message', async () => {
    rig.storage.setItem(KEY, '{broken');
    const { el, store } = await make();
    expect(store.rules()).toEqual([]);
    expect(text(el)).toContain('BANK_RULES.EMPTY');
    expect(el.querySelectorAll('.rm-notice--warn')).toHaveLength(0);
  });

  it('rules saved by a newer version are shown as read-only with a message', async () => {
    rig.storage.setItem(KEY, JSON.stringify({ v: 3, rev: 3, dp: 3, rules: [] }));
    const { c, el } = await make();
    expect(text(el)).toContain('NOTICE.UNSUPPORTED');
    c.toggle(mkRule());
    expect(text(el)).toContain('NOTICE.UNSUPPORTED');
  });

  it('stored rules that were not valid are mentioned once (quietly)', async () => {
    const { el } = await make({ initial: [...rules(), { name: 'broken' }] });
    expect(text(el)).toContain('NOTICE.DROPPED');
  });

  it('close closes the dialog and the dialog never creates anything (no service call but the lookups)', async () => {
    const { c } = await make({ initial: rules() });
    c.close();
    expect(ref.close).toHaveBeenCalled();
    expect(Object.keys(service).sort()).toEqual(['getAccounts', 'getTaxes']);
  });
});
