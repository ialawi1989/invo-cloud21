import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TooltipDirective } from '@shared/directives/tooltip.directive';

/** The "(?)" beside a heading or label whose meaning is not obvious: the explanation shows on hover or keyboard focus. */
@Component({
  selector: 'app-help-hint',
  imports: [TooltipDirective],
  templateUrl: './help-hint.component.html',
  styleUrl: './help-hint.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HelpHintComponent {
  /** The explanation, already translated. */
  text = input.required<string>();
}
