import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { SettingItem } from '../../../../../features/settings/utils/settings.catalog';
import { SettingsAccessService } from '../../../../../features/settings/services/settings-access.service';
import { SettingsModeService } from '../../../services/settings-mode.service';

/**
 * The settings sub-menu rail. Owned by the layout and rendered once, beside the router outlet — never inside a page.
 * Flat (no card): a hairline on its inner edge, a small muted group label, then the group's accessible tiles with the
 * current one highlighted. It collapses to a 56px strip (in memory only). On phones it becomes a horizontal strip.
 */
@Component({
  selector: 'app-settings-submenu',
  standalone: true,
  imports: [RouterModule, TranslateModule],
  templateUrl: './settings-submenu.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './settings-submenu.component.scss'
})
export class SettingsSubmenuComponent {
  readonly mode   = inject(SettingsModeService);
  readonly access = inject(SettingsAccessService);

  readonly items = computed<SettingItem[]>(() => {
    const g = this.mode.activeGroup();
    return g ? this.access.accessibleItems(g) : [];
  });
}
