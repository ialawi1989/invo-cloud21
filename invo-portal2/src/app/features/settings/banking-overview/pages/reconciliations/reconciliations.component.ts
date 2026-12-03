import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { ListPageComponent } from '@shared/components/list-page/components/list-page/list-page.component';
import {
  ListCellTemplateDirective,
  ListRowActionsDirective,
} from '@shared/components/list-page/directives/list-template.directives';
import type {
  TableColumn,
  ListQueryParams,
  ListResponse,
  FilterConfig,
} from '@shared/components/list-page/interfaces/list-page.types';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { ModalService } from '@shared/modal/services/modal.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';

import { BankingOverviewService } from '../../services/banking-overview.service';
import { serverMessageOfError, toastDetail } from '../../services/server-message';
import { ReconciliationListRow } from '../../services/banking-overview.types';
import { AccountHeaderComponent } from '../../components/account-header/account-header.component';
import { entryRoute, reconcileByFileEntry } from '../../reconcile-entry/utils/reconcile-by-file-entry';

import { TooltipDirective } from '@shared/directives/tooltip.directive';
type StatusFilter = '' | 'in-progress' | 'reconciled';

/**
 * Per-account list of saved reconciliation periods. Mirrors the legacy
 * `disableInitiateReconcile()`: the "Initiate Reconciliation" button is
 * disabled whenever the most recent period (first row, page 1, no
 * search/filter — the same condition the legacy screen checked) is still
 * `in-progress`, or its `[from, to]` window covers today.
 */
@Component({
  selector: 'app-banking-reconciliations',
  standalone: true,
  imports: [PageHeaderComponent, TooltipDirective, 
    CommonModule,
    FormsModule,
    RouterModule,
    TranslateModule,
    MycurrencyPipe,
    ListPageComponent,
    ListCellTemplateDirective,
    ListRowActionsDirective,
    DropdownMenuBtnComponent,
    AccountHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reconciliations.component.html',
  styleUrl: './reconciliations.component.scss',
})
export class ReconciliationsComponent implements OnInit {
  private service    = inject(BankingOverviewService);
  private translate  = inject(TranslateService);
  private router     = inject(Router);
  private route      = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  private modal      = inject(ModalService);
  private toast      = inject(ToastService);

  @ViewChild(ListPageComponent) listPage?: ListPageComponent;

  accountId   = signal<string>('');
  accountName = signal<string>('');

  /** Filter button + chips of the list page (same as Products): status checkboxes and a branch multi-select. */
  filters: FilterConfig[] = [];

  /** First row of the most recently fetched page-1, no-filter dataset —
   *  used only to decide whether "Initiate Reconciliation" is disabled. */
  private latestPeriod = signal<ReconciliationListRow | null>(null);
  private currentPage  = signal<number>(1);

  private i18nTick = signal(0);

  breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.i18nTick();
    return [
      { label: this.translate.instant('MENU.DASHBOARD'), routerLink: '/dashboard' },
      { label: this.translate.instant('BANKING_OVERVIEW.TITLE'), routerLink: '/account/banking-overview' },
      { label: this.accountName() || '—', routerLink: `/account/banking-overview/transactions/${this.accountId()}` },
      { label: this.translate.instant('BANKING_OVERVIEW.LIST.RECONCILIATIONS') },
    ];
  });

  /** Mirrors the legacy `disableInitiateReconcile()`. */
  initiateDisabled = computed<boolean>(() => {
    if (this.currentPage() !== 1) return true;
    const p = this.latestPeriod();
    if (!p) return false;
    if (p.status === 'in-progress') return true;
    const now = Date.now();
    const from = p.from ? new Date(p.from).getTime() : NaN;
    const to   = p.to   ? new Date(p.to).getTime()   : NaN;
    if (!Number.isNaN(from) && !Number.isNaN(to) && now >= from && now <= to) return true;
    return false;
  });

  private privilege = inject(PrivilegeService);
  /** Where "Reconcile by file" goes for this account: a new period, the open draft, or nowhere (reconcile-by-file-entry.ts). */
  fileEntry = computed(() => reconcileByFileEntry(this.privilege.check('reconciliationSecurity.actions.view.access'), this.latestPeriod(), Date.now()));
  fileRoute = computed(() => {
    const e = this.fileEntry();
    return e === 'hidden' ? [] : entryRoute(e, this.accountId(), this.latestPeriod());
  });

  columns: TableColumn<ReconciliationListRow>[] = [];

  constructor() {
    withTranslations('settings/banking-overview');
    this.translate.onLangChange.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => { this.i18nTick.update(n => n + 1); this.initColumns(); });
    this.translate.onTranslationChange.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => { this.i18nTick.update(n => n + 1); this.initColumns(); });
  }

  async ngOnInit(): Promise<void> {
    this.initColumns();
    this.accountId.set(this.route.snapshot.paramMap.get('accountId') || '');
    await this.loadAccountName();
  }

  private initColumns(): void {
    const t = (key: string) => this.translate.instant(key);
    this.columns = [
      { key: 'reconciledAt',   label: t('BANKING_OVERVIEW.RECONCILIATIONS.RECONCILED_DATE'), customTemplate: true },
      { key: 'from',           label: t('BANKING_OVERVIEW.RECONCILIATIONS.PERIOD'),           customTemplate: true, sortable: true },
      { key: 'closingBalance', label: t('BANKING_OVERVIEW.RECONCILIATIONS.CLOSING_BALANCE'),  customTemplate: true, align: 'right' },
      { key: 'status',         label: t('BANKING_OVERVIEW.RECONCILIATIONS.STATUS'),           customTemplate: true },
    ];
    this.filters = [
      {
        type: 'checkbox-group',
        key: 'status',
        label: t('BANKING_OVERVIEW.RECONCILIATIONS.STATUS'),
        options: [
          { value: 'in-progress', label: t('BANKING_OVERVIEW.STATUS.UNRECONCILED') },
          { value: 'reconciled',  label: t('BANKING_OVERVIEW.STATUS.RECONCILED') },
        ],
      },
      { type: 'date-range', keyFrom: 'fromDate', keyTo: 'toDate', label: t('BANKING_OVERVIEW.RECONCILIATIONS.PERIOD') },
    ];
  }

  /** `yyyy-MM-dd` of a picked date (local calendar day, not UTC). */
  private toIsoDate(v: unknown): string | null {
    if (!v) return null;
    if (typeof v === 'string') return v.slice(0, 10);
    const d = v as Date;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  private async loadAccountName(): Promise<void> {
    try {
      this.accountName.set(await this.service.getAccountName(this.accountId()));
    } catch (e) {
      console.error('[banking-overview] loadAccountName failed', e);
    }
  }

  loadReconciliations = async (params: ListQueryParams): Promise<ListResponse<ReconciliationListRow>> => {
    this.currentPage.set(params.page);
    const f = params.filter ?? {};
    const fromDate = this.toIsoDate(f['fromDate']);
    const toDate   = this.toIsoDate(f['toDate']);
    // Both statuses ticked (or none) = no status restriction.
    const statuses: string[] = Array.isArray(f['status']) ? f['status'] : f['status'] ? [f['status']] : [];
    const status: StatusFilter = statuses.length === 1 ? (statuses[0] as StatusFilter) : '';
    const res = await this.service.getReconciliationList({
      accountId:  this.accountId(),
      status:     status || null,
      fromDate,
      toDate,
      page:       params.page,
      limit:      params.limit,
      searchTerm: params.searchTerm || '',
    });
    // Only trust page-1, unfiltered results for the "most recent period"
    // check — matches the legacy screen's guard (`this.pageNum == 1`).
    if (params.page === 1 && !status && !fromDate && !toDate && !params.searchTerm) {
      this.latestPeriod.set(res.list[0] ?? null);
    } else if (!this.latestPeriod()) {
      // A filtered / later page can't tell which period is the latest, so ask for it once.
      const latest = await this.service.getReconciliationList({ accountId: this.accountId(), page: 1, limit: 1 });
      this.latestPeriod.set(latest.list[0] ?? null);
    }
    return { list: res.list, count: res.count, pageCount: res.pageCount };
  };

  /**
   * Edit / Undo / Delete exist for the latest period only (legacy showed them on the first row of page 1; the backend
   * refuses delete and undo on any other with "Only Latest Reconciliation Can Be Edited").
   */
  rowMenuItems(row: ReconciliationListRow): DropdownMenuBtnItem[] {
    const items: DropdownMenuBtnItem[] = [];
    if (!this.isMostRecent(row)) return items;
    if (row.status !== 'reconciled') {
      items.push({ label: this.translate.instant('COMMON.EDIT'), click: () => this.edit(row) });
    }
    if (row.status === 'reconciled') {
      items.push({ label: this.translate.instant('BANKING_OVERVIEW.RECONCILIATIONS.UNDO'), click: () => void this.undo(row) });
    }
    items.push({ label: this.translate.instant('COMMON.DELETE'), danger: true, click: () => void this.confirmDelete(row) });
    return items;
  }

  private isMostRecent(row: ReconciliationListRow): boolean {
    return this.latestPeriod()?.id === row.id;
  }

  edit(row: ReconciliationListRow): void {
    void this.router.navigate(['/account/banking-overview/reconciliations', this.accountId(), 'form', row.id]);
  }

  view(row: ReconciliationListRow): void {
    this.edit(row);
  }

  initiate(): void {
    void this.router.navigate(['/account/banking-overview/reconciliations', this.accountId(), 'form', '0']);
  }

  private async undo(row: ReconciliationListRow): Promise<void> {
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(
      ConfirmModalComponent,
      {
        size: 'sm',
        data: {
          title:   this.translate.instant('BANKING_OVERVIEW.FORM.UNDO_CONFIRM_TITLE'),
          message: this.translate.instant('BANKING_OVERVIEW.FORM.UNDO_CONFIRM_MESSAGE'),
          confirm: this.translate.instant('COMMON.YES'),
        },
      },
    );
    if (!(await ref.afterClosed())) return;
    try {
      const { ok, message } = await this.service.undoResult(row.id);
      if (ok) {
        this.toast.success('BANKING_OVERVIEW.FORM.UNDO_SUCCESS');
        this.latestPeriod.set(null);
        this.listPage?.refresh();
      } else {
        this.toast.error('COMMON.SAVE_FAILED', toastDetail(this.translate, message));
      }
    } catch (e: any) {
      this.toast.error('COMMON.SAVE_FAILED', toastDetail(this.translate, serverMessageOfError(e)));
    }
  }

  private async confirmDelete(row: ReconciliationListRow): Promise<void> {
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(
      ConfirmModalComponent,
      {
        size: 'sm',
        data: {
          title:   this.translate.instant('BANKING_OVERVIEW.RECONCILIATIONS.DELETE_TITLE'),
          message: this.translate.instant('BANKING_OVERVIEW.RECONCILIATIONS.DELETE_MESSAGE'),
          confirm: this.translate.instant('COMMON.DELETE'),
          danger:  true,
        },
        closeOnBackdrop: false,
      },
    );
    if (!(await ref.afterClosed())) return;
    try {
      const { ok, message } = await this.service.deleteResult(row.id);
      if (ok) {
        this.toast.success('COMMON.DELETED_OK');
        this.latestPeriod.set(null);
        this.listPage?.refresh();
      } else {
        this.toast.error('COMMON.DELETE_FAILED', toastDetail(this.translate, message));
      }
    } catch (e: any) {
      this.toast.error('COMMON.DELETE_FAILED', toastDetail(this.translate, serverMessageOfError(e)));
    }
  }
}
