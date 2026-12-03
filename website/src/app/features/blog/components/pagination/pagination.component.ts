import { Component, Input, Output, EventEmitter, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { t } from '../../i18n/i18n';

/**
 * Numbered pagination with prev/next. Emits the requested page; the
 * parent route is responsible for syncing the URL query string and
 * re-fetching.
 *
 * On mobile a parent can choose to hide this and use an infinite-
 * scroll loader instead — we still render it for accessibility and
 * for crawler-friendly pagination URLs.
 */
@Component({
  selector: 'app-pagination',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  templateUrl: './pagination.component.html',
  styleUrl: './pagination.component.css',
})
export class PaginationComponent {
  @Input({ required: true }) page = 1;
  @Input({ required: true }) pageCount = 1;
  @Input() lang = 'en';
  @Output() pageChange = new EventEmitter<number>();

  go(n: number): void {
    if (n < 1 || n > this.pageCount || n === this.page) return;
    this.pageChange.emit(n);
  }

  t = (k: string) => t(this.lang, k);

  /** Compact window: 1 … (page-1) page (page+1) … last */
  items = computed<(number | '…')[]>(() => {
    const p = this.page, total = this.pageCount;
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const set = new Set<number>([1, total, p - 1, p, p + 1]);
    const sorted = Array.from(set).filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
    const out: (number | '…')[] = [];
    let prev = 0;
    for (const n of sorted) {
      if (n - prev > 1) out.push('…');
      out.push(n);
      prev = n;
    }
    return out;
  });
}
