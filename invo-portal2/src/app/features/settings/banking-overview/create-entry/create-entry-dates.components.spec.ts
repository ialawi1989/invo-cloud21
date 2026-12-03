import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { CreateEntryBulkComponent } from './bulk/create-entry-bulk.component';
import { CreateEntryDialogComponent } from './dialog/create-entry-dialog.component';
import { CreateEntryService } from './services/create-entry.service';
import { CreateEntryBulkData, CreateEntryDialogData, StatementLine } from './models/create-entry.types';

const BRANCH = { id: 'br-1', name: 'Main' };
const OFFSET = { id: 'exp-1', name: 'Bank charges', type: 'Expense' };
const METHOD = { id: 'pm-1', name: 'Bank transfer', accountId: 'bank-1' };

const service = () => ({
  getBranches: vi.fn().mockResolvedValue([BRANCH]), getAccounts: vi.fn().mockResolvedValue([OFFSET]), getTaxes: vi.fn().mockResolvedValue([]),
  getLock: vi.fn().mockResolvedValue(null), resolveMethods: vi.fn().mockResolvedValue([METHOD]), transferLookalike: vi.fn().mockResolvedValue(null),
  getSuppliers: vi.fn().mockResolvedValue({ items: [], hasMore: false }), ledgerSpan: vi.fn().mockResolvedValue([]), create: vi.fn(),
});

const ambiguous: StatementLine = { key: 'k', date: '', dateChoices: ['2026-11-05', '2026-05-11'], amount: 5, direction: 'out', reference: 'R1', description: '' };

describe('ambiguous statement dates (a date such as 05/11/2026)', () => {
  it('dialog: starts empty, blocks the entry, offers both readings, and is settled by the user\'s choice', async () => {
    const data: CreateEntryDialogData = {
      line: ambiguous, accountId: 'bank-1', privileges: { expense: true, journal: true }, period: null, knownIds: new Set<string>(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data }, { provide: MODAL_REF, useValue: { close: vi.fn(), setResult: vi.fn() } },
        { provide: CreateEntryService, useValue: service() },
        { provide: ModalService, useValue: { open: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryDialogComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.offset.set(OFFSET);

    expect(c.date()).toBe('');
    expect(c.errors()).toContain('NO_DATE');
    expect(c.canSubmit()).toBe(false);
    expect(c.dateChoices).toEqual(['2026-11-05', '2026-05-11']);
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.ce-choices button');
    expect(buttons).toHaveLength(2);                      // day first, month first

    buttons[1].click();                                    // the user chooses "month first"
    fixture.detectChanges();
    expect(c.date()).toBe('2026-05-11');
    expect(c.canSubmit()).toBe(true);
    expect((fixture.nativeElement as HTMLElement).querySelector('.ce-choices')).toBeNull();   // the question goes away
  });

  it('bulk: the line is blocked and must be opened on its own; the others still go', async () => {
    const data: CreateEntryBulkData = {
      lines: [ambiguous, { ...ambiguous, key: 'B', date: '2026-11-10', dateChoices: undefined, reference: 'B' }], accountId: 'bank-1',
      privileges: { expense: true, journal: true }, period: null, knownIds: new Set<string>(), onLineResult: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data }, { provide: MODAL_REF, useValue: { close: vi.fn() } },
        { provide: CreateEntryService, useValue: service() },
        { provide: ModalService, useValue: { open: vi.fn(() => ({ afterClosed: () => Promise.resolve(true) })) } },
      ],
    });
    const fixture = TestBed.createComponent(CreateEntryBulkComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.offset.set(OFFSET);
    expect(c.view()[0].error).toBe('DATE_AMBIGUOUS');
    expect(c.view()[1].error).toBeNull();
    expect(c.toCreate().map(v => v.r.line.key)).toEqual(['B']);
  });
});
