import * as fs from 'fs';
import * as path from 'path';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ReconciliationFilesPanelComponent } from './reconciliation-files-panel.component';
import { ReconciliationFilesService } from './services/reconciliation-files.service';
import { StoredFile } from './models/reconciliation-files.types';
import { UploadQueue } from './utils/upload-queue';

const file = (id: string, kind: 'statement' | 'attachment', fileName: string): StoredFile =>
  ({ id, reconciliationId: 'r1', kind, fileName, contentType: '', sizeBytes: 2048, uploadedAt: null });

describe('ReconciliationFilesPanelComponent', () => {
  let svc: Record<string, ReturnType<typeof vi.fn>>;
  let toast: Record<string, ReturnType<typeof vi.fn>>;
  let confirm: boolean;
  let open: ReturnType<typeof vi.fn>;

  const make = async (inputs: { reconciliationId?: string | null; readonly?: boolean; queue?: UploadQueue } = {}) => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ReconciliationFilesService, useValue: svc },
        { provide: ToastService, useValue: toast },
        { provide: ModalService, useValue: { open } },
      ],
    });
    const fixture = TestBed.createComponent(ReconciliationFilesPanelComponent);
    const queue = inputs.queue ?? new UploadQueue(vi.fn(async () => ({ kind: 'unknown' as const })));
    fixture.componentRef.setInput('queue', queue);
    fixture.componentRef.setInput('reconciliationId', inputs.reconciliationId ?? 'r1');
    fixture.componentRef.setInput('readonly', inputs.readonly ?? false);
    fixture.componentRef.setInput('target', { reconciliationId: 'r1' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { c: fixture.componentInstance, fixture, el: fixture.nativeElement as HTMLElement, queue };
  };

  beforeEach(() => {
    svc = {
      list: vi.fn().mockResolvedValue([file('s1', 'statement', 'bank.csv'), file('a1', 'attachment', 'receipt.pdf')]),
      downloadUrl: vi.fn().mockResolvedValue({ url: 'https://files/x', fileName: 'bank.csv' }),
      remove: vi.fn().mockResolvedValue({ ok: true, message: '' }),
      upload: vi.fn(),
    };
    toast = { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() };
    confirm = true;
    open = vi.fn(() => ({ afterClosed: () => Promise.resolve(confirm) }));
  });
  afterEach(() => vi.restoreAllMocks());

  it('lists the stored files; the statement says "Download statement", an attachment says "Download"', async () => {
    const { el } = await make();
    const rows = Array.from(el.querySelectorAll('.rfp-item'));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('bank.csv');
    expect(rows[0].textContent).toContain('DOWNLOAD_STATEMENT');
    expect(rows[1].textContent).toContain('BANKING_OVERVIEW.FILES.DOWNLOAD');
    expect(rows[1].textContent).not.toContain('DOWNLOAD_STATEMENT');
  });

  it('the CSV formula note sits with the statement download, and not without a statement', async () => {
    const { el } = await make();
    expect(el.querySelector('.rfp-note')?.textContent).toContain('CSV_NOTE');
    svc['list'].mockResolvedValue([file('a1', 'attachment', 'receipt.pdf')]);
    TestBed.resetTestingModule();
    const again = await make();
    expect(again.el.querySelector('.rfp-note')).toBeNull();
  });

  describe('the purge note (statement files only)', () => {
    const note = (el: HTMLElement) => el.querySelector('.rfp-note--purge');

    it('is shown beside a stored statement, in an open period', async () => {
      const { el } = await make();
      expect(note(el)?.textContent).toContain('BANKING_OVERVIEW.FILES.PURGE_NOTE');
    });

    it('is shown in a closed period too', async () => {
      const { el } = await make({ readonly: true });
      expect(note(el)?.textContent).toContain('BANKING_OVERVIEW.FILES.PURGE_NOTE');
    });

    it('is hidden when there are only ordinary attachments', async () => {
      svc['list'].mockResolvedValue([file('a1', 'attachment', 'receipt.pdf'), file('a2', 'attachment', 'scan.png')]);
      const { el } = await make();
      expect(el.querySelectorAll('.rfp-item')).toHaveLength(2);
      expect(note(el)).toBeNull();
    });

    it('is hidden when there are no files at all', async () => {
      svc['list'].mockResolvedValue([]);
      const { el } = await make();
      expect(note(el)).toBeNull();
    });

    it('is hidden for a statement that is only waiting to upload (nothing stored yet)', async () => {
      svc['list'].mockResolvedValue([]);
      const queue = new UploadQueue(vi.fn(async () => ({ kind: 'unknown' as const })));
      queue.add(new File(['x'], 'bank.csv'), 'statement');
      const { el } = await make({ queue });
      expect(note(el)).toBeNull();
    });

    it('appears once, not once per file', async () => {
      svc['list'].mockResolvedValue([file('s1', 'statement', 'a.csv'), file('s2', 'statement', 'b.csv')]);
      const { el } = await make();
      expect(el.querySelectorAll('.rfp-note--purge')).toHaveLength(1);
    });

    it('has the same key in English and Arabic, with real Arabic text', () => {
      const dir = path.join(__dirname, '..', 'i18n');
      const en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8')).BANKING_OVERVIEW.FILES;
      const ar = JSON.parse(fs.readFileSync(path.join(dir, 'ar.json'), 'utf8')).BANKING_OVERVIEW.FILES;
      expect(en.PURGE_NOTE).toBe('The statement file is deleted one month after the reconciliation is closed. Download what you need before then.');
      expect(ar.PURGE_NOTE).toMatch(/[\u0600-ۿ]/);
      expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    });
  });

  it('download asks for a fresh link and opens it without opener rights', async () => {
    const spy = vi.spyOn(window, 'open').mockReturnValue(null);
    const { c } = await make();
    await c.download(c.stored()[0]);
    expect(svc['downloadUrl']).toHaveBeenCalledWith('s1');
    expect(spy).toHaveBeenCalledWith('https://files/x', '_blank', 'noopener,noreferrer');
  });

  it('a failed download says so and opens nothing', async () => {
    const spy = vi.spyOn(window, 'open').mockReturnValue(null);
    svc['downloadUrl'].mockRejectedValue(new Error('gone'));
    const { c } = await make();
    await c.download(c.stored()[0]);
    expect(spy).not.toHaveBeenCalled();
    expect(toast['error']).toHaveBeenCalledWith('BANKING_OVERVIEW.FILES.DOWNLOAD_FAILED', String.fromCharCode(0x2068) + 'gone' + String.fromCharCode(0x2069));
    expect(c.downloading()).toBe('');
  });

  it('remove asks first; confirmed, it deletes and reloads the list', async () => {
    const { c } = await make();
    await c.remove(c.stored()[1]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(svc['remove']).toHaveBeenCalledWith('a1');
    expect(svc['list']).toHaveBeenCalledTimes(2);
  });

  it('remove declined deletes nothing', async () => {
    confirm = false;
    const { c } = await make();
    await c.remove(c.stored()[1]);
    expect(svc['remove']).not.toHaveBeenCalled();
  });

  it('the server refusing a remove shows its words and keeps the list', async () => {
    svc['remove'].mockResolvedValue({ ok: false, message: 'Period is reconciled' });
    const { c } = await make();
    await c.remove(c.stored()[1]);
    expect(toast['error']).toHaveBeenCalledWith('BANKING_OVERVIEW.FILES.REMOVE_FAILED', String.fromCharCode(0x2068) + 'Period is reconciled' + String.fromCharCode(0x2069));
    expect(svc['list']).toHaveBeenCalledTimes(1);
  });

  it('a completed period shows no add and no remove', async () => {
    const { el } = await make({ readonly: true });
    expect(el.querySelector('input[type=file]')).toBeNull();
    expect(el.textContent).not.toContain('FILES.REMOVE');
    expect(el.textContent).toContain('DOWNLOAD_STATEMENT');
  });

  it('picking files queues them; a refused one is explained, not queued', async () => {
    const { c, queue } = await make();
    const input = { files: [new File(['x'], 'ok.pdf'), new File(['x'], 'bad.exe')], value: 'x' };
    c.pick({ target: input } as unknown as Event);
    expect(input.value).toBe('');                       // the same file can be chosen again later
    expect(queue.items().map(i => i.file.name)).toEqual(['ok.pdf']);
    expect(toast['warning']).toHaveBeenCalledTimes(1);
    expect(toast['warning'].mock.calls[0][0]).toContain('ERR.TYPE');
  });

  describe('the server\'s message', () => {
    const FSI = String.fromCharCode(0x2068);
    const PDI = String.fromCharCode(0x2069);

    it('a refused upload shows its reason cut to 300 characters inside a bidi-safe element; a non-message shows no reason', async () => {
      const queue = new UploadQueue(vi.fn(async () => ({ kind: 'failed' as const, message: 'q'.repeat(900) })));
      queue.add(new File(['x'], 'ok.pdf'), 'attachment');
      const { c, fixture, el } = await make({ queue });
      await queue.run({ reconciliationId: 'r1' });
      fixture.detectChanges();
      const why = el.querySelector('.rfp-why bdi[dir="auto"]')?.textContent ?? '';
      expect(Array.from(why).length).toBe(300);
      expect(c.why('<html>Bad Gateway</html>')).toBe('');
      expect(c.why('')).toBe('');
    });

    it('a removal the server refused shows its message under the generic line', async () => {
      svc['remove'].mockResolvedValue({ ok: false, message: 'Not permitted to use reconciliation files' });
      const { c } = await make();
      await c.remove(file('a1', 'attachment', 'receipt.pdf'));
      expect(toast['error']).toHaveBeenCalledWith('BANKING_OVERVIEW.FILES.REMOVE_FAILED', FSI + 'Not permitted to use reconciliation files' + PDI);
    });

    it('a removal with NO ANSWER shows the generic line alone', async () => {
      svc['remove'].mockRejectedValue(new HttpErrorResponse({ status: 0, error: null }));
      const { c } = await make();
      await c.remove(file('a1', 'attachment', 'receipt.pdf'));
      expect(toast['error']).toHaveBeenCalledWith('BANKING_OVERVIEW.FILES.REMOVE_FAILED', undefined);
    });

    it('a removal answered with an HTTP error shows the body\'s message', async () => {
      svc['remove'].mockRejectedValue(new HttpErrorResponse({ status: 403, error: { success: false, msg: 'Not permitted to use reconciliation files' } }));
      const { c } = await make();
      await c.remove(file('a1', 'attachment', 'receipt.pdf'));
      expect(toast['error']).toHaveBeenCalledWith('BANKING_OVERVIEW.FILES.REMOVE_FAILED', FSI + 'Not permitted to use reconciliation files' + PDI);
    });

    it('a download the server refused shows its message; one that failed in our own code shows none', async () => {
      svc['downloadUrl'].mockRejectedValueOnce(new Error('Reconciliation not found'));
      const { c } = await make();
      await c.download(file('a1', 'attachment', 'receipt.pdf'));
      expect(toast['error']).toHaveBeenLastCalledWith('BANKING_OVERVIEW.FILES.DOWNLOAD_FAILED', FSI + 'Reconciliation not found' + PDI);
      svc['downloadUrl'].mockRejectedValueOnce(new TypeError("Cannot read properties of undefined (reading 'url')"));
      await c.download(file('a1', 'attachment', 'receipt.pdf'));
      expect(toast['error']).toHaveBeenLastCalledWith('BANKING_OVERVIEW.FILES.DOWNLOAD_FAILED', undefined);
    });
  });

  it('pending files show their own state; a refusal shows the server words and the retry button', async () => {
    const queue = new UploadQueue(vi.fn(async () => ({ kind: 'failed' as const, message: 'Quota exceeded' })));
    queue.add(new File(['x'], 'ok.pdf'), 'attachment');
    const { c, fixture, el } = await make({ queue });
    expect(el.textContent).toContain('STATE_QUEUED');
    expect(el.querySelector('.rfp-alert button')).toBeNull();
    await queue.run({ reconciliationId: 'r1' });
    fixture.detectChanges();
    expect(el.textContent).toContain('STATE_FAILED');
    expect(el.textContent).toContain('Quota exceeded');
    expect(el.querySelector('.rfp-alert button')).not.toBeNull();
    expect(c.queue().needsRetry()).toBe(true);
  });

  it('retry sends the files again and tells the host when nothing is left unstored', async () => {
    const upload = vi.fn()
      .mockResolvedValueOnce({ kind: 'failed', message: 'x' })
      .mockResolvedValueOnce({ kind: 'uploaded', file: file('n1', 'attachment', 'ok.pdf') });
    const queue = new UploadQueue(upload);
    queue.add(new File(['x'], 'ok.pdf'), 'attachment');
    const { c } = await make({ queue });
    const settled = vi.fn();
    c.settled.subscribe(settled);
    await queue.run({ reconciliationId: 'r1' });
    await c.retry();
    expect(upload).toHaveBeenCalledTimes(2);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('retry with nowhere to send to does nothing', async () => {
    const upload = vi.fn(async () => ({ kind: 'unknown' as const }));
    const queue = new UploadQueue(upload);
    queue.add(new File(['x'], 'ok.pdf'), 'attachment');
    const { c, fixture } = await make({ queue });
    fixture.componentRef.setInput('target', null);
    await c.retry();
    expect(upload).not.toHaveBeenCalled();
    expect(queue.items()[0].state).toBe('queued');
  });

  it('retry that fails again does not tell the host it is settled', async () => {
    const queue = new UploadQueue(vi.fn(async () => ({ kind: 'unknown' as const })));
    queue.add(new File(['x'], 'ok.pdf'), 'attachment');
    const { c } = await make({ queue });
    const settled = vi.fn();
    c.settled.subscribe(settled);
    await c.retry();
    expect(settled).not.toHaveBeenCalled();
  });

  it('the unknown state explains that retrying is safe', async () => {
    const queue = new UploadQueue(vi.fn(async () => ({ kind: 'unknown' as const })));
    queue.add(new File(['x'], 'ok.pdf'), 'attachment');
    const { fixture, el } = await make({ queue });
    await queue.run({ reconciliationId: 'r1' });
    fixture.detectChanges();
    expect(el.textContent).toContain('UNKNOWN_HINT');
  });

  it('a stored file that arrives in the list leaves the pending list (no duplicate row)', async () => {
    const queue = new UploadQueue(vi.fn(async () => ({ kind: 'uploaded' as const, file: file('s1', 'statement', 'bank.csv') })));
    queue.add(new File(['x'], 'bank.csv'), 'statement');
    const { c } = await make({ queue });
    await queue.run({ reconciliationId: 'r1' });
    await c.refresh();
    expect(queue.items()).toEqual([]);
  });

  it('a list that cannot be loaded says so', async () => {
    svc['list'].mockRejectedValue(new Error('x'));
    const { el } = await make();
    expect(el.textContent).toContain('LIST_FAILED');
  });

  it('no period yet: nothing is asked of the server', async () => {
    svc['list'].mockClear();
    await make({ reconciliationId: '0' });
    expect(svc['list']).not.toHaveBeenCalled();
  });
});
