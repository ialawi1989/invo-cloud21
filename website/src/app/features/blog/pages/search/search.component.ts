import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest } from 'rxjs';
import { map, distinctUntilChanged } from 'rxjs/operators';
import { FormsModule } from '@angular/forms';

import { PublicBlogApiService } from '../../services/public-blog-api.service';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { BlogSeoService } from '../../services/blog-seo.service';
import { PostListResult } from '../../models/blog.types';

import { BlogHeaderComponent } from '../../components/blog-header/blog-header.component';
import { LayoutRendererComponent } from '../../components/layouts/layout-renderer/layout-renderer.component';
import { PaginationComponent } from '../../components/pagination/pagination.component';
import { LoadingSkeletonComponent } from '../../components/loading-skeleton/loading-skeleton.component';
import { ErrorBannerComponent } from '../../components/error-banner/error-banner.component';
import { EmptyStateComponent } from '../../components/empty-state/empty-state.component';

import { environment } from '../../../../../environments/environment';
import { t } from '../../i18n/i18n';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule, FormsModule,
    BlogHeaderComponent, LayoutRendererComponent, PaginationComponent,
    LoadingSkeletonComponent, ErrorBannerComponent, EmptyStateComponent,
  ],
  templateUrl: './search.component.html',
  styleUrl: './search.component.css',
})
export class SearchPage implements OnInit {
  private api = inject(PublicBlogApiService);
  private settingsSvc = inject(BlogSettingsService);
  private seo = inject(BlogSeoService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  lang = signal('en');
  query = signal('');
  page = signal(1);
  draft = '';
  result = signal<PostListResult | null>(null);
  loading = signal(false);
  error = signal<string | null>(null);
  settingsLoaded = signal(false);

  display = computed(() => this.settingsSvc.settings().display);
  mobile  = computed(() => this.settingsSvc.settings().mobile);
  feedLayout = computed(() => this.settingsSvc.settings().layouts.feed);
  supportedLangs = computed(() => this.settingsSvc.settings().languages.supported);
  siteName       = computed(() => this.settingsSvc.settings().siteName ?? environment.siteName);

  total = computed(() => this.result()?.pagination.total ?? 0);

  t = t;

  async ngOnInit(): Promise<void> {
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([p, q]) => p.get('lang') || q.get('lang') || 'en'),
      distinctUntilChanged(),
    ).subscribe(lang => {
      this.lang.set(lang);
      this.bootstrap();
    });
    this.route.queryParamMap.subscribe(q => {
      const qStr = q.get('q') ?? '';
      const pn = Number(q.get('page') ?? '1') || 1;
      const changed = qStr !== this.query() || pn !== this.page();
      this.query.set(qStr);
      this.draft = qStr;
      this.page.set(pn);
      if (this.settingsLoaded() && changed) this.load();
    });
  }

  private async bootstrap(): Promise<void> {
    try {
      const s = await this.settingsSvc.load();
      this.settingsLoaded.set(true);
      this.seo.setLangAndDir(this.lang(), s.languages.rtlLanguages.includes(this.lang()));
      this.applySeo();
      if (this.query()) await this.load();
    } catch (e: any) {
      this.error.set(e?.message ?? 'Failed to load settings');
      this.settingsLoaded.set(true);
    }
  }

  async load(): Promise<void> {
    if (!this.query()) { this.result.set(null); return; }
    this.loading.set(true);
    this.error.set(null);
    try {
      const r = await this.api.listPublicPosts({
        language: this.lang(),
        search: this.query(),
        page: this.page(),
        limit: this.display().postsPerPage,
      });
      this.result.set(r);
    } catch (e: any) {
      this.error.set(e?.message ?? 'Search failed');
    } finally {
      this.loading.set(false);
      this.applySeo();
    }
  }

  submit(): void {
    const q = this.draft.trim();
    this.router.navigate(this.settingsSvc.blogLink(this.lang(), 'search'), { queryParams: q ? { q } : {} });
  }

  goToPage(p: number): void {
    this.router.navigate([], { queryParams: { page: p > 1 ? p : null, q: this.query() || null }, queryParamsHandling: 'merge' });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private applySeo(): void {
    const q = this.query();
    this.seo.apply({
      title: q ? `Search: ${q} | ${this.t(this.lang(), 'blog')}` : `Search | ${this.t(this.lang(), 'blog')}`,
      description: q ? `Search results for "${q}"` : 'Search the blog',
      url: `${this.settingsSvc.blogUrl(this.lang(), 'search')}${q ? '?q=' + encodeURIComponent(q) : ''}`,
      noindex: true,
      locale: this.lang(),
      siteName: this.siteName(),
    });
  }
}
