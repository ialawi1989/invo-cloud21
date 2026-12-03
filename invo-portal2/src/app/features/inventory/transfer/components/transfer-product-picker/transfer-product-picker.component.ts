import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';

import '../../transfer-i18n';
import { TransferProduct } from '../../models/inventory-transfer.model';
import { InventoryTransferService } from '../../services/inventory-transfer.service';

/** What the picker hands back: every ticked id, plus the product rows it loaded (an id of an already-added line may have no row). */
export interface TransferProductPickerResult { ids: string[]; products: TransferProduct[]; }

export interface TransferProductPickerData {
  branchId: string;
  /** Product ids already on the transfer - ticked on open. */
  selectedIds: string[];
  /** A transfer out can't take a product the branch has none of. */
  isTransferOut: boolean;
}

const PAGE_SIZE = 30;

/**
 * Product picker of the transfer form (legacy `pick-product-inventory-transfer-modal`): the branch's inventory, kit,
 * batch and serialized products with their on-hand, searchable and paged, ticked in bulk. Closes with the ticked
 * products; the form keeps the lines it already has and adds / drops the difference.
 */
@Component({
  selector: 'app-transfer-product-picker',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './transfer-product-picker.component.html',
  styleUrl: './transfer-product-picker.component.scss',
})
export class TransferProductPickerComponent implements OnInit, OnDestroy {
  readonly data = inject<TransferProductPickerData>(MODAL_DATA);
  readonly ref = inject<ModalRef<TransferProductPickerResult | null>>(MODAL_REF);
  private service = inject(InventoryTransferService);

  readonly term = signal('');
  readonly rows = signal<TransferProduct[]>([]);
  readonly loading = signal(false);
  readonly picked = signal<Set<string>>(new Set(this.data.selectedIds));
  /** Every product seen so far, so a ticked product survives a new search. */
  private seen = new Map<string, TransferProduct>();
  private page = 1;
  private total = 0;
  private timer: any;
  private run = 0;

  readonly hasMore = computed(() => this.rows().length < this.total);

  ngOnInit(): void { void this.load(true); }
  ngOnDestroy(): void { clearTimeout(this.timer); }

  isDisabled = (p: TransferProduct) => this.data.isTransferOut && p.onHand <= 0 && !this.data.selectedIds.includes(p.id);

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
      const res = await this.service.getBranchProducts({ branchId: this.data.branchId, page: this.page, limit: PAGE_SIZE, searchTerm: this.term() });
      if (run !== this.run) return;
      res.list.forEach(p => this.seen.set(p.id, p));
      this.total = res.count;
      this.rows.update(r => [...r, ...res.list]);
    } finally {
      if (run === this.run) this.loading.set(false);
    }
  }

  toggle(p: TransferProduct): void {
    if (this.isDisabled(p)) return;
    this.picked.update(s => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; });
  }

  apply(): void {
    const ids = [...this.picked()];
    this.ref.close({ ids, products: ids.map(id => this.seen.get(id)).filter((p): p is TransferProduct => !!p) });
  }
}
