import {
  ChangeDetectionStrategy, Component, computed, inject, signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import {
  BranchSettingsService,
  BranchSummary,
} from '../../../settings/services/branch-settings.service';
import { WidgetFrameComponent } from '../../components/widget-frame/widget-frame.component';

/** A branch row with its resolved subscription status. */
interface BranchSubRow {
  id: string;
  name: string;
  endDate: string | null;
  /** Days until the subscription ends (negative = already expired). null = no end date. */
  daysLeft: number | null;
  status: 'active' | 'expiring' | 'expired' | 'none';
}

/**
 * Super-admin only: company & subscriptions overview.
 * ───────────────────────────────────────────────────
 * Surfaces the tenant-level details a super admin cares about that regular
 * roles never see — company identity plus each branch's subscription window
 * with an expiring/expired badge. Data is company-wide, so it ignores the
 * dashboard date filter (`scope: 'global'` in the registry).
 *
 * Gated in the registry via `superAdminOnly: true` — the dashboard only offers
 * and renders it when the viewer is a super admin.
 */
@Component({
  selector: 'app-admin-overview-widget',
  standalone: true,
  imports: [CommonModule, TranslateModule, WidgetFrameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-overview.component.html',
  styleUrl: './admin-overview.component.scss',
})
export class AdminOverviewWidgetComponent {
  private company  = inject(CompanyService);
  private branches = inject(BranchSettingsService);

  // Accepted to match the widget contract; company data is global so unused.
  readonly title = signal<string>('DASHBOARD.W.COMPANY_OVERVIEW');
  setTitle(t: string) { this.title.set(t); }

  readonly rows    = signal<BranchSubRow[]>([]);
  readonly loading = signal(true);
  readonly failed  = signal(false);
  readonly isEmpty = computed(() => this.rows().length === 0);

  readonly companyName = computed(() => this.company.currentCompanyName());
  readonly logo = computed<string>(() => {
    const s: any = this.company.settings();
    return s?.logo || s?.companyLogo || s?.image || '';
  });
  readonly initial = computed(() => (this.companyName() || '?').charAt(0).toUpperCase());

  readonly expiringCount = computed(() => this.rows().filter(r => r.status === 'expiring').length);
  readonly expiredCount  = computed(() => this.rows().filter(r => r.status === 'expired').length);

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.failed.set(false);
    try {
      const res = await this.branches.getList({ page: 1, limit: 1000, searchTerm: '' });
      this.rows.set(res.list.map((b) => this.toRow(b)));
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private toRow(b: BranchSummary): BranchSubRow {
    const end = b.endSubscriptionDate ?? null;
    let daysLeft: number | null = null;
    let status: BranchSubRow['status'] = 'none';
    if (end) {
      const ms = new Date(end).getTime() - Date.now();
      daysLeft = Math.ceil(ms / 86_400_000);
      status = daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring' : 'active';
    }
    return { id: b.id, name: b.name, endDate: end, daysLeft, status };
  }
}
