import { E_INVOICE_PUBLIC_ROUTES } from './features/e-invoice/e-invoice.routes';
import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { preferencesLoadedGuard } from './core/preferences/guards/preferences-loaded.guard';
import { unsavedChangesGuard } from './core/guards/unsaved-changes.guard';
import { privilegeGuard } from './core/guards/privilege.guard';
import { customReportsTranslationsLoaded } from './features/reports/custom/custom-reports.guards';

export const routes: Routes = [
  // ── Public (blocked for authenticated users) ─────────────────────────────
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/login/login.component').then(m => m.LoginComponent),
  },

  // ── Error pages ──────────────────────────────────────────────────────────
  {
    path: '403',
    loadComponent: () =>
      import('./shared/pages/forbidden/forbidden.component').then(m => m.ForbiddenComponent),
  },
  {
    path: 'feature-unavailable',
    loadComponent: () =>
      import('./shared/pages/feature-unavailable/feature-unavailable.component').then(m => m.FeatureUnavailableComponent),
  },

  // ── Print pages (no main layout chrome, no sidebar/topbar) ──────────────
  // Client-rendered like legacy's own print module — the browser's own
  // print dialog does the printing (optionally `?autoPrint=true`), not a
  // server-generated PDF (that's `viewInvoicePdf`, used by Print/PDF).
  {
    path: 'print/delivery-note/:id',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/account/invoices/pages/delivery-note-print/delivery-note-print.component')
        .then(m => m.DeliveryNotePrintComponent),
  },

  // ── Public customer pages (no auth, no layout): payment link + invoice signing. Paths are fixed by the backend. ──
  ...E_INVOICE_PUBLIC_ROUTES,
  // ── Full-page builders (no main layout chrome) ─────────────────────────
  // Table Management is a visual floor-plan builder — like the receipt /
  // invoice builders, it takes over the full viewport rather than living
  // inside the sidebar+topbar shell.
  {
    path: 'settings/tables',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/settings/pages/table-management/table-management.component')
        .then(m => m.TableManagementComponent),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    // Receipt-builder editor — full-page builder like table management.
    // List page stays under MainLayoutComponent (registered below); only
    // the per-template editor takes over the viewport.
    path: 'settings/receipt-builder/:id',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/settings/receipt-builder/pages/receipt-builder-form/receipt-builder-form.component')
        .then(m => m.ReceiptBuilderFormComponent),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    // Document-builder editor — same full-page pattern as receipt-builder.
    // The list page lives under MainLayoutComponent (registered below);
    // the editor takes over the viewport so the canvas has room.
    path: 'settings/document-builder/:id',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/settings/document-builder/pages/document-builder-form/document-builder-form.component')
        .then(m => m.DocumentBuilderFormComponent),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    // Page builder — the storefront page canvas. Full-page like the other
    // builders: it hosts a device-framed preview iframe plus two side panels,
    // so the sidebar+topbar shell would leave it a letterbox. The Pages list
    // and the per-page settings form stay inside the shell.
    //
    // Dynamic (content) pages only — the component redirects a static page
    // back to its settings form, since a system page has no canvas to arrange.
    path: 'page-builder/:id/editor',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/website/pages/page-editor/page-editor.component')
        .then(m => m.WebsitePageEditorComponent),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    // Label-builder editor — full-page like the other builders. The
    // list page is registered under MainLayoutComponent below.
    path: 'settings/label-builder/:id',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/settings/label-builder/pages/label-builder-form/label-builder-form.component')
        .then(m => m.LabelBuilderFormComponent),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    // Blog post composer — Wix-style full-page editor with its own
    // chrome (top bar / icon rail / side panel). Sits OUTSIDE the
    // admin's sidebar+topbar shell so it can use the whole viewport,
    // matching the receipt / document / label / table builders above.
    // The list page (/blog/posts) stays inside MainLayoutComponent.
    path: 'blog/posts/new',
    canActivate: [authGuard],
    loadChildren: () =>
      import('./features/blog/blog-composer.routes').then(m => m.BLOG_COMPOSER_ROUTES),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: 'blog/posts/:id/edit',
    canActivate: [authGuard],
    loadChildren: () =>
      import('./features/blog/blog-composer.routes').then(m => m.BLOG_COMPOSER_ROUTES),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    // Translation Manager — Wix-style full-page takeover (own top bar,
    // no admin sidebar/topbar), like the builders above. Its own routes
    // provide the shell + per-group grids.
    path: 'settings/translations',
    canActivate: [authGuard],
    loadChildren: () =>
      import('./features/settings/translations/translations.routes').then(m => m.TRANSLATIONS_ROUTES),
  },

  {
    // Custom report builder — full-page takeover (own top bar, no admin
    // sidebar/topbar), like the builders above. The saved-reports list stays at
    // /reports/custom inside the main layout.
    path: 'reports/builder',
    canActivate: [authGuard, customReportsTranslationsLoaded],
    loadChildren: () =>
      import('./features/reports/custom/custom-reports.routes').then(m => m.CUSTOM_REPORTS_ROUTES),
  },

  {
    // Companies Overview — the company-group area has its own slim shell (own top bar, no portal sidebar/topbar),
    // like the legacy `companies-overview` module. Its routes live in the feature.
    path: 'companies-overview',
    canActivate: [authGuard],
    loadChildren: () =>
      import('./features/companies-overview/companies-overview.routes').then(m => m.COMPANIES_OVERVIEW_ROUTES),
  },

  // ── Protected (requires login) ───────────────────────────────────────────
  {
    path: '',
    canActivate: [authGuard, preferencesLoadedGuard],
    loadComponent: () =>
      import('./core/layout/main-layout.component').then(m => m.MainLayoutComponent),
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        loadChildren: () =>
          import('./features/dashboard/dashboard.routes').then(m => m.DASHBOARD_ROUTES),
      },
      {
        path: 'reports',
        loadChildren: () =>
          import('./features/reports/reports.routes').then(m => m.REPORTS_ROUTES),
      },
      {
        path: 'tracking-map',
        loadChildren: () =>
          import('./features/tracking-map/tracking-map.routes').then(m => m.TRACKING_MAP_ROUTES),
      },
      { data: { pageWidth: 'form' },
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings.component').then(m => m.SettingsComponent),
      },
      { data: { pageWidth: 'form' },
        path: 'settings/tab-builder',
        loadComponent: () =>
          import('./features/settings/pages/tab-builder-settings/tab-builder-settings.component')
            .then(m => m.TabBuilderSettingsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/business',
        loadComponent: () =>
          import('./features/settings/pages/business-settings/business-settings.component')
            .then(m => m.BusinessSettingsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/image-display',
        loadComponent: () =>
          import('./features/settings/pages/image-display-settings/image-display-settings.component')
            .then(m => m.ImageDisplaySettingsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      {
        path: 'settings/branches',
        loadComponent: () =>
          import('./features/settings/pages/branches-list/branches-list.component')
            .then(m => m.BranchesListComponent),
      },
      { data: { pageWidth: 'form' },
        path: 'settings/branches/:id',
        loadComponent: () =>
          import('./features/settings/pages/branch-form/branch-form.component')
            .then(m => m.BranchFormComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      {
        path: 'settings/custom-fields',
        loadComponent: () =>
          import('./features/settings/pages/custom-fields-list/custom-fields-list.component')
            .then(m => m.CustomFieldsListComponent),
      },
      { data: { pageWidth: 'form' },
        path: 'settings/custom-fields/:type',
        loadComponent: () =>
          import('./features/settings/pages/custom-fields-manager/custom-fields-manager.component')
            .then(m => m.CustomFieldsManagerComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/prefix',
        loadComponent: () =>
          import('./features/settings/pages/prefix-settings/prefix-settings.component')
            .then(m => m.PrefixSettingsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      {
        // Employee commission + tips: on/off, when commission is earned, the payout cycle.
        path: 'settings/commission-settings',
        canActivate: [privilegeGuard],
        data: { pageWidth: 'form', permissionPath: 'companySettingsSecurity.actions.businessSettings' },
        loadComponent: () =>
          import('./features/settings/pages/commission-settings/commission-settings.component')
            .then(m => m.CommissionSettingsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/pos-options',
        loadComponent: () =>
          import('./features/settings/pages/pos-options/pos-options.component')
            .then(m => m.PosOptionsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/invoice-options',
        loadComponent: () =>
          import('./features/settings/pages/invoice-options/invoice-options.component')
            .then(m => m.InvoiceOptionsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/estimate-options',
        loadComponent: () =>
          import('./features/settings/pages/estimate-options/estimate-options.component')
            .then(m => m.EstimateOptionsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/tax-details',
        loadComponent: () =>
          import('./features/settings/pages/tax-details/tax-details.component')
            .then(m => m.TaxDetailsComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/tax/new',
        loadComponent: () => import('./features/settings/pages/tax-form/tax-form.component').then(m => m.TaxFormComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      { data: { pageWidth: 'form' },
        path: 'settings/tax/:id',
        loadComponent: () => import('./features/settings/pages/tax-form/tax-form.component').then(m => m.TaxFormComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      {
        path: 'settings/tax',
        loadComponent: () =>
          import('./features/settings/pages/tax-settings/tax-settings.component')
            .then(m => m.TaxSettingsComponent),
      },
      {
        path: 'settings/kitchen',
        loadComponent: () =>
          import('./features/settings/pages/kitchen-sections-list/kitchen-sections-list.component')
            .then(m => m.KitchenSectionsListComponent),
      },
      { data: { pageWidth: 'form' },
        path: 'settings/kitchen/:id',
        loadComponent: () =>
          import('./features/settings/pages/kitchen-section-form/kitchen-section-form.component')
            .then(m => m.KitchenSectionFormComponent),
        canDeactivate: [unsavedChangesGuard],
      },
      // ── Content Library ─────────────────────────────────────────────────
      {
        path: 'website/content-library',
        loadComponent: () =>
          import('./features/website/content-library/pages/content-library-list/content-library-list.component').then(m => m.ContentLibraryListComponent),
      },
      { data: { pageWidth: 'bleed' },
        path: 'website/content-library/:id',
        loadComponent: () =>
          import('./features/website/content-library/pages/content-library/content-library.component').then(m => m.ContentLibraryComponent),
      },
      {
        path: 'website/content-library/:collectionId/item/:itemId',
        loadComponent: () =>
          import('./features/website/content-library/pages/content-item/content-item.component').then(m => m.ContentItemPageComponent),
      },
      // ── Pages (the storefront's page rows, typed via the registry) ───────
      // The sidebar has linked /page-builder all along; this is the screen.
      {
        path: 'page-builder',
        loadComponent: () =>
          import('./features/website/pages/pages-list/pages-list.component').then(m => m.WebsitePagesListComponent),
      },
      {
        path: 'page-builder/:id',
        loadComponent: () =>
          import('./features/website/pages/page-form/page-form.component').then(m => m.WebsitePageFormComponent),
        canDeactivate: [unsavedChangesGuard],
      },

      // Website settings — schema-driven, same renderer as page settings.
      // The sidebar has linked /website-settings all along.
      {
        path: 'website-settings',
        loadComponent: () =>
          import('./features/website/site-config/website-settings.component').then(m => m.WebsiteSettingsComponent),
        canDeactivate: [unsavedChangesGuard],
      },

      // ── Navigation (menus + mobile icon bar) ─────────────────────────────
      {
        path: 'navigation-list',
        loadComponent: () =>
          import('./features/website/navigation/pages/navigation-list/navigation-list.component').then(m => m.NavigationListComponent),
      },
      { data: { pageWidth: 'bleed' },
        path: 'navigation-list/:id',
        loadComponent: () =>
          import('./features/website/navigation/pages/navigation-builder/navigation-builder.component').then(m => m.NavigationBuilderComponent),
      },
      {
        path: 'mobile-icon-bar/:id',
        loadComponent: () =>
          import('./features/website/navigation/pages/mobile-icon-bar/mobile-icon-bar.component').then(m => m.MobileIconBarComponent),
      },
      {
        // Media Manager lives under /settings/media (IA: it's a
        // tenant-wide configuration of assets, alongside Image
        // Display). Redirect the legacy /media path so any existing
        // bookmarks / sidebar items keep working.
        path: 'media',
        redirectTo: 'settings/media',
        pathMatch: 'full',
      },
      {
        path: 'settings/media',
        loadChildren: () => import('./features/settings/media').then(m => m.MEDIA_ROUTES)
      },
      {
        path: 'settings/seo',
        loadChildren: () => import('./features/settings/seo/seo.routes').then(m => m.SEO_ROUTES)
      },
      {
        path: 'products',
        loadChildren: () =>
          import('./features/products/products.routes').then(m => m.PRODUCTS_ROUTES)
      },
      { path: 'settings/cheque-builder', loadChildren: () => import('./features/cheque-builder/cheque-builder.routes').then(m => m.CHEQUE_BUILDER_ROUTES) },
      { path: 'price-management', loadChildren: () => import('./features/price-management/price-management.routes').then(m => m.PRICE_MANAGEMENT_ROUTES) },
      { path: 'branch-payments', loadChildren: () => import('./features/branch-payments/branch-payments.routes').then(m => m.BRANCH_PAYMENTS_ROUTES) },
      { path: 'accept-reject-order-cloud', loadChildren: () => import('./features/accept-reject-orders/accept-reject-orders.routes').then(m => m.ACCEPT_REJECT_ORDERS_ROUTES) },
      { path: 'company-group-employees', loadChildren: () => import('./features/company-group-employees/company-group-employees.routes').then(m => m.COMPANY_GROUP_EMPLOYEES_ROUTES) },
      { path: 'feedbacks', loadChildren: () => import('./features/feedbacks/feedbacks.routes').then(m => m.FEEDBACKS_ROUTES) },
      // Service requests live at /paging (the sidebar's existing link).
      { path: 'paging', loadChildren: () => import('./features/service-request/service-request.routes').then(m => m.SERVICE_REQUEST_ROUTES) },
      { path: 'domain-settings', loadChildren: () => import('./features/domain-settings/domain-settings.routes').then(m => m.DOMAIN_SETTINGS_ROUTES) },
      {
        // Manual stock / unit-cost adjustments (sidebar → Inventory → Manual Adjustment).
        path: 'manual-adjustment',
        loadChildren: () =>
          import('./features/inventory/manual-adjustment/manual-adjustment.routes').then(m => m.MANUAL_ADJUSTMENT_ROUTES)
      },
      {
        // Inventory transfers (sidebar → Inventory → Transfers). Declared before the generic `inventory` routes.
        path: 'inventory/transfer',
        loadChildren: () =>
          import('./features/inventory/transfer/transfer.routes').then(m => m.TRANSFER_ROUTES)
      },
      {
        // Physical counts (sidebar → Inventory → Physical Counts). Declared before the generic `inventory` routes.
        path: 'inventory/physical-counts',
        loadChildren: () =>
          import('./features/inventory/physical-count/physical-count.routes').then(m => m.PHYSICAL_COUNT_ROUTES)
      },
      {
        // Inventory locations + inventory requests (sidebar → Inventory group).
        path: 'inventory',
        loadChildren: () =>
          import('./features/products/inventory.routes').then(m => m.INVENTORY_ROUTES)
      },
      {
        // Matrix Items — product-variant builder (dimensions → generated
        // child products). Sidebar links `/matrix-item` (menu id 112).
        path: 'matrix-item',
        loadChildren: () =>
          import('./features/products/matrix-item/matrix-item.routes').then(m => m.MATRIX_ITEM_ROUTES)
      },
      {
        // Dimensions catalog — reusable Size/Color/Material sets consumed by
        // the matrix builder. Co-located with the matrix-item feature.
        path: 'dimensions',
        loadChildren: () =>
          import('./features/products/matrix-item/dimensions.routes').then(m => m.DIMENSIONS_ROUTES)
      },
      {
        // Product Collections — top-level like Matrix Items / Dimensions.
        // Sidebar links `/products-collections` (menu id 313).
        path: 'products-collections',
        loadChildren: () =>
          import('./features/products/pages/products-collections/products-collections.routes').then(
            m => m.PRODUCTS_COLLECTIONS_ROUTES,
          )
      },
      {
        // Menu Builder is surfaced from Settings (see settings.component.ts
        // → SETTINGS.ITEMS.MENU_BUILDER), so it lives under /settings/* in
        // the URL space too.
        path: 'settings/menu-builder',
        loadChildren: () =>
          import('./features/settings/menu-builder/menu-builder.routes').then(m => m.MENU_BUILDER_ROUTES)
      },
      {
        // Receipt Builder — surfaced from Settings (SETTINGS.ITEMS.RECEIPT_BUILDER).
        path: 'settings/receipt-builder',
        loadChildren: () =>
          import('./features/settings/receipt-builder/receipt-builder.routes').then(m => m.RECEIPT_BUILDER_ROUTES)
      },
      {
        // Document Builder — surfaced from Settings (DOCUMENT_BUILDER.LIST_TITLE).
        path: 'settings/document-builder',
        loadChildren: () =>
          import('./features/settings/document-builder/document-builder.routes').then(m => m.DOCUMENT_BUILDER_ROUTES)
      },
      {
        // Label Builder — Zebra-style label / kitchen-ticket designer.
        path: 'settings/label-builder',
        loadChildren: () =>
          import('./features/settings/label-builder/label-builder.routes').then(m => m.LABEL_BUILDER_ROUTES)
      },
      {
        // Price Labels — named per-product price overrides (wholesale,
        // branch-specific, customer-segment lists). Mounted under
        // `/settings/*` to match the receipt-/label-/document-builder
        // convention.
        path: 'settings/price-label',
        loadChildren: () =>
          import('./features/settings/price-label/price-label.routes').then(m => m.PRICE_LABEL_ROUTES)
      },
      {
        // Surcharges — named fixed/percentage charges that get
        // applied to invoices and receipts. Settings tile already
        // links here.
        path: 'settings/surcharge',
        loadChildren: () =>
          import('./features/settings/surcharge/surcharge.routes').then(m => m.SURCHARGE_ROUTES)
      },
      {
        // Covered Addresses — single-page configuration of where
        // we deliver, with per-area branch + delivery economics.
        path: 'settings/covered-address',
        loadChildren: () =>
          import('./features/settings/covered-address/covered-address.routes').then(m => m.COVERED_ADDRESS_ROUTES)
      },
      {
        // Covered Zones — radius-based delivery zones around each
        // branch's pinned location, plus the company's pickup
        // max distance.
        path: 'settings/covered-zone',
        loadChildren: () =>
          import('./features/settings/covered-zone/covered-zone.routes').then(m => m.COVERED_ZONE_ROUTES)
      },
      {
        // Shipping — cross-border zones grouping countries with
        // weight/total-based shipping rate ranges.
        path: 'settings/shipping',
        loadChildren: () =>
          import('./features/settings/shipping/shipping.routes').then(m => m.SHIPPING_ROUTES)
      },
      {
        // Shipping Options — shipping type, weight / dimension units and
        // delivery-charge tax, its own page as in the legacy app.
        path: 'settings/shipping-options',
        loadChildren: () =>
          import('./features/settings/shipping-options/shipping-options.routes').then(m => m.SHIPPING_OPTIONS_ROUTES)
      },
      {
        // The old combined hub page no longer exists; keep bookmarks working.
        path: 'settings/shipping-delivery',
        redirectTo: 'settings/shipping',
        pathMatch: 'full'
      },
      {
        // Discounts — named per-company discounts applied at POS /
        // checkout. Lean MVP: name, amount/percentage, product +
        // branch scope. Automatic schedules deferred.
        path: 'settings/discounts',
        loadChildren: () =>
          import('./features/settings/discount/discount.routes').then(m => m.DISCOUNT_ROUTES)
      },
      {
        // Payment methods — manual Cash + Card methods (regular
        // form), plus an Online tab listing providers the company
        // can enable. Per-provider connect forms ship one at a time;
        // AFS is the first.
        path: 'settings/payment-methods',
        loadChildren: () =>
          import('./features/settings/payment-methods/payment-methods.routes').then(m => m.PAYMENT_METHODS_ROUTES)
      },
      {
        // Plugins — per-company integrations grouped by type
        // (delivery aggregators, notification gateways, fiscal
        // utilities, Content AI). Catalogue list + per-plugin forms.
        path: 'settings/plugins',
        loadChildren: () =>
          import('./features/settings/plugins/plugins.routes').then(m => m.PLUGINS_ROUTES)
      },
      {
        // Notifications — which events send SMS/Email/WhatsApp, message
        // templates, and delivery logs.
        path: 'settings/notifications',
        loadChildren: () =>
          import('./features/settings/notifications/notifications-settings.routes').then(m => m.NOTIFICATIONS_SETTINGS_ROUTES)
      },
      {
        // Service Management — POS service types (DineIn, PickUp,
        // Delivery, CarHop, Salon, Catering, Retail) with per-branch
        // setting overrides + drag-reorder.
        path: 'settings/service-management',
        loadChildren: () =>
          import('./features/settings/service-management/service-management.routes').then(m => m.SERVICE_MANAGEMENT_ROUTES)
      },
      {
        // Blog — top-level area with Posts / Categories & Tags / Comments /
        // Settings. See `features/blog/blog.routes.ts`.
        path: 'blog',
        loadChildren: () =>
          import('./features/blog/blog.routes').then(m => m.BLOG_ROUTES)
      },
      {
        // Chart of Accounts — the company's general ledger. List
        // page + form for individual accounts. Lives under
        // `/account/*` to match the legacy sidebar grouping
        // (Accounts → Chart of Accounts / Opening Balances / …).
        // Reused by the payment-methods feature's inline
        // "Create new account" modal via the shared
        // `<app-account-form-fields>` component.
        path: 'account/chart-of-accounts',
        loadChildren: () =>
          import('./features/settings/chart-of-accounts/chart-of-accounts.routes').then(m => m.CHART_OF_ACCOUNTS_ROUTES)
      },
      {
        // Opening Balances — set starting debit/credit for every ledger
        // account (plus per-customer / supplier / product balances) as of
        // an opening date, enforcing double-entry (debit = credit).
        path: 'account/opening-balances',
        loadChildren: () =>
          import('./features/settings/opening-balances/opening-balances.routes').then(m => m.OPENING_BALANCES_ROUTES)
      },
      {
        // Manual Journals — double-entry journal list/form/view. Lives
        // under `/account/*` alongside Chart of Accounts / Opening
        // Balances / Recurring Journal in the sidebar's "Accounts" group.
        path: 'account/manual-journals',
        loadChildren: () =>
          import('./features/account/manual-journals/manual-journals.routes').then(m => m.MANUAL_JOURNALS_ROUTES)
      },
      {
        // Recurring Journal — CRUD for recurring-journal templates (the
        // schedule + debit/credit line template a child Journal is
        // generated from). Lives under `/account/*` alongside Chart of
        // Accounts / Opening Balances / Manual Journals in the sidebar's
        // "Accounts" group (sidebar entry id 64 already points here).
        path: 'account/recurring-journal',
        loadChildren: () =>
          import('./features/account/recurring-journal/recurring-journal.routes').then(m => m.RECURRING_JOURNAL_ROUTES)
      },
      {
        // Banking Overview — bank/cash account balances, per-account
        // transaction ledger and the bank-reconciliation workflow. Lives
        // under `/account/*` alongside Chart of Accounts / Opening
        // Balances (legacy sidebar grouping).
        path: 'account/banking-overview',
        loadChildren: () =>
          import('./features/settings/banking-overview/banking-overview.routes').then(m => m.BANKING_OVERVIEW_ROUTES)
      },
      {
        // Analytics — store-wide GA4 traffic + e-commerce + realtime and
        // GSC search. Distinct from the blog-scoped `/blog/analytics`.
        path: 'analytics',
        loadChildren: () =>
          import('./features/analytics/analytics.routes').then(m => m.ANALYTICS_ROUTES)
      },
      {
        // Employees — team members, invitations, schedules, privilege sets
        // and attendance. Top-level "Employees" sidebar group.
        path: 'employees',
        loadChildren: () =>
          import('./features/employees/employees.routes').then(m => m.EMPLOYEES_ROUTES)
      },
      {
        // Appointments — booking calendar (day/week/month), the booking
        // form, and the service-team capability matrix.
        path: 'appointments',
        loadChildren: () =>
          import('./features/appointments/appointments.routes').then(m => m.APPOINTMENTS_ROUTES)
      },
      {
        // Customers — Sales section. List first; form + dashboard follow.
        path: 'account/customers',
        loadChildren: () =>
          import('./features/account/customers/customers.routes').then(m => m.CUSTOMERS_ROUTES)
      },
      {
        // Customer Segments — Manual / Automated customer groupings (list + form).
        path: 'account/customer-segments',
        loadChildren: () =>
          import('./features/account/customer-segments/customer-segments.routes').then(m => m.CUSTOMER_SEGMENTS_ROUTES)
      },
      {
        // Payments — Sales section. List first; view and form follow.
        path: 'account/payments',
        loadChildren: () =>
          import('./features/account/payments/payments.routes').then(m => m.PAYMENTS_ROUTES)
      },
      {
        // Invoices — Sales section. List first; form, view and payment follow.
        path: 'account/invoices',
        loadChildren: () =>
          import('./features/account/invoices/invoices.routes').then(m => m.INVOICES_ROUTES)
      },
      {
        // Estimates — Sales section (list, view, form).
        path: 'account/estimate',
        loadChildren: () =>
          import('./features/account/estimates/estimates.routes').then(m => m.ESTIMATES_ROUTES)
      },
      {
        // Suppliers — Purchase section (list, form).
        path: 'account/suppliers',
        loadChildren: () =>
          import('./features/account/suppliers/suppliers.routes').then(m => m.SUPPLIERS_ROUTES)
      },
      {
        // Bills — Purchase section (list, view, form, purchase order conversion).
        path: 'account/bills',
        loadChildren: () =>
          import('./features/account/bills/bills.routes').then(m => m.BILLS_ROUTES)
      },
      {
        // Bill Payments — Purchase section (list, view, form).
        path: 'account/bills-payment',
        loadChildren: () =>
          import('./features/account/bills-payment/bills-payment.routes').then(m => m.BILLS_PAYMENT_ROUTES)
      },
      {
        // Sales Target dashboard — Sales section (KPIs vs saved targets, set-target wizard, saved targets drawer).
        path: 'account/sales-target-dashboard',
        loadChildren: () =>
          import('./features/account/sales-target/sales-target.routes').then(m => m.SALES_TARGET_ROUTES)
      },
      {
        // Budget — Accounting section (list, form with the planning grid, Budget vs Actual report).
        path: 'account/budget',
        loadChildren: () =>
          import('./features/account/budget/budget.routes').then(m => m.BUDGET_ROUTES)
      },
      {
        // VAT Payments — Accounting section (list, view, form + pay).
        path: 'account/vat-payment',
        loadChildren: () =>
          import('./features/account/vat-payment/vat-payment.routes').then(m => m.VAT_PAYMENT_ROUTES)
      },
      {
        // Supplier Credits — Purchase section (list, view; form + refund follow).
        path: 'account/supplier-credit',
        loadChildren: () =>
          import('./features/account/supplier-credits/supplier-credits.routes').then(m => m.SUPPLIER_CREDITS_ROUTES)
      },
      {
        // Bill of Entry — Purchase section (list, view, form). Made from a bill of a supplier abroad.
        path: 'account/bill-of-entry',
        loadChildren: () =>
          import('./features/account/bill-of-entry/bill-of-entry.routes').then(m => m.BILL_OF_ENTRY_ROUTES)
      },
      {
        // Recurring Bills — Purchase section (list, view, form).
        path: 'account/recurring-bill',
        loadChildren: () =>
          import('./features/account/recurring-bills/recurring-bills.routes').then(m => m.RECURRING_BILLS_ROUTES)
      },
      {
        // Expenses — Purchase section (list, view, form).
        path: 'account/expense',
        loadChildren: () =>
          import('./features/account/expenses/expenses.routes').then(m => m.EXPENSES_ROUTES)
      },
      {
        // Recurring Expenses — Purchase section (list, view, form).
        path: 'account/recurring-expense',
        loadChildren: () =>
          import('./features/account/recurring-expenses/recurring-expenses.routes').then(m => m.RECURRING_EXPENSES_ROUTES)
      },
      {
        // Purchase Orders — Purchase section (list, view, form, auto purchase order). `Convert to Bill`
        // hands the order over to `/account/bills/convert-from-purchase/:id`.
        path: 'account/purchase-order',
        loadChildren: () =>
          import('./features/account/purchase-orders/purchase-orders.routes').then(m => m.PURCHASE_ORDERS_ROUTES)
      },
      {
        // Credit Notes — Sales section (list, view, form). `Create Credit Note` on an invoice opens
        // `/account/credit-notes/new/forInvoice/:invoiceId`.
        path: 'account/credit-notes',
        loadChildren: () =>
          import('./features/account/credit-notes/credit-notes.routes').then(m => m.CREDIT_NOTES_ROUTES)
      },
      {
        // Recurring Invoices — Sales section (list, view, form). `Make Recurring` on an invoice hands
        // the invoice over to `/account/recurring-invoice/new?fromInvoice=yes`.
        path: 'account/recurring-invoice',
        loadChildren: () =>
          import('./features/account/recurring-invoices/recurring-invoices.routes').then(m => m.RECURRING_INVOICES_ROUTES)
      },
      {
        // Promotions — gift vouchers first (settings, give, details, history);
        // sidebar links /promotions/*.
        path: 'promotions',
        loadChildren: () =>
          import('./features/promotions/promotions.routes').then(m => m.PROMOTIONS_ROUTES)
      }
      // ── Add features here as you build them ──────────────────────────────
    ],
  },

  {
    path: '**',
    loadComponent: () =>
      import('./shared/pages/not-found/not-found.component').then(m => m.NotFoundComponent),
  },
];
