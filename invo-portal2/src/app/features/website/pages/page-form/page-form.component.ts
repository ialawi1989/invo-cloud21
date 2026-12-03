import { FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective } from '@shared/components/form-actions/form-actions.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { LoadingOverlayComponent } from '@shared/components/spinner/loading-overlay/loading-overlay.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';
import { ToggleComponent } from '@shared/components/toggle/toggle.component';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { LanguageService } from '@core/i18n/language.service';
import type { CanLeaveComponent } from '@core/guards/unsaved-changes.guard';

import { PageSettingsFormComponent } from '../../page-types/page-settings-form/page-settings-form.component';
import { PageTypeService } from '../../page-types/services/page-type.service';
import { ListingSourceKind } from '../../page-types/models/page-type.types';
import { WebsitePage, WebsitePagesService } from '../services/website-pages.service';

interface Option { id: string; name: string; }

/**
 * Page editor — name, URL, type, source, settings.
 *
 * Everything below the type selector is generated: the settings come from the
 * manifest, and the source selector only appears for types that declare
 * sources. Adding a page type or a setting server-side changes this screen with
 * no edit here.
 */
@Component({
  selector: 'app-website-page-form',
  standalone: true,
  imports: [FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective, PageHeaderComponent, 
    CommonModule, FormsModule, TranslateModule,
    LoadingOverlayComponent,
    SearchDropdownComponent, ToggleComponent, PageSettingsFormComponent,
  ],
  templateUrl: './page-form.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './page-form.component.scss',
})
export class WebsitePageFormComponent implements OnInit, CanLeaveComponent {
  private service   = inject(WebsitePagesService);
  private registry  = inject(PageTypeService);
  private route     = inject(ActivatedRoute);
  private router    = inject(Router);
  private toast     = inject(ToastService);
  private translate = inject(TranslateService);
  private lang      = inject(LanguageService);

  loading = signal<boolean>(true);
  saving  = signal<boolean>(false);
  private dirty = signal<boolean>(false);

  page = signal<WebsitePage>({
    id: null, name: '', slug: '', pageType: 'content', source: null,
    settings: {}, sections: [], isHomePage: false, rowType: 'Page',
    status: 'published', redirectTo: '',
  });

  typeOptions = computed<Option[]>(() =>
    this.registry.types().map(t => ({ id: t.id, name: t.title })),
  );

  typeDescription = computed<string>(() =>
    this.registry.typeDef(this.page().pageType)?.description ?? '',
  );

  sourceOptions = computed<Option[]>(() => {
    const kinds = this.registry.typeDef(this.page().pageType)?.sources ?? [];
    return kinds.map(kind => ({
      id: kind,
      name: this.sourceLabel(kind),
    }));
  });

  breadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: this.translate.instant('WEBSITE.PAGES.TITLE'), routerLink: '/page-builder' },
    { label: this.page().id ? (this.page().name || this.page().slug) : this.translate.instant('WEBSITE.PAGES.NEW') },
  ]);

  pageTitle = computed<string>(() =>
    this.page().id ? (this.page().name || this.page().slug) : this.translate.instant('WEBSITE.PAGES.NEW'),
  );

  /** A redirect with no target is worse than no redirect — it would strand
   *  every visitor who reaches the page. */
  canSave = computed<boolean>(() =>
    !!this.page().name.trim() &&
    !!this.page().slug.trim() &&
    (this.page().status !== 'redirect' || !!this.page().redirectTo));

  statusOptions = computed<Option[]>(() =>
    (this.registry.manifest()?.pageStatuses ?? [
      { value: 'published', title: 'Published' },
      { value: 'hidden',    title: 'Hidden' },
      { value: 'redirect',  title: 'Redirects to another page' },
    ]).map(s => ({ id: s.value, name: s.title })),
  );

  statusHint = computed<string>(() => {
    switch (this.page().status) {
      case 'hidden':   return this.translate.instant('WEBSITE.PAGES.STATUS_HIDDEN_HINT');
      case 'redirect': return this.translate.instant('WEBSITE.PAGES.STATUS_REDIRECT_HINT');
      default:         return this.translate.instant('WEBSITE.PAGES.STATUS_PUBLISHED_HINT');
    }
  });

  /** Other pages, as redirect targets. A page can't redirect to itself. */
  targetOptions = signal<Option[]>([]);

  changeStatus(status: string): void {
    if (!status) return;
    this.patch({
      status: status as WebsitePage['status'],
      // Dropping the target with the status keeps a stale slug from silently
      // reactivating if the merchant flips back.
      ...(status === 'redirect' ? {} : { redirectTo: '' }),
    });
  }

  /** Saved pages of any type — a system page is decorated and configured in
   *  the builder too. Only a type the manifest gives no widgets stays
   *  settings-only. A builder still needs a row to write sections into. */
  canOpenBuilder = computed<boolean>(() =>
    !!this.page().id &&
    this.registry.typeDef(this.page().pageType)?.allowedWidgets?.length !== 0);

  openBuilder(): void {
    const id = this.page().id;
    if (id) void this.router.navigate(['/page-builder', id, 'editor']);
  }

  async ngOnInit(): Promise<void> {
    // Both before first paint: labels come from this feature's translations,
    // type names and defaults from the registry.
    await Promise.all([
      this.lang.loadFeature('website/page-types'),
      this.registry.load(),
    ]);
    const id = this.route.snapshot.paramMap.get('id');

    try {
      if (!id || id === 'new') {
        const type = this.route.snapshot.queryParamMap.get('type') || 'content';
        this.page.set(this.service.blank(type));
      } else {
        const loaded = await this.service.getOne(id);
        if (loaded) this.page.set(loaded);
      }
      const all = await this.service.list();
      this.targetOptions.set(
        all
          .filter(p => p.slug && p.id !== this.page().id)
          .map(p => ({ id: p.slug, name: `${p.name || p.slug} (/${p.slug})` })),
      );
    } finally {
      this.loading.set(false);
    }
  }

  patch(part: Partial<WebsitePage>): void {
    this.page.update(p => ({ ...p, ...part }));
    this.dirty.set(true);
  }

  /** Switching type re-seeds settings with that type's defaults — the old
   *  type's keys would be meaningless and would linger in storage. */
  changeType(pageType: string): void {
    if (!pageType || pageType === this.page().pageType) return;
    const def = this.registry.typeDef(pageType);
    const source = def?.sources?.length ? { kind: def.sources[0] } : null;
    this.patch({
      pageType,
      source,
      settings: this.registry.withDefaults(pageType, {}),
      // The row type follows the page type — only a content page is
      // editor-built, and the storefront reads that distinction.
      rowType: pageType === 'content' ? 'Page' : 'StaticPage',
    });
  }

  changeSource(kind: ListingSourceKind): void {
    if (!kind) return;
    this.patch({ source: { ...(this.page().source ?? {}), kind } });
  }

  slugify(value: string): string {
    return String(value ?? '').toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    try {
      const res = await this.service.save(this.page());
      if (res.success) {
        this.dirty.set(false);
        this.toast.success('WEBSITE.PAGES.SAVED');
        void this.router.navigate(['/page-builder']);
      } else {
        this.toast.error('COMMON.SAVE_FAILED', res.msg);
      }
    } catch (e: any) {
      this.toast.error('COMMON.SAVE_FAILED', e?.message);
    } finally {
      this.saving.set(false);
    }
  }

  cancel(): void { void this.router.navigate(['/page-builder']); }

  hasUnsavedChanges(): boolean { return this.dirty() && !this.saving(); }

  private sourceLabel(kind: string): string {
    const key = `WEBSITE.PAGE_TYPES.SOURCE_${kind.toUpperCase()}`;
    const out = this.translate.instant(key);
    return out === key ? kind : out;
  }

  optionName    = (o: Option | string): string => (typeof o === 'object' ? o.name : String(o ?? ''));
  optionId      = (o: Option | string): string => (typeof o === 'object' ? o.id : String(o ?? ''));
  optionCompare = (a: any, b: any): boolean => (a?.id ?? a) === (b?.id ?? b);
}
