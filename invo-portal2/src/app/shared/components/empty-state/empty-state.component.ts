import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The illustration shown for the section the empty state belongs to. */
export type EmptyStateIcon =
  | 'document' | 'box' | 'star' | 'book' | 'shield' | 'calendar' | 'wallet' | 'list'
  | 'search' | 'users' | 'receipt' | 'tag' | 'cart' | 'truck' | 'package' | 'error';

/**
 * <app-empty-state>
 * ─────────────────
 * The one "no data" / "could not load" message of the app: a soft illustration (picked by `icon`, so each section
 * shows its own), a bold headline, a one-line body and an optional action row.
 *
 *   <app-empty-state icon="package" [title]="…" [body]="…">
 *     <button class="btn btn-primary">Add item</button>
 *   </app-empty-state>
 *
 * Pick the illustration by section: `document` (documents/templates), `box` / `package` (products, items, stock),
 * `users` (customers/employees/suppliers), `receipt` (invoices/bills), `wallet` (payments/accounts), `calendar`
 * (appointments/schedule), `tag` (discounts/labels), `cart` (orders), `truck` (shipping), `shield` (security),
 * `star` (reviews/performance), `book` (catalogs/knowledge), `search` (no results), `error` (failed to load),
 * `list` (anything else). `tone="error"` tints it red; `icon="error"` implies it.
 * Any projected content is the action row.
 */
@Component({
  selector: 'app-empty-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './empty-state.component.html',
  styleUrl: './empty-state.component.scss',
})
export class EmptyStateComponent {
  readonly icon = input<EmptyStateIcon>('list');
  readonly title = input.required<string>();
  readonly body = input<string>('');
  /** `error` tints the illustration and headline red (a failed load, as opposed to "nothing here yet"). */
  readonly tone = input<'neutral' | 'error'>('neutral');

  isError(): boolean { return this.tone() === 'error' || this.icon() === 'error'; }
}
