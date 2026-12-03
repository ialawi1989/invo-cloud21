import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { CompanyService } from '@core/auth/services/company.service';

/**
 * Shell of the company-group area (`/companies-overview`). Deliberately NOT the portal's main layout: no sidebar and no
 * portal top bar — just a slim bar with a way back to the portal, the area's title and the company the group is viewed from.
 */
@Component({
  selector: 'app-companies-overview-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslateModule],
  templateUrl: './companies-overview-layout.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './companies-overview-layout.component.scss',
})
export class CompaniesOverviewLayoutComponent {
  company = inject(CompanyService);
}
