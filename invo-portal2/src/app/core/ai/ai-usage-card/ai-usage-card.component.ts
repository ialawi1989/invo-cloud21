import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { AiService } from '../services/ai.service';
import { AiUsageSummary } from '../models/ai.types';
import { limitsFor } from '../utils/ai-limits';

/**
 * Recorded AI usage of the company (Content AI writing + the dashboard assistant): today, this month and a per-model
 * breakdown. A model with listed free-plan limits shows how much of today's allowance is used.
 * Strings live in the Plugins namespace (`PLUGINS.AI.USAGE_*`), which the Content AI page loads.
 */
@Component({
  selector: 'app-ai-usage-card',
  standalone: true,
  imports: [DecimalPipe, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ai-usage-card.component.html',
  styleUrl: './ai-usage-card.component.scss',
})
export class AiUsageCardComponent implements OnInit {
  private ai = inject(AiService);

  /** The saved model, to mark its row. */
  readonly model = input<string>('');

  readonly usage = signal<AiUsageSummary | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);

  /** One row per model used this month; known models also carry today's share of the daily free limits. */
  readonly rows = computed(() => (this.usage()?.byModel ?? []).map(m => {
    const lim = limitsFor(m.model);
    const pct = (used: number, max: number | null | undefined) => (max ? Math.min(100, Math.round((used / max) * 100)) : null);
    return {
      ...m,
      rpd: lim?.rpd ?? null,
      tpd: lim?.tpd ?? null,
      reqPct: pct(m.today.requests, lim?.rpd),
      tokPct: pct(m.today.tokens, lim?.tpd),
    };
  }));

  ngOnInit(): void { void this.refresh(); }

  async refresh(): Promise<void> {
    this.loading.set(true);
    try {
      this.usage.set(await this.ai.getUsage());
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
