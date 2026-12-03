import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ToggleComponent } from '@shared/components/toggle/toggle.component';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';

import { PageTypeService } from '../services/page-type.service';
import { FieldOption, ListingSource, SettingField, SettingGroup } from '../models/page-type.types';

/**
 * Renders a group of settings from a schema.
 *
 * Deliberately knows nothing about pages: it takes groups + values and emits
 * values. That's what lets one renderer serve BOTH page settings (schema from
 * the page-type manifest) and website settings (schema from the site-config
 * manifest) — the alternative is two form builders drifting apart, which is the
 * duplication this whole registry exists to end.
 *
 * Dynamic option lists (e.g. "which listing is the primary one") arrive through
 * `optionSources`, so the schema can name a source without the backend knowing
 * a tenant's pages.
 */
@Component({
  selector: 'app-settings-fields',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ToggleComponent, SearchDropdownComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings-fields.component.html',
  styleUrl: './settings-fields.component.scss',
})
export class SettingsFieldsComponent {
  private registry = inject(PageTypeService);

  groups = input<SettingGroup[]>([]);
  values = input<Record<string, any>>({});
  /** Drives `source.*` conditions (page settings only). */
  source = input<ListingSource | null>(null);
  /** Option lists the schema names but can't know: `{ listingPages: [...] }`. */
  optionSources = input<Record<string, FieldOption[]>>({});

  valuesChange = output<Record<string, any>>();

  private working = signal<Record<string, any> | null>(null);

  private current = computed<Record<string, any>>(() => this.working() ?? this.values());

  value(key: string): any { return this.current()[key]; }

  hasValue(key: string, option: string): boolean {
    const v = this.current()[key];
    return Array.isArray(v) && v.includes(option);
  }

  /** A retired option stays in storage but never in the editor. */
  visible(field: SettingField): boolean {
    if (field.deprecated) return false;
    return this.registry.isVisible(field, this.current(), this.source());
  }

  optionsFor(field: SettingField): FieldOption[] {
    if (field.optionsSource) return this.optionSources()[field.optionsSource] ?? [];
    return field.options ?? [];
  }

  set(key: string, value: any): void {
    const next = { ...this.current(), [key]: value };
    this.working.set(next);
    this.valuesChange.emit(next);
  }

  toggleMulti(key: string, option: string): void {
    const current: string[] = Array.isArray(this.current()[key]) ? [...this.current()[key]] : [];
    const at = current.indexOf(option);
    if (at >= 0) current.splice(at, 1); else current.push(option);
    this.set(key, current);
  }

  optionLabel   = (o: any): string => (typeof o === 'object' ? o?.title ?? '' : String(o ?? ''));
  optionValue   = (o: any): string => (typeof o === 'object' ? o?.value ?? '' : String(o ?? ''));
  optionCompare = (a: any, b: any): boolean => (a?.value ?? a) === (b?.value ?? b);
}
