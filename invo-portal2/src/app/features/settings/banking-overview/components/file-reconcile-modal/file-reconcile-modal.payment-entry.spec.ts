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

// One line in the books, one money-out line (statement Debit) and one money-in line (statement Credit) that are not.
const CSV = [
  'Date,Description,Reference,Debit,Credit',
  '2026-11-10,Card payment,R-1,,9.250',
  '2026-11-11,Supplier transfer,R-2,80.000,',
  '2026-11-12,Customer transfer,R-3,,100.000',
].join('\n');

const VIEW = 'reconciliationSecurity.actions.view.access';
const CUSTOMER = 'invoicePaymentsSecurity.actions.add.access';
const SUPPLIER = 'billingPaymentsSecurity.actions.add.access';
const EXPENSE = 'expenseSecurity.actions.add.access';

const real = { id: 'bp-4', reference: 'Billing Payment', referenceId: 'bp-4', referenceNumber: 'R-2', Debit: 0, Credit: 80, date: '2026-11-11', reconcile: false } as ReconciliationTransaction;
const ctx: CheckContext = { type: 'supplier-payment', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-11', amount: 80, direction: 'out', reference: 'R-2' };

describe('FileReconcileModalComponent: Record payment on the Not in books tab', () => {
  let outcomes: Array<CreateOutcome | null>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let onEntryCreated: ReturnType<typeof vi.fn>;
  let granted: string[];

  const make = async (data: Partial<FileReconcileModalData> = {}) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: [books('a', 'R-1', 9.25, 0, '2026-11-10')], accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', onEntryCreated, ...data } },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: (k: string) => granted.includes(k) } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconcileModalComponent);
    const c = fixture.componentInstance;
    c.applyFile(parseGenericCsv(CSV), 'statement.csv');
    c.resultTab.set('notInBooks');
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const payButtons = (el: HTMLElement) => el.querySelectorAll('app-payment-entry-cell button').length;
  const createButtons = (el: HTMLElement) => el.querySelectorAll('app-create-entry-cell button').length;

  beforeEach(() => {
    outcomes = [];
    granted = [VIEW, CUSTOMER, SUPPLIER];
    onEntryCreated = vi.fn();
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcomes.shift()) }));
  });

  it('a user with only payment privileges still gets the flow: a Record payment button per line, no Create entry button', async () => {
    const { c, el } = await make();
    expect(c.flow).not.toBeNull();
    expect(c.result()!.unmatchedFile1).toHaveLength(2);
    expect(payButtons(el)).toBe(2);
    expect(createButtons(el)).toBe(0);
  });

  it('a user with only the customer-payment privilege still gets the flow', async () => {
    granted = [VIEW, CUSTOMER];
    const { c, el } = await make();
    expect(c.flow).not.toBeNull();
    expect(c.flow!.view().map(v => v.canPay)).toEqual([false, true]);
    expect(payButtons(el)).toBe(1);
  });

  it('money in is offered a customer payment and money out a supplier payment: with one privilege only the matching lines get a button', async () => {
    granted = [VIEW, SUPPLIER];
    const { c, el } = await make();
    expect(c.flow!.view().map(v => v.canPay)).toEqual([true, false]);      // [money out, money in]
    expect(payButtons(el)).toBe(1);
  });

  it('without the reconciliation view privilege nothing is offered, even with both payment privileges', async () => {
    granted = [CUSTOMER, SUPPLIER];
    const { c, el } = await make();
    expect(c.flow).toBeNull();
    expect(payButtons(el)).toBe(0);
  });

  it('a user who may only add expenses sees Create entry and no Record payment', async () => {
    granted = [VIEW, EXPENSE];
    const { c, el } = await make();
    expect(c.flow).not.toBeNull();
    expect(createButtons(el)).toBeGreaterThan(0);
    expect(payButtons(el)).toBe(0);
  });

  it('the Record payment button of a line opens the payment dialog for that line', async () => {
    outcomes.push(null);
    granted = [VIEW, SUPPLIER];
    const { el } = await make();
    const buttons = el.querySelectorAll('app-payment-entry-cell button');
    expect(buttons).toHaveLength(1);
    (buttons[0] as HTMLButtonElement).click();
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    expect(modalOpen.mock.calls[0][0].name).toContain('PaymentEntryDialogComponent');
    expect(modalOpen.mock.calls[0][1].data.line).toMatchObject({ amount: 80, direction: 'out' });
  });

  it('opens the payment dialog for the line, restricted to the form period and not dismissable by accident', async () => {
    outcomes.push(null);
    const { c } = await make();
    const moneyOut = c.flow!.view().find(v => v.line.direction === 'out')!;
    await c.flow!.createPayment(moneyOut);
    const [component, cfg] = modalOpen.mock.calls[0];
    expect(component.name).toContain('PaymentEntryDialogComponent');
    expect(cfg.closeable).toBe(false);
    expect(cfg.closeOnBackdrop).toBe(false);
    expect(cfg.data).toMatchObject({
      accountId: 'bank-1', period: { from: '2026-11-01', to: '2026-11-30' },
      line: { date: '2026-11-11', amount: 80, direction: 'out' },
    });
  });

  it('created: the form gets the REAL ledger row, the line stays listed with a Created badge and no buttons, totals unchanged', async () => {
    const { c, fixture, el } = await make();
    const before = JSON.stringify(c.tiles());
    const moneyOut = c.flow!.view().find(v => v.line.direction === 'out')!;
    outcomes.push({ kind: 'created', id: 'bp-4', row: real });
    await c.flow!.createPayment(moneyOut);
    fixture.detectChanges();
    expect(onEntryCreated).toHaveBeenCalledTimes(1);
    expect(onEntryCreated).toHaveBeenCalledWith(real);
    expect(c.result()!.unmatchedFile1).toHaveLength(2);
    expect(JSON.stringify(c.tiles())).toBe(before);
    expect(c.flow!.createdCount()).toBe(1);
    expect(el.querySelector('app-create-entry-cell .cec-badge--ok')).not.toBeNull();
    expect(payButtons(el)).toBe(1);                                         // only the other line can still be paid
  });

  it('created but not found: nothing reaches the form and the line is locked with the returned id', async () => {
    const { c, fixture, el } = await make();
    const moneyOut = c.flow!.view().find(v => v.line.direction === 'out')!;
    outcomes.push({ kind: 'not-found', id: 'bp-4', ctx });
    await c.flow!.createPayment(moneyOut);
    fixture.detectChanges();
    expect(onEntryCreated).not.toHaveBeenCalled();
    expect(el.querySelector('app-create-entry-cell .cec-badge--warn')).not.toBeNull();
    expect(payButtons(el)).toBe(1);
  });

  it('no answer: the line shows Check ledger and cannot be paid again', async () => {
    const { c, fixture, el } = await make();
    const moneyOut = c.flow!.view().find(v => v.line.direction === 'out')!;
    outcomes.push({ kind: 'unknown', ctx });
    await c.flow!.createPayment(moneyOut);
    fixture.detectChanges();
    expect(c.flow!.unknownCount()).toBe(1);
    expect(el.textContent).toContain('BANKING_OVERVIEW.CREATE_ENTRY.CELL.CHECK_LEDGER');
    expect(payButtons(el)).toBe(1);
  });
});
