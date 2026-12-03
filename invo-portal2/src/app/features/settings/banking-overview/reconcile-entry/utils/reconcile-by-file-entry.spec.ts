import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ListPageComponent } from '@shared/components/list-page/components/list-page/list-page.component';
import { ListCellTemplateDirective, ListRowActionsDirective } from '@shared/components/list-page/directives/list-template.directives';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationsComponent } from '../../pages/reconciliations/reconciliations.component';
import { LatestPeriod, entryFromOverview, entryRoute, reconcileByFileEntry, resolveEntry, startNewAllowed } from './reconcile-by-file-entry';
import { LatestPeriods, loadLatestPeriod } from './latest-periods';

/** Stands in for the real list (not what is under test here): same selector and inputs, no rendering. */
@Component({ selector: 'app-list-page', standalone: true, changeDetection: ChangeDetectionStrategy.Eager,
 template: '' })
class ListPageStub {
  @Input() columns: unknown; @Input() filters: unknown; @Input() dataSource: unknown; @Input() pagination: unknown;
  @Input() search: unknown; @Input() sorting: unknown; @Input() emptyState: unknown;
  @Output() rowClicked = new EventEmitter<unknown>();
}

/** "Today" for every table below: noon on 20 Nov 2026, local time. */
const NOW = new Date(2026, 10, 20, 12, 0, 0).getTime();
const period = (over: Partial<LatestPeriod> = {}): LatestPeriod => ({ id: 'p1', status: 'reconciled', from: '2026-10-01', to: '2026-10-31', ...over });

describe('reconcileByFileEntry: one case per outcome', () => {
  it.each([
    ['no privilege, nothing reconciled yet', false, null, 'hidden'],
    ['no privilege, even with an open draft', false, period({ status: 'in-progress' }), 'hidden'],
    ['never reconciled: a new period can start', true, null, 'open-file-page'],
    ['latest reconciled period ended last month', true, period(), 'open-file-page'],
    ['latest period is in progress: reconcile inside that draft', true, period({ status: 'in-progress', to: null }), 'open-draft-form'],
    ['an in-progress period that is still inside its dates is still the draft', true, period({ status: 'in-progress', from: '2026-11-01', to: '2026-11-30' }), 'open-draft-form'],
    ['today is inside the latest reconciled period: nothing', true, period({ from: '2026-11-01', to: '2026-11-30' }), 'hidden'],
    ['a draft that cannot be opened (no id)', true, period({ status: 'in-progress', id: '' }), 'hidden'],
  ] as const)('%s', (_name, canView, latest, expected) => {
    expect(reconcileByFileEntry(canView, latest, NOW)).toBe(expected);
  });
});

describe('startNewAllowed: the date rule of "Start new reconciliation"', () => {
  const p = (from: string | null, to: string | null, status: LatestPeriod['status'] = 'reconciled') => period({ from, to, status });
  it.each([
    ['no period', null, NOW, true],
    ['in progress', p('2026-11-01', '2026-11-30', 'in-progress'), NOW, false],
    ['ended before now', p('2026-10-01', '2026-10-31'), NOW, true],
    ['now inside', p('2026-11-01', '2026-11-30'), NOW, false],
    ['now at the first instant', p('2026-11-20', '2026-11-30'), Date.parse('2026-11-20'), false],
    ['now at the last instant', p('2026-11-01', '2026-11-20'), Date.parse('2026-11-20'), false],
    ['now just before it starts', p('2026-11-21', '2026-11-30'), NOW, true],
    ['now after it ended', p('2026-11-01', '2026-11-19'), NOW, true],
    ['missing end date', p('2026-11-01', null), NOW, true],
    ['missing start date', p(null, '2026-11-30'), NOW, true],
    ['unreadable dates', p('x', 'y'), NOW, true],
    ['empty status counts as a normal period', p('2026-11-01', '2026-11-30', ''), NOW, false],
  ])('%s', (_n, latest, now, expected) => {
    expect(startNewAllowed(latest, now)).toBe(expected);
  });
});

describe('entryFromOverview / resolveEntry: the overview row decides when it can', () => {
  const row = (over: Record<string, unknown> = {}) => ({ id: 'a1', hasOpenReconciliation: false, lastReconciledTo: null as string | null, ...over });
  it.each([
    ['no privilege', row(), false, 'hidden'],
    ['never reconciled', row(), true, 'open-file-page'],
    ['reconciled up to last month', row({ lastReconciledTo: '2026-10-31' }), true, 'open-file-page'],
    ['a period that has not ended yet needs its start date', row({ lastReconciledTo: '2026-11-30' }), true, 'needs-latest'],
    ['a draft needs its id', row({ hasOpenReconciliation: true, lastReconciledTo: '2026-10-31' }), true, 'needs-latest'],
    ['a draft, never reconciled before', row({ hasOpenReconciliation: true }), true, 'needs-latest'],
    ['an unreadable end date cannot be decided', row({ lastReconciledTo: 'soon' }), true, 'needs-latest'],
  ] as const)('%s', (_n, r, canView, expected) => {
    expect(entryFromOverview(r, canView, NOW)).toBe(expected);
  });

  it('whenever the overview decides "open-file-page", the full rule agrees for ANY start date (so no look-up is needed)', () => {
    for (const lastReconciledTo of [null, '2026-10-31', '2026-11-19', '2025-01-01']) {
      const r = row({ lastReconciledTo });
      if (entryFromOverview(r, true, NOW) !== 'open-file-page') continue;
      for (const from of [null, '2000-01-01', '2026-10-01', '2026-11-19', '2026-11-20', '2030-01-01']) {
        const latest = lastReconciledTo ? period({ from, to: lastReconciledTo }) : null;
        expect(reconcileByFileEntry(true, latest, NOW)).toBe('open-file-page');
      }
    }
  });

  it('while the latest period is being fetched the answer is "pending", never a guess', () => {
    expect(resolveEntry(row({ hasOpenReconciliation: true }), true, NOW, undefined)).toBe('pending');
  });
  it('once fetched: the draft opens the draft, a running reconciled period hides', () => {
    expect(resolveEntry(row({ hasOpenReconciliation: true }), true, NOW, period({ status: 'in-progress' }))).toBe('open-draft-form');
    expect(resolveEntry(row({ lastReconciledTo: '2026-11-30' }), true, NOW, period({ from: '2026-11-01', to: '2026-11-30' }))).toBe('hidden');
    expect(resolveEntry(row({ lastReconciledTo: '2026-11-30' }), true, NOW, period({ from: '2026-11-25', to: '2026-11-30' }))).toBe('open-file-page');
  });
});

describe('entryRoute', () => {
  it('a new period goes to the file page; an open draft goes to its own form', () => {
    expect(entryRoute('open-file-page', 'acc', null)).toEqual(['/account/banking-overview/file-reconciliation', 'acc']);
    expect(entryRoute('open-draft-form', 'acc', period({ id: 'draft-7', status: 'in-progress' }))).toEqual(['/account/banking-overview/reconciliations', 'acc', 'form', 'draft-7']);
  });
  it('never invents a draft route without a period', () => {
    expect(entryRoute('open-draft-form', 'acc', null)).toEqual(['/account/banking-overview/file-reconciliation', 'acc']);
  });
});

describe('LatestPeriods: fetched only where the overview cannot decide', () => {
  const rows = [
    { id: 'never', hasOpenReconciliation: false, lastReconciledTo: null },
    { id: 'old', hasOpenReconciliation: false, lastReconciledTo: '2026-10-31' },
    { id: 'draft', hasOpenReconciliation: true, lastReconciledTo: '2026-10-31' },
    { id: 'running', hasOpenReconciliation: false, lastReconciledTo: '2026-11-30' },
  ];
  const list = (id: string) => ({ list: [{ id: `p-${id}`, status: id === 'draft' ? 'in-progress' : 'reconciled', from: '2026-11-01', to: '2026-11-30' }], count: 1, pageCount: 1 });
  let getReconciliationList: ReturnType<typeof vi.fn>;
  let store: LatestPeriods;

  beforeEach(() => {
    getReconciliationList = vi.fn(async (p: { accountId: string }) => list(p.accountId));
    store = new LatestPeriods({ getReconciliationList } as never);
  });

  it('asks for the draft and the still-running period, and for nobody else', async () => {
    await store.ensure(rows, true, NOW);
    expect(getReconciliationList.mock.calls.map(c => c[0].accountId).sort()).toEqual(['draft', 'running']);
    expect(getReconciliationList).toHaveBeenCalledWith({ accountId: 'draft', page: 1, limit: 1 });
  });

  it('turns "pending" into the final answer, and ignores a second ensure', async () => {
    expect(store.entry(rows[2], true, NOW)).toBe('pending');
    await store.ensure(rows, true, NOW);
    await store.ensure(rows, true, NOW);
    expect(getReconciliationList).toHaveBeenCalledTimes(2);
    expect(store.entry(rows[2], true, NOW)).toBe('open-draft-form');
    expect(store.route('open-draft-form', rows[2])).toEqual(['/account/banking-overview/reconciliations', 'draft', 'form', 'p-draft']);
    expect(store.entry(rows[3], true, NOW)).toBe('hidden');          // today is inside 1-30 Nov
    expect(store.entry(rows[0], true, NOW)).toBe('open-file-page');
    expect(store.entry(rows[1], true, NOW)).toBe('open-file-page');
  });

  it('two overlapping ensure calls fetch each account once', async () => {
    await Promise.all([store.ensure(rows, true, NOW), store.ensure(rows, true, NOW)]);
    expect(getReconciliationList).toHaveBeenCalledTimes(2);
  });

  it('without the privilege nothing is fetched at all', async () => {
    await store.ensure(rows, false, NOW);
    expect(getReconciliationList).not.toHaveBeenCalled();
    expect(store.entry(rows[2], false, NOW)).toBe('hidden');
  });

  it('a failed look-up leaves the row pending (no menu entry) and the next ensure retries it', async () => {
    getReconciliationList.mockRejectedValueOnce(new Error('network'));
    await store.ensure([rows[2]], true, NOW);
    expect(store.entry(rows[2], true, NOW)).toBe('pending');
    await store.ensure([rows[2]], true, NOW);
    expect(store.entry(rows[2], true, NOW)).toBe('open-draft-form');
  });

  it('an account with no period at all is "none", not "not loaded"', async () => {
    getReconciliationList.mockResolvedValue({ list: [], count: 0, pageCount: 1 });
    await store.ensure([rows[2]], true, NOW);
    expect(store.get('draft')).toBeNull();
  });

  it('invalidate forgets one account so it is fetched again', async () => {
    await store.ensure([rows[2]], true, NOW);
    store.invalidate('draft');
    expect(store.get('draft')).toBeUndefined();
    await store.ensure([rows[2]], true, NOW);
    expect(getReconciliationList).toHaveBeenCalledTimes(2);
  });

  it('loadLatestPeriod maps the newest period', async () => {
    expect(await loadLatestPeriod({ getReconciliationList } as never, 'draft')).toEqual({ id: 'p-draft', status: 'in-progress', from: '2026-11-01', to: '2026-11-30' });
  });
});

/** The new rule against the REAL `initiateDisabled` of the reconciliations screen, on the same inputs. */
describe('agrees with the existing "Start new reconciliation" rule (initiateDisabled)', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  const make = (allow = true) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: { getReconciliationList: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }), getAccountName: vi.fn().mockResolvedValue('Main') } },
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'acc' } } } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => allow } },
      ],
    });
    TestBed.overrideComponent(ReconciliationsComponent, {
      remove: { imports: [ListPageComponent, ListCellTemplateDirective, ListRowActionsDirective] },
      add: { imports: [ListPageStub] },
    });
    const fixture = TestBed.createComponent(ReconciliationsComponent);
    const c = fixture.componentInstance;
    const internals = c as unknown as { latestPeriod: { set(v: unknown): void }; currentPage: { set(v: number): void } };
    internals.currentPage.set(1);                       // the page-1 condition is UI only and does not apply to the new rule
    return { c, fixture, setLatest: (v: LatestPeriod | null) => internals.latestPeriod.set(v) };
  };

  const cases: [string, LatestPeriod | null][] = [
    ['no period', null],
    ['in progress', period({ status: 'in-progress', from: '2026-11-01', to: '2026-11-30' })],
    ['in progress, no dates', period({ status: 'in-progress', from: null, to: null })],
    ['ended last month', period({ from: '2026-10-01', to: '2026-10-31' })],
    ['ends today', period({ from: '2026-11-01', to: '2026-11-20' })],
    ['now inside', period({ from: '2026-11-01', to: '2026-11-30' })],
    ['starts in the future', period({ from: '2026-12-01', to: '2026-12-31' })],
    ['missing end', period({ from: '2026-11-01', to: null })],
    ['missing start', period({ from: null, to: '2026-11-30' })],
    ['unreadable', period({ from: 'x', to: 'y' })],
    ['empty status, inside', period({ status: '', from: '2026-11-01', to: '2026-11-30' })],
  ];

  it.each(cases)('%s', (_name, latest) => {
    const { c, setLatest } = make();
    setLatest(latest);
    expect(startNewAllowed(latest, Date.now())).toBe(!c.initiateDisabled());
  });

  it('where the rules overlap the menu entry follows it: allowed means a page or a draft, blocked means hidden', () => {
    const { c, setLatest } = make();
    for (const [, latest] of cases) {
      setLatest(latest);
      const entry = c.fileEntry();
      if (latest?.status === 'in-progress') expect(entry).toBe('open-draft-form');
      else expect(entry === 'open-file-page').toBe(!c.initiateDisabled());
    }
  });

  it('without the reconciliation privilege the list screen has no entry, whatever the period', () => {
    const { c, setLatest } = make(false);
    for (const latest of [null, period({ status: 'in-progress' }), period()]) {
      setLatest(latest);
      expect(c.fileEntry()).toBe('hidden');
    }
  });

  it('the button is on the page only when the entry is not hidden, and points at the right place', () => {
    const { c, fixture, setLatest } = make();
    c.accountId.set('acc');
    const link = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.btn-ghost');
    setLatest(null);
    fixture.detectChanges();
    expect(link()?.getAttribute('href')).toBe('/account/banking-overview/file-reconciliation/acc');
    setLatest(period({ id: 'd9', status: 'in-progress' }));
    fixture.detectChanges();
    expect(link()?.getAttribute('href')).toBe('/account/banking-overview/reconciliations/acc/form/d9');
    setLatest(period({ from: '2026-11-01', to: '2026-11-30' }));
    fixture.detectChanges();
    expect(link()).toBeNull();
  });

  it('the list screen offers the entry through the same function: route for a new period and for the draft', () => {
    const { c, setLatest } = make();
    c.accountId.set('acc');
    setLatest(null);
    expect(c.fileRoute()).toEqual(['/account/banking-overview/file-reconciliation', 'acc']);
    setLatest(period({ id: 'd9', status: 'in-progress' }));
    expect(c.fileRoute()).toEqual(['/account/banking-overview/reconciliations', 'acc', 'form', 'd9']);
    setLatest(period({ from: '2026-11-01', to: '2026-11-30' }));
    expect(c.fileEntry()).toBe('hidden');
    expect(c.fileRoute()).toEqual([]);
  });
});
