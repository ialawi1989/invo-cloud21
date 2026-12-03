import '../../account-i18n';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { DocAttachment, DocAttachmentsComponent } from '../doc-attachments/doc-attachments.component';

/**
 * The "Attachments" card every document form shares (amber upload badge + title + the attach control),
 * as laid out in the invoice form. Drop it next to the party card inside a two-column row.
 */
@Component({
  selector: 'app-doc-attachments-card',
  standalone: true,
  imports: [TranslateModule, DocAttachmentsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-attachments-card.component.html',
  styleUrl: './doc-attachments-card.component.scss',
})
export class DocAttachmentsCardComponent {
  attachments = input<DocAttachment[]>([]);
  changed = output<DocAttachment[]>();
}
