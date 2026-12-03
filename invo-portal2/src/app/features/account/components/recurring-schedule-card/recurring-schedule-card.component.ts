import '../../account-i18n';
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';

import { ymd } from '../../services/document-form-base';

export type RecurringPeriodicity = 'Weekly' | 'Monthly' | 'Yearly';

/** The schedule header every recurring profile (invoice, bill …) shares. */
export interface RecurringSchedule {
  name: string;
  /** `yyyy-MM-dd`. */
  startDate: string;
  endTerm: 'none' | 'by';
  /** `yyyy-MM-dd`; only meaningful when `endTerm == 'by'`. */
  endDate: string | null;
  repeatData: { periodicity: RecurringPeriodicity; periodQty: number; on: number };
}

interface Choice<T = string> { value: T; label: string; }

/** What `repeatData.on` means for a periodicity: Monthly -> day, Weekly -> weekday (1=Mon), Yearly -> month. */
export const PERIOD_MAX: Record<RecurringPeriodicity, number> = { Monthly: 31, Weekly: 7, Yearly: 12 };

/**
 * The "profile" card of a recurring document (legacy recurring-invoice / recurring-bill forms): profile name,
 * start date, when it ends, and the repeat rule (weekly / monthly / yearly, on which day, every N periods).
 * It edits the given schedule object in place and raises `changed`; the parent owns saving and validation.
 * `root` names the i18n section (`RECURRING_INVOICES` / `RECURRING_BILLS`) whose FORM / WEEKDAYS / MONTHS keys it reads.
 */
@Component({
  selector: 'app-recurring-schedule-card',
  standalone: true,
  imports: [FormsModule, TranslateModule, SearchDropdownComponent, DatePickerComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './recurring-schedule-card.component.html',
  styleUrl: './recurring-schedule-card.component.scss',
})
export class RecurringScheduleCardComponent {
  private lang = inject(LanguageService);

  rec = input.required<RecurringSchedule>();
  root = input<string>('RECURRING_INVOICES');
  /** A new profile can't start in the past (legacy `minDate: today`); an existing one keeps its date. */
  isNew = input<boolean>(true);
  showErrors = input<boolean>(false);
  changed = output<void>();

  private t = (k: string) => this.lang.instant(k);

  get periodicities(): Choice<RecurringPeriodicity>[] {
    const R = this.root() + '.FORM.';
    return [
      { value: 'Weekly', label: this.t(R + 'WEEKLY') },
      { value: 'Monthly', label: this.t(R + 'MONTHLY') },
      { value: 'Yearly', label: this.t(R + 'YEARLY') },
    ];
  }
  get endTerms(): Choice[] {
    const R = this.root() + '.FORM.';
    return [{ value: 'none', label: this.t(R + 'END_NONE') }, { value: 'by', label: this.t(R + 'END_BY') }];
  }

  private optionsFor = '';
  private optionsCache: Choice<number>[] = [];
  /** The "On" choices of the current periodicity (day numbers / weekday names / month names). */
  get onOptions(): Choice<number>[] {
    const p = this.rec().repeatData.periodicity;
    const key = `${this.root()}|${p}`;
    if (key !== this.optionsFor) {
      this.optionsFor = key;
      this.optionsCache = Array.from({ length: PERIOD_MAX[p] }, (_, i) => {
        const n = i + 1;
        return { value: n, label: p === 'Monthly' ? String(n) : this.t(`${this.root()}.${p === 'Weekly' ? 'WEEKDAYS' : 'MONTHS'}.${n}`) };
      });
    }
    return this.optionsCache;
  }
  onOption = () => this.onOptions.find(o => o.value === this.rec().repeatData.on) ?? null;

  get onLabelKey(): string {
    const p = this.rec().repeatData.periodicity;
    return this.root() + (p === 'Weekly' ? '.FORM.ON_WEEKDAY' : p === 'Yearly' ? '.FORM.ON_MONTH' : '.FORM.ON_DAY');
  }
  get unitKey(): string {
    const p = this.rec().repeatData.periodicity;
    return this.root() + (p === 'Weekly' ? '.FORM.WEEK' : p === 'Yearly' ? '.FORM.YEAR' : '.FORM.MONTH');
  }

  get nameInvalid(): boolean { return !this.rec().name?.trim(); }

  // ── dates ──────────────────────────────────────────────────────────
  private dates = new Map<string, Date>();
  /** `yyyy-MM-dd` -> local-midnight `Date` (memoised so the picker keeps one instance between checks). */
  private localDate(s: string | null): Date | null {
    if (!s) return null;
    let d = this.dates.get(s);
    if (!d) {
      const [y, m, day] = s.slice(0, 10).split('-').map(Number);
      d = new Date(y, (m || 1) - 1, day || 1);
      this.dates.set(s, d);
    }
    return d;
  }
  get startDate(): Date | null { return this.localDate(this.rec().startDate); }
  get endDate(): Date | null { return this.localDate(this.rec().endDate); }
  get minStart(): Date | null {
    if (!this.isNew()) return null;
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate());
  }

  // ── handlers ───────────────────────────────────────────────────────
  choice = <T>(list: Choice<T>[], value: T) => list.find(x => x.value === value) ?? null;
  choiceLabel = (c: Choice<any>) => c?.label ?? '';
  sameChoice = (a: Choice<any>, b: Choice<any>) => a?.value === b?.value;

  onName(v: string): void { this.rec().name = v; this.changed.emit(); }

  onStart(v: any): void {
    if (!(v instanceof Date)) return;
    const r = this.rec();
    r.startDate = ymd(v);
    if (r.endTerm === 'by' && (!r.endDate || r.endDate < r.startDate)) r.endDate = r.startDate;
    this.changed.emit();
  }

  onEndTerm(c: Choice | null): void {
    const r = this.rec();
    r.endTerm = (c?.value as any) === 'by' ? 'by' : 'none';
    r.endDate = r.endTerm === 'by' ? (r.endDate || r.startDate) : null;
    this.changed.emit();
  }

  onEnd(v: any): void {
    if (!(v instanceof Date)) return;
    this.rec().endDate = ymd(v);
    this.changed.emit();
  }

  onPeriodicity(c: Choice<RecurringPeriodicity> | null): void {
    const r = this.rec();
    const p = c?.value ?? 'Monthly';
    r.repeatData.periodicity = p;
    // The "on" value means a different thing per periodicity - keep it only while it is still valid.
    if (r.repeatData.on > PERIOD_MAX[p]) r.repeatData.on = 1;
    this.changed.emit();
  }

  onOnPick(o: Choice<number> | null): void { this.rec().repeatData.on = o?.value ?? 1; this.changed.emit(); }

  onEvery(v: any): void {
    const n = Math.floor(Number(v));
    this.rec().repeatData.periodQty = Number.isFinite(n) && n > 0 ? n : 1;
    this.changed.emit();
  }
}
