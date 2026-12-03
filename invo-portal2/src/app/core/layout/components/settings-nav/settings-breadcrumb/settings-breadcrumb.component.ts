import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { SettingsAccessService } from '../../../../../features/settings/services/settings-access.service';
import { SettingsModeService } from '../../../services/settings-mode.service';

/** "Settings / Group / Item" above the page title. "Settings" opens the grid, the group opens its first tile. */
@Component({
  selector: 'app-settings-breadcrumb',
  standalone: true,
  imports: [RouterModule, TranslateModule],
  templateUrl: './settings-breadcrumb.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './settings-breadcrumb.component.scss'
})
export class SettingsBreadcrumbComponent {
  readonly mode   = inject(SettingsModeService);
  private readonly access = inject(SettingsAccessService);

  readonly first = computed(() => {
    const g = this.mode.activeGroup();
    return g ? this.access.firstRoutable(g) : undefined;
  });
}
