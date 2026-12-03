import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { CreateEntryService } from '../services/create-entry.service';
import { CheckContext, CreateEntryDialogData, CreateOutcome } from '../models/create-entry.types';
import { CreateEntryDialogComponent } from './create-entry-dialog.component';

const BRANCH = { id: 'br-1', name: 'Main' };
const EXPENSE_ACCOUNT = { id: 'exp-1', name: 'Bank charges', type: 'Expense' };
const METHOD = { id: 'pm-1', name: 'Bank transfer', accountId: 'bank-1' };
const ctx: CheckContext = { type: 'expense', accountId: 'bank-1', branchId: 'br-1', date: '2026-11-10', amount: 5, direction: 'out', reference: '601FIO263050064' };
const real = { id: 'exp-9', reference: 'Expense', Credit: 5 } as ReconciliationTransaction;

const baseData = (over: Partial<CreateEntryDialogData> = {}): CreateEntryDialogData => ({
  line: { key: 'k', date: '2026-11-10', amount: 5, direction: 'out', reference: '', description: 'TRF 601FIO263050064 fee' },
  accountId: 'bank-1', privileges: { expense: true, journal: true }, period: { from: '2026-11-01', to: '2026-11-30' },
  knownIds: new Set<string>(), ...over,
});

describe('CreateEntryDialogComponent', () => {
  let service: Record<string, ReturnType<typeof vi.fn>>;
  let ref: { close: ReturnType<typeof vi.fn>; setResult: ReturnType<typeof vi.fn>; dismiss: ReturnType<typeof vi.fn> };
  let confirm: { value: boolean };
  let modalOpen: ReturnType<typeof vi.fn>;

  const make = async (data = baseData()) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: ref },
        { provide: CreateEntryService, useValue: service },
        { provide: ModalService, useValue: { open: modalOpen } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryDialogComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    return { c: fixture.componentInstance, fixture };
  };

  /** Fills the dialog the way a user would. */
  const fill = async (c: CreateEntryDialogComponent) => {
    c.offset.set(EXPENSE_ACCOUNT);
    await c.onBranch(BRANCH);
  };

  beforeEach(() => {
    ref = { close: vi.fn(), setResult: vi.fn(), dismiss: vi.fn() };
    confirm = { value: true };
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(confirm.value) }));
    service = {
      getBranches: vi.fn().mockResolvedValue([BRANCH]),
      getAccounts: vi.fn().mockResolvedValue([EXPENSE_ACCOUNT]),
      getTaxes: vi.fn().mockResolvedValue([{ id: 't1', name: 'VAT', taxPercentage: 10 }]),
      getLock: vi.fn().mockResolvedValue(null),
      resolveMethods: vi.fn().mockResolvedValue([METHOD]),
      transferLookalike: vi.fn().mockResolvedValue(null),
      getSuppliers: vi.fn().mockResolvedValue({ items: [], hasMore: false }),
      create: vi.fn().mockResolvedValue({ kind: 'created', id: 'exp-9', row: real } as CreateOutcome),
    };
  });

  it('pre-fills from the line: date, note, direction, default type, and the reference from the description', async () => {
    const { c } = await make();
    expect(c.date()).toBe('2026-11-10');
    expect(c.note()).toBe('TRF 601FIO263050064 fee');
    expect(c.direction()).toBe('out');
    expect(c.type()).toBe('expense');
    expect(c.reference()).toBe('601FIO263050064');
    expect(c.referenceExtracted).toBe(true);
  });

  it('shows money through the company pipe: 112123111 reads 112,123,111.000, in the line and in the confirmation', async () => {
    const big = baseData({ line: { key: 'k', date: '2026-11-10', amount: 112123111, direction: 'out', reference: 'R1', description: '' } });
    const { c, fixture } = await make(big);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('112,123,111.000');
    await fill(c);
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { BANKING_OVERVIEW: { CREATE_ENTRY: { CONFIRM: { MESSAGE: '{{type}} {{amount}} on {{date}}' } } } });
    translate.use('en');
    await c.submit();
    const message = modalOpen.mock.calls[0][1].data.message as string;
    expect(message).toContain('112,123,111.000');
    expect(message).not.toContain('112123111');
  });

  it('a single branch is picked automatically and its payment method that posts to the bank account is chosen', async () => {
    const { c } = await make();
    expect(c.branch()).toEqual(BRANCH);
    expect(service['resolveMethods']).toHaveBeenCalledWith('br-1', 'bank-1');
    expect(c.method()).toEqual(METHOD);
  });

  it('cannot be submitted until an offset account is chosen', async () => {
    const { c } = await make();
    expect(c.canSubmit()).toBe(false);
    expect(c.errors()).toContain('NO_OFFSET');
    c.offset.set(EXPENSE_ACCOUNT);
    expect(c.canSubmit()).toBe(true);
  });

  it('with no payment method for this account at the branch, an expense is blocked', async () => {
    service['resolveMethods'].mockResolvedValue([]);
    const { c } = await make();
    c.offset.set(EXPENSE_ACCOUNT);
    expect(c.noMethodForAccount()).toBe(true);
    expect(c.canSubmit()).toBe(false);
    expect(c.errors()).toContain('NO_METHOD');
  });

  it('a missing reference blocks creation: nothing empty or NONREF is ever sent', async () => {
    const { c } = await make(baseData({ line: { key: 'k', date: '2026-11-10', amount: 5, direction: 'out', reference: 'NONREF', description: 'monthly fee' } }));
    c.offset.set(EXPENSE_ACCOUNT);
    expect(c.reference()).toBe('');
    expect(c.errors()).toContain('NO_REFERENCE');
    c.reference.set('NONE');
    expect(c.canSubmit()).toBe(false);
    c.reference.set('FEE-11');
    expect(c.canSubmit()).toBe(true);
  });

  it('modal: the date must be inside the form period', async () => {
    const { c } = await make(baseData({ line: { key: 'k', date: '2026-12-05', amount: 5, direction: 'out', reference: 'R1', description: '' } }));
    c.offset.set(EXPENSE_ACCOUNT);
    expect(c.errors()).toContain('DATE_OUTSIDE_PERIOD');
    expect(c.canSubmit()).toBe(false);
    c.onDate(new Date(2026, 10, 15));
    expect(c.date()).toBe('2026-11-15');
    expect(c.canSubmit()).toBe(true);
  });

  it('page: any date is allowed but outside the loaded ledger range it is warned', async () => {
    const { c } = await make(baseData({ period: null, loadedRange: { from: '2026-12-01', to: '2026-12-31' } }));
    c.offset.set(EXPENSE_ACCOUNT);
    expect(c.canSubmit()).toBe(true);
    expect(c.warnings()).toEqual(['OUTSIDE_LOADED_RANGE']);
  });

  describe('offset account rules', () => {
    it('the bank account being reconciled is blocked', async () => {
      const { c } = await make();
      c.offset.set({ id: 'bank-1', name: 'Main bank', type: 'Bank' });
      expect(c.errors()).toContain('OFFSET_IS_BANK');
      expect(c.canSubmit()).toBe(false);
    });

    it('another bank / cash account shows the transfer warning and needs an acknowledgement', async () => {
      const { c, fixture } = await make();
      service['transferLookalike'].mockResolvedValue({ id: 'leg', referenceNumber: 'T1', date: '2026-11-10', Debit: 5, Credit: 0 } as ReconciliationTransaction);
      c.offset.set({ id: 'bank-2', name: 'Second bank', type: 'Bank' });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(c.offsetKind()).toBe('bank-like');
      expect(c.canSubmit()).toBe(false);
      expect(c.errors()).toContain('TRANSFER_ACK');
      expect(c.lookalike()?.id).toBe('leg');
      c.ackTransfer.set(true);
      expect(c.canSubmit()).toBe(true);
    });
  });

  describe('direction and types', () => {
    it('money in can only be a journal', async () => {
      const { c } = await make(baseData({ line: { key: 'k', date: '2026-11-10', amount: 5, direction: 'in', reference: 'R1', description: '' } }));
      expect(c.type()).toBe('journal');
      expect(c.typeOptions().map(o => o.value)).toEqual(['journal']);
    });

    it('an unsigned line asks for the direction; choosing "in" switches an expense to a journal', async () => {
      const { c, fixture } = await make(baseData({ line: { key: 'k', date: '2026-11-10', amount: 5, direction: null, reference: 'R1', description: '' } }));
      c.offset.set(EXPENSE_ACCOUNT);
      expect(c.errors()).toContain('NO_DIRECTION');
      expect(c.canSubmit()).toBe(false);
      c.direction.set('in');
      fixture.detectChanges();
      expect(c.type()).toBe('journal');
      expect(c.errors()).not.toContain('NO_DIRECTION');
    });

    it('a type without its add privilege is not offered', async () => {
      const { c } = await make(baseData({ privileges: { expense: false, journal: true } }));
      expect(c.type()).toBe('journal');
      expect(c.typeOptions().map(o => o.value)).toEqual(['journal']);
    });
  });

  describe('submit', () => {
    it('asks for confirmation first and sends nothing when it is declined', async () => {
      const { c } = await make();
      await fill(c);
      confirm.value = false;
      await c.submit();
      expect(service['create']).not.toHaveBeenCalled();
      expect(ref.close).not.toHaveBeenCalled();
    });

    it('created: closes with the outcome (and stores it so a dismiss cannot lose it)', async () => {
      const { c } = await make();
      await fill(c);
      await c.submit();
      const outcome = { kind: 'created', id: 'exp-9', row: real };
      expect(service['create']).toHaveBeenCalledTimes(1);
      expect(ref.setResult).toHaveBeenCalledWith(outcome);
      expect(ref.close).toHaveBeenCalledWith(outcome);
    });

    it('FAILED: the dialog stays open, shows the server message, and the user may retry', async () => {
      service['create'].mockResolvedValueOnce({ kind: 'failed', message: 'Expense Number Already Used' });
      const { c } = await make();
      await fill(c);
      await c.submit();
      expect(ref.close).not.toHaveBeenCalled();
      expect(c.serverError()).toBe('Expense Number Already Used');
      expect(c.busy()).toBe(false);
      expect(c.canSubmit()).toBe(true);
      await c.submit();                               // the user retries
      expect(service['create']).toHaveBeenCalledTimes(2);
      expect(ref.close).toHaveBeenCalledTimes(1);
    });

    it('FAILED with an odd message: it is cut to 300 characters, shown bidi-safe; a stack trace or no text shows the generic line; an unknown outcome is not a refusal', async () => {
      service['create'].mockResolvedValueOnce({ kind: 'failed', message: 'x'.repeat(900) });
      const { c, fixture } = await make();
      await fill(c);
      await c.submit();
      fixture.detectChanges();
      expect(Array.from(c.serverError()).length).toBe(300);
      expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"] bdi[dir="auto"]')?.textContent).toBe(c.serverError());
      service['create'].mockResolvedValueOnce({ kind: 'failed', message: 'Boom\n    at Object.run (/srv/app/dist/repo.js:120:15)' });
      await c.submit();
      expect(c.serverError()).toBe('BANKING_OVERVIEW.CREATE_ENTRY.ERR_GENERIC');
      service['create'].mockResolvedValueOnce({ kind: 'failed', message: '<script>alert(1)</script>' });
      await c.submit();
      expect(c.serverError()).toBe('BANKING_OVERVIEW.CREATE_ENTRY.ERR_GENERIC');
      const unknown: CreateOutcome = { kind: 'unknown', ctx };
      service['create'].mockResolvedValueOnce(unknown);
      await c.submit();
      expect(ref.close).toHaveBeenCalledWith(unknown);                    // still closes as unknown, with no error text
    });

    it('CREATED BUT NOT FOUND: closes with the id so the line is locked (the dialog never offers a second create)', async () => {
      const outcome: CreateOutcome = { kind: 'not-found', id: 'exp-9', ctx };
      service['create'].mockResolvedValue(outcome);
      const { c } = await make();
      await fill(c);
      await c.submit();
      expect(ref.close).toHaveBeenCalledWith(outcome);
      expect(service['create']).toHaveBeenCalledTimes(1);
    });

    it('UNKNOWN: closes with the unknown outcome and never retries by itself', async () => {
      const outcome: CreateOutcome = { kind: 'unknown', ctx };
      service['create'].mockResolvedValue(outcome);
      const { c } = await make();
      await fill(c);
      await c.submit();
      expect(ref.close).toHaveBeenCalledWith(outcome);
      expect(service['create']).toHaveBeenCalledTimes(1);
    });

    it('double click: the second call while the first is in flight is ignored', async () => {
      let release!: (o: CreateOutcome) => void;
      service['create'].mockReturnValue(new Promise<CreateOutcome>(r => { release = r; }));
      const { c } = await make();
      await fill(c);
      const first = c.submit();
      await Promise.resolve(); await Promise.resolve();
      expect(c.busy()).toBe(true);
      expect(c.canSubmit()).toBe(false);              // the button is disabled while in flight
      await c.submit();                               // double click
      release({ kind: 'created', id: 'exp-9', row: real });
      await first;
      expect(service['create']).toHaveBeenCalledTimes(1);
    });

    it('cancel is ignored while a request is in flight', async () => {
      const { c } = await make();
      c.busy.set(true);
      c.cancel();
      expect(ref.close).not.toHaveBeenCalled();
      c.busy.set(false);
      c.cancel();
      expect(ref.close).toHaveBeenCalledWith(null);
    });

    it('sends the chosen tax on an expense only', async () => {
      const { c } = await make();
      await fill(c);
      c.tax.set({ id: 't1', name: 'VAT', taxPercentage: 10 });
      expect(c.draft().tax).toEqual({ id: 't1', name: 'VAT', taxPercentage: 10 });
      c.setType('journal');
      expect(c.draft().tax).toBeNull();
    });
  });
});
