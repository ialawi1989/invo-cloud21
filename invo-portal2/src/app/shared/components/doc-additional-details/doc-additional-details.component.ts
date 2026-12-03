import { StatusBadgeComponent } from '@shared/components/status-badge/status-badge.component';
import '../../../features/account/account-i18n';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, effect, inject, input, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { LogsService, LogEntry } from '@shared/services/logs.service';
import { SpinnerComponent } from '@shared/components/spinner';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';

import { DocJournalRow, DocJournalTabComponent } from '../doc-journal-tab/doc-journal-tab.component';
import {
  DocAdditionalDetailsConfig, DocAdditionalDetailsTabKey, DocBillOfEntryRow, DocExtraJournal, DocLineRow, DocMovementRow, DocPaymentRow, DocWastageRow,
} from './models/doc-additional-details.types';

import { TooltipDirective } from '@shared/directives/tooltip.directive';
const TAB_LABEL_KEY: Record<DocAdditionalDetailsTabKey, string> = {
  journal: 'DOC_VIEW.JOURNAL',
  payments: 'DOC_VIEW.PAYMENTS',
  logs: 'DOC_VIEW.LOGS',
  productMovement: 'DOC_VIEW.PRODUCT_MOVEMENT',
  voided: 'DOC_VIEW.VOIDED',
  lines: 'DOC_VIEW.LINES',
  billOfEntry: 'DOC_VIEW.BILL_OF_ENTRY',
};

/**
 * "Additional Details" tab strip under a document's paper — Journal / Payments / Logs / Product
 * Movement / Voided, exactly the set legacy shows for an invoice (other document types show a
 * subset; pass only the tabs + data sources that entity has via `DocAdditionalDetailsConfig`, and
 * everything else — the tab UI, lazy loading, scroll-into-view trigger for the first tab — is
 * shared). Each tab's data loads once, on first activation; Product Movement and Voided share one
 * backend call and cache it between the two.
 */
@Component({
  selector: 'app-doc-additional-details',
  standalone: true,
  imports: [TooltipDirective, StatusBadgeComponent, CommonModule, RouterLink, TranslateModule, MycurrencyPipe, DocJournalTabComponent, SpinnerComponent, DropdownMenuBtnComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './doc-additional-details.component.scss',
  templateUrl: './doc-additional-details.component.html',
})
export class DocAdditionalDetailsComponent implements AfterViewInit, OnDestroy {
  private el = inject(ElementRef<HTMLElement>);
  private logsService = inject(LogsService);
  private translate = inject(TranslateService);
  private t = (k: string) => this.translate.instant(k);

  readonly TAB_LABEL_KEY = TAB_LABEL_KEY;

  config = input.required<DocAdditionalDetailsConfig>();
  /** Pass the loaded document: when it changes (apply credit, delete payment ...) the tabs already opened are loaded again. */
  refreshKey = input<unknown>(null);

  active = signal<DocAdditionalDetailsTabKey>('journal');
  loading = signal(false);

  journalRows = signal<DocJournalRow[]>([]);
  extraJournals = signal<DocExtraJournal[]>([]);
  paymentRows = signal<DocPaymentRow[]>([]);
  /** A payment's attachments as a list (the backend sends an array of media, or null). */
  attachmentsOf(p: DocPaymentRow): any[] {
    const a: any = p.attachment;
    return Array.isArray(a) ? a.filter(x => x) : a ? [a] : [];
  }
  lineRows = signal<DocLineRow[]>([]);
  boe = signal<DocBillOfEntryRow | null>(null);
  logs = signal<LogEntry[]>([]);
  movementRows = signal<DocMovementRow[]>([]);
  wastageRows = signal<DocWastageRow[]>([]);
  totalMovementCost = signal(0);

  hasRecipe = (row: DocMovementRow) => !!row.summary.length && row.summary[0].productId !== row.productId;

  /** Row "…" menu contents — only offers what the caller's own privilege rule allows for this
   *  row; empty when neither is allowed, hiding the menu entirely (see `DocAdditionalDetailsConfig`). */
  paymentMenuItems(p: DocPaymentRow): DropdownMenuBtnItem[] {
    const cfg = this.config();
    const items: DropdownMenuBtnItem[] = [];
    if (cfg.onPaymentEdit && (cfg.canEditPayment?.(p) ?? true)) {
      items.push({ label: this.t('COMMON.EDIT'), click: () => cfg.onPaymentEdit!(p), disabled: false, danger: false });
    }
    if (cfg.onPaymentDelete && (cfg.canDeletePayment?.(p) ?? true)) {
      items.push({ label: this.t('COMMON.DELETE'), click: () => cfg.onPaymentDelete!(p), disabled: false, danger: true });
    }
    return items;
  }

  private firstKey = true;
  private refreshOnKeyChange = effect(() => {
    this.refreshKey();
    if (this.firstKey) { this.firstKey = false; return; }
    untracked(() => {
      const opened = [...this.loadedTabs];
      this.loadedTabs.clear();
      this.movementLoaded = false;
      for (const t of opened) void this.load(t);
    });
  });

  private loadedTabs = new Set<DocAdditionalDetailsTabKey>();
  private movementLoaded = false;
  private observer?: IntersectionObserver;

  ngAfterViewInit(): void {
    const first = this.config().tabs[0];
    if (!first) return;
    this.active.set(first);
    this.observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      this.observer?.disconnect();
      void this.load(first);
    }, { rootMargin: '200px' });
    this.observer.observe(this.el.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  select(tab: DocAdditionalDetailsTabKey): void {
    this.active.set(tab);
    void this.load(tab);
  }

  private async load(tab: DocAdditionalDetailsTabKey): Promise<void> {
    const cfg = this.config();
    if (tab === 'productMovement' || tab === 'voided') {
      if (this.movementLoaded) return;
      if (!cfg.loadMovement) return;
      this.movementLoaded = true;
      this.loading.set(true);
      try {
        const res = await cfg.loadMovement();
        this.movementRows.set(res.productMovement ?? []);
        this.wastageRows.set(res.wastage ?? []);
        this.totalMovementCost.set(this.sumMovementCost(res.productMovement ?? []));
      } finally {
        this.loading.set(false);
      }
      return;
    }
    if (this.loadedTabs.has(tab)) return;
    this.loadedTabs.add(tab);

    if (tab === 'journal' && cfg.loadJournal) {
      this.loading.set(true);
      try {
        const res = await cfg.loadJournal();
        if (Array.isArray(res)) this.journalRows.set(res);
        else { this.journalRows.set(res.rows); this.extraJournals.set(res.extras); }
      } finally { this.loading.set(false); }
    } else if (tab === 'payments' && cfg.payments) {
      this.paymentRows.set(cfg.payments());
    } else if (tab === 'billOfEntry' && cfg.billOfEntry) {
      this.boe.set(cfg.billOfEntry());
    } else if (tab === 'lines' && cfg.lines) {
      this.lineRows.set(cfg.lines());
    } else if (tab === 'logs' && cfg.logsSourceTable) {
      this.loading.set(true);
      try {
        const res = await this.logsService.getLogs({ sourceTable: [cfg.logsSourceTable], sourceId: cfg.logsSourceId, limit: 50 });
        this.logs.set(res.list);
      } finally {
        this.loading.set(false);
      }
    }
  }

  private sumMovementCost(rows: DocMovementRow[]): number {
    let total = 0;
    for (const row of rows) {
      if (this.hasRecipe(row)) { for (const s of row.summary) total += Number(s.totalCost) || 0; }
      else total += Number(row.summary[0]?.totalCost) || 0;
    }
    return total;
  }
}
