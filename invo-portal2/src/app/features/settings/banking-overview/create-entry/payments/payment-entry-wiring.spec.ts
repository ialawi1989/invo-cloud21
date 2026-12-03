import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CheckContext, CreateOutcome, EntryPrivileges } from '../models/create-entry.types';
import { CreateEntryCellComponent } from '../cell/create-entry-cell.component';
import { PaymentEntryCellComponent } from './payment-entry-cell/payment-entry-cell.component';
import { CreateEntryFlow, FlowDeps, FlowHost } from '../utils/create-entry-flow';
import { entryPrivileges } from '../utils/create-entry-privileges';
import { lineFromModalRow } from '../utils/create-entry-rules';

const real = (id = 'pay-9'): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: id, referenceNumber: 'REF-1', transactionDetails: 'Account Receivable', date: '2026-11-10',
  Debit: 100, Credit: 0, reconcile: false,
} as ReconciliationTransaction);

const ctx: CheckContext = { type: 'customer-payment', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'in', reference: 'REF-1' };

/** Statement rows as the modal shows them: a positive amount is money IN, a negative one money OUT. */
const inRow = (over: Record<string, string> = {}) => ({ Reference: 'REF-1', Amount: '100', Date: '2026-11-10', Description: 'From Ali', ...over });
const outRow = (over: Record<string, string> = {}) => ({ Reference: 'REF-2', Amount: '-80', Date: '2026-11-10', Description: 'To supplier', ...over });

describe('entryPrivileges: the two payment gates', () => {
  const priv = (granted: string[]) => ({ check: (k: string) => granted.includes(k) });
  const VIEW = 'reconciliationSecurity.actions.view.access';
  it('customer payments need the invoice-payment add privilege, supplier payments the bill-payment add privilege', () => {
    const p = entryPrivileges(priv([VIEW, 'invoicePaymentsSecurity.actions.add.access']));
    expect(p.customerPayment).toBe(true);
    expect(p.supplierPayment).toBe(false);
    const q = entryPrivileges(priv([VIEW, 'billingPaymentsSecurity.actions.add.access']));
    expect(q.customerPayment).toBe(false);
    expect(q.supplierPayment).toBe(true);
  });
  it('without the reconciliation view privilege neither is allowed, even with the add privileges', () => {
    const p = entryPrivileges(priv(['invoicePaymentsSecurity.actions.add.access', 'billingPaymentsSecurity.actions.add.access']));
    expect(p.customerPayment).toBe(false);
    expect(p.supplierPayment).toBe(false);
  });
  it('the existing expense and journal gates are unchanged', () => {
    const p = entryPrivileges(priv([VIEW, 'expenseSecurity.actions.add.access']));
    expect(p).toMatchObject({ expense: true, journal: false });
  });
});

describe('CreateEntryFlow: record payment', () => {
  let rows: ReturnType<typeof signal<Record<string, string>[]>>;
  let privileges: EntryPrivileges;
  let outcomes: Array<CreateOutcome | null | undefined>;
  let modalOpen: ReturnType<typeof vi.fn>;
  let onCreated: Mock<(r: ReconciliationTransaction) => void>;
  let afterCreated: Mock<() => void>;
  let toast: { success: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let service: { checkLedger: ReturnType<typeof vi.fn> };
  let flow: CreateEntryFlow<Record<string, string>>;

  beforeEach(() => {
    rows = signal<Record<string, string>[]>([inRow(), outRow()]);
    privileges = { expense: false, journal: false, customerPayment: true, supplierPayment: true };
    outcomes = [];
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(outcomes.shift()) }));
    toast = { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() };
    service = { checkLedger: vi.fn() };
    onCreated = vi.fn<(r: ReconciliationTransaction) => void>();
    afterCreated = vi.fn<() => void>();
    const host: FlowHost<Record<string, string>> = {
      rows: () => rows(),
      toLine: r => lineFromModalRow(r, true),
      base: () => ({ accountId: 'bank-1', privileges, period: { from: '2026-11-01', to: '2026-11-30' }, knownIds: new Set<string>() }),
      onCreated: (r: ReconciliationTransaction) => onCreated(r),
      afterCreated: () => afterCreated(),
    };
    const deps: FlowDeps = { modal: { open: modalOpen } as any, service: service as any, toast: toast as any, translate: { instant: (k: string) => k } as any };
    flow = new CreateEntryFlow(host, deps);
  });

  it('a payment line is offered by direction and privilege: money in -> customer payment, money out -> supplier payment', () => {
    const [i, o] = flow.view();
    expect(i.canPay).toBe(true);
    expect(o.canPay).toBe(true);
    privileges = { ...privileges, customerPayment: false };
    rows.set([inRow(), outRow()]);
    expect(flow.view().map(v => v.canPay)).toEqual([false, true]);
  });

  it('with no payment privilege nothing is offered (and a user with only expense rights still sees Create entry, not Record payment)', () => {
    privileges = { expense: true, journal: true };
    rows.set([inRow(), outRow()]);
    expect(flow.view().map(v => v.canPay)).toEqual([false, false]);
    expect(flow.view()[1].canCreate).toBe(true);
  });

  it('a user with ONLY payment rights cannot create expenses or journals', () => {
    expect(flow.view().map(v => v.canCreate)).toEqual([false, false]);
  });

  it('a line without an amount cannot be paid', () => {
    rows.set([inRow({ Amount: '0' })]);
    expect(flow.view()[0].canPay).toBe(false);
  });

  it('a created payment: the REAL ledger row goes to the host, the line is marked created and loses its buttons, the host refreshes once', async () => {
    outcomes.push({ kind: 'created', id: 'pay-9', row: real() });
    await flow.createPayment(flow.view()[0]);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledWith(real());
    expect(afterCreated).toHaveBeenCalledTimes(1);
    expect(flow.view()[0].state).toEqual({ kind: 'created', id: 'pay-9', rowId: 'pay-9' });
    expect(flow.view()[0].canPay).toBe(false);
    expect(flow.view()[0].canCreate).toBe(false);
    expect(flow.createdCount()).toBe(1);
    expect(toast.success).toHaveBeenCalled();
    expect(modalOpen.mock.calls[0][1].data.line.amount).toBe(100);
    expect(modalOpen.mock.calls[0][1]).toMatchObject({ closeable: false, closeOnBackdrop: false });
  });

  it('created in the books but not found in the ledger: the id is kept, the line is locked, the host still refreshes', async () => {
    outcomes.push({ kind: 'not-found', id: 'pay-9', ctx });
    await flow.createPayment(flow.view()[0]);
    expect(onCreated).not.toHaveBeenCalled();
    expect(afterCreated).toHaveBeenCalledTimes(1);
    expect(flow.view()[0].state).toMatchObject({ kind: 'not-found', id: 'pay-9' });
    expect(flow.view()[0].canPay).toBe(false);
    expect(toast.warning).toHaveBeenCalled();
  });

  it('no answer: the line is marked unknown, offers no new payment, and nothing is refreshed', async () => {
    outcomes.push({ kind: 'unknown', ctx });
    await flow.createPayment(flow.view()[0]);
    expect(flow.view()[0].state?.kind).toBe('unknown');
    expect(flow.view()[0].canPay).toBe(false);
    expect(flow.unknownCount()).toBe(1);
    expect(onCreated).not.toHaveBeenCalled();
    expect(afterCreated).not.toHaveBeenCalled();
  });

  it('"Check ledger" on an unknown payment finds the real row and then the same flow adds it once', async () => {
    outcomes.push({ kind: 'unknown', ctx });
    await flow.createPayment(flow.view()[0]);
    service.checkLedger.mockResolvedValue(real());
    await flow.check(flow.view()[0]);
    expect(service.checkLedger.mock.calls[0][0]).toEqual(ctx);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(flow.view()[0].state).toMatchObject({ kind: 'created', id: 'pay-9' });
  });

  it('closing the dialog without an outcome changes nothing', async () => {
    outcomes.push(null);
    await flow.createPayment(flow.view()[0]);
    expect(flow.view()[0].state).toBeNull();
    expect(flow.view()[0].canPay).toBe(true);
    expect(onCreated).not.toHaveBeenCalled();
    expect(afterCreated).not.toHaveBeenCalled();
  });

  it('a line that is not payable opens nothing', async () => {
    privileges = { ...privileges, customerPayment: false };
    rows.set([inRow()]);
    await flow.createPayment(flow.view()[0]);
    expect(modalOpen).not.toHaveBeenCalled();
  });

  it('a second request while one is open is ignored; the lock is released afterwards', async () => {
    let release!: (o: CreateOutcome | null) => void;
    modalOpen.mockImplementationOnce(() => ({ afterClosed: () => new Promise(r => { release = r as any; }) }));
    const first = flow.createPayment(flow.view()[0]);
    await vi.waitFor(() => expect(modalOpen).toHaveBeenCalledTimes(1));
    await flow.createPayment(flow.view()[1]);
    expect(modalOpen).toHaveBeenCalledTimes(1);
    expect(flow.busy()).toBe(true);
    release(null);
    await first;
    expect(flow.busy()).toBe(false);
  });

  it('Create entry still works for the same flow (the expense / journal path is untouched)', async () => {
    privileges = { expense: true, journal: true, customerPayment: true, supplierPayment: true };
    rows.set([outRow()]);
    const v = flow.view()[0];
    expect(v.canCreate && v.canPay).toBe(true);
    outcomes.push({ kind: 'created', id: 'e1', row: { ...real('e1'), reference: 'Expense' } });
    await flow.createOne(v);
    expect(flow.view()[0].state?.kind).toBe('created');
  });
});

describe('PaymentEntryCellComponent: the Record payment button', () => {
  const make = (inputs: Record<string, unknown>) => {
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
    const fixture = TestBed.createComponent(PaymentEntryCellComponent);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };
  const buttons = (el: HTMLElement) => Array.from(el.querySelectorAll('button')).map(b => b.textContent?.trim());

  it('shows the payment button only when the line may be paid, and emits on click', () => {
    const { fixture, el } = make({ canPay: true });
    const pay = vi.fn();
    fixture.componentInstance.pay.subscribe(pay);
    expect(buttons(el)).toEqual(['BANKING_OVERVIEW.PAYMENT_ENTRY.CELL_PAY']);
    el.querySelector('button')!.click();
    expect(pay).toHaveBeenCalledTimes(1);
  });
  it('is hidden without the privilege (canPay false)', () => {
    expect(buttons(make({ canPay: false }).el)).toEqual([]);
  });
  it('is disabled while another operation runs', () => {
    expect((make({ canPay: true, busy: true }).el.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
  });
  it('the shared create-entry cell is untouched: it never shows a payment button', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
    const fixture = TestBed.createComponent(CreateEntryCellComponent);
    fixture.componentRef.setInput('canCreate', true);
    fixture.detectChanges();
    expect(Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).map(b => b.textContent?.trim())).toEqual(['BANKING_OVERVIEW.CREATE_ENTRY.CELL.CREATE']);
  });
});
