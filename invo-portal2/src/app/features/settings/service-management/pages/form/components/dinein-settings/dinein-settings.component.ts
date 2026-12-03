import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  computed,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';

import {
  BranchServiceModel,
  SurchargeOption,
  PriceLabelOption,
} from '../../../../services/service.types';

/**
 * Per-branch settings panel for `type === 'DineIn'`.
 *
 * The widest of the seven panels — surfaces Charge / Price dropdowns
 * plus four DineIn-specific toggles (table selection, single-ticket,
 * customer phone in reservation, enforce guest count) on top of the
 * shared Enable toggle.
 */
@Component({
  selector: 'app-dinein-settings',
  standalone: true,
  imports: [CommonModule, TranslateModule, SearchDropdownComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dinein-settings.component.html',
  styleUrl: '../branch-settings.shared.scss',
})
export class DineinSettingsComponent {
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
