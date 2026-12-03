import {
  ChangeDetectionStrategy, Component, DestroyRef, NgZone, inject, signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/**
 * A global "back to top" button, mounted once in the app shell so it appears on
 * every page.
 *
 * The app scrolls in two different places depending on the route: most pages
 * scroll the window, but full-height pages (`.no-padding`, e.g. the list pages)
 * scroll an inner element instead. A single capture-phase scroll listener on the
 * window sees both — scroll events don't bubble, but capturing listeners still
 * receive them from any descendant — so the button tracks whichever container is
 * actually scrolling and returns that one to the top.
 */
@Component({
  selector: 'app-scroll-top-button',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scroll-top-button.component.html',
  styleUrl: './scroll-top-button.component.scss',
})
export class ScrollTopButtonComponent {
  private zone = inject(NgZone);
  private destroyRef = inject(DestroyRef);

  readonly visible = signal(false);
  /** The element currently doing the scrolling — where "to top" should apply. */
  private target: Element | Window = window;

  /** Show once scrolled this far down the active container. */
  private static readonly THRESHOLD = 300;

  constructor() {
    // Outside Angular: scroll fires constantly and must not trigger CD each time.
    this.zone.runOutsideAngular(() => {
      const onScroll = (e: Event) => this.onScroll(e);
      // capture:true so inner scroll containers are seen too (scroll doesn't bubble).
      window.addEventListener('scroll', onScroll, { capture: true, passive: true });
      this.destroyRef.onDestroy(() =>
        window.removeEventListener('scroll', onScroll, { capture: true }));
    });
  }

  private onScroll(e: Event): void {
    const node = e.target as Node | Document;
    const top = node === document || node === document.documentElement || node === document.body
      ? window.scrollY || document.documentElement.scrollTop
      : (node as Element).scrollTop ?? 0;

    this.target = node === document || node === document.documentElement || node === document.body
      ? window
      : (node as Element);

    const show = top > ScrollTopButtonComponent.THRESHOLD;
    if (show !== this.visible()) this.zone.run(() => this.visible.set(show));
  }

  toTop(): void {
    const behavior: ScrollBehavior =
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (this.target === window) {
      window.scrollTo({ top: 0, behavior });
    } else {
      (this.target as Element).scrollTo({ top: 0, behavior });
    }
  }
}
