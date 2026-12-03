import '../../account-i18n';
import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { QtyInputComponent } from '@shared/components/qty-input';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';

export interface BulkItemsData {
  search: (term: string, page?: number) => Promise<{ list: any[]; hasNext: boolean }>;
  barcodeLookup?: (term: string) => Promise<any | null>;
  excludeTypes?: string[];
}
export interface BulkPick { product: any; qty: number; }

/**
 * "Add Items in Bulk": search / scan on the left, click items to pick them, set quantities on
 * the right. Shared by every document form; the data source is supplied by the caller.
 */
@Component({
  selector: 'app-doc-bulk-items-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, QtyInputComponent, ModalHeaderComponent],
  templateUrl: './doc-bulk-items-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './doc-bulk-items-modal.component.scss',
})
export class DocBulkItemsModalComponent implements OnInit {
  data = inject<BulkItemsData>(MODAL_DATA);
  ref = inject<ModalRef<BulkPick[] | null>>(MODAL_REF);

  term = signal('');
  results = signal<any[]>([]);
  picks = signal<BulkPick[]>([]);
  loading = signal(false);
  totalQty = computed(() => this.picks().reduce((s, p) => s + (Number(p.qty) || 0), 0));
  private timer: any;
  private seq = 0;

  ngOnInit(): void { void this.load(''); }

  private page = 1;
  private hasMore = true;

  /** Loads a page of results; the next one is fetched when the list is scrolled near its end. */
  private async load(term: string, more = false): Promise<void> {
    if (more && (this.loading() || !this.hasMore)) return;
    if (!more) { this.page = 1; this.hasMore = true; }
    const id = ++this.seq;
    this.loading.set(true);
    try {
      const res = await this.data.search(term, this.page);
      if (id !== this.seq) return;
      this.hasMore = res.hasNext;
      this.page++;
      const list = res.list.filter(p => !(this.data.excludeTypes ?? []).includes(p.type));
      this.results.update(cur => (more ? [...cur, ...list.filter(p => !cur.some(c => c.id === p.id))] : list));
    } finally {
      if (id === this.seq) this.loading.set(false);
    }
  }

  onScroll(ev: Event): void {
    const el = ev.target as HTMLElement;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 60) void this.load(this.term(), true);
  }

  onTerm(v: string): void {
    this.term.set(v);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(v), 350);
  }

  /** Enter = barcode scan: a match is picked (qty +1 if already picked). */
  async onEnter(): Promise<void> {
    const t = this.term().trim();
    if (!t || !this.data.barcodeLookup) return;
    clearTimeout(this.timer);
    const p = await this.data.barcodeLookup(t);
    if (p && !(this.data.excludeTypes ?? []).includes(p.type)) {
      const existing = this.picks().find(x => x.product.id === p.id);
      if (existing) this.setQty(existing, existing.qty + 1);
      else this.picks.update(l => [...l, { product: p, qty: 1 }]);
      this.term.set('');
      void this.load('');
    }
  }

  isPicked = (p: any) => this.picks().some(x => x.product.id === p.id);
  toggle(p: any): void {
    this.picks.update(l => (this.isPicked(p) ? l.filter(x => x.product.id !== p.id) : [...l, { product: p, qty: 1 }]));
  }
  setQty(pk: BulkPick, v: any): void {
    pk.qty = Number(v) || 0;
    this.picks.update(l => [...l]);
  }
  add(): void { this.ref.close(this.picks().filter(p => p.qty > 0)); }
}
