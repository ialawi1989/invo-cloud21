import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { AuthService } from '@core/auth/services/auth.service';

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
  templateUrl: './pending-acknowledgements.component.html',
  styleUrl: './pending-acknowledgements.component.scss',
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
