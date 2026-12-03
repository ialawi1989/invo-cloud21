import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';

import '../../manual-adjustment-i18n';
import { AdjustmentProduct } from '../../models/manual-adjustment.model';
import { ManualAdjustmentService } from '../../services/manual-adjustment.service';

/** What the picker hands back: every ticked id, plus the product rows it loaded. */
export interface AdjustmentPickerResult { ids: string[]; products: AdjustmentProduct[]; }

export interface AdjustmentPickerData {
  branchId: string;
  /** Adjustment date (ISO): the backend reads the on-hand as of this date. */
  date: string;
  /** Product ids already on the adjustment - ticked on open. */
  selectedIds: string[];
}

const PAGE_SIZE = 30;

/**
 * Product picker of the manual adjustment form (legacy `adjust-pick-product-modal`): the branch's inventory products with
 * their on-hand, searchable and paged, ticked in bulk. Closes with the ticked products; the form keeps the lines it
 * already has and adds / drops the difference.
 */
@Component({
  selector: 'app-manual-adjustment-picker',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './manual-adjustment-picker.component.html',
  styleUrl: './manual-adjustment-picker.component.scss',
})
export class ManualAdjustmentPickerComponent implements OnInit, OnDestroy {
  readonly data = inject<AdjustmentPickerData>(MODAL_DATA);
  readonly ref = inject<ModalRef<AdjustmentPickerResult | null>>(MODAL_REF);
  private service = inject(ManualAdjustmentService);

  readonly term = signal('');
  readonly rows = signal<AdjustmentProduct[]>([]);
  readonly loading = signal(false);
  readonly picked = signal<Set<string>>(new Set(this.data.selectedIds));
  /** Every product seen so far, so a ticked product survives a new search. */
  private seen = new Map<string, AdjustmentProduct>();
  private page = 1;
  private total = 0;
  private timer: any;
  private run = 0;

  readonly hasMore = computed(() => this.rows().length < this.total);

  ngOnInit(): void { void this.load(true); }
  ngOnDestroy(): void { clearTimeout(this.timer); }

  onSearch(v: string): void {
    this.term.set(v);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(true), 400);
  }

  onScroll(e: Event): void {
    const el = e.target as HTMLElement;
    if (!this.loading() && this.hasMore() && el.scrollTop + el.clientHeight >= el.scrollHeight - 40) void this.load(false);
  }

  private async load(reset: boolean): Promise<void> {
    const run = ++this.run;
    if (reset) { this.page = 1; this.rows.set([]); } else this.page++;
    this.loading.set(true);
    try {
      const res = await this.service.getBranchProducts({
        branchId: this.data.branchId, page: this.page, limit: PAGE_SIZE, searchTerm: this.term(), date: this.data.date,
      });
      if (run !== this.run) return;
      res.list.forEach(p => this.seen.set(p.id, p));
      this.total = res.count;
      this.rows.update(r => [...r, ...res.list]);
    } finally {
      if (run === this.run) this.loading.set(false);
    }
  }

  toggle(p: AdjustmentProduct): void {
    this.picked.update(s => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; });
  }

  apply(): void {
    const ids = [...this.picked()];
    this.ref.close({ ids, products: ids.map(id => this.seen.get(id)).filter((p): p is AdjustmentProduct => !!p) });
  }
}
