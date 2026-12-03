import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';

/**
 * Step-by-step guide for connecting Google Analytics 4 + Search Console,
 * covering both the shared-subdomain and custom-domain cases. Linked from
 * the GA4 and GSC plugin forms. Read-only — no save.
 */
@Component({
  selector: 'app-plugin-google-setup-guide',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss', './google-setup-guide.component.local.scss'],
  templateUrl: './google-setup-guide.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class GoogleSetupGuideComponent {
  private translate = inject(TranslateService);
  private router = inject(Router);

  breadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: this.translate.instant('SETTINGS.TITLE'), routerLink: '/settings' },
    { label: this.translate.instant('PLUGINS.LIST.TITLE'), routerLink: '/settings/plugins' },
    { label: this.translate.instant('PLUGINS.GUIDE.TITLE') },
  ]);
}
