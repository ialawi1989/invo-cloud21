import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/** Zoom levels the +/- buttons step through (percent) - same as the document view shell. */
export const DOC_VIEWER_ZOOM_STEPS = [25, 50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300];

/**
 * The floating page / zoom bar of the document viewer (the one over an invoice's paper), for views that draw
 * their own paper. Put it as the first child of a `position: relative` viewer box: a zero-height sticky row
 * floats it at the bottom edge of whatever part of the paper is on screen without taking layout space.
 * `zoom` is two-way; the page buttons raise `pageChange` with the target page.
 */
@Component({
  selector: 'app-doc-viewer-bar',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-viewer-bar.component.html',
  styleUrl: './doc-viewer-bar.component.scss',
})
export class DocViewerBarComponent {
  zoom = model<number>(100);
  page = input<number>(1);
  pageCount = input<number>(1);
  pageChange = output<number>();

  readonly steps = DOC_VIEWER_ZOOM_STEPS;

  step(dir: 1 | -1): void {
    const z = this.zoom();
    const next = dir > 0 ? this.steps.find(s => s > z) : [...this.steps].reverse().find(s => s < z);
    if (next != null) this.zoom.set(next);
  }
}
