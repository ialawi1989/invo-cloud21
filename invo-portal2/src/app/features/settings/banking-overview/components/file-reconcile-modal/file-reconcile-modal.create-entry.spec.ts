import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { CheckContext, CreateOutcome } from '../../create-entry/models/create-entry.types';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { parseGenericCsv } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { FileReconcileModalComponent, FileReconcileModalData } from './file-reconcile-modal.component';

const books = (id: string, ref: string, debit: number, credit: number, date: string): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: ref, transactionDetails: '', date,
  Debit: debit, Credit: credit, reconcile: false, reconciliationId: null,
} as ReconciliationTransaction);

const CSV = [
  'Date,Description,Reference,Debit,Credit',
  '2026-11-10,Card payment,R-1,,9.250',           // matches the book row by reference
  '2026-11-11,Bank charges,,1.500,',              // not in the books: a statement debit (money out)
].join('\n');

const real = { id: 'exp-9', reference: 'Expense', referenceId: null, referenceNumber: 'R9', Debit: 0, Credit: 1.5, date: '2026-11-11', reconcile: false } as ReconciliationTransaction;
const ctx: CheckContext = { type: 'expense', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-11', amount: 1.5, direction: 'out', reference: 'R9' };

describe('FileReconcileModalComponent: Create entry on the Not in books tab', () => {
  let outcomes: Array<CreateOutcome | null>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let onEntryCreated: ReturnType<typeof vi.fn>;
  let allow: boolean;

  const make = async (data: Partial<FileReconcileModalData> = {}) => {
    const close = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: [books('a', 'R-1', 9.25, 0, '2026-11-10')], accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', onEntryCreated, ...data } },
        { provide: MODAL_REF, useValue: { close, dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => allow } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconcileModalComponent);
    const c = fixture.componentInstance;
    c.applyFile(parseGenericCsv(CSV), 'statement.csv');
    c.resultTab.set('notInBooks');
    fixture.detectChanges();
    return { c, fixture, close, el: fixture.nativeElement as HTMLElement };
  };

  beforeEach(() => {
    outcomes = [];
    allow = true;
    onEntryCreated = vi.fn();
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcomes.shift()) }));
  });

  it('offers no Create entry without an account (the existing behaviour)', async () => {
    const { c, el } = await make({ accountId: undefined });
    expect(c.flow).toBeNull();
    expect(el.querySelector('app-create-entry-cell')).toBeNull();
  });

  it('offers none when the user may not add an expense or a journal', async () => {
    allow = false;
    const { c } = await make();
    expect(c.flow).toBeNull();
  });

  it('shows a Create entry button on each Not in books line', async () => {
    const { c, el } = await make();
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
    expect(el.querySelectorAll('app-create-entry-cell button')).toHaveLength(1);
  });

  it('opens the dialog for the line, restricted to the form period and not dismissable by accident', async () => {
    outcomes.push(null);
    const { c } = await make();
    await c.flow!.createOne(c.flow!.view()[0]);
    const [, cfg] = modalOpen.mock.calls[0];
    expect(cfg.closeable).toBe(false);
    expect(cfg.closeOnBackdrop).toBe(false);
    expect(cfg.data).toMatchObject({
      accountId: 'bank-1', period: { from: '2026-11-01', to: '2026-11-30' },
      line: { date: '2026-11-11', amount: 1.5, direction: 'out' },
    });
  });

  it('created: the form gets the REAL row, the line stays listed with a Created badge and no button, totals unchanged', async () => {
    const { c, fixture, el } = await make();
    const before = JSON.stringify(c.tiles());
    outcomes.push({ kind: 'created', id: 'exp-9', row: real });
    await c.flow!.createOne(c.flow!.view()[0]);
    fixture.detectChanges();

    expect(onEntryCreated).toHaveBeenCalledTimes(1);
    expect(onEntryCreated).toHaveBeenCalledWith(real);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);              // not removed
    expect(JSON.stringify(c.tiles())).toBe(before);                  // tile totals unchanged
    expect(c.flow!.createdCount()).toBe(1);                          // "created: N"
    expect(el.querySelector('app-create-entry-cell .cec-badge--ok')).not.toBeNull();
    expect(el.querySelector('app-create-entry-cell button')).toBeNull();
    expect(el.querySelector('app-create-entry-bar')?.textContent).toContain('BANKING_OVERVIEW.CREATE_ENTRY.BAR.CREATED');
  });

  it('no in-modal re-matching: the results stay as they were', async () => {
    const { c } = await make();
    const matched = c.result()!.matched.length;
    outcomes.push({ kind: 'created', id: 'exp-9', row: real });
    await c.flow!.createOne(c.flow!.view()[0]);
    expect(c.result()!.matched).toHaveLength(matched);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
    expect(c.result()!.unmatchedFile2).toHaveLength(0);
  });

  it('created but not found: the line is locked with the returned id and nothing is handed to the form', async () => {
    const { c, fixture, el } = await make();
    outcomes.push({ kind: 'not-found', id: 'exp-9', ctx });
    await c.flow!.createOne(c.flow!.view()[0]);
    fixture.detectChanges();
    expect(onEntryCreated).not.toHaveBeenCalled();
    expect(el.querySelector('app-create-entry-cell button')).toBeNull();
    expect(el.querySelector('app-create-entry-cell .cec-badge--warn')).not.toBeNull();
  });

  it('unknown: no create button, only Check ledger', async () => {
    const { c, fixture, el } = await make();
    outcomes.push({ kind: 'unknown', ctx });
    await c.flow!.createOne(c.flow!.view()[0]);
    fixture.detectChanges();
    expect(onEntryCreated).not.toHaveBeenCalled();
    const buttons = Array.from(el.querySelectorAll('app-create-entry-cell button')).map(b => b.textContent ?? '');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toContain('CHECK_LEDGER');
  });

  it('Apply still returns only the ticked matched ids (a created row is not part of it)', async () => {
    const { c, close } = await make();
    outcomes.push({ kind: 'created', id: 'exp-9', row: real });
    await c.flow!.createOne(c.flow!.view()[0]);
    c.apply();
    expect(close).toHaveBeenCalledWith(['a']);
  });
});
