import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { ModalService } from '@shared/modal/services/modal.service';

import type { ViewRow } from '../../create-entry/utils/create-entry-flow';
import { CsvRow, MatchedPair, ReconciliationResult, Side } from '../models/match-overlay.types';
import { MatchOverlay } from '../utils/match-overlay';
import type { FeeRow } from '../utils/match-overlay.fee';
import { fromMinor } from '../utils/match-overlay.money';
import { MatchPickerData } from '../match-picker-dialog/match-picker-dialog.component';

/**
 * The little control at the end of a results row.
 *   - `statement` / `ledger`: an UNMATCHED row: "Match..." opens the picker.
 *   - `matched`: a matched pair: where the match came from, the DIFFERENCE of its group when the two sides do not agree (both
 *     sides named), "Create fee entry" on a bank-fee group, and "Unmatch" (which dissolves the whole group).
 * It shows nothing while the overlay is idle (the Date order is undecided).
 *
 * The host element carries `data-origin` and `data-group`: the reconcile modal's own stylesheet uses them to hide its engine
 * badge ("by amount + date") on a manual or fee pair and its per-pair "differs by" on a 1:n or n:1 group, where this control
 * shows the truth instead.
 */
@Component({
  selector: 'app-match-row-action',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, MynumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-origin]': 'group()?.origin ?? null', '[attr.data-group]': 'multi() ? "multi" : null' },
  templateUrl: './match-row-action.component.html',
  styleUrl: './match-row-action.component.scss',
})
export class MatchRowActionComponent {
  readonly overlay = input.required<MatchOverlay>();
  readonly result = input.required<ReconciliationResult>();
  readonly row = input.required<CsvRow>();
  readonly mode = input.required<'statement' | 'ledger' | 'matched'>();
  readonly pair = input<MatchedPair | null>(null);

  private modal = inject(ModalService);

  constructor() { withTranslations('settings/banking-overview'); }

  readonly info = computed(() => this.overlay().info(this.result()));
  readonly group = computed(() => { const p = this.pair(); return p ? this.overlay().groupOf(p) : null; });
  /** The group has several pairs (1:n or n:1): its difference belongs to the group, not to the row. */
  readonly multi = computed(() => { const g = this.group(); return !!g && g.shape !== '1:1'; });
  readonly absDifference = computed(() => Math.abs(this.group()?.difference ?? 0));
  private key = computed(() => {
    const m = this.mode();
    return m === 'statement' ? this.overlay().statementKeyOf(this.row()) : m === 'ledger' ? this.overlay().ledgerKeyOf(this.row()) : null;
  });
  readonly canMatch = computed(() => {
    const k = this.key();
    const m = this.mode();
    return !!k && m !== 'matched' && this.overlay().canStartFrom(m, k);
  });

  /** This fee group in the second Create entry flow (null when there is no such flow, e.g. the user may not create entries). */
  readonly feeView = computed<ViewRow<FeeRow> | null>(() => {
    const g = this.group();
    const flow = this.overlay().feeFlow;
    return g?.origin === 'fee' && flow ? flow.view().find(v => v.row.groupId === g.id) ?? null : null;
  });
  feeBusy(): boolean { return !!this.overlay().feeFlow?.busy(); }

  money(minor: number): number { return fromMinor(minor, this.overlay().afterDecimal); }

  /** i18n key naming a side: "Statement Credit", "Ledger Debit"... */
  sideKey(owner: 'statement' | 'ledger', side: Side | null): string {
    return side === null ? 'BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.STATEMENT_NONE'
      : `BANKING_OVERVIEW.MATCH_OVERLAY.SIDE.${owner.toUpperCase()}_${side.toUpperCase()}`;
  }

  async match(): Promise<void> {
    const anchor = this.key();
    if (!anchor) return;
    await import('../match-picker-dialog/match-picker-dialog.component').then(({ MatchPickerDialogComponent }) => {
      this.modal.open<any, MatchPickerData, boolean>(MatchPickerDialogComponent, {
        size: 'lg', closeOnBackdrop: false,
        data: { overlay: this.overlay(), pick: this.mode() === 'statement' ? 'ledger' : 'statement', anchor },
      });
    });
  }

  unmatch(id: string): void { this.overlay().unmatch(id); }

  /** Only ever from the button: it opens the existing Create entry dialog, which has its own confirmation. */
  async createFee(v: ViewRow<FeeRow>): Promise<void> { await this.overlay().feeFlow?.createOne(v); }
  async checkFee(v: ViewRow<FeeRow>): Promise<void> { await this.overlay().feeFlow?.check(v); }
}
