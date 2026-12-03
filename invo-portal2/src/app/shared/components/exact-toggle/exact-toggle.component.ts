import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Small swap button next to a rounded money figure (cost / total / profit)
 * that flips it to the exact, unrounded value and back. The parent owns the
 * boolean and passes it to `mycurrency:{ exact }`.
 */
@Component({
  selector: 'app-exact-toggle',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './exact-toggle.component.html',
  styleUrl: './exact-toggle.component.scss',
})
export class ExactToggleComponent {
  on = input<boolean>(false);
  toggle = output<void>();
}
