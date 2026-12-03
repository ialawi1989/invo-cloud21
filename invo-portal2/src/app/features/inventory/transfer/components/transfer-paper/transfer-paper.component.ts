import { Component, computed, inject, input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';

import { InventoryTransfer, lineTotal, lineUnitCost } from '../../models/inventory-transfer.model';

/**
 * The transfer document (legacy `inventory-transfer-paper`): who created / confirmed it, the branches, and the lines
 * with their batches / serials. Unit cost and totals only show with `inventoryTransferSecurity.actions.showProductCost`
 * (legacy gated the cost columns but showed the grand total regardless; here the total follows the same gate).
 */
@Component({
  selector: 'app-transfer-paper',
  standalone: true,
  imports: [CommonModule, TranslateModule, MycurrencyPipe],
  templateUrl: './transfer-paper.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './transfer-paper.component.scss',
})
export class TransferPaperComponent {
  private company = inject(CompanyService);
  private privileges = inject(PrivilegeService);

  transfer = input.required<InventoryTransfer>();

  readonly showCost = this.privileges.check('inventoryTransferSecurity.actions.showProductCost.access');

  companyName = computed(() => this.company.currentCompany()?.name ?? '');
  logo = computed(() => {
    const c: any = this.company.currentCompany();
    return c?.mediaUrl?.defaultUrl || c?.logoUrl || c?.logo || '';
  });

  total = lineTotal;
  unitCost = lineUnitCost;
  grandTotal = computed(() => this.transfer().lines.reduce((s, l) => s + lineTotal(l), 0));

  /** Batch / serial lines move what was picked, not the line's own qty. */
  qtyOf(l: InventoryTransfer['lines'][number]): number {
    if (l.batches.length) return l.batches.reduce((s, b) => s + (Number(b.qty) || 0), 0);
    if (l.serials.length) return l.serials.length;
    return l.qty;
  }
}
