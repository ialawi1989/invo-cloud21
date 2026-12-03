import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import type { StatementLine } from '../../create-entry/models/create-entry.types';
import type { CsvRow } from '../../match-overlay/models/match-overlay.types';
import { BankRulesStore } from '../utils/bank-rules.store';
import { MemoryStorage, NOW, mkRule, resetIds, testId } from '../utils/bank-rules.test-utils';
import { RuleEditorComponent } from '../rule-editor/rule-editor.component';
import { RuleLinesSnapshot, collectRuleLines, sameSnapshot } from '../utils/rule-lines';
import { LINES_DEBOUNCE_MS, RulesManagerData, RulesManagerDialogComponent } from './rules-manager-dialog.component';

// Phase 4C: the lines change while the manager is open.
const KEY = 'invo:bank-rules:v2:co-1:emp-1:acc-1';
const line = (description: string): StatementLine => ({ key: description, date: '2026-11-05', amount: 10, direction: 'out', reference: '', description });
const row = (d: string): CsvRow => ({ d });
const POS1 = row('pos 1'), POS2 = row('pos 2'), POS3 = row('pos 3'), OTHER = row('other');

describe('RulesManagerDialogComponent: preview refresh', () => {
  /** The host's state: what a new file, a Date order change or a match change rewrite. */
  const file = signal<CsvRow[]>([]);
  const matched = signal<CsvRow[]>([]);
  const created = signal<ReadonlySet<CsvRow>>(new Set());
  const dateOrder = signal<'DMY' | 'MDY'>('DMY');
  let reads: number;

  const hostLines = (): RuleLinesSnapshot => {
    reads++;
    const order = dateOrder();
    // As in the hosts, a Date order change re-runs the matching; here MDY matches the first row.
    const done = order === 'MDY' ? file().slice(0, 1) : matched();
    return collectRuleLines({
      result: { matched: done.map(file1 => ({ file1 })), unmatchedFile1: file().filter(r => !done.includes(r)) },
      notInBooksRows: new Set(file().filter(r => !done.includes(r) && !created().has(r))),
      toLine: r => line((r as unknown as { d: string }).d), dp: 3,
    });
  };

  beforeEach(() => {
    resetIds();
    reads = 0;
    file.set([POS1, OTHER]); matched.set([]); created.set(new Set()); dateOrder.set('DMY');
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });

  const make = async () => {
    const storage = new MemoryStorage();
    storage.setItem(KEY, JSON.stringify({ v: 2, rev: 1, dp: 3, rules: [mkRule({ id: 'a', name: 'POS', match: { text: 'pos' } })] }));
    const store = new BankRulesStore({ scope: () => ({ companyId: 'co-1', employeeId: 'emp-1', accountId: 'acc-1' }), dp: () => 3, storage: () => storage, now: () => new Date(NOW), newId: testId });
    const data: RulesManagerData = { store, lines: hostLines, dp: 3 };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: CreateEntryService, useValue: { getAccounts: vi.fn(async () => []), getTaxes: vi.fn(async () => []) } },
      ],
    });
    const fixture = TestBed.createComponent(RulesManagerDialogComponent);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async (ms = 0) => { fixture.detectChanges(); await vi.advanceTimersByTimeAsync(ms); fixture.detectChanges(); };
    await settle(10);
    const c = fixture.componentInstance;
    return { c, fixture, el, settle, text: () => el.textContent ?? '' };
  };
  const matches = (c: RulesManagerDialogComponent) => c.facts(0)?.matches ?? null;

  const triggers: [string, () => void, number][] = [
    ['a new file', () => file.set([POS1, POS2, POS3]), 3],
    ['a Date order change that changes the matching', () => dateOrder.set('MDY'), 1],
    ['a match result change', () => matched.set([POS1]), 1],
    ['a line that got its entry created', () => created.set(new Set([POS1])), 1],
  ];
  for (const [name, change, expected] of triggers) {
    it(`${name}: stale and "updating" at once, no old counts, then the new counts`, async () => {
      const m = await make();
      expect(matches(m.c)).toBe(1);
      const before = m.c.snapshot();
      change();
      await m.settle();
      expect(m.c.stale()).toBe(true);
      expect(m.c.facts(0)).toBeNull();
      expect(m.text()).toContain('PREVIEW.UPDATING');
      expect(m.text()).not.toContain('LIST.MATCHES');
      expect(m.el.querySelector('.rm-samples')).toBeNull();
      expect(m.c.snapshot()).toBe(before);                                  // not restarted yet
      await m.settle(LINES_DEBOUNCE_MS);
      expect(m.c.stale()).toBe(false);
      expect(m.text()).not.toContain('PREVIEW.UPDATING');
      expect(matches(m.c)).toBe(expected);
      expect(sameSnapshot(m.c.snapshot(), hostLines())).toBe(true);
      expect(m.text()).toContain('LIST.MATCHES');
    });
  }

  it('rapid changes are gathered into one run, 300 ms after the last', async () => {
    expect(LINES_DEBOUNCE_MS).toBe(300);
    const m = await make();
    const set = vi.spyOn(m.c.snapshot, 'set');
    for (const rows of [[POS1], [POS1, POS2], [POS1, POS2, POS3]]) {
      file.set(rows);
      await m.settle(200);
      expect(m.c.stale()).toBe(true);
      expect(m.c.facts(0)).toBeNull();
    }
    expect(set).not.toHaveBeenCalled();
    await m.settle(99);
    expect(set).not.toHaveBeenCalled();
    await m.settle(1);
    expect(set).toHaveBeenCalledTimes(1);
    expect(matches(m.c)).toBe(3);
    await m.settle(5000);
    expect(set).toHaveBeenCalledTimes(1);                                   // no loop
  });

  it('a re-publication with the same lines does nothing', async () => {
    const m = await make();
    const set = vi.spyOn(m.c.snapshot, 'set');
    file.set([...file()]);
    await m.settle();
    expect(m.c.stale()).toBe(false);
    expect(matches(m.c)).toBe(1);
    await m.settle(1000);
    expect(set).not.toHaveBeenCalled();
    const settled = reads;
    await m.settle(5000);
    expect(reads).toBe(settled);                                            // nothing keeps reading or restarting
  });

  it('lines that go back within the wait: no restart, the counts return', async () => {
    const m = await make();
    const set = vi.spyOn(m.c.snapshot, 'set');
    file.set([POS1, POS2]);
    await m.settle(100);
    expect(m.c.stale()).toBe(true);
    file.set([POS1, OTHER]);
    await m.settle(1000);
    expect(m.c.stale()).toBe(false);
    expect(matches(m.c)).toBe(1);
    expect(set).not.toHaveBeenCalled();
  });

  it('the lines go away: updating, then "no lines"', async () => {
    const m = await make();
    file.set([]);
    await m.settle();
    expect(m.text()).toContain('PREVIEW.UPDATING');
    expect(m.text()).not.toContain('PREVIEW.NO_LINES');
    await m.settle(LINES_DEBOUNCE_MS);
    expect(m.text()).toContain('PREVIEW.NO_LINES');
    expect(m.c.facts(0)).toBeNull();
  });

  it('the editor preview also shows "updating" instead of old counts, then the new ones', async () => {
    const m = await make();
    m.c.openEditor(null);
    await m.settle(10);
    const ed = m.fixture.debugElement.query(By.directive(RuleEditorComponent)).componentInstance as RuleEditorComponent;
    ed.name.set('x'); ed.text.set('pos'); ed.offset.set({ id: 'e1', name: 'Bank charges', code: '5100' });
    await m.settle(1000);
    expect(m.text()).toContain('PREVIEW.RESULT');
    expect(ed.preview()!.matches[0]).toBe(1);
    file.set([POS1, POS2]);
    await m.settle();
    expect(m.text()).toContain('PREVIEW.UPDATING');
    expect(m.text()).not.toContain('PREVIEW.RESULT');
    await m.settle(LINES_DEBOUNCE_MS);                                      // the lines reach the editor
    expect(m.text()).not.toContain('PREVIEW.RESULT');                       // its old result is gone, not shown for the new lines
    await m.settle(1000);                                                   // its own preview delay
    expect(m.text()).not.toContain('PREVIEW.UPDATING');
    expect(ed.preview()!.matches[0]).toBe(2);
  });

  it('closing while a refresh is waiting cancels it', async () => {
    const m = await make();
    const set = vi.spyOn(m.c.snapshot, 'set');
    file.set([POS1, POS2]);
    await m.settle();
    m.fixture.destroy();
    await vi.advanceTimersByTimeAsync(1000);
    expect(set).not.toHaveBeenCalled();
  });
});

describe('sameSnapshot', () => {
  const base = (): RuleLinesSnapshot => ({ subjects: [{ description: 'a', reference: 'r', minor: 1, side: 'debit' }], notInBooks: [true] });
  it('sees a change in every field a rule or the preview reads', () => {
    expect(sameSnapshot(base(), base())).toBe(true);
    const changes: ((s: RuleLinesSnapshot) => void)[] = [
      s => { s.subjects[0].description = 'b'; }, s => { s.subjects[0].reference = 'x'; }, s => { s.subjects[0].minor = 2; },
      s => { s.subjects[0].side = 'credit'; }, s => { s.notInBooks[0] = false; }, s => { s.subjects.push(s.subjects[0]); },
    ];
    for (const change of changes) { const other = base(); change(other); expect(sameSnapshot(base(), other)).toBe(false); }
  });
});
