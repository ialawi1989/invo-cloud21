import {
  Component, Input, OnInit,
  ViewChild, ViewContainerRef, Injector, Type, ElementRef,
  ChangeDetectionStrategy, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalRef } from '../services/modal.service';

@Component({
  selector: 'app-drawer-container',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './drawer-container.component.html',
  styleUrl: './drawer-container.component.scss',
})
export class DrawerContainerComponent implements OnInit {
  @Input() closeable        = true;
  @Input() modalRef!:        ModalRef;
  @Input() contentComponent!: Type<any>;
  @Input() contentInjector!:  Injector;
  @Input() isRtl            = false;
  /**
   * Whether to show an inner-edge drag handle the user can grab to resize
   * the drawer. Defaults to `false` so existing drawers are unaffected.
   */
  /** Master toggle for both axes. Individual axes can still be overridden
   *  via `resizableWidth` / `resizableHeight` below. */
  @Input() resizable        = false;
  /** Desktop resize (vertical handle on inner edge). Defaults to `resizable`. */
  @Input() resizableWidth?: boolean;
  /** Mobile bottom-sheet resize (top grabber). Defaults to `resizable`. */
  @Input() resizableHeight?: boolean;
  /** Minimum/maximum widths when resizing on desktop (px). */
  @Input() minWidth         = 280;
  @Input() maxWidth?:       number;
  /** Minimum/maximum heights when resizing on mobile bottom sheet (px). */
  @Input() minHeight        = 200;
  @Input() maxHeight?:      number;

  /** Effective per-axis flags (fall back to the master `resizable`). */
  get canResizeWidth():  boolean { return this.resizableWidth  ?? this.resizable; }
  get canResizeHeight(): boolean { return this.resizableHeight ?? this.resizable; }

  @ViewChild('outlet', { read: ViewContainerRef, static: true })
  outlet!: ViewContainerRef;

  private host = inject(ElementRef<HTMLElement>);

  ngOnInit(): void {
    this.outlet.createComponent(this.contentComponent, {
      injector: this.contentInjector,
    });
  }

  isMobile(): boolean {
    return window.innerWidth <= 991;
  }

  // ─── Resize ───────────────────────────────────────────────────────────────
  // The overlay pane hosts this component — resizing means mutating the
  // overlay pane's inline width (desktop) or height (mobile bottom sheet).
  startResize(event: MouseEvent | TouchEvent, axis: 'width' | 'height'): void {
    event.preventDefault();
    const pane = this.getOverlayPane();
    if (!pane) return;

    if (axis === 'width') {
      const startX = this.getClientX(event);
      const startWidth = pane.getBoundingClientRect().width;
      const maxW = this.maxWidth ?? Math.min(window.innerWidth - 40, 1200);

      const onMove = (e: MouseEvent | TouchEvent) => {
        const x = this.getClientX(e);
        // LTR: drawer grows leftward → delta is start - current.
        // RTL: drawer grows rightward → delta is current - start.
        const delta = this.isRtl ? x - startX : startX - x;
        const next = Math.max(this.minWidth, Math.min(maxW, startWidth + delta));
        pane.style.width = `${next}px`;
      };
      this.attachMoveListeners(onMove, 'col-resize');
      return;
    }

    // axis === 'height' — bottom-sheet resize. Drawer grows upward, so as
    // the pointer moves up (y decreases) the height should increase.
    const startY = this.getClientY(event);
    const paneEl = pane;
    const innerHost = this.host.nativeElement;
    const panel = innerHost.querySelector('.drawer-panel') as HTMLElement | null;
    const startHeight = (panel ?? paneEl).getBoundingClientRect().height;
    const maxH = this.maxHeight ?? Math.min(window.innerHeight - 20, 1000);

    const onMove = (e: MouseEvent | TouchEvent) => {
      const y = this.getClientY(e);
      const delta = startY - y;
      const next = Math.max(this.minHeight, Math.min(maxH, startHeight + delta));
      // The bottom-sheet layout anchors the overlay pane to the bottom, so
      // setting height alone grows it upward as expected. Lift the mobile
      // CSS cap (85vh `max-height`) while the user is driving the size.
      paneEl.style.height = `${next}px`;
      paneEl.style.maxHeight = `${next}px`;
      if (panel) {
        panel.style.height = `${next}px`;
        panel.style.maxHeight = `${next}px`;
      }
    };
    this.attachMoveListeners(onMove, 'row-resize');
  }

  /** Shared mouse/touch drag wiring. */
  private attachMoveListeners(
    onMove: (e: MouseEvent | TouchEvent) => void,
    cursor: 'col-resize' | 'row-resize',
  ): void {
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchend', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchend', onUp);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = cursor;
  }

  private getClientX(e: MouseEvent | TouchEvent): number {
    return 'touches' in e ? e.touches[0].clientX : (e as MouseEvent).clientX;
  }
  private getClientY(e: MouseEvent | TouchEvent): number {
    return 'touches' in e ? e.touches[0].clientY : (e as MouseEvent).clientY;
  }

  private getOverlayPane(): HTMLElement | null {
    let el: HTMLElement | null = this.host.nativeElement;
    while (el && !el.classList.contains('cdk-overlay-pane')) {
      el = el.parentElement;
    }
    return el;
  }
}
