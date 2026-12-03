import { computed, signal } from '@angular/core';

import { ParsedCsv } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { DateNormalisation, DateOrderChoice, DateOrderInfo, NO_DATE_ORDER, normaliseStatementDates, resolveDateOrder } from '../utils/date-order';

/**
 * The shared "Date order" decision of one statement (modal or page): the user's choice, what the column proves, whether
 * amount + date matching has to wait, and the statement rows with their dates already rewritten as `yyyy-MM-dd`.
 *
 * The choice belongs to ONE file and ONE date column. It is remembered together with them, so loading another file or picking
 * another column silently goes back to Auto (a previous "day first" never leaks onto a different statement) and the hosts
 * need no reset code.
 */
export class DateOrderModel {
  private picked = signal<{ file: ParsedCsv | null; column: string | null; value: DateOrderChoice } | null>(null);

  constructor(private file: () => ParsedCsv | null, private column: () => string | null) {}

  /** The user's choice for the CURRENT file and column (Auto until they pick). */
  readonly choice = computed<DateOrderChoice>(() => {
    const p = this.picked();
    return p && p.file === this.file() && p.column === this.column() ? p.value : 'auto';
  });

  /** What the whole column says, given the choice. */
  readonly info = computed<DateOrderInfo>(() => {
    const f = this.file();
    const col = this.column();
    if (!f || !col) return NO_DATE_ORDER;
    return resolveDateOrder(f.rows.map(r => r[col]), this.choice(), f.source === 'mt940');
  });

  /** The statement rows with the date column rewritten as `yyyy-MM-dd` where it can be read, plus the counts. */
  readonly fix = computed<DateNormalisation>(() => {
    const f = this.file();
    return normaliseStatementDates(f?.rows ?? [], this.column(), this.info().order);
  });

  /** Amount + date matching must wait for a choice (reference matching is unaffected). */
  readonly blocked = computed(() => this.info().needsChoice);

  setChoice(value: DateOrderChoice): void {
    this.picked.set({ file: this.file(), column: this.column(), value });
  }
}
