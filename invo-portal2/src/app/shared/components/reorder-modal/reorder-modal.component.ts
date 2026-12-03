import { DragIconComponent } from '@shared/components/drag-icon/drag-icon.component';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { TranslateModule } from '@ngx-translate/core';

import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import type { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';

export interface ReorderItem {
  id: string;
  label: string;
  /** Smaller line under the label. */
  sub?: string;
  /** Thumbnail URL. */
  image?: string | null;
}

export interface ReorderModalData {
  /** Already-translated heading. */
  title: string;
  /** The items in their current order. */
  items: ReorderItem[];
}

/**
 * Reorder dialog: drag a row by its handle, nudge it with the arrows, or type the position it should have (1-based).
 * Closes with the ids in the new order, or `null` when cancelled; the caller persists them. Used wherever a list has a
 * manual display order (categories, the options of an option group).
 */
@Component({
  selector: 'app-reorder-modal',
  standalone: true,
  imports: [DragIconComponent, DragDropModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reorder-modal.component.html',
  styleUrl: './reorder-modal.component.scss',
})
export class ReorderModalComponent {
  readonly data = inject<ReorderModalData>(MODAL_DATA);
  readonly ref = inject<ModalRef<string[] | null>>(MODAL_REF);

  readonly items = signal<ReorderItem[]>([...this.data.items]);
  readonly ids = computed(() => this.items().map(i => i.id));
  readonly changed = computed(() => this.ids().some((id, i) => id !== this.data.items[i]?.id));

  drop(e: CdkDragDrop<unknown>): void { this.shift(e.previousIndex, e.currentIndex); }

  /** `position` is 1-based; a value outside the list is clamped to its ends. */
  moveTo(from: number, position: number | string): void {
    const n = Math.round(Number(position));
    if (!Number.isFinite(n)) { this.items.update(l => [...l]); return; }
    this.shift(from, Math.min(this.items().length, Math.max(1, n)) - 1);
  }

  private shift(from: number, to: number): void {
    // Re-emitting even for a no-op resets a typed position back to the row's real one.
    this.items.update(l => {
      const next = [...l];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }
}
