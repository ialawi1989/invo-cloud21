import '../../account-i18n';
import { ChangeDetectionStrategy, Component, HostListener, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { OverlayModule } from '@angular/cdk/overlay';
import { EmployeeOptionsService } from '@core/layout/services/employee-options.service';

export interface DocRailFilterOption { value: string | null; label: string; }

/**
 * The rail's status-filter dropdown (Zoho's "Unpaid Invoices ▾" picker): a search box that
 * narrows the list, and a star per row to pin favorites to the top of the list — saved server-side
 * on `EmployeeOptions.docRailFavorites` (per employee, follows them across browsers/devices), not
 * a client-only "saved view" (that would need its own backend concept we don't have).
 */
@Component({
  selector: 'app-doc-rail-filter',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, OverlayModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-rail-filter.component.html',
  styleUrl: './doc-rail-filter.component.scss',
})
export class DocRailFilterComponent {
  private options_ = inject(EmployeeOptionsService);

  options = input.required<DocRailFilterOption[]>();
  value = input<string | null>(null);
  /** `EmployeeOptions.docRailFavorites` key the starred favorites are kept under (per entity, e.g. `'invoiceStatus'`). */
  storageKey = input<string>('docRail');

  pickValue = output<string | null>();

  open = signal(false);
  term = signal('');
  favorites = signal<Set<string>>(new Set());

  positions: import('@angular/cdk/overlay').ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
  ];

  currentLabel = computed(() => this.options().find(o => o.value === this.value())?.label ?? '');
  visible = computed(() => {
    const t = this.term().trim().toLowerCase();
    const opts = this.options();
    const list = t ? opts.filter(o => o.label.toLowerCase().includes(t)) : opts;
    const fav = this.favorites();
    return [...list].sort((a, b) => Number(fav.has(b.value ?? '')) - Number(fav.has(a.value ?? '')));
  });

  constructor() {
    void this.options_.get().then(opts => {
      const list = opts?.docRailFavorites?.[this.storageKey()];
      if (list?.length) this.favorites.set(new Set(list));
    });
  }

  isFav = (value: string | null) => this.favorites().has(value ?? '');

  toggleFav(ev: Event, value: string | null): void {
    ev.stopPropagation();
    const key = value ?? '';
    const next = new Set(this.favorites());
    next.has(key) ? next.delete(key) : next.add(key);
    this.favorites.set(next);
    void this.options_.get().then(opts => this.options_.patch({
      docRailFavorites: { ...(opts?.docRailFavorites ?? {}), [this.storageKey()]: [...next] },
    }));
  }

  toggle(): void { this.open.update(v => !v); if (this.open()) this.term.set(''); }
  pick(o: DocRailFilterOption): void { this.pickValue.emit(o.value); this.open.set(false); }

  @HostListener('document:keydown.escape')
  onEscape(): void { this.open.set(false); }
}
