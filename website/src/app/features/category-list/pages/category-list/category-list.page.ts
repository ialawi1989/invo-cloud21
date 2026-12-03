import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';

import { ResolvedPage } from '../../../../core/page-types/models/page-type.types';
import { SiteConfigService } from '../../../../core/site-config/services/site-config.service';
import { CategoryApiService, CategoryGroup } from '../../services/category.api';

/**
 * Categories — the `category-list` page type.
 *
 * Tiles link to the store's PRIMARY LISTING with a category filter, which is
 * where `commerce.primaryListingSlug` finally does its job: the old storefront
 * hardcoded `/shop` here, so a restaurant whose listing was `/menu` sent every
 * category click to a page it didn't have. The setting exists precisely because
 * one store's "browse products" page is not another's.
 */
@Component({
  selector: 'app-category-list-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './category-list.page.html',
  styleUrl: './category-list.page.css',
})
export class CategoryListPage {
  private api        = inject(CategoryApiService);
  private siteConfig = inject(SiteConfigService);
  private router     = inject(Router);

  page = input.required<ResolvedPage>();

  loading = signal<boolean>(true);
  groups  = signal<CategoryGroup[]>([]);

  /** Tile image fit, from the page's settings (site default applied upstream). */
  imageFit = computed<string>(() => String(this.page().settings['product_image_size'] || 'cover'));

  private loadedFor = '';

  constructor() {
    queueMicrotask(() => void this.sync());
  }

  ngOnChanges(): void { void this.sync(); }

  private async sync(): Promise<void> {
    const page = this.page();
    if (!page || this.loadedFor === page.slug) return;
    this.loadedFor = page.slug;

    this.loading.set(true);
    try {
      this.groups.set(await this.api.load());
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Where a category tile goes: the store's primary listing, else the first
   * listing we know of, else `/shop` as a last resort. Never a hardcoded page
   * the store might not have.
   */
  listingLink = computed<any[]>(() => {
    const slug = String(this.siteConfig.value('commerce', 'primaryListingSlug', '') || 'shop');
    const first = this.router.url.split('?')[0].split('/').filter(Boolean)[0] ?? '';
    const isLang = !!first && first.length <= 5;
    return isLang ? ['/', first, slug] : ['/', slug];
  });

  thumb(url?: string): string {
    return url ? `url("${url}")` : 'none';
  }
}
