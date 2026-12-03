import {
  ChangeDetectionStrategy, Component, DestroyRef, Directive, ElementRef, HostListener, computed, contentChildren, effect, inject, signal, viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Markers for the buttons placed inside `<app-form-actions>`. The page keeps its own buttons, handlers, disabled and
 * loading state exactly as they were; the markers only say where a button goes:
 *
 *   formActionExtra      a page-specific action (tour, History, Print, Options…) — before Cancel
 *   formActionSecondary  Cancel, Back, Save as draft … — outlined, before the primary
 *   formActionOverflow   rarely used extras ("Reset all to defaults") — inside the "…" menu
 *   formActionPrimary    the ONE primary action (Save) — filled, always last
 *   formActionSplit      a primary with a caret menu beside it (wrapper around the primary button + its caret)
 *
 * The look of all of them is owned by `app-form-actions`, so every form's actions are identical.
 */
@Directive({ selector: '[formActionPrimary]', standalone: true, host: { class: 'fa-btn fa-btn--primary' } })
export class FormActionPrimaryDirective {}

@Directive({ selector: '[formActionSecondary]', standalone: true, host: { class: 'fa-btn fa-btn--secondary' } })
export class FormActionSecondaryDirective {}

/** Marks the split primary (`<app-form-split>`): it takes its slot in the row / bottom bar. */
@Directive({ selector: '[formActionSplit]', standalone: true, host: { class: 'fa-split' } })
export class FormActionSplitDirective {}

/** A page-specific action (tour, History, Print…): inline before Cancel on wide screens, inside the "⋮" menu on phones. */
@Directive({ selector: '[formActionExtra]', standalone: true, host: { class: 'fa-extra' } })
export class FormActionExtraDirective {}

@Directive({ selector: '[formActionOverflow]', standalone: true, host: { class: 'fa-menu-item', role: 'menuitem' } })
export class FormActionOverflowDirective {}

/** Phones only (< 640px): the actions become one fixed bottom bar instead of a row in the header. */
const PHONE_QUERY = '(max-width: 639px)';

/**
 * The actions of a form page, shown at the END of the page header (project it into `<app-page-header>`'s
 * `pageActions` slot). Order, whatever order the page writes them in: page-specific actions, secondary actions, the "…"
 * menu, then the single primary action. When the header scrolls out of view the header turns them into a slim bar under
 * the top bar — the same elements, so focus order and behaviour never change.
 *
 * On phones (< 640px) the same elements are laid out as a fixed bottom bar: a round "⋮" button at the inline start that
 * opens a menu holding every secondary action (page-specific first, then Cancel), and the primary action filling the
 * rest of the row as a tall pill. The bar publishes its height as `--mobile-action-bar-h` (safe area included) so the
 * page frame can reserve room for it, and lifts itself above the on-screen keyboard.
 *
 * ```html
 * <app-page-header [title]="…" [trail]="…">
 *   <app-form-actions pageActions>
 *     <button type="button" formActionOverflow (click)="resetToDefaults()">Reset all to defaults</button>
 *     <button type="button" formActionSecondary (click)="cancel()">Cancel</button>
 *     <button type="button" formActionPrimary (click)="save()" [disabled]="…">Save</button>
 *   </app-form-actions>
 * </app-page-header>
 * ```
 */
@Component({
  selector: 'app-form-actions',
  standalone: true,
  imports: [TranslateModule, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './form-actions.component.html',
  styleUrl: './form-actions.component.scss'
})
export class FormActionsComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly overflowItems = contentChildren(FormActionOverflowDirective, { descendants: true });
  private readonly extraItems = contentChildren(FormActionExtraDirective, { descendants: true });
  private readonly secondaryItems = contentChildren(FormActionSecondaryDirective, { descendants: true });
  private readonly primaryItems = contentChildren(FormActionPrimaryDirective, { descendants: true });
  private readonly splitItems = contentChildren(FormActionSplitDirective, { descendants: true });
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly moreBtn = viewChild<ElementRef<HTMLElement>>('moreBtn');

  /** Phone width: the actions live in a fixed bottom bar. */
  protected readonly phone = signal(false);
  protected readonly open = signal(false);
  protected readonly hasOverflow = computed(() => this.overflowItems().length > 0);
  protected readonly hasPrimary = computed(() => this.primaryItems().length > 0 || this.splitItems().length > 0);
  /** The "⋮" exists only when there is something to put in it. */
  protected readonly hasMenu = computed(() => this.hasOverflow() || this.extraItems().length > 0 || (this.hasPrimary() && this.secondaryItems().length > 0));

  constructor() {
    if (typeof matchMedia === 'function') {
      const mq = matchMedia(PHONE_QUERY);
      this.phone.set(mq.matches);
      const on = (e: MediaQueryListEvent) => this.phone.set(e.matches);
      mq.addEventListener('change', on);
      this.destroyRef.onDestroy(() => mq.removeEventListener('change', on));
    }

    // Publish the bar's height (safe area included) so the page frame reserves room for it; withdraw it when the bar goes away.
    effect(onCleanup => {
      const el = this.bar()?.nativeElement;
      if (!el) return;
      const root = document.documentElement;
      const set = () => root.style.setProperty('--mobile-action-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
      set();
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
      ro?.observe(el);
      onCleanup(() => { ro?.disconnect(); root.style.removeProperty('--mobile-action-bar-h'); });
    });

    // On-screen keyboard (iOS Safari does not resize the layout viewport): lift the bar by the part of the layout viewport the keyboard covers.
    effect(onCleanup => {
      if (!this.phone() || typeof visualViewport === 'undefined' || !visualViewport) return;
      const vv = visualViewport, root = document.documentElement;
      const sync = () => root.style.setProperty('--kb-inset', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
      sync();
      vv.addEventListener('resize', sync); vv.addEventListener('scroll', sync);
      onCleanup(() => { vv.removeEventListener('resize', sync); vv.removeEventListener('scroll', sync); root.style.removeProperty('--kb-inset'); });
    });
  }

  protected toggle(): void {
    if (this.open()) { this.close(true); return; }
    this.open.set(true);
    // Keyboard users land on the first action.
    setTimeout(() => this.items()[0]?.focus());
  }

  protected close(returnFocus = false): void {
    if (!this.open()) return;
    this.open.set(false);
    if (returnFocus) this.moreBtn()?.nativeElement.focus();
  }

  protected onMenuKey(e: KeyboardEvent): void {
    const items = this.items(); if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Tab') this.close();
  }

  private items(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.fm__menu button:not(:disabled), .fm__menu a'));
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void { this.close(true); }
}
