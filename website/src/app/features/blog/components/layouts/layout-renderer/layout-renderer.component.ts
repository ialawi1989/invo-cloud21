import { Component, Input, ChangeDetectionStrategy, signal, inject, PLATFORM_ID, OnInit } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';

import { PostSummary } from '../../../models/blog.types';
import { FeedLayout, PublicBlogDisplaySettings, PublicBlogMobileSettings } from '../../../models/blog-settings.types';
import { PostCardComponent } from '../../post-card/post-card.component';

/**
 * Picks the matching layout based on `BlogSettings.layouts.feed` (or
 * `.categoryFeed`). All six layouts consume the same `posts` array;
 * the renderer's only job is the dispatch.
 *
 * Mobile override: when `BlogSettings.mobile.overrideDesktop` is on
 * and the viewport is below 768px, swap to `mobile.feedLayout`. The
 * check runs on a ResizeObserver so rotating tablets doesn't get
 * stuck on the wrong layout.
 */
@Component({
  selector: 'app-layout-renderer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, PostCardComponent],
  templateUrl: './layout-renderer.component.html',
  styleUrl: './layout-renderer.component.css',
})
export class LayoutRendererComponent implements OnInit {
  @Input({ required: true }) posts: PostSummary[] = [];
  @Input({ required: true }) layout!: FeedLayout;
  @Input({ required: true }) lang!: string;
  @Input({ required: true }) display!: PublicBlogDisplaySettings;
  @Input() mobile?: PublicBlogMobileSettings;

  private platformId = inject(PLATFORM_ID);
  private isMobile = signal(false);

  resolvedLayout = () => {
    if (this.mobile?.overrideDesktop && this.isMobile()) {
      return this.mobile.feedLayout;
    }
    return this.layout;
  };

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const mq = window.matchMedia('(max-width: 768px)');
    this.isMobile.set(mq.matches);
    const onChange = (e: MediaQueryListEvent) => this.isMobile.set(e.matches);
    mq.addEventListener?.('change', onChange);
  }
}
