import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';

/**
 * Step-by-step guide for connecting the Marketing Tools plugins — Google Tag
 * (Tag Manager / gtag) and Facebook (Meta) Pixel. Linked from both forms.
 * Read-only — no save. Mirrors the Google Analytics setup guide.
 */
@Component({
  selector: 'app-plugin-marketing-setup-guide',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss', './marketing-setup-guide.component.local.scss'],
  templateUrl: './marketing-setup-guide.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class MarketingSetupGuideComponent {
  private translate = inject(TranslateService);

  breadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: this.translate.instant('SETTINGS.TITLE'), routerLink: '/settings' },
    { label: this.translate.instant('PLUGINS.LIST.TITLE'), routerLink: '/settings/plugins' },
    { label: this.translate.instant('PLUGINS.MKTGUIDE.TITLE') },
  ]);
}
