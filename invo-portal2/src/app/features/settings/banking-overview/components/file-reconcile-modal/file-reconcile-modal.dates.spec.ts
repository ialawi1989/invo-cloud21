import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { PrivilegeService } from '@core/auth/privileges/privilege.service';
import { ModalService } from '@shared/modal/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/modal.tokens';
import { ToastService } from '@shared/components/toast/toast.service';
import { CreateEntryService } from '../../create-entry/create-entry.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { parseGenericCsv } from '../../pages/file-reconciliation/file-reconciliation-csv';
import { FileReconcileModalComponent, FileReconcileModalData } from './file-reconcile-modal.component';

const books = (id: string, ref: string, debit: number, credit: number, date: string): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: ref, transactionDetails: '', date,
  Debit: debit, Credit: credit, reconcile: false, reconciliationId: null,
} as ReconciliationTransaction);

const HEADER = 'Date,Description,Reference,Debit,Credit';

/** The modal hands "Create entry" the date as the bank wrote it, read with the whole column's day/month order. */
describe('FileReconcileModalComponent: statement dates reaching "Create entry"', () => {
  let modalOpen: ReturnType<typeof vi.fn>;

  const make = (rows: string[], transactions: ReconciliationTransaction[] = []) => {
    const data: FileReconcileModalData = { transactions, accountId: 'bank-1', from: '2026-01-01', to: '2026-12-31', onEntryCreated: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: ModalService, useValue: { open: modalOpen } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const c = TestBed.createComponent(FileReconcileModalComponent).componentInstance;
    c.applyFile(parseGenericCsv([HEADER, ...rows].join('\n')), 'statement.csv');
    return c;
  };

  const dialogLine = async (c: FileReconcileModalComponent, index: number) => {
    modalOpen.mockClear();
    await c.flow!.createOne(c.flow!.view()[index]);
    return modalOpen.mock.calls[0][1].data.line as { date: string; dateChoices?: string[]; amount: number; direction: string | null };
  };

  beforeEach(() => {
    modalOpen = vi.fn(() => ({ afterClosed: () => Promise.resolve(null) }));
  });

  it('dd/mm/yyyy: a 13 in the column proves day-first, so every line reaches the dialog with the right date', async () => {
    const c = make(['13/11/2026,Bank charges,,1.500,', '05/11/2026,Card fee,,2.000,']);
    expect(await dialogLine(c, 0)).toMatchObject({ date: '2026-11-13', amount: 1.5, direction: 'out' });
    expect(await dialogLine(c, 1)).toMatchObject({ date: '2026-11-05', amount: 2 });
    expect((await dialogLine(c, 1)).dateChoices).toBeUndefined();
  });

  it('mm/dd/yyyy: a 13 in the month position proves month-first for the whole column', async () => {
    const c = make(['11/13/2026,Bank charges,,1.500,', '11/05/2026,Card fee,,2.000,']);
    expect(await dialogLine(c, 0)).toMatchObject({ date: '2026-11-13' });
    expect(await dialogLine(c, 1)).toMatchObject({ date: '2026-11-05' });
  });

  it('a column with no proof is ambiguous: the dialog gets both readings and no date', async () => {
    const c = make(['05/11/2026,Bank charges,,1.500,']);
    const line = await dialogLine(c, 0);
    expect(line.date).toBe('');
    expect(line.dateChoices).toEqual(['2026-11-05', '2026-05-11']);
  });

  it('ISO dates and times written as text are unchanged', async () => {
    const c = make(['2026-11-05 14:30:00,Bank charges,,1.500,']);
    expect((await dialogLine(c, 0)).date).toBe('2026-11-05');
  });

  it('31 Dec and 1 Jan keep their own year', async () => {
    const c = make(['31/12/2026,A,,1.000,', '01/01/2027,B,,2.000,']);
    expect((await dialogLine(c, 0)).date).toBe('2026-12-31');
    expect((await dialogLine(c, 1)).date).toBe('2027-01-01');
  });

  it('matching is unchanged: it still uses the engine\'s date, exactly as before', async () => {
    // The engine reads 05/11/2026 as 11 May (US order). A books row on 2026-05-11 therefore still matches by amount and
    // date, while the dialog is handed 2026-11-05. Only the date given to "Create entry" changed.
    const c = make(['13/11/2026,Other,,9.000,', '05/11/2026,Card fee,,2.000,'], [books('a', 'X', 0, 2, '2026-05-11')]);
    c.method.set('amount-date');
    const matched = c.result()!.matched.map(p => p.file2['__id']);
    expect(matched).toEqual(['a']);
    expect(c.result()!.unmatchedFile1).toHaveLength(1);
    expect((await dialogLine(c, 0)).date).toBe('2026-11-13');
  });

  it('the rows given to the engine only gained a RawDate column: same lines, same totals', async () => {
    const c = make(['13/11/2026,Bank charges,,1.500,', '05/11/2026,Card fee,,2.000,']);
    const lines = c.prepared().lines;
    expect(lines).toHaveLength(2);
    // The engine's own reading, unchanged: 13/11/2026 is not a date for `new Date`, so it stays as text (such a line cannot
    // match by date), and 05/11/2026 is read month-first. Fixing that is a change to normalizeDate, which is out of scope.
    expect(lines.map(l => l['Date'])).toEqual(['13/11/2026', '2026-05-11']);
    expect(lines.map(l => l['RawDate'])).toEqual(['13/11/2026', '05/11/2026']);
    expect(c.tiles().notInBooks.count).toBe(2);
  });
});
