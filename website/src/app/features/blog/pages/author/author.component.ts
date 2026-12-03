import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest } from 'rxjs';
import { map, distinctUntilChanged } from 'rxjs/operators';

import { PublicBlogApiService } from '../../services/public-blog-api.service';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { BlogSeoService } from '../../services/blog-seo.service';
import { AuthorProfileResult } from '../../models/blog.types';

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
    CommonModule,
    BlogHeaderComponent, LayoutRendererComponent, PaginationComponent,
    LoadingSkeletonComponent, ErrorBannerComponent,
  ],
  templateUrl: './author.component.html',
  styleUrl: './author.component.css',
})
export class AuthorPage implements OnInit {
  private api = inject(PublicBlogApiService);
  private settingsSvc = inject(BlogSettingsService);
  private seo = inject(BlogSeoService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  lang = signal('en');
  /** Author profile is keyed by employeeId on the new contract; the
   *  route param name reflects that. We keep the field name `slug`
   *  off the type only to avoid a wider rename — the value is an
   *  employeeId. */
  authorEmployeeId = signal('');
  page = signal(1);
  result = signal<AuthorProfileResult | null>(null);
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

  async ngOnInit(): Promise<void> {
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([p, q]) => ({ lang: p.get('lang') || q.get('lang') || 'en', id: p.get('authorEmployeeId') ?? '' })),
      distinctUntilChanged((a, b) => a.lang === b.lang && a.id === b.id),
    ).subscribe(({ lang, id }) => {
      this.lang.set(lang);
      this.authorEmployeeId.set(id);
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
      const r = await this.api.getAuthorProfile(this.authorEmployeeId(), this.lang());
      this.result.set(r);
      this.applySeo(r);
    } catch (e: any) {
      if (e?.status === 404) this.notFound.set(true);
      else this.error.set(e?.message ?? 'Failed to load author');
    } finally {
      this.loading.set(false);
    }
  }

  goToPage(p: number): void {
    this.router.navigate([], { queryParams: { page: p > 1 ? p : null }, queryParamsHandling: 'merge' });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private applySeo(r: AuthorProfileResult): void {
    const lang = this.lang();
    const url = this.settingsSvc.blogUrl(lang, 'authors', this.authorEmployeeId());
    this.seo.apply({
      title: `${r.profile.name} | ${this.siteName()}`,
      description: (r.profile.bio || '').slice(0, 160) || r.profile.title || r.profile.name,
      url,
      image: r.profile.image,
      type: 'profile',
      locale: lang,
      hreflang: this.supportedLangs().map(l => ({ lang: l, url: this.settingsSvc.blogUrl(l, 'authors', this.authorEmployeeId()) })),
      siteName: this.siteName(),
    });
    this.seo.setJsonLd([{
      '@context': 'https://schema.org',
      '@type':    'Person',
      'name':     r.profile.name,
      'jobTitle': r.profile.title || undefined,
      'image':    r.profile.image || undefined,
      'description': r.profile.bio || undefined,
      'url':      url,
      'sameAs':   r.profile.socialLinks?.map(l => l.url),
    }]);
  }
}
