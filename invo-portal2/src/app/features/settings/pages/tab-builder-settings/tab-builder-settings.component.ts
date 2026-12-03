import { FormActionsComponent, FormActionPrimaryDirective } from '@shared/components/form-actions/form-actions.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { LoadingOverlayComponent } from '@shared/components/spinner/loading-overlay/loading-overlay.component';
import { TabTemplateBuilderComponent } from '@shared/components/tab-builder/tab-template-builder/tab-template-builder.component';
import type { CanLeaveComponent } from '@core/guards/unsaved-changes.guard';
import { TabTemplate } from '@shared/components/tab-builder/models/tab-builder.types';
import { TabBuilderSettingsService } from '../../services/tab-builder.service';

/**
 * Settings → Tab Builder (Settings Level)
 *
 * Edits the company-wide `{ templates: TabTemplate[] }` stored under
 * Customization(type='product', key='tabBuilder'). Uses the shared
 * `TabTemplateBuilderComponent` for the two-column UI and the shared
 * `LoadingOverlayComponent` for save feedback.
 */
@Component({
  selector: 'app-tab-builder-settings',
  standalone: true,
  imports: [FormActionsComponent, FormActionPrimaryDirective, PageHeaderComponent, 
    CommonModule,
    RouterModule,
    TranslateModule,
    LoadingOverlayComponent,
    TabTemplateBuilderComponent,
    ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tab-builder-settings.component.html',
  styleUrl: './tab-builder-settings.component.scss',
})
export class TabBuilderSettingsComponent implements OnInit, CanLeaveComponent {
  private service    = inject(TabBuilderSettingsService);
  private translate  = inject(TranslateService);
  private destroyRef = inject(DestroyRef);
  private router     = inject(Router);
  private toast      = inject(ToastService);

  templates = signal<TabTemplate[]>([]);
  loading   = signal<boolean>(false);
  saving    = signal<boolean>(false);

  /** Snapshot of templates at load time — drives dirty detection. */
  private snapshot: string = '[]';

  /**
   * Ticks on every translation load / language switch. `withTranslations`
   * fetches feature i18n asynchronously, so `translate.instant()` returns
   * raw keys on the very first render — this tick makes labels recompute
   * once the bundles arrive.
   */
  private i18nTick = signal(0);

  breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.i18nTick();
    return [
      { label: this.translate.instant('SETTINGS.TITLE'), routerLink: '/settings' },
      { label: this.translate.instant('SETTINGS.ITEMS.PRODUCTS_TAB_BUILDER') },
    ];
  });

  saveLabel = computed<string>(() => {
    this.i18nTick();
    return this.translate.instant('COMMON.SAVING');
  });

  constructor() {
    // `settings` covers the page chrome; `products` provides PRODUCTS.TYPES.*
    // labels used by the template builder's "Applies to" chips.
    withTranslations('settings', 'products');

    // Re-resolve translated strings whenever the bundle lands or the
    // language changes — ngx-translate caches the merged map per language,
    // but `instant()` called before merge returns the key literally.
    this.translate.onTranslationChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.i18nTick.update(n => n + 1));
    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.i18nTick.update(n => n + 1));
  }

  async ngOnInit(): Promise<void> {
    this.loading.set(true);
    try {
      const fetched = await this.service.getTemplates();
      this.templates.set(fetched);
      this.snapshot = JSON.stringify(fetched);
    } finally {
      this.loading.set(false);
    }
  }

  /** CanDeactivate hook — prompt when templates differ from the load snapshot. */
  hasUnsavedChanges(): boolean {
    if (this.saving()) return false;
    return JSON.stringify(this.templates()) !== this.snapshot;
  }

  async save(): Promise<void> {
    this.saving.set(true);
    try {
      const next = this.templates();
      await this.service.saveTemplates(next);
      this.snapshot = JSON.stringify(next);
      this.toast.success('COMMON.SAVED_OK');
      this.router.navigate(['/settings']);
    } catch (e: any) {
      console.error('[tab-builder-settings] save failed', e);
      this.toast.error('COMMON.SAVE_FAILED', e?.message);
    } finally {
      this.saving.set(false);
    }
  }
}
