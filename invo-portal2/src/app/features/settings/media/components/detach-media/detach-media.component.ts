import { Component, Input, Output, EventEmitter, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

/**
 * Detach Media Component
 * Shows linked entities and allows detaching media from them
 */

export interface LinkedEntity {
  id: string;
  name: string;
  reference: string; // 'invoice', 'product', etc.
  selected: boolean;
}

@Component({
  selector: 'app-detach-media',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './detach-media.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './detach-media.component.scss'
})
export class DetachMediaComponent implements OnInit {
  @Input() media: any = null; // Single media object
  
  @Output() confirmed = new EventEmitter<any[]>();
  @Output() cancelled = new EventEmitter<void>();

  linkedEntities = signal<LinkedEntity[]>([]);
  selectedCount = signal<number>(0);

  ngOnInit(): void {
    if (!this.media) return;

    // Transform media.uploadTo to LinkedEntity format
    const entities: LinkedEntity[] = (this.media.uploadTo || []).map((item: any) => ({
      id: item.id,
      name: item.name,
      reference: item.reference,
      selected: false
    }));
    
    this.linkedEntities.set(entities);
  }

  get mediaName(): string {
    return this.media ? this.media.name : '';
  }

  onSelectionChange(): void {
    const count = this.linkedEntities().filter(e => e.selected).length;
    this.selectedCount.set(count);
  }

  onDetach(): void {
    const selected = this.linkedEntities().filter(e => e.selected);
    if (selected.length === 0) return;

    this.confirmed.emit(selected);
  }

  onCancel(): void {
    this.cancelled.emit();
  }
}
