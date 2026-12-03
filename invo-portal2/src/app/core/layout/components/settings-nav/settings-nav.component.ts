import { AfterViewInit, Component, ElementRef, ViewChild, computed, inject, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { SafeHtmlPipe } from '../../../pipes/safe-html.pipe';
import { withTranslations } from '../../../i18n/with-translations';
import { SettingGroup, SettingItem } from '../../../../features/settings/utils/settings.catalog';
import { SettingsAccessService } from '../../../../features/settings/services/settings-access.service';
import { SettingsSearchService } from '../../../../features/settings/services/settings-search.service';
import { SettingsModeService } from '../../services/settings-mode.service';
import { SETTINGS_SIDEBAR_FOOTER_ITEMS } from '../../../../features/settings/utils/settings-sidebar-footer';

interface NavSection { key: string; groups: NavGroup[]; }
interface NavGroup  { group: SettingGroup; target: SettingItem; matches: number; }

/**
 * The settings menu that takes the app sidebar's place while in settings mode: Back, title,
 * search, "All settings", then every group (icon + title) under its section heading. No accordion;
 * a group's tiles live in the in-page sub-menu, not here. Lives inside `<aside class="sidebar">`,
 * so it inherits the sidebar's colours and its drawer behaviour on phones.
 */
@Component({
  selector: 'app-settings-nav',
  standalone: true,
  imports: [RouterModule, TranslateModule, SafeHtmlPipe],
  templateUrl: './settings-nav.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './settings-nav.component.scss'
})
export class SettingsNavComponent implements AfterViewInit {
  readonly mode = inject(SettingsModeService);
  /** Rows of the pinned footer zone; empty for now. */
  readonly footerItems = SETTINGS_SIDEBAR_FOOTER_ITEMS;
  private readonly access = inject(SettingsAccessService);
  private readonly search = inject(SettingsSearchService);

  /** Fires after any navigation the menu starts, so the phone drawer can close. */
  readonly navigated = output<void>();

  @ViewChild('backBtn') private backBtn?: ElementRef<HTMLButtonElement>;

  readonly query = signal('');

  constructor() { withTranslations('settings'); }

  /** Groups the user can open, narrowed by the search, each with its landing tile and match count. */
  private readonly navGroups = computed<NavGroup[]>(() => {
    const q = this.query().trim();
    const out: NavGroup[] = [];
    for (const group of this.access.visibleGroups()) {
      const items = this.access.accessibleItems(group);
      const matches = q ? items.filter(i => this.search.matches(i, q)).length : items.length;
      const target = this.access.firstRoutable(group);
      if (matches > 0 && target) out.push({ group, target, matches });
    }
    return out;
  });

  /** The groups bucketed under their section heading, in the order the catalog introduces each section. */
  readonly sections = computed<NavSection[]>(() => {
    const map = new Map<string, NavGroup[]>();
    for (const g of this.navGroups()) {
      const key = g.group.section ?? '';
      (map.get(key) ?? map.set(key, []).get(key)!).push(g);
    }
    return [...map].map(([key, groups]) => ({ key, groups }));
  });

  readonly matchCount = computed(() => this.navGroups().reduce((n, g) => n + g.matches, 0));

  /** "Did you mean …" — only when the search found nothing; same helper as the Settings page. */
  readonly suggestion = computed(() => {
    const q = this.query().trim();
    if (!q || this.navGroups().length) return null;
    const all = this.access.visibleGroups().flatMap(g => this.access.accessibleItems(g));
    return this.search.suggest(q, all);
  });

  ngAfterViewInit(): void {
    // Only when the user just chose to enter settings mode — not on a refresh or deep link, where grabbing focus would be rude.
    if (this.mode.consumeFocusRequest()) this.backBtn?.nativeElement.focus();
  }

  onInput(e: Event): void { this.query.set((e.target as HTMLInputElement).value); }

  back(): void {
    this.mode.back();
    this.navigated.emit();
  }
}
