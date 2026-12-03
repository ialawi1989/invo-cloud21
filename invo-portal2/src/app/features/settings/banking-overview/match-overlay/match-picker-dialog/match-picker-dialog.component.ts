import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

import { MatchOverlay } from '../utils/match-overlay';
import { fromMinor, sumMinor } from '../utils/match-overlay.money';
import { Candidate, MatchRefusal, MatchRequest, Side } from '../models/match-overlay.types';

/** How many rows the list draws at first, and how many "Load more" adds. */
export const PICKER_PAGE = 200;

export interface MatchPickerData {
  overlay: MatchOverlay;
  /** What the user picks: ledger rows for a statement line, or statement lines for a ledger row. */
  pick: 'ledger' | 'statement';
  /** The row the picker was opened from (always one: a match is never many-to-many). */
  anchor: string;
}

/**
 * Pairs one row with one or several rows of the other side. Nearest date first, with a search. The overlay decides what is
 * allowed (`check`): this dialog only collects the choice and the two explicit confirmations (a ledger row that already belongs
 * to another period; a statement with no Credit/Debit side).
 */
@Component({
  selector: 'app-match-picker-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, MynumberPipe, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './match-picker-dialog.component.html',
  styleUrl: './match-picker-dialog.component.scss',
})
export class MatchPickerDialogComponent {
  data = inject<MatchPickerData>(MODAL_DATA);
  ref = inject<ModalRef<boolean>>(MODAL_REF);

  readonly search = signal('');
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly confirmTagged = signal(false);
  readonly confirmUnsigned = signal(false);
  /** Why the last confirm was refused (the overlay's own reason). */
  readonly refusal = signal<MatchRefusal | null>(null);

  constructor() { withTranslations('settings/banking-overview'); }

  private get overlay(): MatchOverlay { return this.data.overlay; }

  /** The row the dialog was opened from. */
  readonly anchorLine = computed(() => this.data.pick === 'ledger' ? this.overlay.statementLine(this.data.anchor) : this.overlay.ledgerLine(this.data.anchor));
  readonly candidates = computed<Candidate[]>(() => this.overlay.candidates(this.data.pick, [this.data.anchor], this.search()));
  readonly chosen = computed(() => this.candidates().filter(c => this.selected().has(c.key)));

  // Only the DRAWING is capped: search, order, totals and confirm all work on the full list above.
  readonly pageSize = PICKER_PAGE;
  readonly limit = signal(PICKER_PAGE);
  readonly shown = computed(() => this.candidates().slice(0, this.limit()));
  /** Chosen rows that are further down than what is drawn (they still count). */
  readonly chosenNotShown = computed(() => {
    const drawn = new Set(this.shown().map(c => c.key));
    return this.chosen().filter(c => !drawn.has(c.key)).length;
  });
  loadMore(): void { this.limit.update(n => n + PICKER_PAGE); }

  readonly anchorMinor = computed(() => this.anchorLine()?.minor ?? 0);
  readonly chosenMinor = computed(() => sumMinor(this.chosen().map(c => c.minor)));
  /** Statement total minus ledger total (0: they agree). */
  readonly difference = computed(() => this.data.pick === 'ledger' ? this.anchorMinor() - this.chosenMinor() : this.chosenMinor() - this.anchorMinor());

  /** A ledger row that already belongs to another period takes part. */
  readonly needsTagged = computed(() =>
    this.data.pick === 'ledger' ? this.chosen().some(c => c.taggedElsewhere) : !!this.overlay.ledgerLine(this.data.anchor)?.taggedElsewhere);
  /** A statement line with no Credit/Debit side takes part. */
  readonly needsUnsigned = computed(() =>
    this.data.pick === 'ledger' ? this.anchorLine()?.side === null : this.chosen().some(c => c.side === null));

  readonly request = computed<MatchRequest>(() => {
    const picked = this.chosen().map(c => c.key);
    return {
      statement: this.data.pick === 'ledger' ? [this.data.anchor] : picked,
      ledger: this.data.pick === 'ledger' ? picked : [this.data.anchor],
      confirmTagged: this.confirmTagged(),
      confirmUnsigned: this.confirmUnsigned(),
    };
  });

  /** What the overlay says about the current choice. Nothing is changed by asking. */
  readonly verdict = computed(() => this.chosen().length ? this.overlay.check(this.request()) : null);
  readonly canConfirm = computed(() => !!this.verdict()?.ok);
  /** A reason worth showing next to the list (the two confirmations have their own checkboxes). */
  readonly hint = computed<MatchRefusal | null>(() => {
    const v = this.verdict();
    return v && !v.ok && v.reason !== 'NEEDS_TAGGED_CONFIRM' && v.reason !== 'NEEDS_UNSIGNED_CONFIRM' ? v.reason : null;
  });

  money(minor: number): number { return fromMinor(minor, this.overlay.afterDecimal); }

  /** i18n key naming the side of a row: "Statement Credit", "Ledger Debit"... */
  sideKey(owner: 'statement' | 'ledger', side: Side | null): string {
    return side === null ? 'BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.STATEMENT_NONE'
      : `BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.${owner.toUpperCase()}_${side.toUpperCase()}`;
  }

  /** What the picked rows are (the other side of the anchor). */
  get pickOwner(): 'statement' | 'ledger' { return this.data.pick; }
  get anchorOwner(): 'statement' | 'ledger' { return this.data.pick === 'ledger' ? 'statement' : 'ledger'; }

  toggle(key: string): void {
    this.refusal.set(null);
    this.selected.update(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  }

  onSearch(v: string): void { this.search.set(v); this.limit.set(PICKER_PAGE); }

  confirm(): void {
    const outcome = this.overlay.match(this.request());
    if (!outcome.ok) { this.refusal.set(outcome.reason); return; }
    this.ref.close(true);
  }

  cancel(): void { this.ref.close(false); }
}
