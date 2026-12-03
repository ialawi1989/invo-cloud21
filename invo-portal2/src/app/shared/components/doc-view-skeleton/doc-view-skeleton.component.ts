import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The whole document-view page as shimmering placeholders — record rail + title bar + toolbar + paper — shown
 * until the first document and rail page arrive (the shell itself only exists once there is a document).
 * Self-contained styles, so it renders correctly before the shell's global `dv-*` styles have been loaded.
 */
@Component({
  selector: 'app-doc-view-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-view-skeleton.component.html',
  styleUrl: './doc-view-skeleton.component.scss',
})
export class DocViewSkeletonComponent {
  readonly rows = Array.from({ length: 8 }, (_, i) => i);
  readonly tools = [60, 80, 120, 70, 80, 36];
  readonly lines = [40, 55, 35, 60, 45];
}
