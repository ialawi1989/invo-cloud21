import { Component, computed, inject, input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';

import { ManualAdjustment, isUnitCost } from '../../models/manual-adjustment.model';

/** The manual adjustment document (legacy `manual-adjustment-paper`): who made it, the branch and the products with before / after. */
@Component({
  selector: 'app-manual-adjustment-paper',
  standalone: true,
  imports: [CommonModule, TranslateModule, MynumberPipe],
  templateUrl: './manual-adjustment-paper.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './manual-adjustment-paper.component.scss',
})
export class ManualAdjustmentPaperComponent {
  private company = inject(CompanyService);

  adjustment = input.required<ManualAdjustment>();

  isCost = computed(() => isUnitCost(this.adjustment().adjustmentType));
  companyName = computed(() => this.company.currentCompany()?.name ?? '');
  logo = computed(() => {
    const c: any = this.company.currentCompany();
    return c?.mediaUrl?.defaultUrl || c?.logoUrl || c?.logo || '';
  });
}
