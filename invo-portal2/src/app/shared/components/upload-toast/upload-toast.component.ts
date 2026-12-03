import { Component, inject, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Overlay, OverlayRef, OverlayModule } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { UploadToastPanelComponent } from './upload-toast-panel/upload-toast-panel.component';

/**
 * UploadToastComponent
 * ────────────────────
 * Host component that creates a CDK overlay for the toast panel.
 * The overlay renders at the `cdk-overlay-container` level (a direct child
 * of `<body>`), so it's guaranteed to be above any modal or popup.
 *
 * Usage: drop `<app-upload-toast />` once in your root component (app.ts).
 */
@Component({
  selector: 'app-upload-toast',
  standalone: true,
  imports: [OverlayModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './upload-toast.component.html',
})
export class UploadToastComponent implements OnInit, OnDestroy {
  private overlay    = inject(Overlay);
  private overlayRef: OverlayRef | null = null;

  ngOnInit(): void {
    this.overlayRef = this.overlay.create({
      hasBackdrop: false,
      positionStrategy: this.overlay.position()
        .global()
        .bottom('24px')
        .left('24px'),
      panelClass: 'upload-toast-pane',
    });

    const portal = new ComponentPortal(UploadToastPanelComponent);
    this.overlayRef.attach(portal);
  }

  ngOnDestroy(): void {
    this.overlayRef?.dispose();
  }
}
