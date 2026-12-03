import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

interface BrandSlide {
  id: string;
  label: string;
  title: string;
  text: string;
}

const SLIDE_MS = 5000;

/** Rotating product highlights beside the login illustration. */
@Component({
  selector: 'app-brand-carousel',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './brand-carousel.component.html',
  styleUrl: './brand-carousel.component.scss',
  host: {
    '(mouseenter)': 'pause()',
    '(mouseleave)': 'play()',
    '(focusin)': 'pause()',
    '(focusout)': 'play()',
  },
})
export class BrandCarouselComponent implements OnInit {
  /** Translation keys: the template resolves them, so a language switch updates the slides. */
  readonly slides: readonly BrandSlide[] = [
    { id: 'overview', label: 'AUTH.BRANDING.OVERVIEW', title: 'AUTH.BRANDING.TAGLINE', text: 'AUTH.BRANDING.SUBTITLE' },
    { id: 'invoicing', label: 'AUTH.BRANDING.PILL_INVOICING', title: 'AUTH.BRANDING.INVOICING_TITLE', text: 'AUTH.BRANDING.INVOICING_TEXT' },
    { id: 'inventory', label: 'AUTH.BRANDING.PILL_INVENTORY', title: 'AUTH.BRANDING.INVENTORY_TITLE', text: 'AUTH.BRANDING.INVENTORY_TEXT' },
    { id: 'analytics', label: 'AUTH.BRANDING.PILL_ANALYTICS', title: 'AUTH.BRANDING.ANALYTICS_TITLE', text: 'AUTH.BRANDING.ANALYTICS_TEXT' },
    { id: 'pos', label: 'AUTH.BRANDING.PILL_POS', title: 'AUTH.BRANDING.POS_TITLE', text: 'AUTH.BRANDING.POS_TEXT' },
  ];

  readonly active = signal(0);
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pause());
  }

  ngOnInit(): void {
    this.play();
  }

  show(index: number): void {
    this.active.set(index);
  }

  play(): void {
    this.pause();
    // People who asked for less motion move between slides themselves.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.timer = setInterval(() => this.active.update((i) => (i + 1) % this.slides.length), SLIDE_MS);
  }

  pause(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
