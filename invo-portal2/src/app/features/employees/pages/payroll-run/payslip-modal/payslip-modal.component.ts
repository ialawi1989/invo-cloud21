import { Component, ViewEncapsulation, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import type { ModalRef } from '@shared/modal/services/modal.service';

import { PayrollLine } from '../../../services/payroll-run.service';

export interface PayslipData {
  line: PayrollLine;
  /** `2026-11-01 → 2026-11-30`. */
  period: string;
  /** `Draft` or `Finalized`: a draft payslip can still change. */
  status: string;
}

interface Row { labelKey: string; amount: number }

/**
 * One employee's payslip for one run: what was earned, what was taken off and the net, in the order a person reads a payslip.
 * It is drawn from the run line the page already holds, so it can never disagree with the run's own totals. Print uses the
 * browser's print of this sheet only.
 */
@Component({
  selector: 'app-payslip-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe, ModalHeaderComponent, ModalFooterComponent],
  encapsulation: ViewEncapsulation.None,
  templateUrl: './payslip-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './payslip-modal.component.scss',
})
export class PayslipModalComponent {
  readonly data = inject<PayslipData>(MODAL_DATA);
  readonly ref = inject<ModalRef<void>>(MODAL_REF);

  readonly res = computed(() => this.data.line.result);

  /** Basic always; the other earnings only when there is something in them. */
  readonly earnings = computed<Row[]>(() => {
    const r = this.res();
    const rows: Row[] = [{ labelKey: 'COL_BASIC', amount: r.basicSalary }];
    if (r.allowances) rows.push({ labelKey: 'COL_ALLOW', amount: r.allowances });
    if (r.overtimePay) rows.push({ labelKey: 'PAYSLIP_OVERTIME_PAY', amount: r.overtimePay });
    if (r.bonus) rows.push({ labelKey: 'COL_BONUS', amount: r.bonus });
    return rows;
  });

  readonly deductions = computed<Row[]>(() => {
    const r = this.res();
    const rows: Row[] = [];
    const absence = (r.absenceDeduction || 0) + (r.prorationDeduction || 0);
    if (absence) rows.push({ labelKey: 'COL_ABSENCE_DED', amount: absence });
    if (r.recurringDeductions) rows.push({ labelKey: 'COL_RECURRING', amount: r.recurringDeductions });
    if (r.loanDeduction) rows.push({ labelKey: 'COL_LOAN', amount: r.loanDeduction });
    if (r.gosiEmployee) rows.push({ labelKey: 'COL_GOSI', amount: r.gosiEmployee });
    if (r.otherDeductions) rows.push({ labelKey: 'COL_OTHER', amount: r.otherDeductions });
    return rows;
  });

  print(): void { window.print(); }
}
