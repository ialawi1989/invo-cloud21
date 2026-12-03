import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { FileReconciliationComponent } from './file-reconciliation.component';

const NOW = new Date(2026, 10, 20, 12, 0, 0).getTime();

/** The page protects itself: a direct URL must not give Run / Save when a new reconciliation could not be started. */
describe('FileReconciliationComponent: entry guard', () => {
  let latest: { list: unknown[] };
  let getReconciliationList: ReturnType<typeof vi.fn>;
  let allow: boolean;

  const make = () => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: BankingOverviewService, useValue: { getReconciliationList, getTransactions: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }), getAccountName: vi.fn().mockResolvedValue('Main') } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => allow } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconciliationComponent);
    return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  };

  /** Runs the guard the way ngOnInit does, then renders. */
  const open = async () => {
    const t = make();
    t.c.accountId.set('bank-1');
    await (t.c as unknown as { checkEntry(): Promise<void> }).checkEntry();
    t.fixture.detectChanges();
    return t;
  };
  const hasUploadStep = (el: HTMLElement) => !!el.querySelector('.fr-drop') && !!el.querySelector('input[type="file"]');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    allow = true;
    latest = { list: [] };
    getReconciliationList = vi.fn(async () => ({ ...latest, count: latest.list.length, pageCount: 1 }));
  });
  afterEach(() => vi.useRealTimers());

  it('while the check runs nothing is offered', () => {
    const { c, fixture, el } = make();
    fixture.detectChanges();
    expect(c.entry()).toBeNull();
    expect(hasUploadStep(el)).toBe(false);
  });

  it('a new reconciliation could start (nothing reconciled yet): the page works', async () => {
    const { c, el } = await open();
    expect(c.entry()).toBe('open-file-page');
    expect(hasUploadStep(el)).toBe(true);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('the latest period ended last month: the page works', async () => {
    latest = { list: [{ id: 'p1', status: 'reconciled', from: '2026-10-01', to: '2026-10-31' }] };
    const { c, el } = await open();
    expect(c.entry()).toBe('open-file-page');
    expect(hasUploadStep(el)).toBe(true);
  });

  it('a draft is in progress: a clear message with a link to the draft form, and no upload, Run or Save', async () => {
    latest = { list: [{ id: 'draft-1', status: 'in-progress', from: '2026-11-01', to: '2026-11-30' }] };
    const { c, el } = await open();
    expect(c.entry()).toBe('open-draft-form');
    expect(c.draftRoute()).toEqual(['/account/banking-overview/reconciliations', 'bank-1', 'form', 'draft-1']);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('[role="alert"] a')).not.toBeNull();
    expect(el.querySelector('[role="alert"] a')!.getAttribute('href')).toBe('/account/banking-overview/reconciliations/bank-1/form/draft-1');
    expect(hasUploadStep(el)).toBe(false);
    expect(el.querySelectorAll('button').length).toBe(0);
  });

  it('today is inside the latest reconciled period: a message, no link, no actions', async () => {
    latest = { list: [{ id: 'p1', status: 'reconciled', from: '2026-11-01', to: '2026-11-30' }] };
    const { c, el } = await open();
    expect(c.entry()).toBe('hidden');
    expect(c.draftRoute()).toBeNull();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('[role="alert"] a')).toBeNull();
    expect(hasUploadStep(el)).toBe(false);
  });

  it('without the reconciliation privilege: blocked even when a period could start', async () => {
    allow = false;
    const { c, el } = await open();
    expect(c.entry()).toBe('hidden');
    expect(hasUploadStep(el)).toBe(false);
  });

  it('the latest period cannot be read: blocked with an error message, never opened by guess', async () => {
    getReconciliationList.mockRejectedValue(new Error('network'));
    const { c, el } = await open();
    expect(c.entry()).toBe('error');
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(hasUploadStep(el)).toBe(false);
  });

  it('the guard runs when the page opens (ngOnInit), not only when called', async () => {
    const { c } = make();
    await c.ngOnInit();
    await vi.waitFor(() => expect(c.entry()).toBe('open-file-page'));
    expect(getReconciliationList).toHaveBeenCalledTimes(1);
  });

  it('asks only for the newest period', async () => {
    await open();
    expect(getReconciliationList).toHaveBeenCalledWith({ accountId: 'bank-1', page: 1, limit: 1 });
  });
});
