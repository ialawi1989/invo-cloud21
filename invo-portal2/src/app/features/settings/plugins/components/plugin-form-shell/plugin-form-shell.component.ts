import { FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective } from '@shared/components/form-actions/form-actions.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { LoadingOverlayComponent } from '@shared/components/spinner/loading-overlay/loading-overlay.component';

/**
 * Shared chrome for a single-plugin configuration page.
 *
 * Wraps the repeated header (breadcrumbs + logo + title + intro), the
 * card body (projected fields), and the sticky Save/Back footer every
 * plugin form needs. Forms project their fields as default content and
 * own their own state — the shell only renders frame + emits `save`.
 */
@Component({
  selector: 'app-plugin-form-shell',
  standalone: true,
  imports: [FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective, PageHeaderComponent, 
    CommonModule,
    RouterModule,
    TranslateModule,
    LoadingOverlayComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plugin-form-shell.component.html',
  styleUrl: './plugin-form-shell.component.scss',
})
export class PluginFormShellComponent {
  @Input() title = '';
  @Input() intro = '';
  @Input() logo = '';
  @Input() breadcrumbs: BreadcrumbItem[] | null = null;
  @Input() loading = false;
  @Input() saving = false;
  @Input() canSave = true;
  @Input() showFooter = true;

  @Output() save = new EventEmitter<void>();
  @Output() back = new EventEmitter<void>();
}
