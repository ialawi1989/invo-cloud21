import { Component, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PageComponent, COMPONENT_NAMES, ComponentType } from '../../../models/settings.model';
import { PublicBlogApiService } from '../../../features/blog/services/public-blog-api.service';
import { BlogSettingsService } from '../../../features/blog/services/blog-settings.service';

@Component({
  selector: 'app-dynamic-component',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dynamic-component.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './dynamic-component.component.css'
})
export class DynamicComponentComponent implements OnInit {
  @Input() component!: PageComponent;

  private blogApi    = inject(PublicBlogApiService, { optional: true });
  private blogSvc    = inject(BlogSettingsService,  { optional: true });

  blogLoading = signal(false);
  blogPosts   = signal<any[]>([]);
  blogLang    = signal('en');

  getComponentName(type: ComponentType): string {
    return COMPONENT_NAMES[type] || type;
  }

  async ngOnInit(): Promise<void> {
    if (this.component?.type === 'blog') await this.loadBlogPosts();
  }

  /** Pull the configured "count" most recent posts; on any failure
   *  (no backend, no slug, network error) substitute a small mock set
   *  so the customizer canvas always has something to show. */
  private async loadBlogPosts(): Promise<void> {
    const count = Number(this.component.settings?.['count'] ?? 3);
    this.blogLoading.set(true);
    try {
      if (this.blogSvc) {
        const settings = await this.blogSvc.load();
        this.blogLang.set(settings.languages.default);
      }
      if (!this.blogApi) throw new Error('no api');
      const res = await this.blogApi.listPublicPosts({
        page: 1, limit: count, status: 'published', sort: 'date', order: 'desc',
      } as any);
      const items = ((res as any)?.data ?? (res as any)?.list ?? []).map((p: any) => ({
        id:           p.id,
        title:        p.title ?? p.translations?.[this.blogLang()]?.title ?? '',
        excerpt:      p.excerpt ?? p.translations?.[this.blogLang()]?.excerpt ?? '',
        coverImage:   p.coverImage ?? null,
        categoryName: p.categoryName ?? p.mainCategory?.name ?? '',
        authorName:   p.authorName ?? '',
        publishDate:  p.publishDate ?? p.createdAt ?? null,
        slug:         p.slug ?? p.translations?.[this.blogLang()]?.slug ?? '',
      }));
      this.blogPosts.set(items.length ? items : this.mockPosts(count));
    } catch {
      this.blogPosts.set(this.mockPosts(count));
    } finally {
      this.blogLoading.set(false);
    }
  }

  /** Last-resort filler so the canvas isn't empty when the API is down
   *  or the merchant has no posts yet. Same shape the renderer expects. */
  private mockPosts(count: number): any[] {
    const samples = [
      { title: '5 trends shaping retail in 2025', excerpt: 'A short look at what shoppers expect from modern storefronts.', categoryName: 'Trends', authorName: 'Editor', publishDate: '2025-04-10', slug: 'trends-2025' },
      { title: 'How we redesigned our checkout', excerpt: 'Removing friction without losing personality — a case study.', categoryName: 'Product', authorName: 'Editor', publishDate: '2025-03-22', slug: 'checkout-redesign' },
      { title: 'Behind the scenes: launch day', excerpt: 'What we learned from shipping the new site to ten thousand visitors.', categoryName: 'Stories', authorName: 'Editor', publishDate: '2025-02-09', slug: 'launch-day' },
      { title: 'Writing for the web in 2025', excerpt: 'Voice, formatting, and a few hard-won opinions on tone.', categoryName: 'Guides', authorName: 'Editor', publishDate: '2025-01-15', slug: 'writing-2025' },
      { title: 'Why we still ship newsletters', excerpt: 'Email isn’t dead — it’s the most predictable channel we own.', categoryName: 'Marketing', authorName: 'Editor', publishDate: '2024-12-01', slug: 'newsletters' },
      { title: 'A guide to shop performance', excerpt: 'Eight things that move the needle for online stores this year.', categoryName: 'Performance', authorName: 'Editor', publishDate: '2024-11-04', slug: 'shop-perf' },
    ];
    return samples.slice(0, Math.max(1, Math.min(samples.length, count)))
      .map((s, i) => ({ id: `mock-${i}`, coverImage: null, ...s }));
  }

  postLink(post: any): string {
    return `/${this.blogLang()}/blog/${post.slug ?? ''}`;
  }
  formatDate(iso: string): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch { return ''; }
  }
  /** Stable iterable for skeleton placeholders. */
  placeholderRange(n: number): number[] { return Array.from({ length: Math.max(1, n) }, (_, i) => i); }
}
