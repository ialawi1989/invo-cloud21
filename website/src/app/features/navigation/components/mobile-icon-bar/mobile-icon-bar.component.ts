import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { NavigationService } from '../../services/navigation.service';
import { MobileIconItem, mobileHref } from '../../models/navigation.types';

/**
 * Storefront bottom icon bar for phones. Renders the enabled items the
 * merchant configured (max 5), each with its chosen icon + label. Only
 * visible on small screens; hidden on desktop where the full nav shows.
 */
@Component({
  selector: 'app-mobile-icon-bar',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mobile-icon-bar.component.html',
  styleUrl: './mobile-icon-bar.component.css',
})
export class MobileIconBarComponent {
  private nav = inject(NavigationService);
  private sanitizer = inject(DomSanitizer);

  lang = input<string>('en');

  readonly items = computed<MobileIconItem[]>(() =>
    (this.nav.mobileBar()?.list ?? []).filter(i => i.enabled).slice(0, 5),
  );

  label(item: MobileIconItem): string {
    return item.translation?.title?.[this.lang() as 'en' | 'ar'] || item.name || '';
  }
  href(item: MobileIconItem): string { return mobileHref(item.slug, this.lang()); }
  icon(item: MobileIconItem): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(item.icon || '');
  }
}
