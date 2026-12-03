import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { BlogCommentNode } from '../../../models/blog.types';
import { t, formatDate } from '../../../i18n/i18n';

export interface ReplyRequest  { parentId: string; }
export interface EditRequest   { id: string; content: string; }
export interface DeleteRequest { id: string; }

/**
 * One comment in the thread. Recurses through `replies` until depth
 * matches the configured `maxDepth` from settings — beyond that we
 * still render the comment but stop offering the Reply button.
 *
 * Status comes from explicit booleans now: `isDeleted` (placeholder
 * body, no actions), `isPending` (badge, body still visible —
 * pending comments are only returned to the author), `canEdit`
 * (gates the Edit/Delete actions, set server-side based on the
 * X-Shopper-Session resolution).
 */
@Component({
  selector: 'app-comment-item',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  templateUrl: './comment-item.component.html',
  styleUrl: './comment-item.component.css',
})
export class CommentItemComponent {
  @Input({ required: true }) comment!: BlogCommentNode;
  @Input({ required: true }) lang = 'en';
  @Input() depth = 0;
  @Input() maxDepth = 3;
  @Input() canReply = true;

  @Output() reply = new EventEmitter<ReplyRequest>();
  @Output() edit  = new EventEmitter<EditRequest>();
  @Output() del   = new EventEmitter<DeleteRequest>();

  editing = signal(false);
  draft = '';

  t = t;
  formatDate = formatDate;

  initials(): string {
    return (this.comment.author.name || '?')
      .split(/\s+/).filter(Boolean).slice(0, 2)
      .map(w => w[0]!.toUpperCase()).join('') || '?';
  }

  startEdit(): void { this.draft = this.comment.content ?? ''; this.editing.set(true); }
  cancelEdit(): void { this.editing.set(false); this.draft = ''; }
  saveEdit(): void {
    const text = this.draft.trim();
    if (!text) return;
    this.edit.emit({ id: this.comment.id, content: text });
    this.editing.set(false);
  }
}
