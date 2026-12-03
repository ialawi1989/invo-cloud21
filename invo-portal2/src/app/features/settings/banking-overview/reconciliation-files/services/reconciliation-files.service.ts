import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '@core/http';
import { environment } from '../../../../../../environments/environment';
import { classifyHttpError } from '../../create-entry/services/create-entry.service';
import { ReconciliationFileKind, StoredFile, UploadOutcome, UploadTarget } from '../models/reconciliation-files.types';

/** One row of the server's answer, tolerant of missing fields. */
export function toStoredFile(d: any): StoredFile {
  return {
    id: String(d?.id ?? ''),
    reconciliationId: String(d?.reconciliationId ?? ''),
    kind: d?.kind === 'attachment' ? 'attachment' : 'statement',
    fileName: String(d?.fileName ?? ''),
    contentType: String(d?.contentType ?? ''),
    sizeBytes: Number(d?.sizeBytes ?? 0) || 0,
    uploadedAt: d?.uploadedAt ? String(d.uploadedAt) : null,
  };
}

/**
 * The reconciliation-files API (statement files and form attachments). Four new endpoints; nothing existing is reused or changed.
 * An upload is multipart through `HttpClient` (the portal's upload path: `ApiService` forces a JSON content type, a multipart
 * request must let the browser set the boundary).
 *
 * An upload is NEVER retried here. The outcome says whether the server refused (`failed`, with its words) or gave no answer
 * (`unknown`): the caller decides, and sending the same bytes again is harmless because the server keeps one copy per period.
 */
@Injectable({ providedIn: 'root' })
export class ReconciliationFilesService {
  private api = inject(ApiService);
  private http = inject(HttpClient);
  private baseUrl = environment.backendUrl;

  async upload(file: File, kind: ReconciliationFileKind, target: UploadTarget): Promise<UploadOutcome> {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('kind', kind);
    if ('reconciliationId' in target) {
      form.append('reconciliationId', target.reconciliationId);
    } else {
      form.append('accountId', target.accountId);
      form.append('from', target.from);
    }
    let res: any;
    try {
      res = await firstValueFrom(this.http.post<any>(`${this.baseUrl}accounts/uploadReconciliationFile`, form));
    } catch (e) {
      return classifyHttpError(e);        // a refusal keeps the server's words; no answer / gateway error is `unknown`
    }
    if (res?.success === false) return { kind: 'failed', message: String(res?.msg ?? res?.message ?? '') };
    if (!res?.data?.id) return { kind: 'unknown' };      // "success" without a file: the answer cannot be trusted
    return { kind: 'uploaded', file: toStoredFile(res.data) };
  }

  async list(reconciliationId: string): Promise<StoredFile[]> {
    const res = await this.api.request<any>(this.api.get(`accounts/getReconciliationFiles/${encodeURIComponent(reconciliationId)}`));
    if (res?.success === false) throw new Error(String(res?.msg ?? res?.message ?? ''));
    const data = res?.data;
    const list = Array.isArray(data) ? data : Array.isArray(data?.list) ? data.list : [];
    return list.map(toStoredFile);
  }

  /** A fresh 5-minute link per download, used at once and never stored (each issue is audited on the server). */
  async downloadUrl(fileId: string): Promise<{ url: string; fileName: string }> {
    const res = await this.api.request<any>(this.api.get(`accounts/getReconciliationFileUrl/${encodeURIComponent(fileId)}`));
    if (res?.success === false || !res?.data?.url) throw new Error(String(res?.msg ?? res?.message ?? ''));
    return { url: String(res.data.url), fileName: String(res.data.fileName ?? 'file') };
  }

  /** Resolves with the server's refusal text as `message` when it refuses; throws only when there is no answer. */
  async remove(fileId: string): Promise<{ ok: boolean; message: string }> {
    const res = await this.api.request<any>(this.api.delete(`accounts/deleteReconciliationFile/${encodeURIComponent(fileId)}`));
    return res?.success === false ? { ok: false, message: String(res?.msg ?? res?.message ?? '') } : { ok: true, message: '' };
  }
}
