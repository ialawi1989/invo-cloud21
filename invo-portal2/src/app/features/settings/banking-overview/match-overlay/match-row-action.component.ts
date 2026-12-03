import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';
import { ModalService } from '@shared/modal/modal.service';

import type { ViewRow } from '../create-entry/create-entry-flow';
import { CsvRow, MatchedPair, ReconciliationResult, Side } from './match-overlay.types';
import { MatchOverlay } from './match-overlay';
import type { FeeRow } from './match-overlay.fee';
import { fromMinor } from './match-overlay.money';
import { MatchPickerData } from './match-picker-dialog.component';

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
  template: `
    @if (info(); as i) {
      @if (!i.idle) {
        <span class="mra">
          @if (mode() === 'matched') {
            @if (group(); as g) {
              @if (g.origin === 'manual') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.BADGE_MANUAL' | translate }}</span> }
              @if (g.origin === 'suggestion') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SUGGEST.BADGE' | translate }}</span> }
              @if (g.origin === 'fee') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.BADGE_FEE' | translate }}</span> }
              @if (g.shape === '1:n') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SHAPE_ONE_TO_MANY' | translate }} {{ g.ledger.length | mynumber:0 }}</span> }
              @if (g.shape === 'n:1') { <span class="mra-badge">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SHAPE_MANY_TO_ONE' | translate }} {{ g.statement.length | mynumber:0 }}</span> }
              @if (g.sideMismatch) { <span class="mra-badge mra-badge--bad">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.SIDES_DIFFER' | translate }}</span> }
              @if (g.taggedElsewhere) { <span class="mra-badge mra-badge--bad">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.TAGGED' | translate }}</span> }
              @if (g.difference !== 0) {
                <span class="mra-diff">
                  @if (multi()) { {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.DIFF_GROUP' | translate }} }
                  {{ sideKey('statement', g.statementSide) | translate }} {{ money(g.statementTotal) | mycurrency }} /
                  {{ sideKey('ledger', g.ledgerSide) | translate }} {{ money(g.ledgerTotal) | mycurrency }},
                  {{ 'BANKING_OVERVIEW.MATCH_OVERLAY.DIFF_WORD' | translate }} {{ money(absDifference()) | mycurrency }}
                </span>
              }
              @if (g.origin === 'fee') {
                @if (feeView(); as v) {
                  @if (v.state?.kind === 'created') {
                    <span class="mra-badge mra-badge--ok">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.FEE_BOOKED' | translate }}</span>
                  } @else if (v.state?.kind === 'not-found') {
                    <span class="mra-badge mra-badge--ok">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.FEE_CREATED_NOT_FOUND' | translate }}</span>
                  } @else if (v.state?.kind === 'unknown') {
                    <span class="mra-badge mra-badge--bad">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.FEE_UNKNOWN' | translate }}</span>
                    <button type="button" class="mra-btn" [disabled]="feeBusy()" (click)="checkFee(v)">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.CHECK_FEE' | translate }}</button>
                  } @else if (v.canCreate) {
                    <button type="button" class="mra-btn" [disabled]="feeBusy()" (click)="createFee(v)">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.CREATE_FEE' | translate }}</button>
                  }
                }
              }
              <button type="button" class="mra-btn" (click)="unmatch(g.id)">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.UNMATCH' | translate }}</button>
            }
          } @else if (canMatch()) {
            <button type="button" class="mra-btn" (click)="match()">{{ 'BANKING_OVERVIEW.MATCH_OVERLAY.MATCH' | translate }}</button>
          }
        </span>
      }
    }
  `,
  styles: [`
    .mra { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; }
    .mra-badge { font-size: 11px; padding: 1px 6px; border: 1px solid var(--ui-line); border-radius: 6px; color: var(--ui-muted); white-space: nowrap; }
    .mra-badge--bad { color: var(--ui-red-text); border-color: var(--ui-red-text); }
    .mra-badge--ok { color: var(--ui-text); }
    .mra-diff { font-size: 11px; color: var(--ui-red-text); }
    .mra-btn { font-size: 12px; padding: 3px 10px; border: 1px solid var(--ui-line); border-radius: 6px; background: var(--ui-surface-1); color: inherit; cursor: pointer; }
    .mra-btn:disabled { opacity: .5; cursor: not-allowed; }
  `],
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
    await import('./match-picker-dialog.component').then(({ MatchPickerDialogComponent }) => {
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
