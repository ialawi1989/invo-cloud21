import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * The strip above the "Not in books" table: the "created: N" counter (the totals above the list never change) and the
 * bulk action for the ticked lines.
 */
@Component({
  selector: 'app-create-entry-bar',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './create-entry-bar.component.html',
  styleUrl: './create-entry-bar.component.scss',
})
export class CreateEntryBarComponent {
  created = input<number>(0);
  unknown = input<number>(0);
  selected = input<number>(0);
  busy = input<boolean>(false);
  /** Whether the user may create anything on this screen at all. */
  enabled = input<boolean>(true);
  createSelected = output<void>();

  visible = () => this.enabled();
}
