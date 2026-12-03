import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { Component, inject, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { SafeHtmlPipe } from '../../core/pipes/safe-html.pipe';
import { withTranslations } from '../../core/i18n/with-translations';
import { SegmentedToggleComponent, SegmentedToggleOption } from '../../shared/components/segmented-toggle/segmented-toggle.component';
import { SettingsAccessService } from './services/settings-access.service';
import { SettingsSearchService } from './services/settings-search.service';
import { SETTINGS_GROUPS, SettingGroup, SettingItem } from './utils/settings.catalog';


@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [PageHeaderComponent, CommonModule, RouterModule, TranslateModule, SafeHtmlPipe, SegmentedToggleComponent],
  templateUrl: './settings.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './settings.component.scss'
})
export class SettingsComponent {
  private access = inject(SettingsAccessService);
  private search = inject(SettingsSearchService);

  constructor() { withTranslations('settings'); }

  /** How the tiles are laid out: a plain list (default) or the card grid. A per-viewer convenience, so it is remembered in the browser only. */
  readonly viewOptions: SegmentedToggleOption<'list' | 'grid'>[] = [
    { value: 'list', label: 'SETTINGS.VIEW_LIST', icon: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>' },
    { value: 'grid', label: 'SETTINGS.VIEW_GRID', icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>' },
  ];
  viewMode = signal<'list' | 'grid'>(this.readView());
  setView(v: 'list' | 'grid'): void {
    this.viewMode.set(v);
    try { localStorage.setItem('settings.view', v); } catch { /* private mode: the choice just isn't remembered */ }
  }
  private readView(): 'list' | 'grid' {
    try { return localStorage.getItem('settings.view') === 'grid' ? 'grid' : 'list'; } catch { return 'list'; }
  }

  private searchQuery = signal('');
  /** Public read-only view bound to the search input's `[value]`, so
   *  accepting a "Did you mean …" suggestion updates the visible
   *  text without manually round-tripping through the DOM. */
  readonly searchValue = this.searchQuery.asReadonly();

  private readonly allGroups: SettingGroup[] = SETTINGS_GROUPS;

  filteredGroups = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    return this.allGroups.map(g => ({
      ...g,
      items: g.items.filter(i => this.canAccess(i) && (!q || this.search.matches(i, q)))
    })).filter(g => !q || g.items.length > 0);
  });

  /** "Did you mean …" suggestion shown when the search returns zero results. */
  searchSuggestion = computed<string | null>(() => {
    const q = this.searchQuery().trim();
    if (!q || this.filteredGroups().some(g => g.items.length > 0)) return null;
    return this.search.suggest(q, this.allGroups.flatMap(g => g.items).filter(i => this.canAccess(i)));
  });

  /** Accept the current "Did you mean …" suggestion. */
  applySearchSuggestion(): void {
    const s = this.searchSuggestion();
    if (s) this.searchQuery.set(s);
  }

  canAccess(item: SettingItem): boolean { return this.access.canAccess(item); }

  onSearch(e: Event): void {
    this.searchQuery.set((e.target as HTMLInputElement).value);
  }

  /** Wipe the search input. The `[value]` binding on the input is
   *  signal-driven, so resetting `searchQuery` immediately empties
   *  the DOM field too. */
  clearSearch(): void {
    this.searchQuery.set('');
  }

  openPopup(popup: NonNullable<SettingItem['popup']>): Promise<void> {
    return this.access.openPopup(popup);
  }
}
