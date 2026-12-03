import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { BankAccountOverviewRow } from '../../services/banking-overview.types';
import { BankingOverviewComponent } from './banking-overview.component';

const NOW = new Date(2026, 10, 20, 12, 0, 0).getTime();
const FILE_LABEL = 'BANKING_OVERVIEW.RECONCILIATIONS.RECONCILE_BY_FILE';

const acc = (id: string, over: Partial<BankAccountOverviewRow> = {}): BankAccountOverviewRow => ({
  id, name: id, type: 'Bank', balance: 0, transactionCount: 0, lastTransactionDate: null, lastReconciledTo: null, hasOpenReconciliation: false, ...over,
});

describe('Banking Overview list: the "Reconcile by file" menu entry', () => {
  let navigate: ReturnType<typeof vi.fn>;
  let getReconciliationList: ReturnType<typeof vi.fn>;
  let allow: boolean;

  const accounts = [
    acc('never'),
    acc('old', { lastReconciledTo: '2026-10-31' }),
    acc('draft', { hasOpenReconciliation: true, lastReconciledTo: '2026-10-31' }),
    acc('running', { lastReconciledTo: '2026-11-30' }),
  ];

  const make = async () => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: { getBankingOverview: vi.fn().mockResolvedValue(accounts), getReconciliationList } },
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
        { provide: PrivilegeService, useValue: { check: () => allow } },
      ],
    });
    const c = TestBed.createComponent(BankingOverviewComponent).componentInstance;
    await c.loadAccounts({ page: 1, limit: 25, searchTerm: '', filter: {} } as never);
    await vi.waitFor(() => expect(getReconciliationList).toHaveBeenCalled());
    await new Promise(r => setTimeout(r));
    return c;
  };
  const fileItem = (c: BankingOverviewComponent, id: string) => c.rowMenuItems(accounts.find(a => a.id === id)!).find(i => i.label === FILE_LABEL);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    navigate = vi.fn();
    allow = true;
    getReconciliationList = vi.fn(async (p: { accountId: string }) => ({
      list: [p.accountId === 'draft'
        ? { id: 'draft-1', status: 'in-progress', from: '2026-11-01', to: null }
        : { id: 'p-running', status: 'reconciled', from: '2026-11-01', to: '2026-11-30' }],
      count: 1, pageCount: 1,
    }));
  });
  afterEach(() => vi.useRealTimers());

  it('a never-reconciled account and one reconciled up to last month open the file page', async () => {
    const c = await make();
    fileItem(c, 'never')!.click!();
    expect(navigate).toHaveBeenLastCalledWith(['/account/banking-overview/file-reconciliation', 'never']);
    fileItem(c, 'old')!.click!();
    expect(navigate).toHaveBeenLastCalledWith(['/account/banking-overview/file-reconciliation', 'old']);
  });

  it('an account with a draft in progress opens THAT draft, never a second period', async () => {
    const c = await make();
    fileItem(c, 'draft')!.click!();
    expect(navigate).toHaveBeenLastCalledWith(['/account/banking-overview/reconciliations', 'draft', 'form', 'draft-1']);
  });

  it('an account whose latest reconciled period still includes today has no entry', async () => {
    const c = await make();
    expect(fileItem(c, 'running')).toBeUndefined();
  });

  it('without the reconciliation privilege no account has the entry, and nothing is looked up', async () => {
    allow = false;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: { getBankingOverview: vi.fn().mockResolvedValue(accounts), getReconciliationList } },
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
        { provide: PrivilegeService, useValue: { check: () => false } },
      ],
    });
    const c = TestBed.createComponent(BankingOverviewComponent).componentInstance;
    await c.loadAccounts({ page: 1, limit: 25, searchTerm: '', filter: {} } as never);
    await new Promise(r => setTimeout(r));
    expect(accounts.every(a => !fileItem(c, a.id))).toBe(true);
    expect(getReconciliationList).not.toHaveBeenCalled();
  });

  it('only the accounts the overview cannot decide are looked up (the draft and the running period)', async () => {
    await make();
    expect(getReconciliationList.mock.calls.map(c => c[0].accountId).sort()).toEqual(['draft', 'running']);
  });

  it('the other menu entries are unchanged', async () => {
    const c = await make();
    const labels = c.rowMenuItems(accounts[3]).map(i => i.label);
    expect(labels).toEqual(['BANKING_OVERVIEW.LIST.VIEW_TRANSACTIONS', 'BANKING_OVERVIEW.LIST.RECONCILIATIONS']);
  });
});
