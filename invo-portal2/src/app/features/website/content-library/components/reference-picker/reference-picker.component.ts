import { Component, inject, signal, input, output, effect, OnInit, ElementRef, HostListener, HostBinding, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { ContentLibraryService } from '../../services/content-library.service';
import { ModalService } from '../../../../../shared/modal/services/modal.service';
import { Website } from '../../../models/website.model';

export interface RefItem {
  id:    string;
  title: string;
  image: string;
}

@Component({
  selector: 'app-reference-picker',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styleUrl: './reference-picker.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './reference-picker.component.html'
})
export class ReferencePickerComponent implements OnInit {
  collectionId   = input<string>('');
  multiple       = input(false);
  compact        = input(false);
  focused        = input(false);
  value          = input<RefItem | RefItem[] | null>(null);
  valueChange    = output<RefItem | RefItem[] | null>();

  @HostBinding('class.compact') get isCompact() { return this.compact(); }

  private focusEffect = effect(() => {
    const f = this.focused();
    if (f && this.compact() && this.collectionId() && !this.dropdownOpen()) {
      this.openDropdown();
    }
    if (!f && this.dropdownOpen()) {
      this.dropdownOpen.set(false);
    }
  });

  private static activeInstance: ReferencePickerComponent | null = null;

  private cms      = inject(ContentLibraryService);
  private modalSvc = inject(ModalService);
  private elRef    = inject(ElementRef);

  dropdownOpen   = signal(false);
  loadingItems   = signal(false);
  allItems       = signal<RefItem[]>([]);
  selectedItems  = signal<RefItem[]>([]);
  filteredItems  = signal<RefItem[]>([]);
  collectionName = signal('');
  ddSearch       = '';
  ddPos          = { top: 0, left: 0 };

  ngOnInit(): void {
    this.syncSelected();
    if (this.collectionId()) {
      this.loadCollectionName();
    }
  }

  private async loadCollectionName(): Promise<void> {
    try {
      const coll = await this.cms.getCollectionById(this.collectionId());
      this.collectionName.set(coll.template?.displayName || coll.name || 'Collection');
    } catch {
      this.collectionName.set('Collection');
    }
  }

  private syncSelected(): void {
    const v = this.value();
    if (!v) { this.selectedItems.set([]); return; }
    if (Array.isArray(v)) { this.selectedItems.set([...v]); }
    else { this.selectedItems.set([v]); }
  }

  async openDropdown(e?: Event): Promise<void> {
    e?.stopPropagation();
    if (this.dropdownOpen()) { this.dropdownOpen.set(false); ReferencePickerComponent.activeInstance = null; return; }
    // Close any other open picker
    if (ReferencePickerComponent.activeInstance && ReferencePickerComponent.activeInstance !== this) {
      ReferencePickerComponent.activeInstance.dropdownOpen.set(false);
    }
    ReferencePickerComponent.activeInstance = this;
    const rect = this.elRef.nativeElement.getBoundingClientRect();
    this.ddPos = { top: rect.bottom + 4, left: rect.left };
    this.dropdownOpen.set(true);
    this.ddSearch = '';
    if (this.allItems().length === 0) {
      await this.loadItems();
    } else {
      this.applyFilter();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: Event): void {
    if (!this.elRef.nativeElement.contains(e.target)) {
      if (this.dropdownOpen()) {
        this.dropdownOpen.set(false);
        if (ReferencePickerComponent.activeInstance === this) ReferencePickerComponent.activeInstance = null;
      }
    }
  }

  private async loadItems(): Promise<void> {
    this.loadingItems.set(true);
    try {
      const { list } = await this.cms.getItems(this.collectionId(), { pageSize: 200 });
      const items: RefItem[] = list.map(w => ({
        id: w.id,
        title: w.template?.data?.['title'] || w.name || 'Untitled',
        image: this.getItemImage(w),
      }));
      this.allItems.set(items);
      this.applyFilter();
    } finally {
      this.loadingItems.set(false);
    }
  }

  private getItemImage(w: Website): string {
    const d = w.template?.data;
    if (!d) return '';
    for (const key of Object.keys(d)) {
      const val = d[key];
      if (val?.url && typeof val.url === 'string') return val.url;
      if (Array.isArray(val) && val[0]?.url) return val[0].url;
    }
    return '';
  }

  onDdSearch(): void { this.applyFilter(); }

  private applyFilter(): void {
    const q = this.ddSearch.toLowerCase().trim();
    if (!q) {
      this.filteredItems.set(this.allItems());
    } else {
      this.filteredItems.set(this.allItems().filter(i => i.title.toLowerCase().includes(q)));
    }
  }

  isSelected(id: string): boolean {
    return this.selectedItems().some(s => s.id === id);
  }

  toggleItem(item: RefItem, e: Event): void {
    e.stopPropagation();
    if (this.multiple()) {
      if (this.isSelected(item.id)) {
        const next = this.selectedItems().filter(s => s.id !== item.id);
        this.selectedItems.set(next);
        this.valueChange.emit(next);
      } else {
        const next = [...this.selectedItems(), item];
        this.selectedItems.set(next);
        this.valueChange.emit(next);
      }
    } else {
      this.selectedItems.set([item]);
      this.valueChange.emit(item);
      this.dropdownOpen.set(false);
    }
  }

  removeItem(id: string, e: Event): void {
    e.stopPropagation();
    const next = this.selectedItems().filter(s => s.id !== id);
    this.selectedItems.set(next);
    this.valueChange.emit(this.multiple() ? next : null);
  }

  async openCollection(e: Event): Promise<void> {
    e.stopPropagation();
    this.dropdownOpen.set(false);

    const { ContentLibraryComponent } = await import('../../pages/content-library/content-library.component');
    const fakeRoute = {
      snapshot: { paramMap: convertToParamMap({ id: this.collectionId() }) },
      paramMap: { subscribe: () => ({ unsubscribe: () => {} }) },
      queryParamMap: { subscribe: () => ({ unsubscribe: () => {} }) },
      params: { subscribe: () => ({ unsubscribe: () => {} }) },
      queryParams: { subscribe: () => ({ unsubscribe: () => {} }) },
    };
    const ref = this.modalSvc.open(ContentLibraryComponent, {
      size: 'xl',
      panelClass: 'collection-modal',
      providers: [
        { provide: ActivatedRoute, useValue: fakeRoute },
      ],
    });
    // Refresh items list when modal closes (user may have added/edited items)
    ref.afterClosed().then(() => {
      this.allItems.set([]);
      this.loadItems();
    });
  }
}
