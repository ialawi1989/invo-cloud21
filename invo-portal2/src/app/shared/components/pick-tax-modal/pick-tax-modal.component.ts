import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime } from 'rxjs';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalRef } from '@shared/modal/services/modal.service';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ApiService } from '@core/http/services/api.service';

import { ListSkeletonComponent } from '@shared/components/skeleton/list-skeleton/list-skeleton.component';
@Component({
  selector: 'app-pick-tax-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ListSkeletonComponent, CommonModule, FormsModule, ModalHeaderComponent, ModalFooterComponent],
  templateUrl: './pick-tax-modal.component.html',
  styleUrl: './pick-tax-modal.component.scss'
})
export class PickTaxModalComponent implements OnInit {
  ref         = inject<ModalRef<string>>(MODAL_REF);
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);

  private searchSubject = new Subject<string>();

  loading     = signal(true);
  loadingMore = signal(false);
  taxes       = signal<any[]>([]);
  selectedId  = signal<string | null>(null);

  searchTerm = '';
  private page    = 1;
  private limit   = 20;
  private hasMore = true;

  selectedName = () => this.taxes().find(t => t.id === this.selectedId())?.name ?? '';

  ngOnInit(): void {
    this.searchSubject
      .pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.resetAndLoad());

    this.loadTaxes();
  }

  onSearch(): void { this.searchSubject.next(this.searchTerm); }

  clearSearch(): void {
    this.searchTerm = '';
    this.resetAndLoad();
  }

  private resetAndLoad(): void {
    this.page    = 1;
    this.hasMore = true;
    this.taxes.set([]);
    this.loadTaxes();
  }

  private async loadTaxes(append = false): Promise<void> {
    if (!this.hasMore && append) return;

    if (append) this.loadingMore.set(true);
    else        this.loading.set(true);

    try {
      const body: any = { page: this.page, limit: this.limit };
      if (this.searchTerm) body.searchTerm = this.searchTerm;

      const res = await this.api.request(
        this.api.post('accounts/getTaxesList', body)
      );
      const list: any[] = res?.data?.list ?? [];
      this.hasMore = list.length >= this.limit;
      this.taxes.update(prev => append ? [...prev, ...list] : list);
    } catch {
      if (!append) this.taxes.set([]);
    } finally {
      this.loading.set(false);
      this.loadingMore.set(false);
    }
  }

  onScroll(event: Event): void {
    if (!this.hasMore || this.loadingMore() || this.loading()) return;
    const el = event.target as HTMLElement;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
      this.page++;
      this.loadTaxes(true);
    }
  }

  select(id: string): void {
    this.selectedId.set(this.selectedId() === id ? null : id);
  }

  submit(): void {
    if (this.selectedId()) this.ref.close(this.selectedId()!);
  }
}
