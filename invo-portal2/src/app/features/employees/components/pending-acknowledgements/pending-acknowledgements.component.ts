import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { AuthService } from '@core/auth/auth.service';

import { HR_ASSETS, hrModuleEnabled } from '../../employee-feature-flags';
import { AssetAssignment, EmployeeAssetService } from '../../services/employee-asset.service';

/** The assignments still waiting for this person's signature. Pure, so it is testable on its own. */
export function pendingSignatures(rows: AssetAssignment[]): AssetAssignment[] {
  return rows.filter(r => r.ackStatus === 'Pending');
}

/**
 * "Assets waiting for your signature", on the employee's own account.
 *
 * An ordinary employee cannot open the profile form, so this is where they find
 * the acknowledgement they are asked to sign. It reads the person's OWN assets
 * (the server lets anyone read their own, no grant needed), shows nothing when
 * there are none pending, and never blocks the page if the request fails.
 */
@Component({
  selector: 'app-pending-acknowledgements',
  standalone: true,
  imports: [RouterLink, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length) {
      <section class="pending" aria-labelledby="pending-ack-title">
        <h2 id="pending-ack-title" class="pending__title">{{ 'EMPLOYEES.ASSETS.ACK.PENDING_TITLE' | translate }}</h2>
        <ul class="pending__list">
          @for (a of items(); track a.id) {
            <li class="pending__item">
              <span class="pending__name">{{ a.assetTag }} - {{ a.description }}</span>
              <a class="btn btn-primary btn-sm" [routerLink]="['/employees', 'acknowledgements', a.id]">
                {{ 'EMPLOYEES.ASSETS.ACK.SIGN_NOW' | translate }}
              </a>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: [`
    :host { display: block; }
    .pending { background: var(--ui-surface); border: 1px solid var(--ui-line); border-radius: 12px; padding: var(--space-4, 16px); margin-block-end: var(--space-4, 16px); }
    .pending__title { margin: 0 0 var(--space-2, 8px); font-size: 14px; font-weight: 600; }
    .pending__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2, 8px); }
    .pending__item { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3, 12px); }
    .pending__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
  `],
})
export class PendingAcknowledgementsComponent {
  private readonly assets = inject(EmployeeAssetService);
  private readonly auth = inject(AuthService);
  private readonly flag = hrModuleEnabled(HR_ASSETS);

  private readonly rows = signal<AssetAssignment[]>([]);
  readonly items = computed(() => (this.flag() ? pendingSignatures(this.rows()) : []));

  constructor() {
    const id = (this.auth.currentEmployee as any)?.id;
    if (!id) return;
    // A failed read must never take the account page down with it.
    this.assets.list(String(id)).then(r => this.rows.set(r)).catch(() => this.rows.set([]));
  }
}
