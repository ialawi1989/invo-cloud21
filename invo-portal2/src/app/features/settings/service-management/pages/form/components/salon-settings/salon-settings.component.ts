import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { BranchServiceModel } from '../../../../services/service.types';

/** Per-branch settings for `type === 'Salon'`. Minimal — just the
 *  shared Enable toggle (no surcharge / price-label inputs). */
@Component({
  selector: 'app-salon-settings',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './salon-settings.component.html',
  styleUrl: '../branch-settings.shared.scss',
})
export class SalonSettingsComponent {
  @Input({ required: true }) branch!: BranchServiceModel;
  @Output() branchUpdate = new EventEmitter<BranchServiceModel>();

  patchSetting(key: string, value: unknown): void {
    this.branchUpdate.emit({
      ...this.branch,
      setting: { ...this.branch.setting, [key]: value },
    });
  }
}
