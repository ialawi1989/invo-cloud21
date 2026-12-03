import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';

import { NavigationService } from '../../services/navigation.service';
import { buildNavTree, navName, resolveHref, NavItem } from '../../models/navigation.types';

/**
 * Storefront primary navigation — renders the published menu the
 * merchant built in the dashboard: top-level links, nested dropdowns
 * (up to 2 levels) and mega-menu panels (columns with optional image
 * tiles). Colours come from the `--header-*` CSS variables the
 * customizer already sets, so it themes for free.
 *
 * Falls back to nothing when no menu is published — the shell keeps
 * its own default links in that case (see AppComponent).
 */
@Component({
  selector: 'app-site-nav',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './site-nav.component.html',
  styleUrl: './site-nav.component.css',
})
export class SiteNavComponent {
  private nav = inject(NavigationService);

  /** Active language — feeds href resolution. Defaults to 'en'. */
  lang = input<string>('en');

  readonly tree = computed<NavItem[]>(() => {
    const menu = this.nav.primaryMenu();
    return menu ? buildNavTree(menu.list) : [];
  });

  label(item: NavItem): string { return navName(item, this.lang()); }
  href(item: NavItem): string { return resolveHref(item, this.lang()); }
}
