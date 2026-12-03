import {
  ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap, tap } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { WidgetFrameComponent } from '../../../components/widget-frame/widget-frame.component';
import { DashboardService } from '../../../services/dashboard.service';
import { DashboardScope, ExpiringBatchRow } from '../../../services/dashboard.types';

/** Rows per page, matching the legacy widget's page size. */
const PAGE_SIZE = 8;

/**
 * Expiring batches — same shape, plus a status tone per row (expired / within
 * 30 days), which the service already derives.
 */
@Component({
  selector: 'app-expiring-batches-widget',
  standalone: true,
  imports: [CommonModule, DatePipe, TranslateModule, WidgetFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './expiring-batches-widget.component.html',
  styleUrl: '../inventory-widgets.shared.scss',
})
export class ExpiringBatchesWidgetComponent {
  private service = inject(DashboardService);
  private destroyRef = inject(DestroyRef);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  readonly rows = signal<ExpiringBatchRow[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly page = signal(1);
  readonly pageCount = signal(1);
  private readonly nonce = signal(0);
  readonly isEmpty = computed(() => this.rows().length === 0);

  constructor() {
    toObservable(computed(() => ({
      branchId: this.scope().branchId, page: this.page(), nonce: this.nonce(),
    })))
      .pipe(
        tap(() => { this.loading.set(true); this.failed.set(false); }),
        switchMap(({ branchId, page }) =>
          this.service.expiringBatches(branchId, page, PAGE_SIZE).pipe(
            catchError(() => { this.failed.set(true); return of({ rows: [], pageCount: 1 }); }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.rows.set(res.rows);
        this.pageCount.set(res.pageCount);
        this.loading.set(false);
      });
  }

  prev(): void { this.page.update((p) => Math.max(1, p - 1)); }
  next(): void { this.page.update((p) => Math.min(this.pageCount(), p + 1)); }

  retry(): void { this.nonce.update((n) => n + 1); }
}
