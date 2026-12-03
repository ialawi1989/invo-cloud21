import {
  ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap, tap } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { WidgetFrameComponent } from '../../../components/widget-frame/widget-frame.component';
import { DashboardService } from '../../../services/dashboard.service';
import { DashboardScope, LowStockRow } from '../../../services/dashboard.types';

/**
 * Low stock.
 *
 * Branch-scoped but date-independent — stock is a right-now fact, not a period
 * measure. The frame says so via the subtitle rather than leaving users to
 * wonder why the numbers don't move with the date filter (legacy didn't, and
 * this was a recurring support question).
 */
@Component({
  selector: 'app-low-stock-widget',
  standalone: true,
  imports: [CommonModule, TranslateModule, WidgetFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './low-stock-widget.component.html',
  styleUrl: '../inventory-widgets.shared.scss',
})
export class LowStockWidgetComponent {
  private service = inject(DashboardService);
  private destroyRef = inject(DestroyRef);

  readonly title = input.required<string>();
  readonly scope = input.required<DashboardScope>();

  readonly rows = signal<LowStockRow[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  private readonly nonce = signal(0);
  readonly isEmpty = computed(() => this.rows().length === 0);

  constructor() {
    toObservable(computed(() => ({ branchId: this.scope().branchId, nonce: this.nonce() })))
      .pipe(
        tap(() => { this.loading.set(true); this.failed.set(false); }),
        switchMap(({ branchId }) =>
          this.service.lowStock(branchId).pipe(
            catchError(() => { this.failed.set(true); return of([] as LowStockRow[]); }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => { this.rows.set(rows); this.loading.set(false); });
  }

  retry(): void { this.nonce.update((n) => n + 1); }
}
