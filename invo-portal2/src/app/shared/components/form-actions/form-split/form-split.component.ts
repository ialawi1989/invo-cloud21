import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, computed, inject, input, output, signal, viewChild,
} from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { TooltipDirective } from '@shared/directives/tooltip.directive';
import type { DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';

/**
 * The primary action of a form with extra ways to save ("Save and Send" | ▾ Save and Print, Save and Share …).
 * Project it into `<app-form-actions>`; the label text is the content.
 *
 * ```html
 * <app-form-split formActionSplit [items]="saveMenu()" [disabled]="submitting()" (action)="save()">
 *   Save and Send
 * </app-form-split>
 * ```
 *
 * One pill, one radius: [ label | divider | chevron ], in DOM order, so right-to-left mirrors by itself (logical
 * properties only). Clicking the label runs `action`; clicking the chevron only opens the menu (each segment has its
 * own accessible name). The menu opens below the pill (above it on phones, where the pill sits in the bottom bar),
 * aligned to the inline-end edge and at least as wide as the pill. With no `items` it is a plain primary button.
 *
 * Keyboard: Enter / Space / ArrowDown on the chevron open the menu, arrows move, Home / End jump, Esc closes and
 * returns focus to the chevron, Tab closes.
 */
@Component({
  selector: 'app-form-split',
  standalone: true,
  imports: [TranslateModule, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'fa-split', '[class.fs--open]': 'open()', '[class.fs--disabled]': 'disabled()' },
  templateUrl: './form-split.component.html',
  styleUrl: './form-split.component.scss',
})
export class FormSplitComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pill = viewChild<ElementRef<HTMLElement>>('pill');
  private readonly chev = viewChild<ElementRef<HTMLElement>>('chev');

  /** The extra ways to save; none = a plain primary button. */
  readonly items = input<DropdownMenuBtnItem[]>([]);
  readonly disabled = input(false);
  /** Why it is disabled (shown as a tooltip on the disabled pill). */
  readonly disabledReason = input<string>('');
  /** Accessible name of the label segment (defaults to its text) and of the chevron segment ("More save options"). */
  readonly actionLabel = input<string>('');
  readonly moreLabel = input<string>('');
  /** Runs the primary action. */
  readonly action = output<void>();

  protected readonly open = signal(false);
  protected readonly phone = signal(false);
  /** The chevron points down in the header and up in the phone bar (where the menu opens upward); it flips while open. */
  protected readonly iconUp = computed(() => this.phone());

  constructor() {
    if (typeof matchMedia === 'function') {
      const mq = matchMedia('(max-width: 639px)');
      this.phone.set(mq.matches);
      const on = (e: MediaQueryListEvent) => this.phone.set(e.matches);
      mq.addEventListener('change', on);
      this.destroyRef.onDestroy(() => mq.removeEventListener('change', on));
    }
  }

  protected toggle(e?: MouseEvent): void {
    if (this.open()) { this.close(); return; }
    this.open.set(true);
    // Opened from the keyboard (Enter / Space fire a click with no pointer): land on the first item.
    if (e && e.detail === 0) setTimeout(() => this.items_()[0]?.focus());
  }

  private openMenu(focusFirst: boolean): void {
    this.open.set(true);
    if (focusFirst) setTimeout(() => this.items_()[0]?.focus());
  }

  protected close(returnFocus = false): void {
    if (!this.open()) return;
    this.open.set(false);
    if (returnFocus) this.chev()?.nativeElement.focus();
  }

  protected pick(item: DropdownMenuBtnItem): void {
    this.close(true);
    item.click();
  }

  protected onChevKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.openMenu(true); }
  }

  protected onMenuKey(e: KeyboardEvent): void {
    const list = this.items_(); if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
    else if (e.key === 'Tab') this.close();
  }

  private items_(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.fs__item:not(:disabled)'));
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void { this.close(true); }

  @HostListener('window:resize')
  onViewportChange(): void { this.close(); }
}
