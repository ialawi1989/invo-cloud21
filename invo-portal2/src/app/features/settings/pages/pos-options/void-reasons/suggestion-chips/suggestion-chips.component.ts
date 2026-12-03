import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** One-click suggestions: each chip adds that text as a new reason. Presentational only; the parent decides what happens on pick. */
@Component({
  selector: 'app-suggestion-chips',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './suggestion-chips.component.html',
  styleUrl: './suggestion-chips.component.scss',
})
export class SuggestionChipsComponent {
  suggestions = input<readonly string[]>([]);
  label = input('');
  disabled = input(false);
  pick = output<string>();
}
