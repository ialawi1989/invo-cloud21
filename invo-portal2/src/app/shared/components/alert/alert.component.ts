import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type AlertVariant = 'warning' | 'info' | 'danger';

/**
 * <app-alert>
 * ───────────
 * Inline callout: icon, message and an optional action on the right.
 *
 *   <app-alert variant="warning">
 *     No leave entitlement is set…
 *     <button alertAction class="btn btn-default btn-sm">Set entitlement</button>
 *   </app-alert>
 *
 * The message is the default slot; the action is projected with `alertAction`.
 * The colour tokens live on `:host` so a re-theme touches one block.
 */
@Component({
  selector: 'app-alert',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': '"alert alert--" + variant()',
    '[attr.role]': 'variant() === "danger" ? "alert" : "status"',
  },
  templateUrl: './alert.component.html',
  styleUrl: './alert.component.scss',
})
export class AlertComponent {
  readonly variant = input<AlertVariant>('warning');
}
