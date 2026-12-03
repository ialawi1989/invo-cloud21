import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

/**
 * Shown when the company's plan lacks a feature (`planFeatureGuard`). The plan is managed by INVO,
 * not by the company's administrator, so the page only says so and offers the way back.
 * Router state: `{ feature, attemptedUrl }`.
 */
@Component({
  selector: 'app-feature-unavailable',
  standalone: true,
  imports: [RouterModule, TranslateModule],
  templateUrl: './feature-unavailable.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './feature-unavailable.component.scss',
})
export class FeatureUnavailableComponent {
  private translate = inject(TranslateService);
  private readonly st: { feature?: string } = (history.state ?? {}) as any;

  /** "promotions.customer_tiers" → "Customer Tiers"; a generic word when unknown. */
  pageLabel = computed<string>(() => {
    const words = ((this.st.feature ?? '').split('.').pop() ?? '').replace(/[-_]/g, ' ').trim();
    return words ? words.replace(/\b\w/g, c => c.toUpperCase()) : this.translate.instant('ERRORS.FORBIDDEN_PAGE');
  });
}
