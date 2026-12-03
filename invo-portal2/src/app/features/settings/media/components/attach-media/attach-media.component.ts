import { Component, EventEmitter, Input, OnInit, Output, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

/** One entity the image can be attached to. */
export interface AttachableEntity {
  id: string;
  name: string;
  reference: string; // 'Product', 'Category', ...
  selected: boolean;
}

/**
 * Attach Media: the counterpart of the Detach Media dialog. Lists entities and links `media` to the ones that are ticked
 * (all of them to start with). Used right after an edited image is saved, with the entities the original image was on, so
 * the saved edit takes its place without going through each product / category by hand.
 *
 * Like Detach Media it only collects the choice: `confirmed` emits the ticked entities and the page does the linking.
 */
@Component({
  selector: 'app-attach-media',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './attach-media.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './attach-media.component.scss',
})
export class AttachMediaComponent implements OnInit {
  /** The image being attached (its `name` is shown). */
  @Input() media: any = null;
  /** The entities offered, `{ id, name, reference }`. */
  @Input() entities: Array<{ id: string; name: string; reference: string }> = [];

  @Output() confirmed = new EventEmitter<any[]>();
  @Output() cancelled = new EventEmitter<void>();

  items = signal<AttachableEntity[]>([]);
  selectedCount = signal(0);

  ngOnInit(): void {
    this.items.set((this.entities ?? []).map(e => ({ id: e.id, name: e.name, reference: e.reference, selected: true })));
    this.onSelectionChange();
  }

  get mediaName(): string { return this.media?.name ?? ''; }

  onSelectionChange(): void { this.selectedCount.set(this.items().filter(e => e.selected).length); }

  onAttach(): void {
    const chosen = this.items().filter(e => e.selected);
    if (chosen.length) this.confirmed.emit(chosen);
  }

  onCancel(): void { this.cancelled.emit(); }
}
