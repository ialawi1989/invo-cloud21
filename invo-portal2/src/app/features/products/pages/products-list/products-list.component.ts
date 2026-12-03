import { Component, inject, OnInit, signal, HostListener, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { OverlayModule } from '@angular/cdk/overlay';
import { TranslateModule } from '@ngx-translate/core';

import { ListPageComponent } from '@shared/components/list-page/components/list-page/list-page.component';
import { listPageConfig } from '@shared/components/list-page/list-page.config';
import { buildChildrenBody, buildCountBody, buildRootListBody, RootListInput } from '../../services/product-list-requests';
import {
  ListCellTemplateDirective,
  ListRowActionsDirective,
  ListMobileThumbDirective,
  ListMobileTitleDirective,
  ListGalleryCardDirective,
} from '@shared/components/list-page/directives/list-template.directives';
import {
  TableColumn,
  FilterConfig,
  ActionConfig,
  BulkActionConfig,
  ListQueryParams,
  ListTreeConfig,
  MobileCardConfig,
  GalleryViewConfig
} from '@shared/components/list-page/interfaces/list-page.types';

import { ProductsService } from '../../services/products.service';
import { ProductsListStateService } from '../../state/products-list.state';
import { LanguageService } from '@core/i18n/language.service';
import { withTranslations } from '@core/i18n/with-translations';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { VouchersService } from '@features/promotions/services/vouchers.service';
import { ConfirmModalComponent, ConfirmModalData } from '@shared/modal/demo/confirm-modal.component';
import { PickTaxModalComponent } from '@shared/components/pick-tax-modal/pick-tax-modal.component';
import { ApiService } from '@core/http/services/api.service';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { getProductTypeBadgeStyle } from '../../utils/product-type-badge';
import { ProductDetailDrawerComponent, ProductDetailDrawerData, ProductDrawerNav } from '../../../../shared/components/product-detail-drawer/product-detail-drawer.component';
import { productTypeKey, treePillKey } from '../../utils/product-labels';
import { ProductGalleryCardComponent } from '../../components/product-gallery-card/product-gallery-card.component';
import { ProductStockModalComponent, ProductStockModalData } from '../../components/product-stock-modal/product-stock-modal.component';
import { BulkTagsModalComponent } from '../../components/bulk-tags-modal/bulk-tags-modal.component';
import {
  DropdownMenuBtnComponent,
  DropdownMenuBtnItem,
} from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import {
  LogsDrawerComponent,
  LogsDrawerData,
} from '@shared/components/logs-drawer/logs-drawer.component';

import { TooltipDirective } from '@shared/directives/tooltip.directive';
import { ADD_NEW_ICONS, MORE_ACTIONS_ICONS, MenuIconDef, showMenuIcons } from './utils/products-list-menu-icons';
/**
 * Minimum widths of the numeric columns, from the number of characters of the widest value, not a pixel guess:
 * "BHD -1,234,567.890" is 18 characters, so money columns reserve 18ch (tabular digits) plus the cell's side padding
 * and are never clipped mid-text. `ch` resolves against the cell's own font, so the values follow the font size.
 */
const cellW = (chars: number) => `calc(${chars}ch + 2 * var(--lp-pad-x, 16px))`;
const MONEY_COL_W = cellW(18);
const QTY_COL_W = cellW(11);   // "-1,234,567.5"
const TAX_COL_W = cellW(9);    // "VAT 15.5%"

@Component({
  selector: 'app-products-list',
  standalone: true,
  imports: [TooltipDirective, 
    CommonModule,
    OverlayModule,
    ListPageComponent,
    TranslateModule,
    ListCellTemplateDirective,
    ListRowActionsDirective,
    ListMobileThumbDirective,
    ListMobileTitleDirective,
    ListGalleryCardDirective,
    ProductGalleryCardComponent,
    DropdownMenuBtnComponent,
    MycurrencyPipe
  ],
  providers: [ProductsListStateService],
  templateUrl: './products-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './products-list.component.scss'
})
export class ProductsListComponent implements OnInit {
  private router = inject(Router);
  private productsService = inject(ProductsService);
  private state = inject(ProductsListStateService);
  private lang = inject(LanguageService);
  private privileges = inject(PrivilegeService);
  private modalService = inject(ModalService);
  private vouchersService = inject(VouchersService);
  private api          = inject(ApiService);

  // ── Row-action privilege gates (used by the template) ─────────────────────
  // 1:1 port of the old product-list row-action gates. Note this privilege
  // model has no separate `edit` action — the `add` action is literally
  // "Add/Edit New Product" (see definitions/productSecurity.ts), so the Edit
  // menu item uses `add.access`. `clone` is its own privilege; don't reuse add.
  readonly canEdit       = this.privileges.check('productSecurity.actions.add.access');
  readonly canAdd        = this.privileges.check('productSecurity.actions.add.access');
  readonly canClone      = this.privileges.check('productSecurity.actions.clone.access');
  readonly canDelete     = this.privileges.check('productSecurity.actions.delete.access');
  readonly canPrintLabel = this.privileges.check('productSecurity.actions.printBarcode.access');

  // Breadcrumbs
  breadcrumbs = [
    { label: 'Home', routerLink: '/', icon: 'home' as const, iconOnly: true },
    { label: 'Products', routerLink: '/products' },
    { label: 'Product List' }
  ];

  @ViewChild(ListPageComponent) listPage?: ListPageComponent;

  /** Whether a column key is currently visible in the list — used by the name
   * cell template to gate the image thumbnail and barcode badge, matching the
   * old InvoCloudFront2 behavior where these toggle as part of the name cell. */
  isColumnVisible = (key: string): boolean =>
    !!this.listPage?.visibleColumns().includes(key);

  // UI state
  openMenuRowId = signal<string | null>(null);

  // Split header actions
  addNewActions: ActionConfig[] = [];
  moreActions: ActionConfig[] = [];          // general (Import/Export, Logs)
  bulkOperationActions: ActionConfig[] = []; // grouped under "Bulk operations"

  /** Compact one-row mobile cards (< 768px), replacing the generic
   *  key/value grid. Line 1: thumb + title-cased name + type chip
   *  (listMobileTitle template). Line 2: qty + price metrics with
   *  department right-aligned as the secondary. Card tap → detail
   *  drawer; the "⋯" trigger reuses the same overflow menu as the
   *  table via the shared listRowActions template. */
  /** Products-only gallery: the image is always requested while it is open (the API's own `image` column = the thumbnail URL). */
  galleryView: GalleryViewConfig = { imageKey: 'image' };

  mobileCardConfig: MobileCardConfig = {
    showThumbnail: true,
    metricKeys: ['qty', 'defaultPrice'],
    secondaryKey: 'departmentName',
  };

  /** Map an `ActionConfig` (used by the list-page contract) onto
   *  the shared dropdown's `DropdownMenuBtnItem` shape. Carries
   *  `color: 'danger'` through as the danger flag. */
  private toMenuItem(a: ActionConfig, icons?: Record<string, MenuIconDef>): DropdownMenuBtnItem {
    const icon = icons?.[a.id];
    return {
      label:    a.label,
      click:    () => a.handler?.(),
      disabled: typeof a.disabled === 'function' ? a.disabled() : !!a.disabled,
      danger:   a.color === 'danger',
      ...(icon ? { leadingIcon: icon.path, leadingIconFlipRtl: !!icon.flipRtl } : {}),
    };
  }

  /** "+ Add New" menu items — one row per product type the user
   *  has permission to create. */
  addNewMenuItems(): DropdownMenuBtnItem[] {
    const items = this.addNewActions.map(a => this.toMenuItem(a, showMenuIcons.addNew ? ADD_NEW_ICONS : undefined));
    // Gift vouchers only appear once the company has enabled them (legacy gate).
    if (this.vouchersEnabled()) {
      items.push({
        label: this.lang.instant('PRODUCTS.GIFT_VOUCHER'),
        click: () => this.addNewProduct('voucher'),
        disabled: false,
        danger: false,
        ...(showMenuIcons.addNew ? { leadingIcon: ADD_NEW_ICONS['add-voucher'].path } : {}),
      });
    }
    return items;
  }

  /** "..." overflow menu items: general actions, then a divider +
   *  a "BULK OPERATIONS" header + the bulk action group. The
   *  divider/header only render when both groups are non-empty. */
  moreMenuItems(): DropdownMenuBtnItem[] {
    const icons = showMenuIcons.moreActions ? MORE_ACTIONS_ICONS : undefined;
    const out: DropdownMenuBtnItem[] = this.moreActions.map(a => this.toMenuItem(a, icons));
    if (this.bulkOperationActions.length > 0) {
      this.bulkOperationActions.forEach((a, i) => {
        const it = this.toMenuItem(a, icons);
        if (i === 0 && this.moreActions.length > 0) {
          it.separator = true;
          it.header    = 'MENU.SUB.BULK_OPERATIONS';
        } else if (i === 0) {
          it.header    = 'MENU.SUB.BULK_OPERATIONS';
        }
        out.push(it);
      });
    }
    return out;
  }

  /** Toolbar "Sort" menu — makes sorting discoverable (header-click sorting
   *  stays, but nothing on the page hinted at it, and the grid / mobile card
   *  views have no headers at all). Selecting a field uses the list's own
   *  asc → desc → off cycle so URL sync (`sortValue`/`sortDirection`) and the
   *  header arrows stay the single source of truth. */
  sortMenuItems(): DropdownMenuBtnItem[] {
    const current = this.listPage?.sortBy();
    return this.columns.filter(c => c.sortable).map(c => ({
      label:    c.headerLabel || c.label,
      click:    () => this.listPage?.onColumnSort(c),
      disabled: false,
      danger:   false,
      checked:  current?.sortValue === c.key,
      trailing: current?.sortValue === c.key
        ? (current.sortDirection === 'asc' ? 'up' as const : 'down' as const)
        : undefined,
    }));
  }

  /** Label of the active sort for the toolbar button (empty when unsorted). */
  currentSortLabel(): string {
    const current = this.listPage?.sortBy();
    if (!current) return '';
    const col = this.columns.find(c => c.key === current.sortValue);
    return `${col?.headerLabel || col?.label || current.sortValue}`;
  }

  private clickCloseListener = () => this.closeRowMenu();

  loadCustomFieldsFn = async (columns: TableColumn[]): Promise<TableColumn[]> => {
    const customFields = await this.productsService.getCustomFields();
    const existingKeys = new Set(columns.map(c => c.key));
    const newColumns = customFields
      .filter(cf => !existingKeys.has(cf.key))
      .map((cf, i) => ({
        key: cf.key,
        label: cf.label,
        visible: false,
        order: columns.length + i,
        sortable: false,
        isCustomField: true
      } as TableColumn));
    return [...columns, ...newColumns];
  };

  columns: TableColumn[] = [];
  filters: FilterConfig[] = [];
  headerActions: ActionConfig[] = [];
  bulkActions: BulkActionConfig[] = [];

  paginationConfig = {
    enabled: true,
    pageLimits: [15, 25, 50, 100],
    default: 15
  };

  searchConfig = {
    enabled: true,
    placeholder: '',
    debounceMs: 500
  };

  // No defaultSort — the list loads unsorted (sortBy: {}) and lets the backend
  // apply its own default order; sorting starts only when a header is clicked.
  sortingConfig = {
    enabled: true
  };

  emptyState = {
    title: '',
    message: '',
  };

  /** Company gift-voucher switch (promotions → vouchers settings). */
  vouchersEnabled = signal(false);

  async ngOnInit(): Promise<void> {
    // Full-bleed layout is now the default, owned by <app-list-page> itself
    // (desktop-only, self-managed shell) — nothing to wire here.
    await this.lang.loadFeature('products');
    this.initializeTranslations();
    void this.loadVouchersEnabled();
  }

  private async loadVouchersEnabled(): Promise<void> {
    try {
      this.vouchersEnabled.set(!!(await this.vouchersService.getVouchersSettings())?.enabled);
    } catch { /* leave the option hidden */ }
  }


  private initializeTranslations(): void {
    // Columns
    // Numeric columns (`qty`, `stockValue`, `unitCost`, `defaultPrice`,
    // `weight`) carry `align: 'end'` so figures right-align and can be
    // compared down the list — RTL-safe via the shared component's
    // logical `text-end`.
    this.columns = [
      {
        key: 'name',
        label: this.lang.instant('PRODUCTS.FIELDS.NAME'),
        headerLabel: this.lang.instant('PRODUCTS.FIELDS.NAME'),
        sortable: true,
        width: '300px',
        customTemplate: true,
        locked: true,
        primary: true,
        interactive: true,
        visible: true,
        order: 0
      },
      {
        key: 'barcode',
        // Same label as `name` so both render inside the same table cell
        // (list-page groups by label). `displayStyle: 'newLine'` stacks the
        // barcode beneath the product name.
        label: this.lang.instant('PRODUCTS.FIELDS.NAME'),
        headerLabel: this.lang.instant('PRODUCTS.FIELDS.BARCODE'),
        sortable: false,
        customTemplate: true,
        displayStyle: 'newLine',
        visible: true,
        order: 1,
      },
      {
        key: 'SKU',
        label: this.lang.instant('PRODUCTS.FIELDS.SKU'),
        sortable: false,
        customTemplate: true,
        width: '110px',
        visible: false,
        order: 2,
      },
      {
        // Same label as `name` so list-page groups it into the
        // product cell (next to the name + barcode chip). Toggling
        // this column's visibility just shows/hides the UOM line in
        // the product cell — exactly the way `barcode` is wired
        // above. Mirrors the InvoCloudFront2 layout.
        key: 'UOM',
        label: this.lang.instant('PRODUCTS.FIELDS.NAME'),
        headerLabel: this.lang.instant('PRODUCTS.FIELDS.UOM'),
        sortable: false,
        customTemplate: true,
        displayStyle: 'newLine',
        // Legacy default is visible (unit badge beside the name); keep parity.
        visible: true,
        order: 3,
      },
      {
        key: 'departmentName',
        label: this.lang.instant('PRODUCTS.FIELDS.DEPARTMENT'),
        sortable: true,
        width: '96px',   // often empty: a narrow default, so the name column gets the slack
        order: 4,
      },
      {
        key: 'categoryName',
        label: this.lang.instant('PRODUCTS.FIELDS.CATEGORY'),
        sortable: true,
        width: '96px',
        order: 5,
      },
      {
        key: 'brandName',
        label: this.lang.instant('PRODUCTS.FIELDS.BRAND'),
        sortable: false,
        width: '96px',
        visible: false,
        order: 6,
      },
      {
        // Backend recognises `qty` as the inventory aggregate
        // projection — sending `qtySum` (the field name on the
        // response) makes the API skip projection and return 0.
        // Keep the column key as `qty` and pull the value from the
        // nested `inventorySummary` in the cell template.
        key: 'qty',
        label: this.lang.instant('PRODUCTS.FIELDS.QTY'),
        sortable: true,
        width: QTY_COL_W,
        customTemplate: true,
        interactive: true,
        align: 'end',
        order: 7,
      },
      // Stock Value - conditional on permission
      ...(this.privileges.check('productSecurity.actions.viewStockValue.access') ? [{
        key: 'stockValue',
        label: this.lang.instant('PRODUCTS.FIELDS.STOCK_VALUE'),
        // Not sortable: stockValue is a computed aggregate (qty × cost) the
        // backend can't ORDER BY — sorting it returns "Unknown sort column".
        sortable: false,
        customTemplate: true,
        width: MONEY_COL_W,
        align: 'end' as const,
        order: 8,
      }] : []),
      {
        key: 'unitCost',
        label: this.lang.instant('PRODUCTS.FIELDS.UNIT_COST'),
        sortable: false,
        customTemplate: true,
        width: MONEY_COL_W,
        align: 'end',
        visible: false,
        order: 9,
      },
      {
        key: 'defaultPrice',
        label: this.lang.instant('PRODUCTS.FIELDS.PRICE'),
        sortable: true,
        pipe: 'currency' as const,
        pipeArgs: { currency: 'BHD' },
        width: MONEY_COL_W,
        align: 'end',
        order: 10,
      },
      {
        key: 'taxName',
        label: this.lang.instant('PRODUCTS.FIELDS.TAX'),
        sortable: false,
        customTemplate: true,
        width: TAX_COL_W,
        order: 11,
      },
      {
        key: 'weight',
        label: this.lang.instant('PRODUCTS.FIELDS.WEIGHT'),
        sortable: false,
        width: '100px',
        align: 'end',
        visible: false,
        order: 12,
      },
      {
        key: 'image',
        // Same label as `name` so it groups with the name cell (list-page
        // groups columns by label). The thumbnail itself renders inside the
        // `name` template, gated by `isColumnVisible('image')` — this column's
        // own template renders nothing, so toggling it just controls visibility
        // of the thumbnail in the name cell. Matches old InvoCloudFront2.
        label: this.lang.instant('PRODUCTS.FIELDS.NAME'),
        headerLabel: this.lang.instant('PRODUCTS.FIELDS.IMAGE'),
        sortable: false,
        customTemplate: true,
        visible: false,
        // Image is rendered from `imageUrl` / Cloudinary metadata
        // server-side; a bare `image` key isn't a real searchable
        // field. Including it in the API columns array makes the
        // backend match against a non-existent field and silently
        // return zero results.
        noApi: true,
        order: 13,
      },
      {
        key: 'createdAt',
        label: this.lang.instant('PRODUCTS.FIELDS.CREATED_AT'),
        sortable: false,
        pipe: 'date' as const,
        width: '150px',
        visible: false,
        order: 14,
      },
      {
        key: 'updatedDate',
        label: this.lang.instant('PRODUCTS.FIELDS.UPDATED_DATE'),
        sortable: false,
        pipe: 'date' as const,
        width: '150px',
        visible: false,
        order: 15,
      },
      {
        key: 'type',
        label: this.lang.instant('PRODUCTS.FIELDS.TYPE'),
        sortable: true,
        customTemplate: true,
        width: '110px',
        primary: true,
        visible: true,
        order: 16,
      }
    ];

    // Filters - FIXED: checkbox-group for tags
    this.filters = [
      {
        type: 'checkbox-group',
        key: 'types',
        label: this.lang.instant('PRODUCTS.FILTERS.TYPE'),
        options: [
          { value: 'inventory', label: this.lang.instant('PRODUCTS.TYPES.INVENTORY') },
          { value: 'serialized', label: this.lang.instant('PRODUCTS.TYPES.SERIALIZED') },
          { value: 'batch', label: this.lang.instant('PRODUCTS.TYPES.BATCH') },
          { value: 'kit', label: this.lang.instant('PRODUCTS.TYPES.KIT') },
          { value: 'service', label: this.lang.instant('PRODUCTS.TYPES.SERVICE') },
          { value: 'package', label: this.lang.instant('PRODUCTS.TYPES.PACKAGE') },
          { value: 'menuItem', label: this.lang.instant('PRODUCTS.TYPES.MENU_ITEM') },
          { value: 'menuSelection', label: this.lang.instant('PRODUCTS.TYPES.MENU_SELECTION') },
          { value: 'tailoring', label: this.lang.instant('PRODUCTS.TYPES.TAILORING') },
          { value: 'matrix', label: this.lang.instant('PRODUCTS.TYPES.MATRIX') }
        ]
      },
      {
        type: 'dropdown',
        key: 'departmentId',
        label: this.lang.instant('PRODUCTS.FILTERS.DEPARTMENT'),
        loadFn: (params: any) => this.productsService.getDepartments(params)
      },
      {
        type: 'dropdown',
        key: 'categoryId',
        label: this.lang.instant('PRODUCTS.FILTERS.CATEGORY'),
        loadFn: (params: any) => this.productsService.getCategories(params)
      },
      {
        type: 'dropdown',
        key: 'brandId',
        label: this.lang.instant('PRODUCTS.FILTERS.BRAND'),
        loadFn: (params: any) => this.productsService.getBrands(params)
      },
      {
        type: 'dropdown',
        key: 'tags',
        label: this.lang.instant('PRODUCTS.FILTERS.TAGS'),
        multiple: true,
        position: 'top',
        loadFn: (params: any) => this.productsService.getProductTags(params)
      }
    ];

    // Header Actions - FIXED: Conditional adding
    this.headerActions = [];
    this.addNewActions = [];
    this.moreActions = [];

    // Add New actions
    {
      this.addNewActions.push(
        {
          id: 'add-inventory',
          label: this.lang.instant('PRODUCTS.TYPES.INVENTORY'),
          color: 'primary',
          handler: () => this.addNewProduct('inventory')
        },
        {
          id: 'add-serialized',
          label: this.lang.instant('PRODUCTS.TYPES.SERIALIZED'),
          color: 'primary',
          handler: () => this.addNewProduct('serialized')
        },
        {
          id: 'add-batch',
          label: this.lang.instant('PRODUCTS.TYPES.BATCH'),
          color: 'primary',
          handler: () => this.addNewProduct('batch')
        },
        {
          id: 'add-kit',
          label: this.lang.instant('PRODUCTS.TYPES.KIT'),
          color: 'primary',
          handler: () => this.addNewProduct('kit')
        },
        {
          id: 'add-service',
          label: this.lang.instant('PRODUCTS.TYPES.SERVICE'),
          color: 'primary',
          handler: () => this.addNewProduct('service')
        },
        {
          id: 'add-package',
          label: this.lang.instant('PRODUCTS.TYPES.PACKAGE'),
          color: 'primary',
          handler: () => this.addNewProduct('package')
        },
        {
          id: 'add-menuItem',
          label: this.lang.instant('PRODUCTS.TYPES.MENU_ITEM'),
          color: 'primary',
          handler: () => this.addNewProduct('menuItem')
        },
        {
          id: 'add-menuSelection',
          label: this.lang.instant('PRODUCTS.TYPES.MENU_SELECTION'),
          color: 'primary',
          handler: () => this.addNewProduct('menuSelection')
        },
        {
          id: 'add-tailoring',
          label: this.lang.instant('PRODUCTS.TYPES.TAILORING'),
          color: 'primary',
          handler: () => this.addNewProduct('tailoring')
        }
      );
    }

    // General actions (top of the More dropdown) — gated by permission.
    const generalCandidates: { action: ActionConfig; permission?: string }[] = [
      {
        action: {
          id: 'bulk-print',
          label: this.lang.instant('PRODUCTS.ACTIONS.BULK_BARCODE_PRINT'),
          color: 'secondary',
          handler: () => this.router.navigate(['/products/bulk-print']),
        },
        permission: 'productSecurity.actions.printBarcode.access',
      },
      {
        action: {
          id: 'employee-services',
          label: this.lang.instant('PRODUCTS.ACTIONS.EMPLOYEE_SERVICE_PRICING'),
          color: 'secondary',
          handler: () => this.router.navigate(['/products/employee-services']),
        },
        permission: 'productSecurity.actions.view.access',
      },
      {
        action: {
          id: 'import-export',
          label: this.lang.instant('PRODUCTS.ACTIONS.IMPORT_EXPORT'),
          color: 'secondary',
          handler: () => this.openImportExport(),
        },
        permission: 'productSecurity.actions.importExport.access',
      },
      {
        action: {
          id: 'logs',
          label: this.lang.instant('PRODUCTS.ACTIONS.SHOW_LOGS'),
          color: 'secondary',
          handler: () => this.openLogs(),
        },
        // No dedicated privilege; view access is enough to reach this list,
        // so we don't gate it further.
      },
    ];
    generalCandidates.forEach(({ action, permission }) => {
      if (!permission || this.privileges.check(permission)) {
        this.moreActions.push(action);
      }
    });

    // Bulk operations — gated by their respective view privileges.
    const bulkCandidates: { action: ActionConfig; permission?: string }[] = [
      {
        action: {
          id: 'price-change',
          label: this.lang.instant('PRODUCTS.ACTIONS.PRICE_CHANGE'),
          color: 'secondary',
          handler: () => this.openPriceChange(),
        },
        permission: 'priceChangeSecurity.actions.view.access',
      },
      {
        action: {
          id: 'products-availability',
          label: this.lang.instant('PRODUCTS.ACTIONS.PRODUCTS_AVAILABILITY'),
          color: 'secondary',
          handler: () => this.openProductsAvailability(),
        },
        permission: 'productsAvailabilitySecurity.actions.view.access',
      },
      {
        action: {
          id: 'bulk-image',
          label: this.lang.instant('PRODUCTS.ACTIONS.BULK_IMAGE'),
          color: 'secondary',
          handler: () => this.showBulkImage(),
        },
        // Falls under general product-edit access — anyone who can add/edit
        // products can bulk-update their images.
        permission: 'productSecurity.actions.add.access',
      },
      {
        action: {
          id: 'translation',
          label: this.lang.instant('PRODUCTS.ACTIONS.TRANSLATION'),
          color: 'secondary',
          handler: () => this.openTranslation(),
        },
        permission: 'productSecurity.actions.translation.access',
      },
      {
        action: {
          id: 'label-print-barcodes',
          label: this.lang.instant('PRODUCTS.ACTIONS.LABEL_PRINT_BARCODES'),
          color: 'secondary',
          handler: () => this.showBulkPrint(),
        },
        permission: 'productSecurity.actions.bulkPrint.access',
      },
      {
        action: {
          id: 'bulk-tags',
          label: this.lang.instant('PRODUCTS.ACTIONS.BULK_TAGS'),
          color: 'secondary',
          handler: () => this.openBulkTags(),
        },
        permission: 'bulkTagsSecurity.actions.view.access',
      },
    ];
    bulkCandidates.forEach(({ action, permission }) => {
      if (!permission || this.privileges.check(permission)) {
        this.bulkOperationActions.push(action);
      }
    });

    // Bulk Actions
    this.bulkActions = [
      {
        id: 'assign-tax',
        label: this.lang.instant('PRODUCTS.ACTIONS.ASSIGN_TAX'),
        requiresSelection: true,
        handler: (rows: any[]) => this.bulkAssignTax(rows)
      },
      {
        id: 'delete',
        label: this.lang.instant('PRODUCTS.ACTIONS.DELETE_SELECTED'),
        color: 'danger',
        requiresSelection: true,
        // No `confirmMessage` here — `bulkDeleteProducts` opens its own
        // confirmation modal with the stock-warning note, so relying on
        // list-page's built-in confirm would result in two dialogs.
        handler: (rows: any[]) => this.bulkDeleteProducts(rows)
      }
    ];

    this.searchConfig.placeholder = this.lang.instant('PRODUCTS.SEARCH_PLACEHOLDER');

    this.emptyState = {
      title: this.lang.instant('PRODUCTS.EMPTY_STATE.TITLE'),
      message: this.lang.instant('PRODUCTS.EMPTY_STATE.MESSAGE'),
    };
  }

  // ─── Product tree (children load lazily, one expanded node at a time) ───────────────────
  // The pill wording (product type -> PRODUCTS.TREE key) lives in utils/product-labels.ts, shared with the details drawer.

  treeConfig: ListTreeConfig<any> = {
    maxLevels: 3,
    pageSize: 15,
    // Roots: the API's isParent, or a matrix group (its isParent is normally null). Children (level 2): only inventory
    // rows, because the response can't say whether a child has children. Grandchildren are never expandable.
    canExpand: (row, level) =>
      level === 0 ? row.isParent === true || row.type === 'matrix'
      : level === 1 ? row.type === 'inventory'
      : false,
    loadChildren: async (parent, p) => {
      const res = await this.productsService.productChildsList(buildChildrenBody(parent.id, p));
      return { list: res.list, total: res.count === undefined || res.count === null ? undefined : Number(res.count), hasNext: res.hasNext };
    },
    pillLabel: (row, count) => {
      const key = treePillKey(row.type);
      if (count === null) return this.lang.instant('PRODUCTS.TREE.' + key);
      return this.lang.instant('PRODUCTS.TREE.' + key + (count === 1 ? '_ONE' : '_N'), { count });
    },
    unsupportedFilterKeys: ['brandId', 'tags'],
  };

  /** Tooltip on a Qty / Stock value number: Inventory parents show their OWN stock; nothing is ever summed. */
  stockTip(row: any, outOfStock = false): string {
    const own = row.isParent === true && row.type !== 'matrix' ? this.lang.instant('PRODUCTS.TREE.OWN_STOCK') : '';
    const out = outOfStock ? this.lang.instant('PRODUCTS.STOCK.OUT_OF_STOCK') : '';
    return [own, out].filter(Boolean).join(' · ');
  }

  /** True when a product may own children (deleting it leaves them behind). */
  private ownsChildren(row: any): boolean {
    return row?.isParent === true || row?.type === 'matrix';
  }

  // Data Source
  loadProducts = async (params: ListQueryParams) => {
    const response = await this.productsService.getProductList(
      buildRootListBody(params as RootListInput, listPageConfig.useDeferredCount) as any,
      params.signal,
    );

    return {
      list: response.list,
      count: response.count,
      pageCount: response.pageCount,
      hasNext: response.hasNext,
    };
  };

  /** Total for the same search and filters (the API's `countOnly`); page, limit and sort don't apply. */
  countProducts = async (params: ListQueryParams, signal?: AbortSignal): Promise<number> =>
    this.productsService.getProductCount(buildCountBody(params as RootListInput) as any, signal);

  getTypeKey(type: string): string {
    return productTypeKey(type);
  }

  /** Per-product-type chip palette — delegates to the shared util
   *  so every surface (this list, picker modals, price-label form,
   *  discount form) draws from the same source of truth. */
  getTypeBadgeStyle(type: string): Record<string, string> {
    return getProductTypeBadgeStyle(type);
  }

  onRowClick(event: any): void {
    // Matrix parents toggle their expansion via the chevron in the `name`
    // column template, so a click on the row body itself should do nothing.
    // Exception: the compact mobile cards have no chevron/expansion, so a
    // matrix tap there falls through to the drawer like everything else.
    if (event.row?.type === 'matrix' && !this.listPage?.useMobileCards()) return;

    // Route by column: the Qty badge opens the stock breakdown modal; every
    // other column (or a click outside a column) opens the details drawer.
    if (event.column?.key === 'qty') {
      this.openStockModal(event.row);
      return;
    }
    this.openProductDrawer(event.row);
  }

  private openStockModal(row: any): void {
    if (!row) return;
    const productId = row.id ?? row._id;
    if (!productId) return;
    this.modalService.open<ProductStockModalComponent, ProductStockModalData, any>(
      ProductStockModalComponent,
      {
        // Wider modal for the kit build/break flow which has a nested table.
        size: row.type === 'kit' ? 'lg' : 'md',
        data: {
          productId,
          productName: row.name,
          productType: row.type,
          qtySum: row.qty ?? row.inventorySummary?.qtySum ?? 0,
        },
      },
    );
  }

  // ─── Details drawer: highlighted row + Previous / Next over the loaded rows ───────────────
  /** Id of the product open in the drawer; its row is highlighted (and stays so while Previous / Next moves it). */
  activeProductId = signal<string | null>(null);

  /** `[rowClass]` for the list: the row of the product open in the drawer. */
  rowClassFn = (row: any): string => {
    const id = this.activeProductId();
    return id !== null && (row?.id ?? row?._id) === id ? 'lp-row--active' : '';
  };

  /** The rows the list is showing right now, in order: roots and any expanded children, no placeholder rows. */
  private visibleRows(): any[] {
    return (this.listPage?.rowNodes() ?? []).filter(n => n.kind === 'row' && n.row).map(n => n.row);
  }

  private revealRow(row: any): void {
    const id = row?.id ?? row?._id;
    if (id === undefined || id === null) return;
    this.activeProductId.set(id);
    // Wait for the highlight class to land, then bring the row into view (nearest: no jump when it's already visible).
    setTimeout(() => {
      const node = (this.listPage?.rowNodes() ?? []).find(n => n.kind === 'row' && (n.row as any)?.id === id);
      if (!node) return;
      const el = Array.from(document.querySelectorAll<HTMLElement>('tr[data-node-key]')).find(e => e.dataset['nodeKey'] === node.key);
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  openProductDrawer(row: any): void {
    if (!row) return;
    // Parent rows carry `id`; child rows (matrix variants loaded lazily) may
    // carry `id` or `_id` depending on the API shape.
    const productId = row.id ?? row._id;
    if (!productId) return;

    const nav: ProductDrawerNav = {
      rows: () => this.visibleRows(),
      activated: (r) => this.revealRow(r),
    };
    this.activeProductId.set(productId);
    const ref = this.modalService.open<ProductDetailDrawerComponent, ProductDetailDrawerData, void>(
      ProductDetailDrawerComponent,
      {
        drawer: true,
        drawerWidth: '905px',
        drawerResizable: true,
        drawerMinWidth: 905,
        data: {
          productId,
          isChild: !!row.parentId || !!row.parent_id,
          row,
          nav,
        },
      }
    );
    void ref.afterClosed().then(() => this.activeProductId.set(null));
  }

  // Outside-click closing for the Add-new and More-menu dropdowns
  // is now owned by `<app-dropdown-menu-btn>`. The row "..." menu
  // continues to use the inline pattern below.

  toggleRowMenu(row: any, event: Event): void {
    event.stopPropagation();
    const id = row.id || row._id;
    if (this.openMenuRowId() === id) {
      this.closeRowMenu();
    } else {
      this.openMenuRowId.set(id);
      setTimeout(() => document.addEventListener('click', this.clickCloseListener, { once: true }));
    }
  }

  closeRowMenu(): void {
    this.openMenuRowId.set(null);
    document.removeEventListener('click', this.clickCloseListener);
  }

  editProduct(row: any, event: Event): void {
    event.stopPropagation();
    // A matrix parent edits in the matrix form; its variant children are plain
    // (inventory) products and edit in the product form like everything else.
    if (row.type === 'matrix' && !row.parentId && !row.parent_id) {
      this.router.navigate(['/matrix-item', row.id]);
      return;
    }
    // Route pattern: /products/form/:type/:id
    const type = row.type || 'inventory';
    this.router.navigate(['/products/form', type, row.id]);
  }

  async printLabel(row: any, event: Event): Promise<void> {
    event.stopPropagation();
    const product = await this.productsService.getProduct(row.id);
    this.productsService.showGenerateBarcode(product);
  }

  async deleteProduct(row: any, event: Event): Promise<void> {
    event.stopPropagation();
    const ref = this.modalService.open<ConfirmModalComponent, ConfirmModalData, boolean>(
      ConfirmModalComponent,
      {
        size: 'sm',
        data: {
          title: this.lang.instant('COMMON.ACTIONS.DELETE'),
          message: this.lang.instant('PRODUCTS.MESSAGES.CONFIRM_DELETE', { name: row.name }),
          note: this.lang.instant('PRODUCTS.MESSAGES.DELETE_STOCK_WARNING')
            + (this.ownsChildren(row) ? ' ' + this.lang.instant('PRODUCTS.TREE.DELETE_PARENT_NOTE') : ''),
          confirm: this.lang.instant('COMMON.ACTIONS.DELETE'),
          danger: true,
        },
      }
    );
    const confirmed = await ref.afterClosed();
    if (!confirmed) return;

    await this.productsService.deleteProduct(row.id);
    this.listPage?.clearSelection();
    this.listPage?.refresh();
  }

  copyProduct(row: any, event: Event): void {
    event.stopPropagation();
    console.log('Copy product:', row.id);
  }

  async bulkAssignTax(rows: any[]): Promise<void> {
    const productIds = rows.map(r => r.id);
    const ref = this.modalService.open<PickTaxModalComponent, void, string>(
      PickTaxModalComponent,
      { drawer: true, drawerWidth: '650px', drawerResizable: true, drawerMinWidth: 650, closeable: true, closeOnBackdrop: true }
    );
    const taxId = await ref.afterClosed();
    if (!taxId) return;

    await this.api.request(
      this.api.post('product/assignProductTax', { filterType: 'Product', productIds, taxId })
    );
    this.listPage?.clearSelection();
    this.listPage?.refresh();
  }

  async bulkDeleteProducts(rows: any[]): Promise<void> {
    const ids = rows.map(r => r.id);
    const ref = this.modalService.open<ConfirmModalComponent, ConfirmModalData, boolean>(
      ConfirmModalComponent,
      {
        size: 'sm',
        data: {
          title: this.lang.instant('PRODUCTS.ACTIONS.DELETE_SELECTED'),
          message: this.lang.instant('PRODUCTS.MESSAGES.CONFIRM_DELETE_SELECTED'),
          note: this.lang.instant('PRODUCTS.MESSAGES.DELETE_STOCK_WARNING_BULK')
            + (rows.some(r => this.ownsChildren(r)) ? ' ' + this.lang.instant('PRODUCTS.TREE.DELETE_PARENT_NOTE') : ''),
          confirm: this.lang.instant('COMMON.ACTIONS.DELETE'),
          danger: true,
        },
      }
    );
    const confirmed = await ref.afterClosed();
    if (!confirmed) return;

    for (const id of ids) {
      await this.productsService.deleteProduct(id);
    }
    this.listPage?.clearSelection();
    this.listPage?.refresh();
  }

  addNewProduct(type: string): void {
    // Route pattern: /products/form/:type/:id (id = 'new' to create)
    this.router.navigate(['/products/form', type, 'new']);
  }

  openBulkTags(): void {
    this.modalService.open<BulkTagsModalComponent, void, void>(BulkTagsModalComponent, {
      size: 'md',
    });
  }

  openImportExport(): void {
    this.router.navigate(['/products/import-export']);
  }

  showBulkPrint(): void {
    this.router.navigate(['/products/bulk-print'], { queryParams: this.bulkHandoffParams() });
  }

  showBulkImage(): void {
    this.router.navigate(['/products/bulk-image'], { queryParams: this.bulkHandoffParams() });
  }

  openPriceChange(): void {
    this.router.navigate(['/products/price-change'], { queryParams: this.bulkHandoffParams() });
  }

  openTranslation(): void {
    this.router.navigate(['/products/translation'], { queryParams: this.bulkHandoffParams() });
  }

  openProductsAvailability(): void {
    this.router.navigate(['/products/products-availability'], { queryParams: this.bulkHandoffParams() });
  }

  /** Activity log — the legacy entity key for products is 'Products'. */
  openLogs(): void {
    this.modalService.open<LogsDrawerComponent, LogsDrawerData, void>(LogsDrawerComponent, {
      drawer: true,
      drawerWidth: '480px',
      drawerResizable: true,
      data: {
        sourceTable: 'Products',
        title: this.lang.instant('PRODUCTS.TITLE'),
      },
    });
  }

  /**
   * Build query params to carry the user's current list context into a bulk
   * operation page. Preference is given to the explicit selection (if any);
   * otherwise the active search + filter scope is forwarded so the bulk page
   * can pre-filter to the same working set the user was browsing.
   */
  private bulkHandoffParams(): Record<string, string> {
    const params: Record<string, string> = {};
    const selected = this.listPage?.selectedRows() ?? [];
    if (selected.length > 0) {
      params['ids'] = selected.map(r => (r as any).id).filter(Boolean).join(',');
      return params;
    }
    const search = this.listPage?.searchTerm();
    if (search) params['search'] = search;
    const filters = this.listPage?.activeFilters() ?? {};
    Object.entries(filters).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '') return;
      if (Array.isArray(value) && value.length === 0) return;
      params[`filter_${key}`] = Array.isArray(value) ? value.join(',') : String(value);
    });
    return params;
  }

}
