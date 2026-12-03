import {
  Component,
  OnInit,
  ViewChild,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { ReorderModalComponent, ReorderModalData } from '@shared/components/reorder-modal/reorder-modal.component';
import {
  ConfirmModalComponent,
  ConfirmModalData,
} from '@shared/modal/demo/confirm-modal.component';
import {
  DropdownMenuBtnComponent,
  DropdownMenuBtnItem,
} from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { ListPageComponent } from '@shared/components/list-page/components/list-page/list-page.component';
import {
  ListCellTemplateDirective,
  ListRowActionsDirective,
} from '@shared/components/list-page/directives/list-template.directives';
import {
  TableColumn,
  ListQueryParams,
  MobileCardConfig,
} from '@shared/components/list-page/interfaces/list-page.types';

import { CategoryService, CategoryListRow } from '../../../services/category.service';

/**
 * Categories list — shared `<app-list-page>`. Ported from InvoCloudFront2's
 * `categories.component`. Name (with cover thumbnail) column, Edit on hover,
 * Delete in the ⋯ menu. URL `/products/category`.
 */
@Component({
  selector: 'app-categories-list',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    ListPageComponent,
    ListCellTemplateDirective,
    ListRowActionsDirective,
    DropdownMenuBtnComponent,
  ],
  templateUrl: './categories-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './categories-list.component.scss',
})
export class CategoriesListComponent implements OnInit {
  private service = inject(CategoryService);
  private router = inject(Router);
  private lang = inject(LanguageService);
  private privileges = inject(PrivilegeService);
  private toast = inject(ToastService);
  private modal = inject(ModalService);

  @ViewChild(ListPageComponent) listPage?: ListPageComponent;

  readonly canAdd = this.privileges.check('categorySecurity.actions.add.access');
  readonly canEdit = this.canAdd;
  readonly canDelete = this.privileges.check('categorySecurity.actions.delete.access');

  columns: TableColumn[] = [];

  breadcrumbs = [
    { label: 'Home', routerLink: '/', icon: 'home' as const, iconOnly: true },
    { label: '', routerLink: '/products/category' },
  ];

  paginationConfig = { enabled: true, pageLimits: [15, 25, 50, 100], default: 15 };
  searchConfig = { enabled: true, placeholder: '', debounceMs: 500 };
  sortingConfig = { enabled: true };
  emptyState = { title: '', message: '' };
  mobileCardConfig: MobileCardConfig = { showThumbnail: true, metricKeys: [], secondaryKey: '' };

  async ngOnInit(): Promise<void> {
    await this.lang.loadFeature('products');
    this.initTranslations();
  }

  private initTranslations(): void {
    this.columns = [
      {
        key: 'name',
        label: this.lang.instant('PRODUCTS.CATEGORIES.COL_NAME'),
        sortable: true,
        primary: true,
        locked: true,
        interactive: true,
        customTemplate: true,
        visible: true,
        order: 0,
      },
    ];
    this.breadcrumbs = [
      { label: 'Home', routerLink: '/', icon: 'home' as const, iconOnly: true },
      { label: this.lang.instant('PRODUCTS.CATEGORIES.TITLE'), routerLink: '/products/category' },
    ];
    this.searchConfig.placeholder = this.lang.instant('PRODUCTS.CATEGORIES.SEARCH_PLACEHOLDER');
    this.emptyState = { title: this.lang.instant('PRODUCTS.CATEGORIES.EMPTY'), message: '' };
  }

  loadCategories = async (params: ListQueryParams) => {
    const data = await this.service.getList({
      page: params.page,
      limit: params.limit,
      searchTerm: params.searchTerm || '',
      sortBy: params.sortBy
        ? { sortValue: params.sortBy.sortValue, sortDirection: params.sortBy.sortDirection }
        : {},
    });
    return { list: data.list, count: data.count, pageCount: data.pageCount };
  };

  overflowActions(row: CategoryListRow): DropdownMenuBtnItem[] {
    const items: DropdownMenuBtnItem[] = [];
    if (this.canDelete) {
      items.push({ label: 'COMMON.DELETE', danger: true, click: () => this.remove(row) });
    }
    return items;
  }

  onRowClick(event: any): void {
    if (event?.row) this.edit(event.row);
  }

  edit(row: CategoryListRow): void {
    void this.router.navigate(['/products/category', row.id]);
  }

  /** Reorder the categories (the order shown in the POS / storefront): one dialog over every category. */
  async reorder(): Promise<void> {
    const all = await this.service.getList({ page: 1, limit: 999 });
    const ids = await this.modal.open<ReorderModalComponent, ReorderModalData, string[] | null>(ReorderModalComponent, {
      size: 'md',
      data: {
        title: this.lang.instant('PRODUCTS.CATEGORIES.REORDER_TITLE'),
        items: [...all.list].sort((a, b) => a.index - b.index).map(c => ({ id: c.id, label: c.name, image: c.thumbnailUrl })),
      },
    }).afterClosed();
    if (!ids) return;
    const res = await this.service.rearrange(ids.map((id, index) => ({ id, index })));
    if (res.success) {
      this.toast.success('PRODUCTS.CATEGORIES.REORDERED');
      this.listPage?.refresh();
    } else {
      this.toast.error('COMMON.SAVE_FAILED');
    }
  }

  add(): void {
    void this.router.navigate(['/products/category/new']);
  }

  async remove(row: CategoryListRow): Promise<void> {
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(
      ConfirmModalComponent,
      {
        size: 'sm',
        data: {
          title: this.lang.instant('COMMON.DELETE'),
          message: this.lang.instant('PRODUCTS.CATEGORIES.CONFIRM_DELETE', { name: row.name }),
          note: this.lang.instant('PRODUCTS.CATEGORIES.DELETE_NOTE'),
          confirm: this.lang.instant('COMMON.DELETE'),
          danger: true,
        },
      },
    );
    if (!(await ref.afterClosed())) return;
    const res = await this.service.delete(row.id);
    if (res.success) {
      this.toast.success('COMMON.DELETED_OK');
      this.listPage?.refresh();
    } else {
      this.toast.error('COMMON.DELETE_FAILED');
    }
  }
}
