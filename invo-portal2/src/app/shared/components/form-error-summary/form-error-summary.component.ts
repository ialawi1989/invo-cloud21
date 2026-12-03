import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, effect, inject, input, output, signal } from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

export interface FormErrorItem {
  label: string;
  required: boolean;
  el: HTMLElement;
}

/**
 * <app-form-error-summary>
 * ────────────────────────
 * Clickable "N errors" indicator for sticky form footers. Opening it lists every
 * invalid field currently rendered inside `container` (by label); clicking an
 * entry scrolls to that field and focuses it. Errors with no rendered field
 * (collapsed/removed sections, array-level rules) are counted in a trailing note.
 *
 *   <app-form-error-summary [count]="errorCount()" [form]="form" [container]="host"/>
 */
@Component({
  selector: 'app-form-error-summary',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './form-error-summary.component.html',
  styleUrl: './form-error-summary.component.scss',
})
export class FormErrorSummaryComponent {
  /** Total invalid controls reported by the host form (drives the label). */
  readonly count = input.required<number>();
  /** Optional: marked as touched on open so inline messages appear too. */
  readonly form = input<AbstractControl | null>(null);
  /** DOM subtree searched for invalid fields. */
  readonly container = input.required<HTMLElement>();
  /** Fired just before scrolling to a field, so a tabbed host can show the pane holding it. */
  readonly jumping = output<HTMLElement>();
  /** 'banner' = an inline list of links under the page header (shown once a save has failed) instead of the footer popover. */
  readonly variant = input<'popover' | 'banner'>('popover');
  /** Banner only: the host sets this once a save attempt has failed. */
  readonly show = input(true);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly open = signal(false);
  private readonly snapshot = signal<FormErrorItem[]>([]);
  readonly items = this.snapshot.asReadonly();
  readonly hiddenCount = computed(() => Math.max(0, this.count() - this.snapshot().length));

  constructor() {
    // Banner: keep the list of links in step with the fields as they are fixed (deferred so the DOM has re-rendered).
    effect(() => {
      if (this.variant() !== 'banner' || !this.show()) return;
      this.count();
      setTimeout(() => this.snapshot.set(this.collect()));
    });
  }

  toggle(): void {
    if (this.open()) { this.open.set(false); return; }
    this.form()?.markAllAsTouched();
    this.snapshot.set(this.collect());
    this.open.set(true);
  }

  jump(it: FormErrorItem): void {
    this.open.set(false);
    this.jumping.emit(it.el);
    // Deferred a tick so a host that switches tab/pane in response has
    // rendered the field before we measure and scroll to it.
    setTimeout(() => {
      // Scroll the nearest rendered ancestor if the field itself is collapsed away.
      let target: HTMLElement | null = it.el;
      while (target && target.offsetParent === null && target.parentElement) target = target.parentElement;
      (target ?? it.el).scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = it.el.matches('input,select,textarea,button')
        ? it.el
        : it.el.querySelector<HTMLElement>('input,select,textarea,button,[tabindex]');
      setTimeout(() => focusable?.focus({ preventScroll: true }), 250);
    });
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  onEsc(): void { this.open.set(false); }

  private collect(): FormErrorItem[] {
    const els = Array.from(this.container().querySelectorAll<HTMLElement>('[formcontrolname].ng-invalid'));
    const out: FormErrorItem[] = [];
    for (const el of els) {
      if (el.closest('app-form-error-summary')) continue;
      out.push({ el, label: this.labelFor(el), required: this.isEmpty(el) });
    }
    return out;
  }

  /** Empty value → "Required"; anything else → generic "Invalid". */
  private isEmpty(el: HTMLElement): boolean {
    const input = (el.matches('input,select,textarea') ? el : el.querySelector('input,select,textarea')) as HTMLInputElement | null;
    return !input || input.value === '' || input.value == null;
  }

  private labelFor(el: HTMLElement): string {
    const clean = (s: string | null | undefined) => (s ?? '').replace(/[*​]/g, '').replace(/\s+/g, ' ').trim();
    const id = el.id || el.querySelector('input,select,textarea')?.id;
    if (id) {
      const byFor = this.container().querySelector<HTMLElement>(`label[for="${CSS.escape(id)}"]`);
      if (byFor && clean(byFor.textContent)) return clean(byFor.textContent);
    }
    let p: HTMLElement | null = el.parentElement;
    for (let depth = 0; p && depth < 4; depth++, p = p.parentElement) {
      // Stop once the wrapper holds more than one control — the label would be a neighbour's.
      if (depth > 0 && p.querySelectorAll('[formcontrolname]').length > 1) break;
      const lab = p.querySelector<HTMLElement>('label, .label, .field-label');
      if (lab && !lab.contains(el) && clean(lab.textContent)) return clean(lab.textContent);
    }
    const aria = clean(el.getAttribute('aria-label') || el.getAttribute('placeholder'));
    if (aria) return aria;
    const name = el.getAttribute('formcontrolname') ?? '';
    return name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
  }
}
