import { TestBed, ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ReconciliationTransaction } from '../../../services/banking-overview.types';
import { CreateEntryService } from '../../services/create-entry.service';
import { CheckContext, CreateEntryDialogData, CreateOutcome } from '../../models/create-entry.types';
import { PaymentEntryDialogComponent } from './payment-entry-dialog.component';
import { PaymentEntryService } from '../services/payment-entry.service';
import { OpenDocument, PaymentMethodChoice } from '../models/payment-entry.types';

const BRANCH = { id: 'br-1', name: 'Main' };
const CARD: PaymentMethodChoice = { id: 'pm-1', name: 'Card', type: 'Card', accountId: 'bank-1', rate: 1 };
const BANKM: PaymentMethodChoice = { id: 'pm-2', name: 'Transfer', type: 'Bank', accountId: 'bank-1', rate: 1 };
const FOREIGN: PaymentMethodChoice = { id: 'pm-3', name: 'USD card', type: 'Card', accountId: 'bank-1', rate: 3.76 };
const CUSTOMER = { id: 'c-1', name: 'Ali' };
const SUPPLIER = { id: 's-1', name: 'Gulf Supplies' };
const doc = (id: string, outstanding: number, date: string): OpenDocument => ({ id, number: id.toUpperCase(), date, total: outstanding, outstanding, branchId: 'br-1' });
const ctx: CheckContext = { type: 'customer-payment', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 100, direction: 'in', reference: 'REF-1' };
const real = { id: 'pay-9', reference: 'Invoice Payment', Debit: 100 } as ReconciliationTransaction;

const lineOf = (over: Partial<CreateEntryDialogData['line']> = {}): CreateEntryDialogData['line'] =>
  ({ key: 'k', date: '2026-11-10', amount: 100, direction: 'in', reference: 'REF-1', description: 'TRF from Ali', ...over });
const baseData = (over: Partial<CreateEntryDialogData> = {}): CreateEntryDialogData => ({
  line: lineOf(), accountId: 'bank-1', privileges: { expense: false, journal: false, customerPayment: true, supplierPayment: true },
  period: { from: '2026-11-01', to: '2026-11-30' }, knownIds: new Set<string>(), ...over,
});

describe('PaymentEntryDialogComponent', () => {
  let pay: Record<string, ReturnType<typeof vi.fn>>;
  let entries: Record<string, ReturnType<typeof vi.fn>>;
  let ref: { close: ReturnType<typeof vi.fn>; setResult: ReturnType<typeof vi.fn> };
  let confirm: { value: boolean };
  let modalOpen: ReturnType<typeof vi.fn>;

  const settle = async (fixture: ComponentFixture<unknown>) => {
    for (let i = 0; i < 3; i++) { fixture.detectChanges(); await fixture.whenStable(); }
  };

  const make = async (data = baseData()) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: ref },
        { provide: PaymentEntryService, useValue: pay },
        { provide: CreateEntryService, useValue: entries },
        { provide: ModalService, useValue: { open: modalOpen } },
      ],
    });
    const fixture = TestBed.createComponent(PaymentEntryDialogComponent);
    await settle(fixture);
    return { c: fixture.componentInstance, fixture, el: fixture.nativeElement as HTMLElement };
  };

  /** Fills the dialog the way a user would: branch (auto), then the customer / supplier. */
  const fillCustomer = async (c: PaymentEntryDialogComponent, fixture: ComponentFixture<unknown>) => {
    c.party.set(CUSTOMER);
    await settle(fixture);
  };

  beforeEach(() => {
    ref = { close: vi.fn(), setResult: vi.fn() };
    confirm = { value: true };
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(confirm.value) }));
    entries = {
      getBranches: vi.fn().mockResolvedValue([BRANCH]),
      getLock: vi.fn().mockResolvedValue(null),
      getSuppliers: vi.fn().mockResolvedValue({ items: [SUPPLIER], hasMore: false }),
    };
    pay = {
      getCustomers: vi.fn().mockResolvedValue({ items: [CUSTOMER], hasMore: false }),
      resolveMethods: vi.fn().mockResolvedValue([CARD]),
      getOpenDocuments: vi.fn().mockResolvedValue([doc('i1', 60, '2026-10-01'), doc('i2', 100, '2026-10-05')]),
      create: vi.fn().mockResolvedValue({ kind: 'created', id: 'pay-9', row: real } as CreateOutcome),
    };
  });

  describe('what the line can become', () => {
    it('money in is a customer payment, pre-filled with the date and the reference', async () => {
      const { c } = await make();
      expect(c.kind()).toBe('customer');
      expect(c.kinds).toEqual(['customer']);
      expect(c.date()).toBe('2026-11-10');
      expect(c.reference()).toBe('REF-1');
      expect(c.branch()).toEqual(BRANCH);
    });
    it('money out is a supplier payment', async () => {
      const { c } = await make(baseData({ line: lineOf({ direction: 'out' }) }));
      expect(c.kind()).toBe('supplier');
      expect(c.kinds).toEqual(['supplier']);
    });
    it('an unsigned line with both privileges lets the user choose; with one privilege there is nothing to choose', async () => {
      expect((await make(baseData({ line: lineOf({ direction: null }) }))).c.kinds).toEqual(['customer', 'supplier']);
      TestBed.resetTestingModule();
      expect((await make(baseData({ line: lineOf({ direction: null }), privileges: { expense: false, journal: false, customerPayment: false, supplierPayment: true } }))).c.kinds).toEqual(['supplier']);
    });
    it('the reference is taken from the description when the file has none (Phase R value or a description)', async () => {
      const { c } = await make(baseData({ line: lineOf({ reference: '', description: 'TRF 601FIO263050064 salary' }) }));
      expect(c.reference()).toBe('601FIO263050064');
      expect(c.referenceExtracted).toBe(true);
    });
  });

  describe('payment method', () => {
    it('the only method that posts to the bank account is chosen automatically', async () => {
      const { c } = await make();
      expect(pay['resolveMethods']).toHaveBeenCalledWith('customer', 'br-1', 'bank-1');
      expect(c.method()).toEqual(CARD);
    });
    it('no method resolves to the bank account: the user is told and the payment cannot be recorded', async () => {
      pay['resolveMethods'].mockResolvedValue([]);
      const { c, fixture, el } = await make();
      await fillCustomer(c, fixture);
      expect(c.noMethodForAccount()).toBe(true);
      expect(c.errors()).toContain('NO_METHOD');
      expect(c.canSubmit()).toBe(false);
      expect(el.textContent).toContain('BANKING_OVERVIEW.CREATE_ENTRY.NO_METHOD_FOR_ACCOUNT');
    });
    it('methods that exist only in another currency are not offered and are explained', async () => {
      pay['resolveMethods'].mockResolvedValue([FOREIGN]);
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      expect(c.methods()).toEqual([]);
      expect(c.method()).toBeNull();
      expect(c.onlyForeignMethods()).toBe(true);
      expect(c.noMethodForAccount()).toBe(false);
      expect(c.canSubmit()).toBe(false);
    });
    it('with several methods none is guessed', async () => {
      pay['resolveMethods'].mockResolvedValue([CARD, BANKM]);
      const { c } = await make();
      expect(c.method()).toBeNull();
      expect(c.methods()).toHaveLength(2);
    });
  });

  describe('open documents and allocation', () => {
    it('choosing the customer loads the open invoices of that branch and fills the oldest first with the amount to settle', async () => {
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      expect(pay['getOpenDocuments']).toHaveBeenCalledWith('customer', 'c-1', 'br-1', 3);
      expect(c.documents().map(d => d.id)).toEqual(['i1', 'i2']);
      expect(c.alloc()).toEqual({ i1: 60, i2: 40 });
      expect(c.allocated()).toBe(100);
      expect(c.remaining()).toBe(0);
      expect(c.errors()).toEqual([]);
      expect(c.canSubmit()).toBe(true);
    });

    it('a card bank charge raises what the customer pays, not what reaches the bank, and the split follows', async () => {
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      expect(c.chargeAllowed()).toBe(true);
      c.onBankCharge(2.5);
      await settle(fixture);
      expect(c.gross()).toBe(102.5);
      expect(c.alloc()).toEqual({ i1: 60, i2: 42.5 });
      expect(c.draft().bankCharge).toBe(2.5);
      expect(c.canSubmit()).toBe(true);
    });

    it('a method that is not a card has no bank charge field and any charge is reset to 0', async () => {
      pay['resolveMethods'].mockResolvedValue([CARD, BANKM]);
      const { c, fixture, el } = await make();
      c.onMethod(CARD);
      c.onBankCharge(2.5);
      await fillCustomer(c, fixture);
      c.onMethod(BANKM);
      await settle(fixture);
      expect(c.chargeAllowed()).toBe(false);
      expect(c.bankCharge()).toBe(0);
      expect(c.draft().bankCharge).toBe(0);
      expect(c.gross()).toBe(100);
      expect(el.querySelector('input[type=number][min="0"]:not(.pay-input)')).toBeNull();
    });

    it('an amount the user types is kept (not overwritten), and amounts that do not add up block the payment', async () => {
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      c.setAllocation('i2', 30);
      await settle(fixture);
      expect(c.alloc()).toEqual({ i1: 60, i2: 30 });
      expect(c.remaining()).toBe(10);
      expect(c.errors()).toContain('ALLOC_MISMATCH');
      expect(c.canSubmit()).toBe(false);
    });

    it('a bank charge that is somehow still set on a non-card method is never part of the draft', async () => {
      pay['resolveMethods'].mockResolvedValue([BANKM]);
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      c.bankCharge.set(5);
      expect(c.chargeAllowed()).toBe(false);
      expect(c.draft().bankCharge).toBe(0);
      expect(c.gross()).toBe(100);
    });

    it('typed amounts survive a change of method, but a bank charge re-splits from scratch', async () => {
      pay['resolveMethods'].mockResolvedValue([CARD, BANKM]);
      const { c, fixture } = await make();
      c.onMethod(CARD);
      await fillCustomer(c, fixture);
      c.onBankCharge(2.5);
      await settle(fixture);
      c.setAllocation('i1', 50);
      c.setAllocation('i2', 52.5);
      c.onMethod(BANKM);                                     // the charge goes back to 0, so the total changes
      await settle(fixture);
      expect(c.alloc()).toEqual({ i1: 50, i2: 52.5 });       // what the user typed is kept
      expect(c.errors()).toContain('ALLOC_MISMATCH');
      c.onMethod(CARD);
      c.onBankCharge(2.5);                                   // a new charge puts the automatic split back
      await settle(fixture);
      expect(c.alloc()).toEqual({ i1: 60, i2: 42.5 });
    });

    it('documents of a customer chosen earlier never overwrite the ones of the current customer', async () => {
      let releaseA!: (d: OpenDocument[]) => void;
      pay['getOpenDocuments']
        .mockImplementationOnce(() => new Promise<OpenDocument[]>(r => { releaseA = r; }))
        .mockResolvedValueOnce([doc('b9', 100, '2026-10-02')]);
      const { c, fixture } = await make();
      c.party.set({ id: 'c-A', name: 'A' });
      await settle(fixture);
      c.party.set({ id: 'c-B', name: 'B' });
      await settle(fixture);
      releaseA([doc('a1', 100, '2026-10-01')]);              // the slow answer of the first customer arrives last
      await settle(fixture);
      expect(c.documents().map(x => x.id)).toEqual(['b9']);
    });

    it('"Fill oldest first" puts the automatic split back', async () => {
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      c.setAllocation('i1', 1);
      c.autoFill();
      expect(c.alloc()).toEqual({ i1: 60, i2: 40 });
    });

    it('more than the outstanding on one invoice is refused before anything is sent', async () => {
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      c.setAllocation('i1', 70);
      c.setAllocation('i2', 30);
      await settle(fixture);
      expect(c.errors()).toContain('ALLOC_OVER');
      expect(c.canSubmit()).toBe(false);
    });

    it('a customer with nothing open cannot be paid', async () => {
      pay['getOpenDocuments'].mockResolvedValue([]);
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      expect(c.errors()).toContain('NO_ALLOCATION');
      expect(c.canSubmit()).toBe(false);
    });

    it('a failed documents load is shown and blocks the payment', async () => {
      pay['getOpenDocuments'].mockRejectedValue(new Error('x'));
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      expect(c.documentsFailed()).toBe(true);
      expect(c.canSubmit()).toBe(false);
    });

    it('a bill payment: no bank charge, bills of the branch, the split equals the statement amount', async () => {
      pay['resolveMethods'].mockResolvedValue([BANKM]);
      pay['getOpenDocuments'].mockResolvedValue([doc('b1', 50, '2026-10-01'), doc('b2', 90, '2026-10-05')]);
      const { c, fixture } = await make(baseData({ line: lineOf({ direction: 'out', amount: 80 }) }));
      c.party.set(SUPPLIER);
      await settle(fixture);
      expect(pay['getOpenDocuments']).toHaveBeenCalledWith('supplier', 's-1', 'br-1', 3);
      expect(c.chargeAllowed()).toBe(false);
      expect(c.alloc()).toEqual({ b1: 50, b2: 30 });
      expect(c.canSubmit()).toBe(true);
    });

    it('changing the type forgets the party, method and documents', async () => {
      pay['resolveMethods'].mockResolvedValue([BANKM]);
      const { c, fixture } = await make(baseData({ line: lineOf({ direction: null }) }));
      await fillCustomer(c, fixture);
      c.onKind('supplier');
      await settle(fixture);
      expect(c.party()).toBeNull();
      expect(c.documents()).toEqual([]);
      expect(pay['resolveMethods']).toHaveBeenLastCalledWith('supplier', 'br-1', 'bank-1');
    });
  });

  describe('dates, reference and warnings', () => {
    it('an ambiguous date must be chosen before the payment can be recorded', async () => {
      const { c, fixture } = await make(baseData({ line: lineOf({ date: '', dateChoices: ['2026-11-05', '2026-05-11'] }) }));
      await fillCustomer(c, fixture);
      expect(c.date()).toBe('');
      expect(c.canSubmit()).toBe(false);
      c.pickDate('2026-11-05');
      await settle(fixture);
      expect(c.canSubmit()).toBe(true);
    });
    it('a date outside the reconciliation period is refused', async () => {
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      c.date.set('2026-12-02');
      expect(c.errors()).toContain('DATE_OUTSIDE_PERIOD');
    });
    it('a placeholder reference blocks (NONREF is never sent)', async () => {
      const { c, fixture } = await make(baseData({ line: lineOf({ reference: 'NONREF', description: '' }) }));
      await fillCustomer(c, fixture);
      expect(c.errors()).toContain('NO_REFERENCE');
      expect(c.canSubmit()).toBe(false);
    });
    it('a VAT-closed date warns but does not block', async () => {
      entries['getLock'].mockResolvedValue({ vatPaymentDate: '2026-11-30', openingBalanceDate: null });
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      expect(c.warnings()).toEqual(['VAT_PERIOD']);
      expect(c.canSubmit()).toBe(true);
    });
  });

  describe('confirmation and result', () => {
    it('shows money through the company pipe: 112123111 reads 112,123,111.000 in the line and in the confirmation', async () => {
      pay['getOpenDocuments'].mockResolvedValue([doc('i1', 112123111, '2026-10-01')]);
      const { c, fixture, el } = await make(baseData({ line: lineOf({ amount: 112123111 }) }));
      await fillCustomer(c, fixture);
      expect(el.textContent).toContain('112,123,111.000');
      expect(el.textContent).not.toContain('112123111');
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('en', { BANKING_OVERVIEW: { PAYMENT_ENTRY: { CONFIRM: { MESSAGE_CUSTOMER: '{{amount}} from {{party}} on {{date}}' } } } });
      translate.use('en');
      await c.submit();
      const message = modalOpen.mock.calls[0][1].data.message as string;
      expect(message).toContain('112,123,111.000');
      expect(message).toContain('Ali');
      expect(message).not.toContain('112123111');
    });

    it('nothing is sent before the user confirms; declining sends nothing and keeps the dialog open', async () => {
      confirm.value = false;
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      await c.submit();
      expect(modalOpen).toHaveBeenCalledTimes(1);
      expect(pay['create']).not.toHaveBeenCalled();
      expect(ref.close).not.toHaveBeenCalled();
      expect(c.busy()).toBe(false);
    });

    it('sends the draft, the open documents and the company decimals after confirmation, then closes with the created row', async () => {
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      await c.submit();
      expect(pay['create']).toHaveBeenCalledTimes(1);
      const [draft, docsSent, ad] = pay['create'].mock.calls[0];
      expect(draft).toMatchObject({ kind: 'customer', partyId: 'c-1', paymentMethodId: 'pm-1', statementAmount: 100, bankCharge: 0, reference: 'REF-1', branchId: 'br-1', date: '2026-11-10' });
      expect(draft.allocations).toEqual([{ documentId: 'i1', amount: 60 }, { documentId: 'i2', amount: 40 }]);
      expect(docsSent).toHaveLength(2);
      expect(ad).toBe(3);
      expect(ref.setResult).toHaveBeenCalledWith({ kind: 'created', id: 'pay-9', row: real });
      expect(ref.close).toHaveBeenCalledWith({ kind: 'created', id: 'pay-9', row: real });
    });

    it('a second click while a request runs is ignored (in-flight lock)', async () => {
      let release!: (o: CreateOutcome) => void;
      pay['create'].mockImplementation(() => new Promise<CreateOutcome>(r => { release = r; }));
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      const first = c.submit();
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      const second = c.submit();
      await second;
      expect(c.busy()).toBe(true);
      release({ kind: 'created', id: 'pay-9', row: real });
      await first;
      expect(pay['create']).toHaveBeenCalledTimes(1);
      expect(modalOpen).toHaveBeenCalledTimes(1);
    });

    it('the server refuses (over the outstanding): its own message is shown, the dialog stays open and a corrected retry is possible', async () => {
      pay['create'].mockResolvedValueOnce({ kind: 'failed', message: 'Invalid  Payment Amount  for INV-1' } as CreateOutcome);
      const { c, fixture, el } = await make();
      await fillCustomer(c, fixture);
      await c.submit();
      await settle(fixture);
      expect(ref.close).not.toHaveBeenCalled();
      expect(c.serverError()).toBe('Invalid  Payment Amount  for INV-1');
      expect(el.querySelector('[role=alert]')?.textContent).toContain('Invalid  Payment Amount  for INV-1');
      expect(c.busy()).toBe(false);
      expect(c.canSubmit()).toBe(true);
      await c.submit();                                              // a retry is allowed after a plain failure
      expect(pay['create']).toHaveBeenCalledTimes(2);
      expect(ref.close).toHaveBeenCalledTimes(1);
      expect(c.serverError()).toBe('');
    });

    it('a refusal message is cut to 300 characters, shown bidi-safe, and a non-message shows the generic one', async () => {
      pay['create'].mockResolvedValueOnce({ kind: 'failed', message: 'y'.repeat(700) } as CreateOutcome);
      const { c, fixture, el } = await make();
      await fillCustomer(c, fixture);
      await c.submit();
      await settle(fixture);
      expect(Array.from(c.serverError()).length).toBe(300);
      expect(el.querySelector('[role=alert] bdi[dir=auto]')?.textContent).toBe(c.serverError());
      pay['create'].mockResolvedValueOnce({ kind: 'failed', message: 'Http failure response for http://x: 500 Internal Server Error' } as CreateOutcome);
      await c.submit();
      expect(c.serverError()).toBe('BANKING_OVERVIEW.CREATE_ENTRY.ERR_GENERIC');
    });

    it('a failure without a message shows the generic one', async () => {
      pay['create'].mockResolvedValueOnce({ kind: 'failed', message: '' } as CreateOutcome);
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      await c.submit();
      expect(c.serverError()).toBe('BANKING_OVERVIEW.CREATE_ENTRY.ERR_GENERIC');
    });

    it.each<CreateOutcome>([
      { kind: 'not-found', id: 'pay-9', ctx },
      { kind: 'unknown', ctx },
    ])('a %s outcome closes the dialog with that outcome (never a plain failure)', async outcome => {
      pay['create'].mockResolvedValue(outcome);
      const { c, fixture } = await make();
      await fillCustomer(c, fixture);
      await c.submit();
      expect(ref.close).toHaveBeenCalledWith(outcome);
      expect(ref.setResult).toHaveBeenCalledWith(outcome);
    });

    it('cancel closes with nothing, but not while a request runs', async () => {
      const { c } = await make();
      c.cancel();
      expect(ref.close).toHaveBeenCalledWith(null);
      ref.close.mockClear();
      c.busy.set(true);
      c.cancel();
      expect(ref.close).not.toHaveBeenCalled();
    });

    it('submit does nothing while the form is incomplete', async () => {
      const { c } = await make();
      await c.submit();
      expect(modalOpen).not.toHaveBeenCalled();
      expect(pay['create']).not.toHaveBeenCalled();
    });
  });
});
