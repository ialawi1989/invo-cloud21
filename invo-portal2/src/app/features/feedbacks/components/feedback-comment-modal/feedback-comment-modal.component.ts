import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { Feedback, ratingColor } from '../../models/feedback.model';

/** Full text of one feedback comment (legacy `CommentModalComponent`). */
@Component({
  selector: 'app-feedback-comment-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './feedback-comment-modal.component.html',
  styleUrl: './feedback-comment-modal.component.scss',
})
export class FeedbackCommentModalComponent {
  readonly data = inject<Feedback>(MODAL_DATA);
  readonly ref = inject(MODAL_REF);
  readonly stars = [1, 2, 3, 4, 5];
  readonly color = ratingColor(this.data.rating);
}
