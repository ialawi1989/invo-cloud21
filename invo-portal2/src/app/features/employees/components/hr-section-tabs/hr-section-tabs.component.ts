import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, of } from 'rxjs';

import {
  SegmentedToggleComponent,
  SegmentedToggleOption,
} from '@shared/components/segmented-toggle/segmented-toggle.component';

/** One sub-tab. `label` is an i18n key; `count` shows as a small badge when present. */
export interface HrSectionTab {
  key: string;
  label: string;
  count?: number | null;
}

/** Which section is active, given the `?view=` value: unknown or missing -> the first. */
export function resolveSectionView(keys: readonly string[], requested: string | null | undefined): string | null {
  if (requested && keys.includes(requested)) return requested;
  return keys[0] ?? null;
}

/**
 * Sub-tab bar for the sections inside a record tab (Time & Pay, Performance, the
 * Profile form's Basic / Employment panes).
 *
 * A thin wrapper over `<app-segmented-toggle>`. The active section lives in the
 * `?view=` query param so a link, a refresh or the back button lands on the same
 * section. Switching REPLACES the URL (no history entry per click). A missing
 * or unknown value falls back to the first section.
 *
 * The host reads the active key through the two-way `view` model:
 *
 *   <app-hr-section-tabs [sections]="sections()" [(view)]="active"/>
 */
@Component({
  selector: 'app-hr-section-tabs',
  standalone: true,
  imports: [SegmentedToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hr-section-tabs.component.html',
  styleUrl: './hr-section-tabs.component.scss',
})
export class HrSectionTabsComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly sections = input.required<HrSectionTab[]>();
  /** The active section key. Written by this component from `?view=`. */
  readonly view = model<string | null>(null);

  // queryParamMap is optional-chained: a bare route stub (specs) carries only a snapshot.
  private readonly requested = toSignal(
    this.route.queryParamMap?.pipe(map(p => p.get('view'))) ?? of<string | null>(null),
    { initialValue: this.route.snapshot?.queryParamMap?.get('view') ?? null },
  );

  readonly active = computed(() =>
    resolveSectionView(this.sections().map(s => s.key), this.requested()));

  readonly options = computed<SegmentedToggleOption[]>(() =>
    this.sections().map(s => ({ value: s.key, label: s.label, count: s.count ?? null })));

  constructor() {
    effect(() => {
      const a = this.active();
      untracked(() => { if (this.view() !== a) this.view.set(a); });
    });
  }

  select(key: string): void {
    if (key === this.active()) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: key },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
