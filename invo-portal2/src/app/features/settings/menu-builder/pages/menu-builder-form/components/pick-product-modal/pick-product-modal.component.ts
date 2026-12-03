import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

import { MenuBuilderService } from '../../../../services/menu-builder.service';

export interface PickProductModalData {
  /** Product ids already placed on the active page — hidden from the
   *  picker so the user can't double-add the same product to one page. */
  excludeIds?: Set<string>;
  /**
   * Maximum products the user is allowed to pick. The form computes
   * this from the active page's empty cell count (`cols × rows -
   * occupied`) so the user can't drop more tiles than will fit. New
   * tiles are 1×1, so `maxPick === remainingCells`. `Infinity` (or
   * undefined) means no cap.
   */
  maxPick?: number;
}

export interface PickedProduct {
  id: string;
  name: string;
  defaultImage: string;
  color: string;
  categoryId: string;
  categoryName: string;
}

/**
 * Modal that lists branch products and lets the user check several to
 * drop into the active section/page in one go.
 *
 * The form provides the active branch id; if no branch is selected the
 * modal renders a friendly empty state pointing back to the form.
 */
@Component({
  selector: 'app-pick-product-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pick-product-modal.component.html',
  styleUrl: './pick-product-modal.component.scss'
})
export class PickProductModalComponent implements OnInit {
  data = inject<PickProductModalData>(MODAL_DATA);
  ref  = inject<ModalRef<PickedProduct[]>>(MODAL_REF);
  private service = inject(MenuBuilderService);

  loading = signal<boolean>(false);
  search  = signal<string>('');
  rows    = signal<PickedProduct[]>([]);
  picked  = signal<Set<string>>(new Set());

  /** How many filtered rows are visible right now. Bumped by 15 each
   *  time the user scrolls near the bottom of the list. Reset to 15
   *  whenever the search term changes so a new filter starts fresh. */
  loadedCount = signal<number>(15);

  /** Sticky select-all flag: when on, every newly-loaded row gets
   *  added to `picked` automatically (capped). Turning off any row
   *  manually flips this back off, so the user is never confused
   *  about whether new scrolled rows will join. */
  selectAllSticky = signal<boolean>(false);

  /** Hard cap on `picked.size` — the form computes this from the
   *  active page's empty-cell count and passes it via modal data. */
  readonly maxPick = (): number => this.data.maxPick ?? Infinity;

  /** Filtered = rows minus already-placed minus search miss. */
  filtered = computed<PickedProduct[]>(() => {
    const q = this.search().trim().toLowerCase();
    const exclude = this.data.excludeIds ?? new Set<string>();
    return this.rows()
      .filter((r) => !exclude.has(r.id))
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.categoryName.toLowerCase().includes(q));
  });

  /** Visible slice — the first `loadedCount` filtered rows. */
  loadedRows = computed<PickedProduct[]>(() => this.filtered().slice(0, this.loadedCount()));

  capRemaining = computed<number>(() => Math.max(0, this.maxPick() - this.picked().size));
  capReached   = computed<boolean>(() => this.picked().size >= this.maxPick());

  /** True when every loaded row is in `picked`. */
  allLoadedSelected = computed<boolean>(() => {
    const f = this.loadedRows();
    if (f.length === 0) return false;
    const p = this.picked();
    return f.every((r) => p.has(r.id));
  });

  /** True when at least one loaded row is in `picked`. */
  someLoadedSelected = computed<boolean>(() => {
    const p = this.picked();
    return this.loadedRows().some((r) => p.has(r.id));
  });

  constructor() {
    // Sticky select-all: when more rows scroll into view AND the user
    // had "select all" active, auto-pick the new arrivals (up to cap).
    effect(() => {
      if (!this.selectAllSticky()) return;
      const visible = this.loadedRows();
      const cap = this.maxPick();
      this.picked.update((s) => {
        const next = new Set(s);
        for (const r of visible) {
          if (next.size >= cap) break;
          next.add(r.id);
        }
        return next;
      });
    });
  }

  async ngOnInit(): Promise<void> {
    this.loading.set(true);
    try {
      // Pull a generous first page — anything beyond ~200 products
      // would warrant proper infinite scroll, which we can add when
      // someone hits it. Search runs client-side over the loaded set.
      const res = await this.service.listMenuProducts({ page: 1, limit: 200 });
      this.rows.set(res.list);
    } finally {
      this.loading.set(false);
    }
  }

  toggle(id: string): void {
    this.picked.update((s) => {
      const next = new Set(s);
      if (next.has(id)) {
        next.delete(id);
        // Manually deselecting any row turns sticky select-all off,
        // so newly-loaded rows don't surprise-undo this action.
        this.selectAllSticky.set(false);
      } else {
        // Cap denies the add. Silent — the row's `--locked` style
        // already telegraphed it.
        if (next.size >= this.maxPick()) return s;
        next.add(id);
      }
      return next;
    });
  }

  /**
   * Master toggle. Operates on the currently *loaded* rows (not the
   * full filtered set) — that mirrors the legacy paging contract and
   * matches what's on screen. Flipping it on also enables
   * `selectAllSticky`, so any rows that scroll in afterwards auto-join
   * the selection (still capped).
   */
  toggleAll(): void {
    const visible = this.loadedRows();
    if (visible.length === 0) return;
    const allOn = this.allLoadedSelected();
    if (allOn) {
      // Deselect every visible row + drop sticky mode.
      this.picked.update((s) => {
        const next = new Set(s);
        for (const r of visible) next.delete(r.id);
        return next;
      });
      this.selectAllSticky.set(false);
    } else {
      // Select up to cap, then enable sticky mode for future scrolls.
      this.picked.update((s) => {
        const next = new Set(s);
        const cap = this.maxPick();
        for (const r of visible) {
          if (next.size >= cap) break;
          next.add(r.id);
        }
        return next;
      });
      this.selectAllSticky.set(true);
    }
  }

  /** Reset paging when the user changes the search term. Without this,
   *  the user could type a query that filters out the loaded slice and
   *  see "no products" even when matches exist further down the list. */
  onSearch(value: string): void {
    this.search.set(value);
    this.loadedCount.set(15);
  }

  /** Infinite scroll — when the list scrolls within ~64 px of the
   *  bottom, bump `loadedCount` by 15 until we've shown everything. */
  onListScroll(ev: Event): void {
    const el = ev.target as HTMLElement;
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (remaining > 64) return;
    const total = this.filtered().length;
    if (this.loadedCount() >= total) return;
    this.loadedCount.update((n) => Math.min(n + 15, total));
  }

  confirm(): void {
    const ids = this.picked();
    const out = this.rows().filter((r) => ids.has(r.id));
    this.ref.close(out);
  }
}
