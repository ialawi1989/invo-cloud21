import { Component, computed, inject, input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

import {
  CountLine, PhysicalCount, differenceOf, enteredOf, expectedOf, isBatchLine, isSerialLine, totalsOf,
} from '../../models/physical-count.model';

/**
 * The physical count document (legacy `physical-count-paper`): who counted, where and when, then every product with
 * what the system held, what was counted and the difference. Serial and batch products list their units underneath.
 * The system quantities and values only mean something once the count was calculated.
 */
@Component({
  selector: 'app-physical-count-paper',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe],
  templateUrl: './physical-count-paper.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './physical-count-paper.component.scss',
})
export class PhysicalCountPaperComponent {
  private company = inject(CompanyService);

  count = input.required<PhysicalCount>();

  lines = computed(() => this.count().lines.filter(l => !l.isDeleted));
  /** Before it is calculated a count only lists what was counted. */
  calculated = computed(() => this.count().status !== 'Open');
  totals = computed(() => totalsOf(this.count().lines));
  companyName = computed(() => this.company.currentCompany()?.name ?? '');
  logo = computed(() => {
    const c: any = this.company.currentCompany();
    return c?.mediaUrl?.defaultUrl || c?.logoUrl || c?.logo || '';
  });

  entered = (l: CountLine) => enteredOf(l);
  expected = (l: CountLine) => expectedOf(l);
  diff = (l: CountLine) => differenceOf(l);
  isBatch = isBatchLine;
  isSerial = isSerialLine;
}
