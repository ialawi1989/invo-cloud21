import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { ToastService } from './services/toast.service';

/**
 * Floating toast stack rendered in the app root. The component
 * itself is dumb — it reads from `ToastService.items` and renders
 * each entry. Animation in/out is CSS-only.
 */
@Component({
  selector: 'app-toast',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './toast.component.html',
  styleUrl: './toast.component.scss',
})
export class ToastComponent {
  svc = inject(ToastService);
  private stack = viewChild<ElementRef<HTMLElement>>('stack');

  constructor() {
    // Re-assert top-layer placement whenever toasts appear, so a toast
    // raised from inside a modal is never painted under its backdrop.
    effect(() => {
      const el = this.stack()?.nativeElement as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | undefined;
      if (!el?.showPopover) return;
      const has = this.svc.items().length > 0;
      try {
        if (has) { el.hidePopover?.(); el.showPopover(); }
        else el.hidePopover?.();
      } catch { /* already in the desired state */ }
    });
  }
}
