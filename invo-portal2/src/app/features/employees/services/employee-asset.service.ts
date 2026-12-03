import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '@core/http/services/api.service';
import { environment } from '../../../../environments/environment';
import {
  FILE_ENTITY,
  FileCatalog,
  HrFile,
  EmployeeFileService,
  mapHrFiles,
} from './employee-file.service';

/**
 * Employee asset assignments — company property in someone's hands.
 *
 * ── RESPONSE SHAPES ARE ASSUMED, NOT PROVEN ──────────────────────────────────
 * Like documents, none of this has executed. Every field is defaulted, and the
 * two SERVER-COMPUTED fields — `isOverdue` and `daysUntilReturn` — are typed
 * nullable and taken exactly as sent.
 *
 * `isOverdue: boolean | null` is the important one. It would be trivial to
 * write `isOverdue: r?.isOverdue === true` and get a clean boolean, and that is
 * precisely the bug: an assignment whose overdue flag never arrived would
 * render as "not overdue", which is a claim the server never made. The server's
 * rule also has a subtlety this side does not know about — only OPEN
 * assignments can be overdue, so a laptop returned three months late is not
 * flagged — and a client-side recomputation would disagree with it and with the
 * EOS clearance gate that shares the definition.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type AssetFile = HrFile;

/** Row-level acknowledgement state (Superseded is never reported on a row). */
export type AckStatus = 'Pending' | 'Signed' | 'none';

export type AckLanguage = 'en' | 'ar';

/** One acknowledgement form, as served by `employee/getAssetAcknowledgement`. */
export interface AssetAcknowledgement {
  id: string;
  assignmentId: string;
  employeeId: string;
  status: 'Pending' | 'Signed' | 'Superseded';
  formVersion: number;
  language: AckLanguage;
  /** The exact text shown and signed. Ends with the "Signature:" line. */
  renderedText: string;
  assetSnapshot: {
    employeeName: string;
    category: string;
    description: string;
    serialNumber: string | null;
    assignedDate: string | null;
    assetTag: string;
    companyName: string | null;
  };
  signedAt: string | null;
  signerEmployeeId: string | null;
  signerName: string | null;
  signedByRole: 'self' | 'hr' | null;
  /** `data:image/png;base64,…`, present once signed. */
  signatureImage: string | null;
  /** Server verdict: the caller is the employee or holds `sign`, and the form is Pending. */
  canSign: boolean;
  createdAt: string | null;
}

export interface AssetAssignment {
  id: string;
  employeeId: string;
  assetTag: string;
  category: string;
  description: string;
  serialNumber: string | null;
  value: number | null;
  assignedDate: string | null;
  expectedReturnDate: string | null;
  returnDate: string | null;
  conditionOut: string | null;
  conditionIn: string | null;
  status: string | null;
  notes: string | null;
  /**
   * Computed by the server from `status` and `expectedReturnDate`.
   *
   * Null means the server did not say — rendered as unknown, never as "fine".
   */
  /** Digital acknowledgement state on this row. `none` = never opened. */
  ackStatus: AckStatus;
  signedAt: string | null;
  signerName: string | null;
  isOverdue: boolean | null;
  /** Whole days until the expected return, negative once past. Null if unsent. */
  daysUntilReturn: number | null;
  files: AssetFile[];
}

/**
 * One status from the server's catalogue.
 *
 * ── THE TWO FLAGS ARE THE VALIDATION RULES ───────────────────────────────────
 * `expectsReturn` decides whether a status may carry a return date and an
 * inbound condition; `closesAssignment` decides whether the item is still out.
 *
 * **Read them from here, never hardcode which statuses need what.** The server
 * refuses on these exact flags (`employeeAsset.repo.validate`), and a second
 * copy of "Returned and Damaged need a return date" in the portal is a copy
 * that drifts the moment a status is added — leaving a form that either demands
 * a field the server rejects or omits one it requires, with no way to tell
 * which from the screen.
 */
export interface AssetStatusDescriptor {
  key: string;
  labelKey: string;
  closesAssignment: boolean;
  expectsReturn: boolean;
}

export interface AssetOptionDescriptor {
  key: string;
  labelKey: string;
}

export interface AssetCatalog {
  categories: AssetOptionDescriptor[];
  statuses: AssetStatusDescriptor[];
  conditions: AssetOptionDescriptor[];
}

/** The entity key the file endpoints use for a handover acknowledgement. */
export const ASSET_ENTITY = FILE_ENTITY.asset;

@Injectable({ providedIn: 'root' })
export class EmployeeAssetService {
  private api = inject(ApiService);
  private files = inject(EmployeeFileService);
  private http = inject(HttpClient);

  // ─── Assignments ───────────────────────────────────────────────────────

  async list(employeeId: string): Promise<AssetAssignment[]> {
    const res = await this.api.request<any>(this.api.get(`employee/getAssets/${employeeId}`));
    const rows: any[] = Array.isArray(res?.data) ? res.data : [];
    return rows.map(r => this.mapAssignment(r));
  }

  /**
   * What the employee still holds.
   *
   * The server's definition of "outstanding", which EOS clearance keys on. Kept
   * as its own call rather than filtered from `list()` here — filtering client
   * -side would be a second definition, and the two would disagree the first
   * time a status is added.
   */
  async listOpen(employeeId: string): Promise<AssetAssignment[]> {
    const res = await this.api.request<any>(this.api.get(`employee/getOpenAssets/${employeeId}`));
    const rows: any[] = Array.isArray(res?.data) ? res.data : [];
    return rows.map(r => this.mapAssignment(r));
  }

  async save(payload: Record<string, unknown>): Promise<{ id: string }> {
    const res = await this.api.request<any>(this.api.post('employee/saveAsset', payload));
    // The HR API refuses with HTTP 200 and a body that says no — including the
    // asset-tag clash, whose message names who currently holds it. That message
    // is worth more than anything this layer could substitute, so it is thrown
    // as-is and shown verbatim.
    if (res?.success === false) throw new Error(res?.msg || 'Could not save the assignment');
    return { id: res?.data?.id ?? '' };
  }

  /**
   * Delete an assignment.
   *
   * For correcting a mistaken entry only. Recording that an item came back is a
   * status change — deleting a returned laptop erases the evidence it was ever
   * issued.
   */
  async remove(assignmentId: string): Promise<void> {
    const res = await this.api.request<any>(
      this.api.get(`employee/deleteAsset/${assignmentId}`),
    );
    if (res?.success === false) throw new Error(res?.msg || 'Could not delete the assignment');
  }

  /**
   * Categories, statuses and conditions.
   *
   * The single source for both the pickers and the conditional validation. An
   * empty catalogue is returned as empty rather than backfilled from a local
   * list: a form built on a guessed catalogue would submit values the server
   * rejects as unknown, and the guess would be invisible.
   */
  async catalog(): Promise<AssetCatalog> {
    const res = await this.api.request<any>(this.api.get('employee/assetCatalog'));
    return {
      categories: Array.isArray(res?.data?.categories) ? res.data.categories : [],
      statuses: Array.isArray(res?.data?.statuses) ? res.data.statuses : [],
      conditions: Array.isArray(res?.data?.conditions) ? res.data.conditions : [],
    };
  }

  // ─── Digital acknowledgement ───────────────────────────────────────────

  /**
   * The current form for an assignment. The server creates a Pending one on
   * first read and re-renders it if the asset changed or another language is
   * asked for; a Signed form comes back untouched.
   */
  async acknowledgement(assignmentId: string, language?: AckLanguage): Promise<AssetAcknowledgement> {
    const q = language ? `?language=${language}` : '';
    const res = await this.api.request<any>(
      this.api.get(`employee/getAssetAcknowledgement/${assignmentId}${q}`),
    );
    if (res?.success === false || !res?.data) {
      throw new Error(res?.msg || 'Could not load the acknowledgement');
    }
    return this.mapAck(res.data);
  }

  /**
   * Sign a Pending form. `renderedText` echoes what the signer saw; the server
   * refuses if the form changed in the meantime, so a signature never lands on
   * text the signer did not read.
   */
  async sign(args: {
    assignmentId: string;
    signature: string;
    language: AckLanguage;
    renderedText: string;
  }): Promise<{ id: string; signedAt: string | null; signedByRole: 'self' | 'hr' | null }> {
    const res = await this.api.request<any>(this.api.post('employee/signAssetAcknowledgement', args));
    if (res?.success === false) throw new Error(res?.msg || 'Could not save the signature');
    return {
      id: res?.data?.id ?? '',
      signedAt: res?.data?.signedAt ?? null,
      signedByRole: res?.data?.signedByRole ?? null,
    };
  }

  /**
   * The signed copy as a PDF blob. The response body IS the PDF, but a refusal
   * comes back as JSON with HTTP 200, so the content type is checked before the
   * body is treated as a file.
   */
  async downloadAcknowledgementPdf(acknowledgementId: string): Promise<{ blob: Blob; fileName: string }> {
    const res = await firstValueFrom(
      this.http.get(`${environment.backendUrl}employee/downloadAssetAcknowledgement/${acknowledgementId}`, {
        responseType: 'blob',
        observe: 'response',
      }),
    );
    const blob = res.body as Blob;
    const type = res.headers.get('Content-Type') ?? blob.type ?? '';
    if (!type.includes('application/pdf')) {
      let msg = 'Could not download the signed copy';
      try { msg = JSON.parse(await blob.text())?.msg || msg; } catch { /* keep the default */ }
      throw new Error(msg);
    }
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const name = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? 'asset-acknowledgement.pdf';
    return { blob, fileName: name };
  }

  // ─── Attachments ───────────────────────────────────────────────────────
  //
  // The PAPER handover fallback (a scanned, hand-signed form). The digital
  // acknowledgement above is the primary path. Registered server-side as a
  // NON-confidential entity — company property, not identity — so downloads are
  // not audited the way a passport's are.

  fileCatalog(): Promise<FileCatalog> {
    return this.files.catalog();
  }

  upload(assignmentId: string, file: File): Promise<void> {
    return this.files.upload(ASSET_ENTITY, assignmentId, file);
  }

  downloadUrl(fileId: string): Promise<{ url: string; fileName: string }> {
    return this.files.downloadUrl(ASSET_ENTITY, fileId);
  }

  removeFile(fileId: string): Promise<void> {
    return this.files.remove(ASSET_ENTITY, fileId);
  }

  // ─── Mapping ───────────────────────────────────────────────────────────

  private mapAck(d: any): AssetAcknowledgement {
    const snap = d?.assetSnapshot ?? {};
    return {
      id: d?.id ?? '',
      assignmentId: d?.assignmentId ?? '',
      employeeId: d?.employeeId ?? '',
      status: d?.status ?? 'Pending',
      formVersion: typeof d?.formVersion === 'number' ? d.formVersion : 1,
      language: d?.language === 'ar' ? 'ar' : 'en',
      renderedText: d?.renderedText ?? '',
      assetSnapshot: {
        employeeName: snap.employeeName ?? '',
        category: snap.category ?? '',
        description: snap.description ?? '',
        serialNumber: snap.serialNumber ?? null,
        assignedDate: snap.assignedDate ?? null,
        assetTag: snap.assetTag ?? '',
        companyName: snap.companyName ?? null,
      },
      signedAt: d?.signedAt ?? null,
      signerEmployeeId: d?.signerEmployeeId ?? null,
      signerName: d?.signerName ?? null,
      signedByRole: d?.signedByRole ?? null,
      signatureImage: d?.signatureImage ?? null,
      // Absent means the server did not say yes.
      canSign: d?.canSign === true,
      createdAt: d?.createdAt ?? null,
    };
  }

  private mapAssignment(r: any): AssetAssignment {
    return {
      id: r?.id ?? '',
      employeeId: r?.employeeId ?? '',
      assetTag: r?.assetTag ?? '',
      category: r?.category ?? '',
      description: r?.description ?? '',
      serialNumber: r?.serialNumber ?? null,
      // Null rather than 0 when not recorded — 0 reads as "worth nothing",
      // which is a different claim and feeds the loss-deduction estimate.
      value: typeof r?.value === 'number' ? r.value : (r?.value ? Number(r.value) : null),
      assignedDate: r?.assignedDate ?? null,
      expectedReturnDate: r?.expectedReturnDate ?? null,
      returnDate: r?.returnDate ?? null,
      conditionOut: r?.conditionOut ?? null,
      conditionIn: r?.conditionIn ?? null,
      status: r?.status ?? null,
      notes: r?.notes ?? null,
      // Taken as sent, and NOT coerced. `=== true` would turn an absent flag
      // into a confident "not overdue" — see the header note.
      ackStatus: r?.ackStatus === 'Pending' || r?.ackStatus === 'Signed' ? r.ackStatus : 'none',
      signedAt: r?.signedAt ?? null,
      signerName: r?.signerName ?? null,
      isOverdue: typeof r?.isOverdue === 'boolean' ? r.isOverdue : null,
      daysUntilReturn: typeof r?.daysUntilReturn === 'number' ? r.daysUntilReturn : null,
      files: mapHrFiles(r?.files),
    };
  }
}
