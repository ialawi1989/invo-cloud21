import { FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective, FormActionSplitDirective } from '@shared/components/form-actions/form-actions.component';
import { FormSplitComponent } from '@shared/components/form-actions/form-split/form-split.component';
import { TooltipDirective } from '@shared/directives/tooltip.directive';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import '../../../features/account/account-i18n';
import { ChangeDetectionStrategy, Component, ViewEncapsulation, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';

/**
 * Page template of every sales / purchase document form: header (breadcrumbs + title), the
 * form sections (projected), and the sticky save bar — Save as Draft, the split Save button
 * with its extra actions, Cancel, View, and the running total. It also owns the shared `df-*`
 * card / field / button styles the sections use, so every document form looks the same.
 *
 * Extra bar content (e.g. "Make Recurring") goes in an element with the `footerExtra` attribute.
 */
@Component({
  selector: 'app-doc-form-shell',
  standalone: true,
  imports: [FormActionsComponent, FormActionPrimaryDirective, FormActionSecondaryDirective, FormActionSplitDirective, FormSplitComponent, TooltipDirective, PageHeaderComponent, TranslateModule, MycurrencyPipe, DropdownMenuBtnComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './doc-form-shell.component.scss',
  templateUrl: './doc-form-shell.component.html',
})
export class DocFormShellComponent {
  title = input<string>('');
  breadcrumbs = input<BreadcrumbItem[]>([]);
  canDraft = input<boolean>(true);
  submitting = input<boolean>(false);
  /** Form incomplete: Save / Save as draft stay disabled until it is. */
  saveDisabled = input<boolean>(false);
  /** Why Save is disabled (the missing required fields), shown as a tooltip on the disabled button. */
  saveDisabledReason = input<string>('');
  draftDisabledReason = input<string>('');
  draftDisabled = input<boolean>(false);
  showView = input<boolean>(false);
  draftLabel = input<string>('');
  saveLabel = input<string>('');
  saveMenu = input<DropdownMenuBtnItem[]>([]);
  /** Document-level "Actions" dropdown (clone, credit note, delete…) beside Cancel / View; hidden when empty. */
  actionsMenu = input<DropdownMenuBtnItem[]>([]);
  total = input<number>(0);
  totalQty = input<number>(0);

  draft = output<void>();
  save = output<void>();
  cancel = output<void>();
  view = output<void>();
}
