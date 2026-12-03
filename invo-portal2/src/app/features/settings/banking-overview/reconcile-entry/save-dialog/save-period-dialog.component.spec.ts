import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { SaveOutcome, SavePeriodService } from '../services/save-period.service';
import { SavePeriodDialogComponent, SavePeriodDialogData } from './save-period-dialog.component';

const tx = (id: string, over: Partial<ReconciliationTransaction> = {}): ReconciliationTransaction => ({
  id, reference: 'Expense', referenceId: null, referenceNumber: id, transactionDetails: '', date: '2026-11-10',
  Debit: 0, Credit: 5, reconcile: false, ...over,
} as ReconciliationTransaction);

const baseData = (over: Partial<SavePeriodDialogData> = {}): SavePeriodDialogData => ({
  accountId: 'bank-1', accountName: 'Main bank', rows: [tx('a'), tx('b')], unresolved: 0,
  loadedRange: { from: '2026-09-01', to: '2026-12-31' }, defaultTo: '2026-11-30', closingBalance: null, ...over,
});

describe('SavePeriodDialogComponent', () => {
  let service: Record<string, ReturnType<typeof vi.fn>>;
  let ref: { close: ReturnType<typeof vi.fn>; setResult: ReturnType<typeof vi.fn> };

  const make = async (data = baseData()) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: ref },
        { provide: SavePeriodService, useValue: service },
      ],
    });
    const fixture = TestBed.createComponent(SavePeriodDialogComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.closing.update(v => v ?? 100);                         // a user-typed closing balance unless the test sets one
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const sentPayload = (n = 0) => service['save'].mock.calls[n][0];

  beforeEach(() => {
    ref = { close: vi.fn(), setResult: vi.fn() };
    service = {
      suggestFrom: vi.fn().mockResolvedValue('2026-11-01'),
      openingBalance: vi.fn().mockResolvedValue(250.5),
      latest: vi.fn().mockResolvedValue(null),
      findCreated: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockResolvedValue({ kind: 'saved', id: 'new-1' } as SaveOutcome),
    };
  });

  it('starts from the server\'s date (read-only) and ends on the last statement date', async () => {
    const { c } = await make();
    expect(c.from()).toBe('2026-11-01');
    expect(c.to()).toBe('2026-11-30');
    expect(service['suggestFrom']).toHaveBeenCalledWith('bank-1');
    expect(service['openingBalance']).toHaveBeenCalledWith('bank-1', '2026-11-01');
  });

  it('says plainly how many rows will be ticked', async () => {
    const { c, el } = await make();
    expect(c.sendRows()).toHaveLength(2);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('BANKING_OVERVIEW.SAVE_PERIOD.SUMMARY');
  });

  describe('the form\'s own rules', () => {
    it('the closing balance is prefilled from the statement file when it has one', async () => {
      const { c } = await make(baseData({ closingBalance: 672.033 }));
      expect(c.closing()).toBe(672.033);
    });
    it('a file closing balance of zero or below is not prefilled', async () => {
      TestBed.resetTestingModule();
      const { c } = await make(baseData({ closingBalance: -3 }));
      expect(c.closing()).toBe(100);                          // only the test helper's own value: nothing came from the file
    });
    it.each([[0], [-1], [null]])('a closing balance of %s cannot be saved', async value => {
      const { c } = await make();
      c.onClosing(value);
      expect(c.errors()).toContain('CLOSING_NOT_POSITIVE');
      expect(c.canSave()).toBe(false);
    });
    it('an end date before the start cannot be saved; the same day can', async () => {
      const { c } = await make();
      c.to.set('2026-10-31');
      expect(c.errors()).toContain('TO_BEFORE_FROM');
      expect(c.canSave()).toBe(false);
      c.to.set('2026-11-01');
      expect(c.canSave()).toBe(true);
    });
    it('no end date cannot be saved', async () => {
      const { c } = await make(baseData({ defaultTo: '' }));
      expect(c.errors()).toContain('NO_TO');
      expect(c.canSave()).toBe(false);
    });
    it('a typed number is read as a number', async () => {
      const { c } = await make();
      c.onClosing('55.25');
      expect(c.closing()).toBe(55.25);
      c.onClosing('abc');
      expect(c.closing()).toBeNull();
      c.onClosing('');
      expect(c.closing()).toBeNull();
    });
  });

  describe('rows outside the period, rows already reconciled, rows that cannot be traced', () => {
    const rows = [tx('in'), tx('late', { date: '2026-12-15' }), tx('early', { date: '2026-09-15' }), tx('done', { reconcile: true })];

    it('outside rows are a warning, not a block: they are saved unless the user leaves them out', async () => {
      const { c } = await make(baseData({ rows }));
      expect(c.split().outside.map(r => r.id)).toEqual(['late', 'early']);
      expect(c.canSave()).toBe(true);
      await c.save();
      expect(sentPayload().transactions.map((t: ReconciliationTransaction) => t.id)).toEqual(['in', 'late', 'early']);
    });

    it('when the user leaves them out, only the rows inside go', async () => {
      const { c } = await make(baseData({ rows }));
      c.leaveOutside.set(true);
      expect(c.sendRows().map(r => r.id)).toEqual(['in']);
      await c.save();
      expect(sentPayload().transactions.map((t: ReconciliationTransaction) => t.id)).toEqual(['in']);
    });

    it('a row that already belongs to another period is NEVER sent (the server would take it from that period)', async () => {
      const { c } = await make(baseData({ rows }));
      expect(c.split().reconciled.map(r => r.id)).toEqual(['done']);
      await c.save();
      expect(sentPayload().transactions.map((t: ReconciliationTransaction) => t.id)).not.toContain('done');
      c.leaveOutside.set(true);
      expect(c.sendRows().map(r => r.id)).not.toContain('done');
    });

    it('the warnings show', async () => {
      const { c, el } = await make(baseData({ rows, unresolved: 2 }));
      const text = el.textContent ?? '';
      expect(text).toContain('SAVE_PERIOD.WARN.OUTSIDE');
      expect(text).toContain('SAVE_PERIOD.WARN.RECONCILED');
      expect(text).toContain('SAVE_PERIOD.WARN.UNRESOLVED');
      expect(c.canSave()).toBe(true);
    });

    it('nothing left to save blocks the save', async () => {
      const { c } = await make(baseData({ rows: [tx('done', { reconcile: true })] }));
      expect(c.errors()).toContain('NO_ROWS');
      expect(c.canSave()).toBe(false);
    });
  });

  describe('the backend\'s own rules, shown early as warnings only', () => {
    it('another period in progress', async () => {
      service['latest'].mockResolvedValue({ id: 'd', status: 'in-progress', from: '2026-10-01', to: null });
      const { c, el } = await make();
      expect(c.inProgressExists()).toBe(true);
      expect(el.textContent).toContain('SAVE_PERIOD.WARN.IN_PROGRESS');
      expect(c.canSave()).toBe(true);                         // the server decides
    });
    it('a start date inside an existing period', async () => {
      service['latest'].mockResolvedValue({ id: 'p', status: 'reconciled', from: '2026-10-20', to: '2026-11-05' });
      const { c } = await make();
      expect(c.fromInsideLatest()).toBe(true);
      expect(c.canSave()).toBe(true);
    });
    it('nothing to warn about for an ordinary previous period', async () => {
      service['latest'].mockResolvedValue({ id: 'p', status: 'reconciled', from: '2026-10-01', to: '2026-10-31' });
      const { c } = await make();
      expect(c.inProgressExists()).toBe(false);
      expect(c.fromInsideLatest()).toBe(false);
    });
  });

  it('warns when the loaded ledger range does not cover the period', async () => {
    const { c, el } = await make(baseData({ loadedRange: { from: '2026-11-10', to: '2026-11-30' } }));
    expect(c.coverageMissing()).toBe(true);
    expect(el.textContent).toContain('SAVE_PERIOD.WARN.COVERAGE');
    expect(c.canSave()).toBe(true);
  });

  it('the payload is exactly the form\'s draft payload', async () => {
    const { c } = await make(baseData({ closingBalance: 321.5 }));
    await c.save();
    expect(service['save']).toHaveBeenCalledTimes(1);
    expect(sentPayload()).toMatchObject({
      id: '', accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', closingBalance: 321.5, status: 'in-progress', attachment: [],
    });
    expect(sentPayload().transactions.every((t: ReconciliationTransaction) => t.reconcile === true)).toBe(true);
  });

  describe('saving', () => {
    it('saved: closes with the new period\'s id', async () => {
      const { c } = await make();
      await c.save();
      expect(ref.setResult).toHaveBeenCalledWith({ kind: 'saved', id: 'new-1', keepFile: false, from: '2026-11-01' });
      expect(ref.close).toHaveBeenCalledWith({ kind: 'saved', id: 'new-1', keepFile: false, from: '2026-11-01' });
    });

    it('saved without an id: closes saved with no id (the page then opens the list)', async () => {
      service['save'].mockResolvedValue({ kind: 'saved', id: null });
      const { c } = await make();
      await c.save();
      expect(ref.close).toHaveBeenCalledWith({ kind: 'saved', id: null, keepFile: false, from: '2026-11-01' });
    });

    it('FAILED: shows the SERVER message, stays open, and the user may fix it and save again', async () => {
      service['save'].mockResolvedValueOnce({ kind: 'failed', message: 'Reconciliation Date Already Used' });
      const { c, el, fixture } = await make();
      await c.save();
      fixture.detectChanges();
      expect(ref.close).not.toHaveBeenCalled();
      expect(c.serverError()).toBe('Reconciliation Date Already Used');
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('Reconciliation Date Already Used');
      expect(c.canSave()).toBe(true);
      await c.save();
      expect(service['save']).toHaveBeenCalledTimes(2);
      expect(ref.close).toHaveBeenCalledTimes(1);
    });

    it('FAILED with an odd message: cut to 300 characters inside a bidi-safe element; an HTML page or no text shows nothing (the refusal is still not "unknown")', async () => {
      service['save'].mockResolvedValueOnce({ kind: 'failed', message: 'مرحبا '.repeat(200) });
      const { c, el, fixture } = await make();
      await c.save();
      fixture.detectChanges();
      expect(Array.from(c.serverError()).length).toBe(300);
      expect(el.querySelector('[role="alert"] bdi[dir="auto"]')?.textContent).toBe(c.serverError());
      expect(c.phase()).not.toBe('unknown');
      service['save'].mockResolvedValueOnce({ kind: 'failed', message: '<html>Bad Gateway</html>' });
      await c.save();
      expect(c.serverError()).toBe('');
      expect(c.phase()).not.toBe('unknown');
    });

    it('in-flight lock: a second press while the first is running is ignored', async () => {
      let release!: (o: SaveOutcome) => void;
      service['save'].mockReturnValue(new Promise<SaveOutcome>(r => { release = r; }));
      const { c } = await make();
      const first = c.save();
      await Promise.resolve();
      expect(c.busy()).toBe(true);
      expect(c.canSave()).toBe(false);                        // the button is off while saving
      await c.save();                                         // double click
      release({ kind: 'saved', id: 'x' });
      await first;
      expect(service['save']).toHaveBeenCalledTimes(1);
    });

    it('cancel is ignored while a save is running', async () => {
      const { c } = await make();
      c.busy.set(true);
      c.cancel();
      expect(ref.close).not.toHaveBeenCalled();
      c.busy.set(false);
      c.cancel();
      expect(ref.close).toHaveBeenCalledWith(null);
    });
  });

  describe('NO ANSWER: the period may exist, so no blind second save', () => {
    const unknown = async () => {
      service['save'].mockResolvedValue({ kind: 'unknown' });
      const t = await make();
      await t.c.save();
      t.fixture.detectChanges();
      return t;
    };

    it('shows the unknown state, keeps the dialog open and turns Save off', async () => {
      const { c, el } = await unknown();
      expect(c.phase()).toBe('unknown');
      expect(ref.close).not.toHaveBeenCalled();
      expect(c.canSave()).toBe(false);
      expect(el.textContent).toContain('SAVE_PERIOD.UNKNOWN_MSG');
      expect(el.textContent).toContain('SAVE_PERIOD.CHECK_LIST');
    });

    it('pressing Save again does nothing', async () => {
      const { c } = await unknown();
      await c.save();
      expect(service['save']).toHaveBeenCalledTimes(1);
    });

    it('"Check reconciliations list" that finds the period closes as saved with its id', async () => {
      const { c } = await unknown();
      service['findCreated'].mockResolvedValue('found-9');
      await c.checkList();
      expect(service['findCreated']).toHaveBeenCalledWith('bank-1', '2026-11-01');
      expect(ref.close).toHaveBeenCalledWith({ kind: 'saved', id: 'found-9', keepFile: false, from: '2026-11-01' });
    });

    it('a check that finds nothing allows saving again, by the user\'s own press', async () => {
      const { c } = await unknown();
      await c.checkList();
      expect(c.phase()).toBe('none-found');
      expect(c.canSave()).toBe(true);
      expect(service['save']).toHaveBeenCalledTimes(1);       // checking never saves
    });

    it('a check that cannot run keeps Save off and says so', async () => {
      const { c, el, fixture } = await unknown();
      service['findCreated'].mockRejectedValue(new Error('network'));
      await c.checkList();
      fixture.detectChanges();
      expect(c.phase()).toBe('unknown');
      expect(c.checkFailed()).toBe(true);
      expect(c.canSave()).toBe(false);
      expect(el.textContent).toContain('SAVE_PERIOD.CHECK_FAILED');
    });
  });

  it('shows money through the company pipe: an opening balance of 112123111 reads 112,123,111.000', async () => {
    service['openingBalance'].mockResolvedValue(112123111);
    const { fixture } = await make();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('112,123,111.000');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('112123111');
  });

  it('the total of the ticked rows also goes through the company pipe', async () => {
    const { fixture } = await make(baseData({ rows: [tx('big', { Debit: 112123111, Credit: 0 })] }));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('112,123,111.000');
  });

  it('the summary counts the rows that will really be ticked (not the rows matched, not the ones left out)', async () => {
    const rows = [tx('in'), tx('late', { date: '2026-12-15' }), tx('done', { reconcile: true })];
    const { c, el, fixture } = await make(baseData({ rows }));
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { BANKING_OVERVIEW: { SAVE_PERIOD: { SUMMARY: '{{count}} will be ticked' } } });
    translate.use('en');
    fixture.detectChanges();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('2 will be ticked');   // in + late; done is never sent
    c.leaveOutside.set(true);
    fixture.detectChanges();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('1 will be ticked');
  });

  it('the start date cannot be edited: it is only shown', async () => {
    const { el } = await make();
    expect(el.querySelector('.sp-readonly')?.textContent?.trim()).toBe('2026-11-01');
  });
});
