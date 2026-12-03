import '../../account-i18n';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';
import { SearchDropdownComponent } from '@shared/components/dropdown';

export interface TagOption { label: string; value: string; }
export interface ItemFilterData {
  tags: (p: { page: number; pageSize: number; search: string }) => Promise<{ items: TagOption[]; hasMore: boolean }>;
  selected: string[];
}

/** Item filter of the document line picker (legacy "filter product list"): narrow the items offered by tag. */
@Component({
  selector: 'app-doc-item-filter-modal',
  standalone: true,
  imports: [TranslateModule, ModalHeaderComponent, ModalFooterComponent, SearchDropdownComponent],
  templateUrl: './doc-item-filter-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './doc-item-filter-modal.component.scss',
})
export class DocItemFilterModalComponent {
  data = inject<ItemFilterData>(MODAL_DATA);
  ref = inject<ModalRef<string[] | null>>(MODAL_REF);

  picked = signal<TagOption[]>(this.data.selected.map(v => ({ label: v, value: v })));
  label = (t: TagOption) => t?.label ?? '';
  same = (a: TagOption, b: TagOption) => a?.value === b?.value;
  apply(): void { this.ref.close(this.picked().map(t => t.value)); }
}
