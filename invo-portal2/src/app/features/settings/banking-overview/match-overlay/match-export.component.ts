import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';

import { MatchOverlay } from './match-overlay';
import {
  ColId, ExportMeta, ExportSource, FeeState, buildExport, buildWorkbook, canExport, exportFileName, toCsv,
} from './match-overlay.export';
import { ReconciliationResult } from './match-overlay.types';

/** Starts a browser download from a Blob through a temporary anchor. No request is made. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * "Export" split button (CSV / Excel) for the reconciliation result. Disabled while the overlay is idle (the Date order is
 * undecided) or there is no result. The host places it inside the branch that already guards the page (the S1 entry rule), so this
 * component adds no entry of its own and no new privilege. The file holds bank descriptions: the notice says so.
 */
@Component({
  selector: 'app-match-export',
  standalone: true,
  imports: [CommonModule, TranslateModule, DropdownMenuBtnComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="mex">
      <app-dropdown-menu-btn [items]="items()" [disabled]="!enabled()" [appendToBody]="true" triggerClass="btn btn-default">
        {{ 'BANKING_OVERVIEW.EXPORT.BUTTON' | translate }}
      </app-dropdown-menu-btn>
      <span class="mex-hint">{{ 'BANKING_OVERVIEW.EXPORT.NOTICE' | translate }}</span>
    </span>
  `,
  styles: [`
    .mex { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    .mex-hint { font-size: 12px; color: var(--ui-muted); }
  `],
})
export class MatchExportComponent {
  readonly overlay = input.required<MatchOverlay>();
  readonly result = input<ReconciliationResult | null>(null);
  readonly meta = input.required<ExportMeta>();

  private translate = inject(TranslateService);

  constructor() { withTranslations('settings/banking-overview'); }

  readonly info = computed(() => this.overlay().info(this.result()));
  readonly enabled = computed(() => canExport(this.info(), this.result()));

  readonly items = computed<DropdownMenuBtnItem[]>(() => [
    { label: 'BANKING_OVERVIEW.EXPORT.CSV', tag: { label: 'CSV', variant: 'slate' }, click: () => this.exportCsv() },
    { label: 'BANKING_OVERVIEW.EXPORT.EXCEL', tag: { label: 'XLSX', variant: 'green' }, click: () => void this.exportExcel() },
  ]);

  private t = (key: string): string => this.translate.instant(key);
  private headerOf = (c: ColId): string => this.t(`BANKING_OVERVIEW.EXPORT.COL_${c.toUpperCase()}`);

  private source(): ExportSource {
    const o = this.overlay();
    return {
      info: this.info(), afterDecimal: o.afterDecimal, feeTolerance: o.feeTolerance(),
      statementLine: k => o.statementLine(k), ledgerLine: k => o.ledgerLine(k),
      statementKeyOf: r => o.statementKeyOf(r), ledgerKeyOf: r => o.ledgerKeyOf(r),
      feeState: (id): FeeState | null => {
        const flow = o.feeFlow;
        if (!flow) return null;
        const kind = flow.view().find(v => v.row.groupId === id)?.state?.kind;
        return kind === 'created' ? 'booked' : kind === 'not-found' ? 'not-found' : kind === 'unknown' ? 'unknown' : 'open';
      },
    };
  }

  private sheets(now: Date) {
    const r = this.result();
    return r ? buildExport({ result: r, source: this.source(), meta: this.meta(), t: this.t, now }) : [];
  }

  exportCsv(): void {
    if (!this.enabled()) return;
    const now = new Date();
    const text = toCsv(this.sheets(now), this.headerOf, this.t('BANKING_OVERVIEW.EXPORT.COL_SECTION'));
    // The text starts with the byte order mark already (CSV_BOM): the Blob keeps it as the three UTF-8 bytes.
    downloadBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), exportFileName(this.meta(), 'csv', now));
  }

  async exportExcel(): Promise<void> {
    if (!this.enabled()) return;
    const now = new Date();
    const XLSX = await import('xlsx');
    const wb = buildWorkbook(XLSX as never, this.sheets(now), this.headerOf);
    const bytes = XLSX.write(wb as never, { type: 'array', bookType: 'xlsx' });
    downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), exportFileName(this.meta(), 'xlsx', now));
  }
}

