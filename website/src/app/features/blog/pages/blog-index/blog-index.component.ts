import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest } from 'rxjs';
import { map, distinctUntilChanged } from 'rxjs/operators';

import { PublicBlogApiService } from '../../services/public-blog-api.service';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { BlogSeoService } from '../../services/blog-seo.service';
import { BlogTaxonomy, PostListResult } from '../../models/blog.types';

import { BlogHeaderComponent } from '../../components/blog-header/blog-header.component';
import { CategoryMenuStripComponent } from '../../components/category-menu-strip/category-menu-strip.component';
import { LayoutRendererComponent } from '../../components/layouts/layout-renderer/layout-renderer.component';
import { PaginationComponent } from '../../components/pagination/pagination.component';
import { LoadingSkeletonComponent } from '../../components/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../components/error-banner/error-banner.component';
import { environment } from '../../../../../environments/environment';
import { t } from '../../i18n/i18n';

/**
 * Blog feed root. Wires:
 *   - settings (one-shot per session)
 *   - posts list (re-fetched on lang / page change)
 *   - taxonomies (categories) for the menu strip
 *
 * All three fire in parallel on mount. We swap to skeletons during
 * the initial fetch; subsequent paginations show the previous list
 * grayed out (no jarring full-blank flash).
 */
@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    BlogHeaderComponent,
    CategoryMenuStripComponent,
    LayoutRendererComponent,
    PaginationComponent,
    LoadingSkeletonComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
  ],
  templateUrl: './blog-index.component.html',
  styleUrl: './blog-index.component.css',
})
export class BlogIndexPage implements OnInit {
  private api = inject(PublicBlogApiService);
  private settingsSvc = inject(BlogSettingsService);
  private seo = inject(BlogSeoService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  lang = signal('en');
  page = signal(1);
  settingsLoaded = signal(false);
  loading = signal(true);
  error = signal<string | null>(null);
  posts = signal<PostListResult['data']>([]);
  pageCount = signal(1);
  categories = signal<BlogTaxonomy[]>([]);

  layouts = { feed: 'grid' as const };
  isMobile = false;

  display    = computed(() => this.settingsSvc.settings().display);
  mobile     = computed(() => this.settingsSvc.settings().mobile);
  supportedLangs = computed(() => this.settingsSvc.settings().languages.supported);
  siteName   = computed(() => this.settingsSvc.settings().siteName ?? environment.siteName);
  tagline    = computed(() => this.settingsSvc.settings().tagline);
  heroImage  = computed(() => this.settingsSvc.settings().heroImage);

  t = t;

  async ngOnInit(): Promise<void> {
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([p, q]) => p.get('lang') || q.get('lang') || 'en'),
      distinctUntilChanged(),
    ).subscribe(lang => { this.lang.set(lang); this.bootstrap(); });
    this.route.queryParamMap.subscribe(q => {
      const newPage = Number(q.get('page') ?? '1') || 1;
      if (newPage !== this.page()) { this.page.set(newPage); this.load(); }
    });
  }

  private async bootstrap(): Promise<void> {
    try {
      const s = await this.settingsSvc.load();
      this.layouts.feed = s.layouts.feed as any;
      this.settingsLoaded.set(true);
      this.seo.setLangAndDir(this.lang(), s.languages.rtlLanguages.includes(this.lang()));
      this.applySeo();
      await Promise.all([this.load(), this.loadCategories()]);
    } catch (e: any) {
      this.error.set(e?.message ?? 'Failed to load blog settings');
      this.settingsLoaded.set(true);
      this.loading.set(false);
    }
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listPublicPosts({
        language: this.lang(),
        page: this.page(),
        limit: this.display().postsPerPage,
        sort: 'date',
        order: 'desc',
      });
      this.posts.set(res.data);
      this.pageCount.set(res.pagination?.totalPages ?? 1);
    } catch (e: any) {
      this.error.set(e?.message ?? 'Failed to load posts');
      this.posts.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  async loadCategories(): Promise<void> {
    try {
      this.categories.set(await this.api.listPublicTaxonomies({
        language: this.lang(),
        taxonomyType: 'category',
      }));
    } catch { this.categories.set([]); }
  }

  goToPage(p: number): void {
    this.router.navigate([], {
      queryParams: { page: p > 1 ? p : null },
      queryParamsHandling: 'merge',
    });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private applySeo(): void {
    const lang = this.lang();
    const alts = this.supportedLangs().map(l => ({ lang: l, url: this.settingsSvc.blogUrl(l) }));
    this.seo.apply({
      title: `${this.t(lang, 'blog')} | ${this.siteName()}`,
      description: this.tagline() || `${this.siteName()} — ${this.t(lang, 'blog')}`,
      url: this.settingsSvc.blogUrl(lang),
      type: 'website',
      locale: lang,
      hreflang: alts,
      rss: this.api.rssUrl(lang),
      siteName: this.siteName(),
    });
  }
}
