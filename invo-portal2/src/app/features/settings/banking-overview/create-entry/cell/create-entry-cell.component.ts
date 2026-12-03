import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { LineState } from '../models/create-entry.types';

/**
 * The action cell of a "Not in books" row, shared by the reconciliation modal and the file page:
 *   - nothing sent yet      → the "Create entry" button;
 *   - created               → a "Created" badge (no button);
 *   - created, not found    → a warning badge with the returned id (no button: it exists, never create it again);
 *   - unknown               → a warning badge and "Check ledger" (no create until the user has checked).
 */
@Component({
  selector: 'app-create-entry-cell',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './create-entry-cell.component.html',
  styleUrl: './create-entry-cell.component.scss',
})
export class CreateEntryCellComponent {
  state = input<LineState | null>(null);
  canCreate = input<boolean>(false);
  busy = input<boolean>(false);
  create = output<void>();
  check = output<void>();

  readonly returnedId = computed(() => {
    const s = this.state();
    return s?.kind === 'not-found' ? s.id : '';
  });
}
