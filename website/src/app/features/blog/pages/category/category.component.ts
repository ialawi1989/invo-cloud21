import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest } from 'rxjs';
import { map, distinctUntilChanged } from 'rxjs/operators';

import { PublicBlogApiService } from '../../services/public-blog-api.service';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { BlogSeoService } from '../../services/blog-seo.service';
import { CategoryPostsResult } from '../../models/blog.types';

import { BlogHeaderComponent } from '../../components/blog-header/blog-header.component';
import { LayoutRendererComponent } from '../../components/layouts/layout-renderer/layout-renderer.component';
import { PaginationComponent } from '../../components/pagination/pagination.component';
import { LoadingSkeletonComponent } from '../../components/loading-skeleton/loading-skeleton.component';
import { ErrorBannerComponent } from '../../components/error-banner/error-banner.component';
import { environment } from '../../../../../environments/environment';
import { t } from '../../i18n/i18n';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule, RouterLink,
    BlogHeaderComponent, LayoutRendererComponent, PaginationComponent,
    LoadingSkeletonComponent, ErrorBannerComponent,
  ],
  templateUrl: './category.component.html',
  styleUrl: './category.component.css',
})
export class CategoryPage implements OnInit {
  private api = inject(PublicBlogApiService);
  private settingsSvc = inject(BlogSettingsService);
  private seo = inject(BlogSeoService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  lang = signal('en');
  slug = signal('');
  page = signal(1);
  result = signal<CategoryPostsResult | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);
  notFound = signal(false);
  settingsLoaded = signal(false);

  display = computed(() => this.settingsSvc.settings().display);
  mobile  = computed(() => this.settingsSvc.settings().mobile);
  categoryLayout = computed(() => this.settingsSvc.settings().layouts.categoryFeed);
  supportedLangs = computed(() => this.settingsSvc.settings().languages.supported);
  siteName       = computed(() => this.settingsSvc.settings().siteName ?? environment.siteName);

  t = t;

  /** Blog router commands, lang-less for the default language. */
  blogLink = (...segments: (string | number)[]) => this.settingsSvc.blogLink(this.lang(), ...segments);

  async ngOnInit(): Promise<void> {
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([p, q]) => ({ lang: p.get('lang') || q.get('lang') || 'en', slug: p.get('categorySlug') ?? '' })),
      distinctUntilChanged((a, b) => a.lang === b.lang && a.slug === b.slug),
    ).subscribe(({ lang, slug }) => {
      this.lang.set(lang);
      this.slug.set(slug);
      this.bootstrap();
    });
    this.route.queryParamMap.subscribe(q => {
      const p = Number(q.get('page') ?? '1') || 1;
      if (p !== this.page()) { this.page.set(p); this.load(); }
    });
  }

  private async bootstrap(): Promise<void> {
    try {
      const s = await this.settingsSvc.load();
      this.settingsLoaded.set(true);
      this.seo.setLangAndDir(this.lang(), s.languages.rtlLanguages.includes(this.lang()));
      await this.load();
    } catch (e: any) {
      this.error.set(e?.message ?? 'Failed to load settings');
      this.settingsLoaded.set(true);
      this.loading.set(false);
    }
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.notFound.set(false);
    try {
      const r = await this.api.getCategoryPosts(this.slug(), this.lang(), {
        page: this.page(),
        limit: this.display().postsPerPage,
      });
      this.result.set(r);
      this.applySeo(r);
    } catch (e: any) {
      if (e?.status === 404) this.notFound.set(true);
      else this.error.set(e?.message ?? 'Failed to load category');
    } finally {
      this.loading.set(false);
    }
  }

  goToPage(p: number): void {
    this.router.navigate([], { queryParams: { page: p > 1 ? p : null }, queryParamsHandling: 'merge' });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private applySeo(r: CategoryPostsResult): void {
    const lang = this.lang();
    const alts = this.supportedLangs().map(l => ({
      lang: l,
      url: this.settingsSvc.blogUrl(l, 'category', this.slug()),
    }));
    this.seo.apply({
      title: `${r.category.seoTitle || r.category.name} | ${this.t(lang, 'blog')} | ${this.siteName()}`,
      description: r.category.seoDescription || r.category.description || `Posts in ${r.category.name}`,
      url: this.settingsSvc.blogUrl(lang, 'category', this.slug()),
      type: 'website',
      locale: lang,
      hreflang: alts,
      rss: this.api.rssUrl(lang),
      siteName: this.siteName(),
    });
  }
}
