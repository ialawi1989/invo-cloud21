import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationListRow } from '../../services/banking-overview.types';
import { ReconciliationsComponent } from './reconciliations.component';

const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);
const shown = (s: string) => FSI + s + PDI;
const row = { id: 'r1' } as ReconciliationListRow;

type Privates = { undo(r: ReconciliationListRow): Promise<void>; confirmDelete(r: ReconciliationListRow): Promise<void> };

describe('ReconciliationsComponent: the server\'s message on undo / delete', () => {
  let svc: Record<string, ReturnType<typeof vi.fn>>;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  const make = () => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BankingOverviewService, useValue: svc },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: ModalService, useValue: { open: vi.fn(() => ({ afterClosed: () => Promise.resolve(true) })) } },
        { provide: ToastService, useValue: toast },
      ],
    });
    // the list itself is not under test: an empty template keeps the real list page out of it
    TestBed.overrideComponent(ReconciliationsComponent, { set: { template: '', imports: [] } });
    return TestBed.createComponent(ReconciliationsComponent).componentInstance as unknown as Privates;
  };

  beforeEach(() => {
    svc = { undoResult: vi.fn(), deleteResult: vi.fn(), getAccountName: vi.fn().mockResolvedValue('Bank') };
    toast = { success: vi.fn(), error: vi.fn() };
  });

  it('delete refused: the server\'s message is shown under the generic line', async () => {
    svc['deleteResult'].mockResolvedValue({ ok: false, message: 'Reconciliation not found' });
    await make().confirmDelete(row);
    expect(toast.error).toHaveBeenCalledWith('COMMON.DELETE_FAILED', shown('Reconciliation not found'));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('undo refused: the server\'s message is shown under the generic line', async () => {
    svc['undoResult'].mockResolvedValue({ ok: false, message: 'Only Latest Reconciliation Can Be Edited' });
    await make().undo(row);
    expect(toast.error).toHaveBeenCalledWith('COMMON.SAVE_FAILED', shown('Only Latest Reconciliation Can Be Edited'));
  });

  it('a refusal with no message, and an answer with nothing usable, show the generic line alone', async () => {
    svc['deleteResult'].mockResolvedValue({ ok: false, message: '' });
    await make().confirmDelete(row);
    expect(toast.error).toHaveBeenLastCalledWith('COMMON.DELETE_FAILED', undefined);
    TestBed.resetTestingModule();
    svc['undoResult'].mockResolvedValue({ ok: false, message: '<html>Bad Gateway</html>' });
    await make().undo(row);
    expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', undefined);
  });

  it('an HTTP error that was answered shows the body\'s message; no answer shows the generic line alone', async () => {
    svc['deleteResult'].mockRejectedValueOnce(new HttpErrorResponse({ status: 403, error: { success: false, msg: 'Account not found' } }));
    const c = make();
    await c.confirmDelete(row);
    expect(toast.error).toHaveBeenLastCalledWith('COMMON.DELETE_FAILED', shown('Account not found'));
    svc['deleteResult'].mockRejectedValueOnce(new HttpErrorResponse({ status: 0, error: null }));
    await c.confirmDelete(row);
    expect(toast.error).toHaveBeenLastCalledWith('COMMON.DELETE_FAILED', undefined);
  });

  it('undo: an HTTP error that was answered shows the body\'s message; no answer shows the generic line alone', async () => {
    svc['undoResult'].mockRejectedValueOnce(new HttpErrorResponse({ status: 409, error: { success: false, msg: 'Reconciliation not found' } }));
    const c = make();
    await c.undo(row);
    expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', shown('Reconciliation not found'));
    svc['undoResult'].mockRejectedValueOnce(new HttpErrorResponse({ status: 504, error: null }));
    await c.undo(row);
    expect(toast.error).toHaveBeenLastCalledWith('COMMON.SAVE_FAILED', undefined);
  });

  it('success still toasts success only', async () => {
    svc['deleteResult'].mockResolvedValue({ ok: true, message: '' });
    await make().confirmDelete(row);
    expect(toast.success).toHaveBeenCalledWith('COMMON.DELETED_OK');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
