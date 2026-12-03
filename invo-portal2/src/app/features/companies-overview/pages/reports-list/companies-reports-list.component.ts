import { Component, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

/** The Companies Overview reports index (`/companies-overview/reports`): one card per report. */
@Component({
  selector: 'app-companies-reports-list',
  standalone: true,
  imports: [RouterLink, TranslateModule],
  templateUrl: './companies-reports-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './companies-reports-list.component.scss',
})
export class CompaniesReportsListComponent {
  readonly reports = [
    { link: '/companies-overview/reports/companies-sales', title: 'COMPANIES_OVERVIEW.REPORT_SALES', desc: 'COMPANIES_OVERVIEW.REPORT_SALES_DESC',
      icon: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>' },
    { link: '/companies-overview/reports/companies-payments', title: 'COMPANIES_OVERVIEW.REPORT_PAYMENTS', desc: 'COMPANIES_OVERVIEW.REPORT_PAYMENTS_DESC',
      icon: '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>' },
  ];
}
