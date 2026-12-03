import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

/**
 * Combined number-input chip + popover slider, used inside the
 * editor's `.re__figRow` rows. Renders a `.re__figTbNum` chip with
 * an absolutely-positioned popover slider that opens on chip focus.
 *
 * Self-contained: owns its own chip/slider chrome and reveal rule,
 * so it doesn't depend on the parent's `:host ::ng-deep` styles or
 * sibling-selector reach. The slider uses `position: absolute`
 * anchored to the chip's wrapper, which avoids the
 * `transform`-as-containing-block trap that breaks
 * `position: fixed` inside CDK overlays.
 *
 * Caller pattern:
 *   <div class="re__figRow">
 *     <label class="re__figTbLabel">Border width</label>
 *     <div class="re__figCtrl">
 *       <app-re-num-slider unit="px"
 *         [min]="0" [max]="32"
 *         [value]="btnBorderWidth()"
 *         (valueChange)="setBtnBorderWidth($event)"/>
 *     </div>
 *   </div>
 */
@Component({
  selector: 'app-re-num-slider',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './rich-num-slider.component.scss',
  templateUrl: './rich-num-slider.component.html',
})
export class RichNumSliderComponent {
  @Input() min   = 0;
  @Input() max   = 100;
  @Input() step  = 1;
  @Input() value = 0;
  @Input() unit  = '';
  @Input() label = '';
  @Output() valueChange = new EventEmitter<number>();

  onChange(v: number): void { this.valueChange.emit(Number(v)); }
}
