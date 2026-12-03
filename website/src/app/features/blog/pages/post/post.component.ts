import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest } from 'rxjs';
import { map, distinctUntilChanged } from 'rxjs/operators';

import { PublicBlogApiService } from '../../services/public-blog-api.service';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { BlogAnalyticsService } from '../../services/blog-analytics.service';
import { BlogSeoService } from '../../services/blog-seo.service';
import { BlogPost } from '../../models/blog.types';

import { BlogHeaderComponent } from '../../components/blog-header/blog-header.component';
import { BreadcrumbsComponent, Crumb } from '../../components/breadcrumbs/breadcrumbs.component';
import { LanguageSwitcherComponent } from '../../components/language-switcher/language-switcher.component';
import { PostContentComponent } from '../../components/post-content/post-content.component';
import { RelatedPostsComponent } from '../../components/related-posts/related-posts.component';
import { AuthorCardComponent } from '../../components/author-card/author-card.component';
import { ShareButtonsComponent } from '../../components/share-buttons/share-buttons.component';
import { CommentSectionComponent } from '../../components/comments/comment-section/comment-section.component';
import { ErrorBannerComponent } from '../../components/error-banner/error-banner.component';

import { environment } from '../../../../../environments/environment';
import { formatDate, formatNumber, nativeLanguageName, t } from '../../i18n/i18n';

/**
 * Single post page. Loads everything from `getPublicPost` in one
 * request (the backend bakes in related posts and SEO block). If the
 * backend returns wasFallback=true the API has already done its 301
 * server-side per the contract, so we treat anything that lands here
 * as canonical.
 *
 * 404 path: surface the error banner with a back-to-blog link rather
 * than redirecting away — preserves URL for the user and matches
 * what crawlers expect when they hit a removed slug.
 */
@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule, RouterLink,
    BlogHeaderComponent, BreadcrumbsComponent, LanguageSwitcherComponent,
    PostContentComponent, RelatedPostsComponent, AuthorCardComponent,
    ShareButtonsComponent, CommentSectionComponent, ErrorBannerComponent,
  ],
  templateUrl: './post.component.html',
  styleUrl: './post.component.css',
})
export class PostPage implements OnInit {
  private api = inject(PublicBlogApiService);
  private settingsSvc = inject(BlogSettingsService);
  private seo = inject(BlogSeoService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private analytics = inject(BlogAnalyticsService);

  lang = signal('en');
  slug = signal('');
  post = signal<BlogPost | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);
  notFound = signal(false);
  settingsLoaded = signal(false);

  display          = computed(() => this.settingsSvc.settings().display);
  commentsSettings = computed(() => this.settingsSvc.settings().comments);
  supportedLangs   = computed(() => this.settingsSvc.settings().languages.supported);
  siteName         = computed(() => this.settingsSvc.settings().siteName ?? environment.siteName);

  t = t;
  formatDate = formatDate;
  formatNumber = formatNumber;

  /** Blog router commands, lang-less for the default language. */
  blogLink = (...segments: (string | number)[]) => this.settingsSvc.blogLink(this.lang(), ...segments);

  urlForLang = (lang: string): string | null => {
    const alts = this.post()?.seo?.hreflangAlternates;
    const found = alts?.find(a => a.lang === lang);
    if (found) {
      try { return new URL(found.url).pathname; } catch { return found.url; }
    }
    return this.settingsSvc.blogLink(lang).join('/').replace('//', '/');
  };

  canonicalUrl(): string {
    const p = this.post();
    return p?.seo?.canonical || this.settingsSvc.blogUrl(this.lang(), this.slug());
  }

  crumbs = computed<Crumb[]>(() => {
    const p = this.post();
    const lang = this.lang();
    const main = p?.mainCategory;
    const list: Crumb[] = [
      { label: this.t(lang, 'home'), link: ['/', lang] },
      { label: this.t(lang, 'blog'), link: this.blogLink() },
    ];
    if (main) list.push({ label: main.name, link: this.blogLink('category', main.slug) });
    if (p) list.push({ label: p.title, link: null });
    return list;
  });

  fallbackNotice(p: BlogPost): string {
    const shown = nativeLanguageName(p.contentLanguage);
    return t(this.lang(), 'fallback_notice', { lang: shown });
  }

  async ngOnInit(): Promise<void> {
    // Language comes from the `:lang` path (subdirectory mode) OR the `?lang=`
    // query (parameter mode); re-bootstrap only when lang or slug changes.
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([p, q]) => ({ lang: p.get('lang') || q.get('lang') || 'en', slug: p.get('slug') ?? '' })),
      distinctUntilChanged((a, b) => a.lang === b.lang && a.slug === b.slug),
    ).subscribe(({ lang, slug }) => {
      this.lang.set(lang);
      this.slug.set(slug);
      this.bootstrap();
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
      // `?preview=1` (set by the dashboard's Preview action) asks the
      // backend to return the post even when it isn't published yet.
      const preview = this.route.snapshot.queryParamMap.get('preview') === '1';
      const p = await this.api.getPublicPost(this.slug(), this.lang(), preview);
      if (!p) { this.notFound.set(true); return; }
      this.post.set(p);
      // GA4 blog_post_view + Meta Pixel ViewContent — lets readers be measured
      // and built into retargeting audiences. No-op unless a tool is active.
      this.analytics.trackPostView({ slug: p.slug, title: p.title });
      const fullUrl = this.canonicalUrl();
      const rss = this.api.rssUrl(this.lang());
      this.seo.applyForPost(p, this.lang(), fullUrl, rss);
    } catch (e: any) {
      if (e?.status === 404) this.notFound.set(true);
      else this.error.set(e?.message ?? 'Failed to load post');
    } finally {
      this.loading.set(false);
    }
  }
}
