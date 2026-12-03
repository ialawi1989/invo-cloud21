import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideTranslateService } from '@ngx-translate/core';
import * as XLSX from 'xlsx';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { FileReconcileModalComponent } from '../../components/file-reconcile-modal/file-reconcile-modal.component';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { parseGenericCsv } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { FileReconciliationComponent } from '../../pages/file-reconciliation/file-reconciliation.component';
import { ReconciliationFilesService } from '../../reconciliation-files/services/reconciliation-files.service';
import { BankingOverviewService } from '../../services/banking-overview.service';
import { ReconciliationTransaction } from '../../services/banking-overview.types';
import { MatchExportComponent } from '../match-export/match-export.component';
import { MatchOverlay } from './match-overlay';

const book = (id: string, over: Partial<ReconciliationTransaction>): ReconciliationTransaction => ({
  id, reference: 'Invoice Payment', referenceId: null, referenceNumber: `X-${id}`, transactionDetails: '', date: '2026-11-05',
  Debit: 0, Credit: 0, reconcile: false, reconciliationId: null, ...over,
} as ReconciliationTransaction);

const HEAD = 'Date,Description,Reference,Debit,Credit';
const CSV = [
  HEAD,
  '2026-11-01,E,,,50.000',          // the engine matches it with ledger e
  '2026-11-02,M,,,30.000',          // matched by hand with ledger m (31)
  '2026-11-03,F,,,99.500',          // a bank fee pair with ledger f (100)
  '2026-11-04,G,,,200.000',         // an accepted suggestion with ledger g1 + g2
  '2026-11-09,N,,,7.777',           // stays unmatched
].join('\n');
const BOOKS = [
  book('e', { Debit: 50, date: '2026-11-01' }), book('m', { Debit: 31, date: '2026-11-02' }), book('f', { Debit: 100, date: '2026-11-03' }),
  book('g1', { Debit: 120, date: '2026-11-04' }), book('g2', { Debit: 80, date: '2026-11-04' }), book('nl', { Credit: 8.888, date: '2026-11-09' }),
];

const readBlob = (blob: Blob): Promise<Uint8Array> => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
  fr.onerror = () => reject(fr.error);
  fr.readAsArrayBuffer(blob);
});

/** Captures every Blob handed to URL.createObjectURL and every anchor click, and spies on every way to reach the network. */
function spyDownloads() {
  const blobs: Blob[] = [];
  const names: string[] = [];
  const create = vi.fn((b: Blob) => { blobs.push(b); return 'blob:test'; });
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = create;
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  // The network spies are armed by the test AFTER the component is set up. The translation loader's own requests (i18n/...) are
  // not the export's: only a fetch, or an XHR to anything else, counts as the export reaching out.
  const fetchSpy = vi.fn();
  const outside: string[] = [];
  const g = globalThis as unknown as { fetch: unknown };
  const realFetch = g.fetch;
  let armed = false;
  return {
    blobs, names, create,
    arm: () => {
      if (armed) return;
      armed = true;
      g.fetch = fetchSpy;
      const realOpen = XMLHttpRequest.prototype.open;
      vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(function (this: XMLHttpRequest, ...args: unknown[]) {
        const url = String(args[1]);
        if (!url.startsWith('i18n/')) outside.push(url);
        return (realOpen as (...a: unknown[]) => void).apply(this, args);
      });
    },
    network: () => fetchSpy.mock.calls.length + outside.length,
    restore: () => { g.fetch = realFetch; },
  };
}

// ───────────────────────────── the reconcile modal ─────────────────────────────

describe('FileReconcileModalComponent: export', () => {
  let dl: ReturnType<typeof spyDownloads>;

  const make = (csv: string, books: ReconciliationTransaction[], tune: (c: FileReconcileModalComponent) => void = () => undefined) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: { transactions: books, accountId: 'bank-1', from: '2026-11-01', to: '2026-11-30', onEntryCreated: vi.fn() } },
        { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconcileModalComponent);
    const c = fixture.componentInstance;
    c.applyFile(parseGenericCsv(csv), 'Nov statement.csv');
    c.dateWindow.set(0);
    c.amountTol.set(0);
    c.method.set('amount-date');
    tune(c);
    fixture.detectChanges();
    const exporter = () => fixture.debugElement.query(By.directive(MatchExportComponent)).componentInstance as MatchExportComponent;
    return { c, fixture, el: fixture.nativeElement as HTMLElement, exporter };
  };

  /** Engine pair + bank fee pair + a manual group + an accepted suggestion + one unmatched line on each side. */
  const everything = () => {
    const w = make(CSV, BOOKS, x => x.overlay.setFeeTolerance(0.5));
    const un = w.c.result()!.unmatchedFile1.map(r => w.c.overlay.statementKeyOf(r)!);
    const mKey = un.find(k => w.c.overlay.statementLine(k)!.description === 'M')!;
    const mLedger = w.c.result()!.unmatchedFile2.map(r => w.c.overlay.ledgerKeyOf(r)!).find(k => w.c.overlay.ledgerLine(k)!.minor === 31000)!;
    expect(w.c.overlay.match({ statement: [mKey], ledger: [mLedger] }).ok).toBe(true);
    const sug = w.c.overlay.suggestions(w.c.result()).suggestions;
    expect(sug).toHaveLength(1);
    expect(w.c.overlay.acceptSuggestion(sug[0].id).ok).toBe(true);
    w.fixture.detectChanges();
    return w;
  };

  const parse = (bytes: Uint8Array) => {
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    return { text, rows: text.slice(1).split('\r\n').filter(Boolean).map(l => l.split(',')) };
  };

  beforeEach(() => { dl = spyDownloads(); });
  afterEach(() => { dl.restore(); vi.restoreAllMocks(); });

  it('CSV: one file, a BOM, every group origin, every unmatched row, the right file name, and no request of any kind', async () => {
    const { exporter } = everything();
    dl.arm();
    exporter().exportCsv();
    expect(dl.blobs).toHaveLength(1);
    const bytes = await readBlob(dl.blobs[0]);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const { text, rows } = parse(bytes);
    for (const o of ['ORIGIN_ENGINE', 'ORIGIN_MANUAL', 'ORIGIN_FEE', 'ORIGIN_SUGGESTION']) expect(text).toContain(o);
    const section = (key: string) => rows.filter(r => r[0] === `BANKING_OVERVIEW.EXPORT.${key}`);
    expect(section('SHEET_MATCHED')).toHaveLength(5);                                // 1 + 1 + 1 + 2 links
    expect(section('SHEET_UNMATCHED_STATEMENT')).toHaveLength(1);
    expect(section('SHEET_UNMATCHED_LEDGER')).toHaveLength(1);
    expect(section('SHEET_DIFFERENCES')).toHaveLength(2);                             // manual (-1) and fee (-0.5)
    expect(dl.names[0]).toMatch(/^reconciliation-Nov-statement-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(dl.blobs[0].type).toBe('text/csv;charset=utf-8');
    expect(dl.network()).toBe(0);
  });

  it('CSV Summary: a 1:n statement line is counted once in the totals', async () => {
    const { exporter } = everything();
    exporter().exportCsv();
    const { rows } = parse(await readBlob(dl.blobs[0]));
    const item = (label: string) => rows.find(r => r[0] === 'BANKING_OVERVIEW.EXPORT.SHEET_SUMMARY' && r[16] === label)?.[17];
    expect(item('BANKING_OVERVIEW.EXPORT.TOTAL_MATCHED: BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.STATEMENT_CREDIT')).toBe('379.500');   // 50 + 30 + 99.5 + 200
    expect(item('BANKING_OVERVIEW.EXPORT.TOTAL_MATCHED: BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.LEDGER_DEBIT')).toBe('381.000');       // 50 + 31 + 100 + 200
    expect(item('BANKING_OVERVIEW.EXPORT.GROUPS')).toBe('4');
    expect(item('BANKING_OVERVIEW.EXPORT.LINKS')).toBe('5');
    expect(item('BANKING_OVERVIEW.EXPORT.PERIOD_FROM')).toBe('2026-11-01');
    expect(item('BANKING_OVERVIEW.EXPORT.FILE')).toBe('Nov statement.csv');
  });

  it('Excel: a workbook with the five sheets, built without any request', async () => {
    const { exporter } = everything();
    dl.arm();
    await exporter().exportExcel();
    expect(dl.blobs).toHaveLength(1);
    const wb = XLSX.read(await readBlob(dl.blobs[0]), { type: 'array' });
    expect(wb.SheetNames).toHaveLength(5);
    expect(wb.SheetNames[0]).toBe('BANKING_OVERVIEW.EXPORT.SHEET_MATCHED'.slice(0, 31));
    expect(dl.names[0]).toMatch(/\.xlsx$/);
    expect(dl.network()).toBe(0);
  });

  it('the Export button is enabled with a live result and shows the notice about bank descriptions', () => {
    const { el } = everything();
    const trigger = el.querySelector<HTMLButtonElement>('app-match-export button')!;
    expect(trigger).not.toBeNull();
    expect(trigger.disabled).toBe(false);
    expect(el.querySelector('app-match-export')!.textContent).toContain('BANKING_OVERVIEW.EXPORT.NOTICE');
  });

  it('with the Date order undecided the button is disabled and nothing can be exported', () => {
    const csv = [HEAD, '05/11/2026,Dep,,,100.000'].join('\n');
    const { c, el } = make(csv, BOOKS, x => x.method.set('both'));
    expect(c.dateModel.blocked()).toBe(true);
    const b = el.querySelector<HTMLButtonElement>('app-match-export button');
    expect(b === null || b.disabled).toBe(true);                                      // hidden with the results, or disabled
    expect(dl.create).not.toHaveBeenCalled();
  });

  it('the control itself refuses to export while idle or without a result (guard inside the component)', async () => {
    const overlay = new MatchOverlay();
    const meta = { fileName: 'f.csv', accountName: '', from: '', to: '', method: 'amount-date', tolerance: 0, dateWindow: 0 };
    const empty = { matched: [], unmatchedFile1: [], unmatchedFile2: [] };
    const idleResult = overlay.apply(empty, { scope: {}, idle: true, afterDecimal: 3, statement: [], ledger: [], rerun: () => empty });
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
    const f = TestBed.createComponent(MatchExportComponent);
    f.componentRef.setInput('overlay', overlay);
    f.componentRef.setInput('result', idleResult);
    f.componentRef.setInput('meta', meta);
    f.detectChanges();
    expect(f.componentInstance.enabled()).toBe(false);
    expect(f.nativeElement.querySelector('button').disabled).toBe(true);
    f.componentInstance.exportCsv();
    await f.componentInstance.exportExcel();
    f.componentRef.setInput('result', null);
    f.detectChanges();
    expect(f.componentInstance.enabled()).toBe(false);
    f.componentInstance.exportCsv();
    expect(dl.create).not.toHaveBeenCalled();
    const live = overlay.apply(empty, { scope: {}, idle: false, afterDecimal: 3, statement: [], ledger: [], rerun: () => empty });
    f.componentRef.setInput('result', live);
    f.detectChanges();
    expect(f.componentInstance.enabled()).toBe(true);
    expect(f.nativeElement.querySelector('button').disabled).toBe(false);
  });
});

// ───────────────────────────── the file page ─────────────────────────────

describe('FileReconciliationComponent: export', () => {
  let dl: ReturnType<typeof spyDownloads>;
  let books: ReconciliationTransaction[];

  const OK_CSV = ['Date,Debit,Credit', '2026-11-05,,100.000', '2026-11-06,,5.000'].join('\n');
  const make = async (csv = OK_CSV, method: 'amount-date' | 'both' = 'amount-date') => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'bank-1' } } } },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
        { provide: BankingOverviewService, useValue: {
          getReconciliationList: vi.fn().mockResolvedValue({ list: [], count: 0, pageCount: 1 }),
          getTransactions: vi.fn(async () => ({ list: books, count: books.length, pageCount: 1 })),
          getTransactionsByTransactionNumber: vi.fn().mockResolvedValue([]), getAccountName: vi.fn().mockResolvedValue('Main bank / HQ'),
        } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } },
        { provide: PrivilegeService, useValue: { check: () => true } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        { provide: CreateEntryService, useValue: { checkLedger: vi.fn() } },
        { provide: ReconciliationFilesService, useValue: { upload: vi.fn(), list: vi.fn().mockResolvedValue([]), downloadUrl: vi.fn(), remove: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FileReconciliationComponent);
    const c = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    c.accountId.set('bank-1');
    c.accountName.set('Main bank / HQ');
    c.file1.set(parseGenericCsv(csv));
    c.file1Name.set('stmt.csv');
    c.mapping1.set({ referenceCol: null, amountCol: null, dateCol: 'Date' });
    c.amountMode.set('split');
    c.debitCol.set('Debit');
    c.creditCol.set('Credit');
    c.method.set(method);
    c.tolerance.set(0);
    c.dateWindow.set(0);
    c.dateRange.set({ start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) });
    await c.fetchOurData();
    await c.runReconciliation();
    c.entry.set('open-file-page');
    fixture.detectChanges();
    return { c, fixture, el: fixture.nativeElement as HTMLElement };
  };

  beforeEach(() => { dl = spyDownloads(); books = [book('a', { Debit: 100, date: '2026-11-05' })]; });
  afterEach(() => { dl.restore(); vi.restoreAllMocks(); });

  it('sits next to Save as in-progress inside the guarded page and exports the final result', async () => {
    const { c, fixture, el } = await make();
    const save = el.querySelector('.fr-save')!;
    expect(save.querySelector('app-match-export')).not.toBeNull();
    const exporter = fixture.debugElement.query(By.directive(MatchExportComponent)).componentInstance as MatchExportComponent;
    dl.arm();
    exporter.exportCsv();
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await readBlob(dl.blobs[0]));
    expect(text).toContain('ORIGIN_ENGINE');
    expect(text).toContain('2026-11-01');                                             // the period comes from the page's range
    expect(text).toContain('Main bank / HQ');
    expect(dl.names[0]).toMatch(/^reconciliation-Main-bank-HQ-\d{4}-\d{2}-\d{2}\.csv$/);   // the "/" cannot reach the file name
    expect(c.matchedCount()).toBe(1);
    expect(dl.network()).toBe(0);
  });

  it('the S1 entry rule is not bypassed: with the page guarded there is no export control at all', async () => {
    const { c, fixture, el } = await make();
    c.entry.set('hidden' as never);
    fixture.detectChanges();
    expect(el.querySelector('app-match-export')).toBeNull();
    c.entry.set('blocked' as never);
    fixture.detectChanges();
    expect(el.querySelector('app-match-export')).toBeNull();
  });

  it('the Export button is disabled while the Date order is undecided', async () => {
    const { c, fixture, el } = await make(['Date,Debit,Credit', '05/11/2026,,100.000'].join('\n'), 'both');
    fixture.detectChanges();
    expect(c.dateModel.blocked()).toBe(true);
    const b = el.querySelector<HTMLButtonElement>('app-match-export button');
    expect(b === null || b.disabled).toBe(true);
  });
});
