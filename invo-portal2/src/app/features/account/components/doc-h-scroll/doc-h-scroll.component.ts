import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject, signal, viewChild,
} from '@angular/core';

/**
 * Horizontal scroll area with edge shadows — the same cue the list table gives
 * ("more this way") — for the board and the calendar.
 *
 * Why not just `overflow-x-auto`: inside `.list-page-container` that class has
 * its horizontal scrollbar hidden (the table draws its own), so a custom view
 * using it scrolls with no visible bar. This wrapper scrolls through an inline
 * style instead, keeps a thin native scrollbar, and fades the start / end edge
 * while there is more content that way (works in RTL).
 */
@Component({
  selector: 'app-doc-h-scroll',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // A custom element is inline by default; the wrapper needs a width to scroll within.
  host: { class: 'block min-w-0 max-w-full' },
  templateUrl: './doc-h-scroll.component.html',
})
export class DocHScrollComponent {
  private scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  readonly atStart = signal(true);
  readonly atEnd   = signal(true);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.scroller().nativeElement;
      this.update();
      if (typeof ResizeObserver === 'undefined') return;
      // The scroller resizes with the page; its content with columns / days.
      const ro = new ResizeObserver(() => this.update());
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
      destroyRef.onDestroy(() => ro.disconnect());
    });
  }

  update(): void {
    const el = this.scroller().nativeElement;
    // abs(): scrollLeft is negative in RTL.
    const x = Math.abs(el.scrollLeft);
    this.atStart.set(x <= 1);
    this.atEnd.set(x + el.clientWidth >= el.scrollWidth - 1);
  }
}
