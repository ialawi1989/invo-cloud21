import { Component, inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentLibraryService } from '../../services/content-library.service';
import { Website } from '../../../models/website.model';
import { ContentField } from '../../models/content-library.model';

export interface CollectionBrowserData {
  collectionId: string;
}

@Component({
  selector: 'app-collection-browser-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styleUrl: './collection-browser-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './collection-browser-modal.component.html'
})
export class CollectionBrowserModalComponent implements OnInit {
  data = inject<CollectionBrowserData>(MODAL_DATA);
  ref  = inject<ModalRef>(MODAL_REF);
  private cms = inject(ContentLibraryService);

  loading        = signal(true);
  collectionName = signal('');
  allFields      = signal<ContentField[]>([]);
  visibleFields  = signal<ContentField[]>([]);
  items          = signal<Website[]>([]);
  filteredItems  = signal<Website[]>([]);
  searchQuery    = '';

  async ngOnInit(): Promise<void> {
    try {
      const coll = await this.cms.getCollectionById(this.data.collectionId);
      this.collectionName.set(coll.template?.displayName || coll.name || 'Collection');
      const fields: ContentField[] = coll.template?.fields ?? [];
      this.allFields.set(fields);
      this.visibleFields.set(fields.filter(f => f.isVisible !== false).slice(0, 6));

      const { list } = await this.cms.getItems(this.data.collectionId, { pageSize: 200 });
      this.items.set(list);
      this.filteredItems.set(list);
    } finally {
      this.loading.set(false);
    }
  }

  onSearch(): void {
    const q = this.searchQuery.toLowerCase().trim();
    if (!q) {
      this.filteredItems.set(this.items());
      return;
    }
    this.filteredItems.set(this.items().filter(item => {
      const title = (item.template?.data?.['title'] || item.name || '').toLowerCase();
      return title.includes(q);
    }));
  }

  displayVal(val: any): string {
    if (val == null) return '';
    if (typeof val === 'string') return val;
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    if (Array.isArray(val)) return val.map(v => typeof v === 'string' ? v : v?.name || '').filter(Boolean).join(', ');
    if (val?.name) return val.name;
    if (val?.url) return val.url;
    return String(val);
  }
}
