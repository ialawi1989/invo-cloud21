import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { parseGenericCsv } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { parseMt940 } from '../../pages/file-reconciliation/utils/file-reconciliation-mt940';
import { FileReconcileModalComponent } from './file-reconcile-modal.component';

const ledger = (id: string, ref: string, debit: number, credit: number, date: string): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: ref, transactionDetails: '', date,
  Debit: debit, Credit: credit, reconcile: false, reconciliationId: null,
} as ReconciliationTransaction);

// One statement Credit (money into the bank) per row. Dates are dd/mm/yyyy in the statement.
const PROVEN = ['Date,Description,Reference,Debit,Credit', '13/11/2026,From Ali,,,9.250', '05/11/2026,From Sara,,,4.000'].join('\n');   // 13/11 proves day first
const AMBIGUOUS = ['Date,Description,Reference,Debit,Credit', '05/11/2026,From Sara,R-5,,4.000'].join('\n');                              // 5 Nov or 11 May

// The books: a payment on 5 Nov, a decoy with the SAME amount on 11 May (what a month-first misreading would hit), and one on 13 Nov.
const BOOKS = [
  ledger('nov13', 'X-13', 9.25, 0, '2026-11-13'),
  ledger('nov5', 'X-5', 4, 0, '2026-11-05'),
  ledger('may11', 'X-11', 4, 0, '2026-05-11'),
];

const MT940 = [':20:STMT1', ':25:BH00BBKU00100000332607', ':28C:1/1', ':60F:C261101BHD100,000', ':61:2611051105C4,000NTRFREF1//B1', ':86:Payment', ':62F:C261130BHD104,000'].join('\n');

describe('FileReconcileModalComponent: Date order', () => {
  const VIEW = 'reconciliationSecurity.actions.view.access';
  let granted: string[];

  const make = async (csv: string | null, options: { book?: ReconciliationTransaction[]; from?: string; to?: string } = {}) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: options.book ?? BOOKS, accountId: 'bank-1', from: options.from ?? '2026-01-01', to: options.to ?? '2026-12-31', onEntryCreated: vi.fn() } },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: (k: string) => granted.includes(k) } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconcileModalComponent);
    const c = fixture.componentInstance;
    if (csv) c.applyFile(parseGenericCsv(csv), 'statement.csv');
    c.dateWindow.set(0);
    c.amountTol.set(0);
    c.method.set('amount-date');
    c.resultTab.set('notInBooks');
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };

  beforeEach(() => { granted = [VIEW]; });

  describe('Auto, with proof in the column: a dd/mm CSV matches the right ledger day', () => {
    it('both statement dates match their own ledger rows, not the 11 May decoy', async () => {
      const { c } = await make(PROVEN);
      expect(c.dateModel.info()).toMatchObject({ order: 'dmy', needsChoice: false });
      const r = c.result()!;
      expect(r.matched.map(m => m.file2['Date']).sort()).toEqual(['2026-11-05', '2026-11-13']);
      expect(r.unmatchedFile1).toHaveLength(0);
      expect(r.unmatchedFile2.map(x => x['Date'])).toEqual(['2026-05-11']);          // the decoy stays unmatched
    });

    it('the engine receives yyyy-MM-dd for the statement side', async () => {
      const { c } = await make(PROVEN);
      expect(c.result()!.matched.map(m => m.file1['Date']).sort()).toEqual(['2026-11-05', '2026-11-13']);
    });

    it('an ISO statement is untouched and never asks', async () => {
      const { c } = await make(['Date,Description,Reference,Debit,Credit', '2026-11-05,From Sara,,,4.000'].join('\n'));
      expect(c.dateModel.blocked()).toBe(false);
      expect(c.result()!.matched.map(m => m.file2['Date'])).toEqual(['2026-11-05']);
    });
  });

  describe('fully ambiguous column', () => {
    it('with no choice, amount + date matching is off and the warning shows', async () => {
      const { c, el } = await make(AMBIGUOUS);
      expect(c.dateModel.blocked()).toBe(true);
      expect(c.canMatch()).toBe(false);
      expect(c.result()).toBeNull();
      expect(el.querySelector('app-date-order-control [role=alert]')?.textContent).toContain('BANKING_OVERVIEW.DATE_ORDER.NEEDS_CHOICE');
    });

    it('Day first matches the 5 Nov ledger row', async () => {
      const { c } = await make(AMBIGUOUS);
      c.dateModel.setChoice('dmy');
      expect(c.canMatch()).toBe(true);
      expect(c.result()!.matched.map(m => m.file2['Date'])).toEqual(['2026-11-05']);
    });

    it('Month first matches the 11 May ledger row instead', async () => {
      const { c } = await make(AMBIGUOUS);
      c.dateModel.setChoice('mdy');
      expect(c.result()!.matched.map(m => m.file2['Date'])).toEqual(['2026-05-11']);
    });

    it('a manual choice overrides what Auto inferred', async () => {
      const { c } = await make(PROVEN);
      expect(c.result()!.matched.map(m => m.file2['Date']).sort()).toEqual(['2026-11-05', '2026-11-13']);
      c.dateModel.setChoice('mdy');                                                  // 13/11 can only be day first, so it stays Nov 13
      expect(c.result()!.matched.map(m => m.file2['Date']).sort()).toEqual(['2026-05-11', '2026-11-13']);
    });
  });

  describe('reference matching is unaffected', () => {
    const withRef = ['Date,Description,Reference,Debit,Credit', '05/11/2026,From Sara,X-5,,4.000'].join('\n');
    it('the Reference method still matches while the date order is undecided', async () => {
      const { c } = await make(withRef);
      c.method.set('reference');
      expect(c.dateModel.blocked()).toBe(true);
      expect(c.canMatch()).toBe(true);
      expect(c.result()!.matched.map(m => m.file2['Reference'])).toEqual(['X-5']);
    });
    it('Try both falls back to reference only while undecided, and adds amount + date after a choice', async () => {
      const { c } = await make(['Date,Description,Reference,Debit,Credit', '05/11/2026,By ref,X-5,,4.000', '05/11/2026,By amount,,,4.000'].join('\n'));
      c.method.set('both');
      expect(c.canMatch()).toBe(true);
      expect(c.result()!.matched).toHaveLength(1);                                    // reference only
      c.dateModel.setChoice('mdy');
      expect(c.result()!.matched).toHaveLength(2);                                    // the amount + date match (11 May) joins in
    });
    it('without a reference column, an undecided column leaves nothing to match with', async () => {
      const { c } = await make(AMBIGUOUS.replace('R-5', ''));
      c.refCol.set(null);
      c.method.set('both');
      expect(c.canMatch()).toBe(false);
    });
  });

  describe('MT940', () => {
    it('hides the control and never blocks (fixed YYMMDD)', async () => {
      const { c, fixture, el } = await make(null);
      c.applyFile(parseMt940(MT940), 'stmt.sta');
      fixture.detectChanges();
      expect(c.dateModel.info().hidden).toBe(true);
      expect(c.dateModel.blocked()).toBe(false);
      expect(el.querySelector('app-date-order-control .doc')).toBeNull();
    });
  });

  describe('the same value feeds Create entry', () => {
    it('a line\'s date follows the chosen order (no second question)', async () => {
      const { c } = await make(AMBIGUOUS, { book: [] });
      granted = [VIEW];
      c.dateModel.setChoice('dmy');
      const flow = c.flow;
      // no add privilege in this test: the flow may be absent, so read the shared decision directly as well
      expect(c.dateModel.info().order).toBe('dmy');
      if (flow) expect(flow.view()[0].line.date).toBe('2026-11-05');
      c.dateModel.setChoice('mdy');
      expect(c.dateModel.info().order).toBe('mdy');
      if (flow) expect(flow.view()[0].line.date).toBe('2026-05-11');
    });

    it('with the add privilege the line carries the chosen reading', async () => {
      granted = [VIEW, 'expenseSecurity.actions.add.access'];
      const { c } = await make(AMBIGUOUS, { book: [] });
      expect(c.flow).not.toBeNull();
      c.dateModel.setChoice('dmy');
      expect(c.flow!.view()[0].line.date).toBe('2026-11-05');
      c.dateModel.setChoice('mdy');
      expect(c.flow!.view()[0].line.date).toBe('2026-05-11');
    });

    it('and the line is not created with a guessed date while the order is undecided (nothing is shown to create)', async () => {
      granted = [VIEW, 'expenseSecurity.actions.add.access'];
      const { c } = await make(AMBIGUOUS, { book: [] });
      expect(c.result()).toBeNull();
      expect(c.flow!.view()).toEqual([]);
    });
  });

  describe('unreadable cells', () => {
    it('stay as written, are counted, and the warning says so', async () => {
      const { c, el, fixture } = await make(['Date,Description,Reference,Debit,Credit', '13/11/2026,From Ali,,,9.250', 'Total,,,,'].join('\n'));
      expect(c.dateModel.fix().unreadable).toBe(1);
      c.setupOpen.set(true);                                   // the mapping folds away once there is a result; open it
      fixture.detectChanges();
      expect(el.querySelector('app-date-order-control')?.textContent).toContain('BANKING_OVERVIEW.DATE_ORDER.UNREADABLE');
    });
  });
});
