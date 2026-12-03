import { Component, Input, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

import { PostSummary } from '../../models/blog.types';
import { PublicBlogDisplaySettings } from '../../models/blog-settings.types';
import { BlogAnalyticsService } from '../../services/blog-analytics.service';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { formatDate, formatNumber, t } from '../../i18n/i18n';

/**
 * Universal post card. Used by every layout. The `variant` switch
 * controls visual emphasis (default/compact/hero/magazine/editorial)
 * but the data shape is identical so layouts stay swappable without
 * any per-card mapping.
 *
 * All display toggles come from BlogSettings.display — pass in the
 * resolved settings rather than reading from a service so we can be
 * pure / OnPush and so layouts can override per-card.
 */
@Component({
  selector: 'app-post-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink],
  templateUrl: './post-card.component.html',
  styleUrl: './post-card.component.css',
})
export class PostCardComponent {
  private analytics = inject(BlogAnalyticsService);
  private settings = inject(BlogSettingsService);

  /** Blog router commands, lang-less for the default language. */
  blogLink = (...segments: (string | number)[]) => this.settings.blogLink(this.lang, ...segments);

  @Input({ required: true }) post!: PostSummary;
  @Input({ required: true }) lang!: string;
  @Input({ required: true }) display!: PublicBlogDisplaySettings;
  @Input() variant: 'default' | 'compact' | 'hero' | 'list' | 'side' | 'magazine-medium' | 'editorial' | 'editorial-mini' | 'masonry' = 'default';
  @Input() reverseSide = false;
  @Input() eagerLoadCover = false;

  /** Report the post click to GA4 (no-op unless click tracking is on). */
  onPostClick(): void { this.analytics.trackPostClick(this.post); }

  t(key: string, vars?: Record<string, string | number>) { return t(this.lang, key, vars); }
  formatDate = formatDate;
  formatNumber = formatNumber;

  /** Build a srcset assuming the image URL supports `?w=` resizing.
   *  Backends that don't support it ignore the query string and serve
   *  the original, so this is safe even when the CDN is dumb. */
  srcset(url: string): string {
    const widths = [400, 800, 1200, 1600];
    const join = url.includes('?') ? '&' : '?';
    return widths.map(w => `${url}${join}w=${w} ${w}w`).join(', ');
  }
}
