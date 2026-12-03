import { DragIconComponent } from '@shared/components/drag-icon/drag-icon.component';
import { Component, Input, Output, EventEmitter, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkDragDrop, CdkDrag, CdkDropList, CdkDragHandle, CdkDragMove, moveItemInArray } from '@angular/cdk/drag-drop';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

// Menu Item Interface
export interface NavigationItem {
  uId: string;
  name: string;
  type: string;
  abbr?: string;
  customUrl?: string;
  depth: number;
  index: number;
  isMegaMenu?: boolean;
  megaWidth?: string;
  megaColumns?: MegaMenuColumn[];
  isDragging?: boolean;
  dragDepth?: number;
}

export interface MegaMenuColumn {
  uId: string;
  title: string;
  width: number;
  items: NavigationItem[];
  image?: string;
}

export interface MenuData {
  id: string;
  name: string;
  type: string;
  isPrimaryMenu: boolean;
  isFooterMenu: boolean;
  template: {
    list: NavigationItem[];
  };
}

export interface LinkOption {
  title: string;
  abbr: string;
  child: { name: string; abbr: string; type: string }[];
}

@Component({
  selector: 'app-navigation-builder',
  standalone: true,
  imports: [DragIconComponent, CommonModule, FormsModule, CdkDropList, CdkDrag, CdkDragHandle],
  templateUrl: './navigation-builder.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './navigation-builder.component.scss'
})
export class NavigationBuilderComponent {
  @Input() menuData: MenuData = {
    id: '',
    name: '',
    type: 'Menus',
    isPrimaryMenu: false,
    isFooterMenu: false,
    template: { list: [] }
  };
  
  @Output() save = new EventEmitter<MenuData>();
  @Output() cancel = new EventEmitter<void>();
  
  openAccordion = signal<string | null>('plus');
  editingItemId = signal<string | null>(null);
  editingMegaMenuId = signal<string | null>(null);
  showingItemPicker = signal(false);
  
  customLink = { title: '', url: '' };
  megaMenuTitle = '';
  itemPickerSearch = '';
  selectedColumn: MegaMenuColumn | null = null;
  
  isDragActive = false;
  dragTargetDepth = 0;
  maxDepth = 2;
  
  linkOptions: LinkOption[] = [
    {
      title: 'Online Store',
      abbr: 'plus',
      child: [
        { name: 'Menu', abbr: 'menu', type: 'menu' },
        { name: 'Shop', abbr: 'shop', type: 'shop' },
      ]
    },
    {
      title: 'Collections',
      abbr: 'collections',
      child: [
        { name: 'All Collections', abbr: 'all-collections', type: 'collections' },
      ]
    },
    {
      title: 'Pages',
      abbr: 'pages',
      child: [
        { name: 'Home', abbr: 'home', type: 'page' },
        { name: 'About', abbr: 'about', type: 'page' },
        { name: 'Contact', abbr: 'contact', type: 'page' },
      ]
    },
    {
      title: 'Orders',
      abbr: 'orders',
      child: [
        { name: 'Order History', abbr: 'my-orders', type: 'orders' },
      ]
    },
    {
      title: 'Reservations',
      abbr: 'reservations',
      child: [
        { name: 'Reservation History', abbr: 'my-reservations', type: 'reservations' },
      ]
    },
    {
      title: 'Services',
      abbr: 'services',
      child: [
        { name: 'Pickup', abbr: 'pickup-menu', type: 'services' },
        { name: 'Delivery', abbr: 'delivery-menu', type: 'services' },
        { name: 'Appointments', abbr: 'appointments', type: 'services' },
        { name: 'Table Reservation', abbr: 'table-reservation', type: 'services' },
      ]
    },
    { title: 'Custom Link', abbr: 'custom', child: [] },
    { title: 'Mega Menu', abbr: 'mega', child: [] },
  ];
  
  constructor(private sanitizer: DomSanitizer) {}
  
  toggleAccordion(abbr: string) {
    this.openAccordion.set(this.openAccordion() === abbr ? null : abbr);
  }
  
  generateId(): string {
    return 'item-' + Math.random().toString(36).substr(2, 9);
  }
  
  addToMenu(child: { name: string; abbr: string; type: string }) {
    const newItem: NavigationItem = {
      uId: this.generateId(),
      name: child.name,
      type: child.type,
      abbr: child.abbr,
      depth: 0,
      index: this.menuData.template.list.length
    };
    this.menuData.template.list.push(newItem);
  }
  
  addCustomLink() {
    if (this.customLink.title && this.customLink.url) {
      const newItem: NavigationItem = {
        uId: 'custom-' + this.generateId(),
        name: this.customLink.title,
        type: 'customUrl',
        customUrl: this.customLink.url,
        depth: 0,
        index: this.menuData.template.list.length
      };
      this.menuData.template.list.push(newItem);
      this.customLink = { title: '', url: '' };
    }
  }
  
  addMegaMenu() {
    if (this.megaMenuTitle) {
      const newItem: NavigationItem = {
        uId: 'mega-' + this.generateId(),
        name: this.megaMenuTitle,
        type: 'mega',
        customUrl: '#',
        depth: 0,
        index: this.menuData.template.list.length,
        isMegaMenu: true,
        megaWidth: 'container',
        megaColumns: [{
          uId: 'col-' + this.generateId(),
          title: 'Column 1',
          width: 25,
          items: []
        }]
      };
      this.menuData.template.list.push(newItem);
      this.megaMenuTitle = '';
    }
  }
  
  convertToMegaMenu(item: NavigationItem) {
    item.isMegaMenu = true;
    item.type = 'mega';
    item.megaWidth = 'container';
    item.megaColumns = [{
      uId: 'col-' + this.generateId(),
      title: 'Column 1',
      width: 25,
      items: []
    }];
  }
  
  removeItem(uId: string) {
    this.menuData.template.list = this.menuData.template.list.filter(i => i.uId !== uId);
  }
  
  editItem(item: NavigationItem) {
    this.editingItemId.set(item.uId);
    this.editingMegaMenuId.set(null);
  }
  
  saveEdit() { this.editingItemId.set(null); }
  cancelEdit() { this.editingItemId.set(null); }
  
  editMegaMenu(item: NavigationItem) {
    this.editingMegaMenuId.set(item.uId);
    this.editingItemId.set(null);
  }
  
  saveMegaEdit() { this.editingMegaMenuId.set(null); }
  cancelMegaEdit() { this.editingMegaMenuId.set(null); }
  
  addMegaColumn(item: NavigationItem) {
    if (!item.megaColumns) item.megaColumns = [];
    if (item.megaColumns.length < 4) {
      item.megaColumns.push({
        uId: 'col-' + this.generateId(),
        title: `Column ${item.megaColumns.length + 1}`,
        width: 25,
        items: []
      });
    }
  }
  
  removeMegaColumn(item: NavigationItem, index: number) {
    item.megaColumns?.splice(index, 1);
  }
  
  removeColumnItem(column: MegaMenuColumn, index: number) {
    column.items.splice(index, 1);
  }
  
  showItemPicker(column: MegaMenuColumn) {
    this.selectedColumn = column;
    this.showingItemPicker.set(true);
  }
  
  closeItemPicker() {
    this.showingItemPicker.set(false);
    this.selectedColumn = null;
    this.itemPickerSearch = '';
  }
  
  getFilteredItems(items: { name: string; abbr: string; type: string }[]) {
    if (!this.itemPickerSearch) return items;
    const search = this.itemPickerSearch.toLowerCase();
    return items.filter(i => i.name.toLowerCase().includes(search));
  }
  
  addItemToColumn(child: { name: string; abbr: string; type: string }) {
    if (this.selectedColumn) {
      this.selectedColumn.items.push({
        uId: this.generateId(),
        name: child.name,
        type: child.type,
        abbr: child.abbr,
        depth: 0,
        index: this.selectedColumn.items.length
      });
    }
  }
  
  moveLeft(item: NavigationItem) {
    if (item.depth > 0) item.depth--;
  }
  
  moveRight(item: NavigationItem) {
    if (this.canMoveRight(item)) item.depth++;
  }
  
  canMoveRight(item: NavigationItem): boolean {
    const index = this.menuData.template.list.findIndex(i => i.uId === item.uId);
    if (index === 0 || item.isMegaMenu) return false;
    const prevItem = this.menuData.template.list[index - 1];
    return item.depth <= prevItem.depth && item.depth < this.maxDepth;
  }
  
  onDrop(event: CdkDragDrop<NavigationItem[]>) {
    moveItemInArray(this.menuData.template.list, event.previousIndex, event.currentIndex);
    this.updateOrder();
  }
  
  onDragStarted(item: NavigationItem) {
    this.isDragActive = true;
    item.isDragging = true;
    item.dragDepth = item.depth;
  }
  
  onDragMoved(event: CdkDragMove, item: NavigationItem) {
    if (item.index === 0 || item.isMegaMenu) return;
    const depthChange = Math.floor(event.distance.x / 30);
    let newDepth = (item.depth || 0) + depthChange;
    newDepth = Math.max(0, Math.min(this.maxDepth, newDepth));
    
    const itemIndex = this.menuData.template.list.findIndex(i => i.uId === item.uId);
    if (itemIndex > 0 && newDepth > 0) {
      const prevItem = this.menuData.template.list[itemIndex - 1];
      newDepth = Math.min(newDepth, prevItem.depth + 1);
    }
    
    item.dragDepth = newDepth;
    this.dragTargetDepth = newDepth;
  }
  
  onDragEnded(item: NavigationItem) {
    this.isDragActive = false;
    item.isDragging = false;
    if (item.dragDepth !== undefined) {
      item.depth = item.dragDepth;
    }
    delete item.dragDepth;
  }
  
  updateOrder() {
    this.menuData.template.list.forEach((item, index) => {
      item.index = index;
    });
  }
  
  getItemIcon(type: string): SafeHtml {
    const icons: Record<string, string> = {
      'page': '<svg viewBox="0 0 20 20" fill="#6b7280"><path d="M13 3c1.1 0 2 .9 2 2v10c0 1.1-.9 2-2 2H6c-1.1 0-2-.9-2-2V5c0-1.1.9-2 2-2h7zm1 12V5a1 1 0 00-1-1H6a1 1 0 00-1 1v10a1 1 0 001 1h7a1 1 0 001-1zm-7-5V9h5v1H7zm0-3V6h5v1H7z"/></svg>',
      'customUrl': '<svg viewBox="0 0 20 20" fill="#6b7280"><path d="M7.73 15.4l1.6-1.6.71.71-1.6 1.59a3.16 3.16 0 01-4.48-4.48l2.74-2.66a3.16 3.16 0 014.48 0l-.7.7c-.85-.85-2.23-.85-3.07 0L4.66 12.33a2.17 2.17 0 003.07 3.07zm8.37-11.44a3.16 3.16 0 010 4.48l-2.66 2.67a3.2 3.2 0 01-4.49 0l.71-.71c.85.85 2.22.85 3.07 0l2.67-2.67a2.18 2.18 0 00-3.08-3.08l-1.66 1.66-.7-.7 1.66-1.66a3.16 3.16 0 014.48 0z"/></svg>',
      'services': '<svg viewBox="0 0 20 20" fill="#6b7280"><path d="M7.73 15.4l1.6-1.6.71.71-1.6 1.59a3.16 3.16 0 01-4.48-4.48l2.74-2.66a3.16 3.16 0 014.48 0l-.7.7c-.85-.85-2.23-.85-3.07 0L4.66 12.33a2.17 2.17 0 003.07 3.07zm8.37-11.44a3.16 3.16 0 010 4.48l-2.66 2.67a3.2 3.2 0 01-4.49 0l.71-.71c.85.85 2.22.85 3.07 0l2.67-2.67a2.18 2.18 0 00-3.08-3.08l-1.66 1.66-.7-.7 1.66-1.66a3.16 3.16 0 014.48 0z"/></svg>',
      'collections': '<svg viewBox="0 0 20 20" fill="#6b7280"><rect x="2" y="2" width="7" height="7" rx="1"/><rect x="11" y="2" width="7" height="7" rx="1"/><rect x="2" y="11" width="7" height="7" rx="1"/><rect x="11" y="11" width="7" height="7" rx="1"/></svg>',
      'menu': '<svg viewBox="0 0 20 20" fill="#6b7280"><path d="M3 5h14v2H3V5zm0 4h14v2H3V9zm0 4h14v2H3v-2z"/></svg>',
      'shop': '<svg viewBox="0 0 20 20" fill="#6b7280"><path d="M3 3h14l-1 9H4L3 3zm1 11a2 2 0 104 0 2 2 0 00-4 0zm8 0a2 2 0 104 0 2 2 0 00-4 0z"/></svg>',
      'orders': '<svg viewBox="0 0 20 20" fill="#6b7280"><path d="M4 4h12v2H4V4zm0 4h12v2H4V8zm0 4h8v2H4v-2z"/></svg>',
      'reservations': '<svg viewBox="0 0 20 20" fill="#6b7280"><path d="M6 2v2H4v12h12V4h-2V2h2a2 2 0 012 2v12a2 2 0 01-2 2H4a2 2 0 01-2-2V4a2 2 0 012-2h2zm4 0v2h4V2h-4zM6 2h4v2H6V2z"/></svg>',
      'mega': '<svg viewBox="0 0 20 20" fill="#f97316"><rect x="2" y="4" width="16" height="12" rx="1"/><line x1="7" y1="4" x2="7" y2="16" stroke="#f97316" stroke-width="1"/><line x1="13" y1="4" x2="13" y2="16" stroke="#f97316" stroke-width="1"/></svg>',
    };
    return this.sanitizer.bypassSecurityTrustHtml(icons[type] || icons['page']);
  }
  
  onSave() {
    this.save.emit(this.menuData);
  }
  
  onCancel() {
    this.cancel.emit();
  }
}
