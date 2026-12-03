import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TabType } from '../models/tab-builder.types';

/**
 * Inline SVG mark for a `TabType`. Matches the lucide-equivalent icons used
 * in the React reference (List / Car / FileText / HelpCircle / Code / Table).
 */
@Component({
  selector: 'app-tab-type-icon',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tab-type-icon.component.html',
  styleUrl: './tab-type-icon.component.scss',
})
export class TabTypeIconComponent {
  type = input.required<TabType>();
  size = input<number>(16);
}
