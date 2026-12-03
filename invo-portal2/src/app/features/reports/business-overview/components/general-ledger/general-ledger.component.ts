import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { withTranslations } from '@core/i18n/with-translations';
import { findBoReport } from '../../config/business-overview.config';
import { BusinessOverviewService, StatementData } from '../../services/business-overview.service';
import { fillMissingColumns } from '../../shared/accounting.utils';
import { BoFilter } from '../../shared/bo-filter';
import { BoReportBase } from '../../shared/bo-report.base';
import { BoMatrixTableComponent } from '../bo-matrix-table/bo-matrix-table.component';
import { BoStateComponent } from '../bo-state/bo-state.component';

@Component({
  selector: 'app-bo-general-ledger',
  standalone: true,
  imports: [BoMatrixTableComponent, BoStateComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './general-ledger.component.html',
})
export class GeneralLedgerComponent extends BoReportBase<StatementData> {
  readonly cfg = findBoReport('general-ledger')!;
  private svc = inject(BusinessOverviewService);

  constructor() {
    super();
    withTranslations('settings/chart-of-accounts');
  }

  protected fetch(f: BoFilter): Promise<StatementData> { return this.svc.statement(this.cfg, f); }
  protected override afterLoad(d: StatementData): void { fillMissingColumns(d.records, d.columns, d.subColumns); }
}
