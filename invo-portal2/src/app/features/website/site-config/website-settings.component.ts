import { FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective } from '@shared/components/form-actions/form-actions.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ApiService } from '@core/http/services/api.service';
import { LanguageService } from '@core/i18n/language.service';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { LoadingOverlayComponent } from '@shared/components/spinner/loading-overlay/loading-overlay.component';
import { ToastService } from '@shared/components/toast/services/toast.service';
import type { CanLeaveComponent } from '@core/guards/unsaved-changes.guard';

import { SettingsFieldsComponent } from '../page-types/settings-fields/settings-fields.component';
import { FieldOption } from '../page-types/models/page-type.types';
import { WebsitePagesService } from '../pages/services/website-pages.service';
import { SiteConfigSection, SiteConfigService } from './services/site-config.service';
import { FALLBACK_SITE_CONFIG_SCHEMA, SiteConfigSchema } from './models/site-config.schema';

import { FormSkeletonComponent } from '@shared/components/skeleton/form-skeleton/form-skeleton.component';
/**
 * Website settings.
 *
 * The sidebar has linked `/website-settings` with nothing behind it. This is
 * that screen, and it is rendered from a SCHEMA rather than hand-built: the
 * same renderer draws page settings, so a new option is added in one place and
 * both screens agree with what the storefront reads.
 *
 * Sections map to the site-config document (branding / commerce / contact),
 * each persisting to the legacy row that already holds it — so editing here
 * writes exactly what the old dashboard wrote, key for key.
 *
 * Rich objects (colours, typography, logos, banners) are NOT here. They have a
 * purpose-built editor in the page builder with a live preview; this screen
 * links out to it instead of pretending a generic form can do the job.
 */
@Component({
  selector: 'app-website-settings',
  standalone: true,
  imports: [FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective, PageHeaderComponent, FormSkeletonComponent, 
    CommonModule, TranslateModule,
    LoadingOverlayComponent,
    SettingsFieldsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './website-settings.component.html',
  styleUrl: './website-settings.component.scss',
})
export class WebsiteSettingsComponent implements OnInit, CanLeaveComponent {
  private api       = inject(ApiService);
  private config    = inject(SiteConfigService);
  private pages     = inject(WebsitePagesService);
  private lang      = inject(LanguageService);
  private translate = inject(TranslateService);
  private toast     = inject(ToastService);
  private router    = inject(Router);

  loading = signal<boolean>(true);
  saving  = signal<boolean>(false);
  schema  = signal<SiteConfigSchema>(FALLBACK_SITE_CONFIG_SCHEMA);

  /** Edited values per section, and which sections actually changed — only
   *  those are written, so a save never rewrites a section nobody touched. */
  private edits = signal<Record<string, Record<string, any>>>({});
  private touched = signal<Set<SiteConfigSection>>(new Set());

  /** Runtime option lists the schema names but can't know. */
  optionSources = signal<Record<string, FieldOption[]>>({});

  dirty = computed<boolean>(() => this.touched().size > 0);

  breadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: this.translate.instant('MENU.WEBSITE_CONTENT') },
    { label: this.translate.instant('WEBSITE.SETTINGS.TITLE') },
  ]);

  async ngOnInit(): Promise<void> {
    await this.lang.loadFeature('website/page-types');
    await Promise.all([this.loadSchema(), this.config.load(true), this.loadOptions()]);
    this.loading.set(false);
  }

  private async loadSchema(): Promise<void> {
    try {
      const res = await this.api.request<any>(this.api.get('website/siteConfigSchema'));
      if (res?.data?.sections?.length) this.schema.set(res.data as SiteConfigSchema);
    } catch {
      // Endpoint not mounted — the bundled schema carries the screen.
    }
  }

  /** The tenant's listing pages, for "Primary product page". */
  private async loadOptions(): Promise<void> {
    try {
      const all = await this.pages.list();
      this.optionSources.set({
        listingPages: all
          .filter(p => p.pageType === 'product-list' && p.slug)
          .map(p => ({ title: `${p.name || p.slug} (/${p.slug})`, value: p.slug })),
      });
    } catch {
      this.optionSources.set({ listingPages: [] });
    }
  }

  valuesFor(section: SiteConfigSection): Record<string, any> {
    return this.edits()[section] ?? (this.config.config() as any)[section] ?? {};
  }

  onChange(section: SiteConfigSection, values: Record<string, any>): void {
    this.edits.update(e => ({ ...e, [section]: values }));
    this.touched.update(t => new Set(t).add(section));
  }

  async save(): Promise<void> {
    if (!this.dirty()) return;
    this.saving.set(true);
    try {
      // Section at a time: each persists to its own legacy row, and a failure
      // half-way leaves the untouched sections exactly as they were.
      for (const section of this.touched()) {
        await this.config.save(section, this.edits()[section] ?? {});
      }
      this.edits.set({});
      this.touched.set(new Set());
      this.toast.success('WEBSITE.SETTINGS.SAVED');
    } catch (e: any) {
      this.toast.error('COMMON.SAVE_FAILED', e?.message);
    } finally {
      this.saving.set(false);
    }
  }

  async reload(): Promise<void> {
    this.edits.set({});
    this.touched.set(new Set());
    await this.config.load(true);
  }

  open(editor: string): void {
    void this.router.navigate(['/' + editor]);
  }

  hasUnsavedChanges(): boolean {
    return this.dirty() && !this.saving();
  }
}
