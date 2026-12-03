import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';

import {
  BranchServiceModel,
  SurchargeOption,
  PriceLabelOption,
} from '../../../../services/service.types';

/** Per-branch settings for `type === 'Catering'`. Same shape as
 *  Delivery — `deliveryCharge` text input plus Charge / Price
 *  dropdowns and a `driverSelectsOrder` toggle.
 *
 *  Note: the legacy form had swapped labels for these dropdowns
 *  ("CHARGE" bound to `priceLabelId`, "PRICE" bound to `chargeId`).
 *  That appears to be a bug, so we wire them up correctly here —
 *  Charge → `chargeId`, Price → `priceLabelId`. */
@Component({
  selector: 'app-catering-settings',
  standalone: true,
  imports: [CommonModule, TranslateModule, SearchDropdownComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './catering-settings.component.html',
  styleUrl: '../branch-settings.shared.scss',
})
export class CateringSettingsComponent {
  @Input({ required: true }) branch!: BranchServiceModel;
  @Input() surcharges:  SurchargeOption[]  = [];
  @Input() priceLabels: PriceLabelOption[] = [];
  @Output() branchUpdate = new EventEmitter<BranchServiceModel>();

  optionDisplay = (o: { id: string; name: string } | null) => o?.name ?? '';
  optionCompare = (a: { id: string } | null, b: { id: string } | null) => (a?.id ?? '') === (b?.id ?? '');
  optionToValue = (o: { id: string } | null) => o?.id ?? '';
  selectedCharge = () => this.surcharges.find(s => s.id === this.branch.chargeId) ?? null;
  selectedPrice  = () => this.priceLabels.find(p => p.id === this.branch.priceLabelId) ?? null;

  setCharge(v: { id: string } | null): void {
    this.branchUpdate.emit({ ...this.branch, chargeId: v?.id ?? '' });
  }
  setPrice(v: { id: string } | null): void {
    this.branchUpdate.emit({ ...this.branch, priceLabelId: v?.id ?? '' });
  }
  patchSetting(key: string, value: unknown): void {
    this.branchUpdate.emit({
      ...this.branch,
      setting: { ...this.branch.setting, [key]: value },
    });
  }
}
