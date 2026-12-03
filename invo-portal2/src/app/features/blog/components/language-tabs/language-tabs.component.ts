import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { LanguageService } from '@core/i18n/language.service';

/**
 * Per-language tab strip with completion indicators.
 *
 * `active` is controlled. `completion` tells the strip which language slices
 * are valid (green check) vs missing required fields (yellow warning). The
 * caller owns the data model — this component only renders the chrome and
 * emits change events.
 */
@Component({
  selector: 'app-blog-language-tabs',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './language-tabs.component.html',
  styleUrl: './language-tabs.component.scss',
})
export class LanguageTabsComponent {
  private lang = inject(LanguageService);

  /** Languages currently activated (have a translations slice). */
  activeLangs  = input.required<string[]>();
  /** Languages the admin allows but haven't been activated yet. */
  addableLangs = input.required<string[]>();
  /** Currently selected tab. */
  active       = input.required<string>();
  /** Default-language code (rendered with a star). */
  defaultLang  = input.required<string>();
  /** Per-language completion status. */
  completion   = input<Record<string, 'complete' | 'partial' | 'empty'>>({});
  /** When true, the "Default" dropdown on the right is rendered. */
  showDefaultPicker = input<boolean>(true);
  showDefaultBadge  = input<boolean>(true);
  /** When true, non-default tabs can be removed via an "x". */
  canRemove   = input<boolean>(true);

  activeChange   = output<string>();
  addLang        = output<string>();
  removeLang     = output<string>();
  defaultChange  = output<string>();

  addOpen = signal(false);

  /** Map a language code to its native label using LanguageService. */
  labelFor(code: string): string {
    return this.lang.available.find(a => a.code === code)?.nativeLabel ?? code.toUpperCase();
  }

  pickAdd(code: string): void {
    this.addOpen.set(false);
    this.addLang.emit(code);
  }

  onDefaultChange(code: string): void {
    this.defaultChange.emit(code);
  }
}
