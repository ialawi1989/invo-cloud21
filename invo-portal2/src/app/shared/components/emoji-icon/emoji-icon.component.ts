import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { emojiIconFor } from './utils/emoji-icon-set';

/**
 * <app-emoji-icon [value]="doc.icon"/> renders the SVG for a persisted emoji
 * value (see emoji-icon-set.ts). Sized by font-size, coloured by `color`.
 */
@Component({
  selector: 'app-emoji-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './emoji-icon.component.html',
  styleUrl: './emoji-icon.component.scss',
})
export class EmojiIconComponent {
  readonly value = input<string | null | undefined>('');
  readonly paths = computed(() => emojiIconFor(this.value()).paths);
}
