import { DragIconComponent } from '@shared/components/drag-icon/drag-icon.component';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { MODAL_DATA, MODAL_REF } from '../../../../modal/utils/modal.tokens';
import { ModalRef } from '../../../../modal/services/modal.service';
import { TableColumn } from '../../interfaces/list-page.types';
import { TooltipDirective } from '../../../../directives/tooltip.directive';

export interface CustomizeColumnsData {
  columns: TableColumn[];
}

interface DisplayColumn extends TableColumn {
  groupedItems?: TableColumn[];
  isGroup?: boolean;
  isExpanded?: boolean;
  subFieldsExpanded?: boolean;
}

@Component({
  selector: 'app-customize-columns-modal',
  standalone: true,
  imports: [DragIconComponent, CommonModule, FormsModule, DragDropModule, TranslateModule, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './customize-columns-modal.component.html'
})
export class CustomizeColumnsModalComponent {
  private modalRef = inject(MODAL_REF) as ModalRef<TableColumn[]>;
  private modalData = inject(MODAL_DATA) as CustomizeColumnsData;

  displayColumns = signal<DisplayColumn[]>([]);

  ngOnInit(): void {
    this.buildDisplayColumns(this.modalData.columns);
  }

  private buildDisplayColumns(columns: TableColumn[]): void {
    const cols = columns.map(c => ({ ...c }));
    const labelMap = new Map<string, TableColumn[]>();

    cols.forEach(col => {
      const existing = labelMap.get(col.label);
      if (existing) {
        existing.push(col);
      } else {
        labelMap.set(col.label, [col]);
      }
    });

    const display: DisplayColumn[] = [];
    labelMap.forEach((items, label) => {
      if (items.length > 1) {
        display.push({
          key: items.map(i => i.key).join('_'),
          label,
          // A group is treated as locked if *any* member is locked: you can't
          // fully hide the group (the locked member would stay visible), so
          // the group-level visibility toggle is meaningless — we surface the
          // lock icon instead and let per-child toggles handle the rest.
          locked: items.some(i => i.locked),
          visible: items.some(i => i.visible),
          order: items[0].order ?? 0,
          isGroup: true,
          isExpanded: false,
          groupedItems: items
        } as DisplayColumn);
      } else {
        display.push({
          ...items[0],
          subFieldsExpanded: false
        } as DisplayColumn);
      }
    });

    display.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    this.displayColumns.set(display);
  }

  onDrop(event: CdkDragDrop<any>): void {
    const cols = [...this.displayColumns()];
    // Locked items (e.g. sticky primary column) must not move, and other
    // items cannot displace them by landing on their slot.
    if (cols[event.previousIndex]?.locked) return;
    if (cols[event.currentIndex]?.locked)  return;
    moveItemInArray(cols, event.previousIndex, event.currentIndex);
    cols.forEach((col, i) => col.order = i);
    this.displayColumns.set([...cols]);
  }

  /** Reorder items within an expanded group. */
  onChildDrop(parent: DisplayColumn, event: CdkDragDrop<any>): void {
    if (!parent.groupedItems) return;
    const items = parent.groupedItems;
    if (items[event.previousIndex]?.locked) return;
    if (items[event.currentIndex]?.locked)  return;
    moveItemInArray(items, event.previousIndex, event.currentIndex);
    this.displayColumns.set([...this.displayColumns()]);
  }

  /** True when the item at `index` can swap with its neighbour in `delta` direction (locked slots are fixed). */
  canMove(list: { locked?: boolean }[], index: number, delta: -1 | 1): boolean {
    const target = list[index + delta];
    return !!target && !target.locked && !list[index]?.locked;
  }

  /** Move a top-level column one step (keyboard alternative to dragging). */
  moveTop(index: number, delta: -1 | 1): void {
    const cols = [...this.displayColumns()];
    if (!this.canMove(cols, index, delta)) return;
    moveItemInArray(cols, index, index + delta);
    cols.forEach((col, i) => col.order = i);
    this.displayColumns.set(cols);
  }

  /** Move a grouped child one step within its group. */
  moveChild(parent: DisplayColumn, index: number, delta: -1 | 1): void {
    if (!parent.groupedItems || !this.canMove(parent.groupedItems, index, delta)) return;
    moveItemInArray(parent.groupedItems, index, index + delta);
    this.displayColumns.set([...this.displayColumns()]);
  }

  /** Toggle a grouped child's layout between 'newLine' and 'inline'. */
  toggleChildStyle(child: TableColumn): void {
    child.displayStyle = child.displayStyle === 'inline' ? 'newLine' : 'inline';
    this.displayColumns.set([...this.displayColumns()]);
  }

  toggleVisibility(item: DisplayColumn): void {
    if (item.locked) return;
    item.visible = !item.visible;
    if (item.isGroup && item.groupedItems) {
      item.groupedItems.forEach(g => g.visible = item.visible);
    }
  }

  toggleChildVisibility(parent: DisplayColumn, child: TableColumn): void {
    if (child.locked) return;
    child.visible = !child.visible;
    if (parent.groupedItems) {
      parent.visible = parent.groupedItems.some(g => g.visible);
    }
  }

  toggleSubField(sf: any): void {
    sf.visible = sf.visible === false ? true : false;
  }

  getGroupVisibleCount(item: DisplayColumn): number {
    return item.groupedItems?.filter(g => g.visible).length ?? 0;
  }

  /** True if the row itself is primary OR any grouped sibling is primary. */
  isPrimary(item: DisplayColumn): boolean {
    if (item.primary) return true;
    return !!item.groupedItems?.some(g => g.primary);
  }

  getSubFieldVisibleCount(item: DisplayColumn): number {
    return item.subFields?.filter((sf: any) => sf.visible !== false).length ?? 0;
  }

  onCancel(): void {
    this.modalRef.dismiss();
  }

  onApply(): void {
    const result: TableColumn[] = [];
    this.displayColumns().forEach(dc => {
      if (dc.isGroup && dc.groupedItems) {
        // Use a fractional offset per item so the list-page's stable
        // `displayColumns` sort keeps the order the user arranged here.
        dc.groupedItems.forEach((g, idx) => {
          result.push({ ...g, order: (dc.order ?? 0) + idx * 0.001 });
        });
      } else {
        const { isGroup, groupedItems, isExpanded, subFieldsExpanded, ...col } = dc;
        result.push(col as TableColumn);
      }
    });
    result.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    this.modalRef.close(result);
  }
}
