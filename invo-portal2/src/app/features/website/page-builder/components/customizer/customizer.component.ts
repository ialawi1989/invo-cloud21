import { Component, EventEmitter, Input, Output, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ControlPanelComponent } from '../control-panel/control-panel.component';
import { PreviewFrameComponent } from '../preview-frame/preview-frame.component';
import { CustomizerService } from '../../services/customizer.service';
import { DeviceType, COMPONENT_LIBRARY, ComponentDefinition } from '../../models/settings.model';

// Page definitions with slug and status
interface PageDefinition {
  slug: string;
  name: string;
  icon: string;
  category?: string;
  hasSubmenu?: boolean;
  children?: PageDefinition[];
  created: boolean;
}

const PAGE_DEFINITIONS: PageDefinition[] = [
  { slug: 'home', name: 'Home page', icon: 'home', created: true },
  { slug: 'products', name: 'Products', icon: 'tag', hasSubmenu: true, created: true, children: [
    { slug: 'products/all', name: 'All products', icon: 'grid', created: true },
    { slug: 'products/[handle]', name: 'Product template', icon: 'file', created: true },
  ]},
  { slug: 'collections', name: 'Collections', icon: 'folder', hasSubmenu: true, created: true, children: [
    { slug: 'collections/all', name: 'All collections', icon: 'grid', created: true },
    { slug: 'collections/[handle]', name: 'Collection template', icon: 'file', created: true },
  ]},
  { slug: 'collections-list', name: 'Collections list', icon: 'list', created: true },
  { slug: 'gift-card', name: 'Gift card', icon: 'gift', created: false },
  { slug: 'cart', name: 'Cart', icon: 'cart', created: true },
  { slug: 'checkout', name: 'Checkout', icon: 'checkout', created: true },
  { slug: 'pages', name: 'Pages', icon: 'file-text', hasSubmenu: true, created: true, children: [
    { slug: 'pages/about', name: 'About us', icon: 'file', created: true },
    { slug: 'pages/contact', name: 'Contact', icon: 'file', created: true },
    { slug: 'pages/faq', name: 'FAQ', icon: 'file', created: false },
  ]},
  { slug: 'blogs', name: 'Blogs', icon: 'book', hasSubmenu: true, created: false, children: [
    { slug: 'blogs/news', name: 'News', icon: 'file', created: false },
  ]},
  { slug: 'blog-posts', name: 'Blog posts', icon: 'edit', hasSubmenu: true, created: false, children: [
    { slug: 'blog-posts/[handle]', name: 'Post template', icon: 'file', created: false },
  ]},
  { slug: 'search', name: 'Search', icon: 'search', created: true },
  { slug: 'password', name: 'Password', icon: 'lock', created: true },
  { slug: '404', name: '404 page', icon: 'alert', created: true },
];

@Component({
  selector: 'app-customizer',
  standalone: true,
  imports: [CommonModule, FormsModule, ControlPanelComponent, PreviewFrameComponent],
  // Palette lives in one file and cascades to every child through :host —
  // CSS custom properties inherit, so the panels and the preview chrome pick
  // it up without importing anything.
  styleUrls: ['../../page-builder.theme.scss', './customizer.component.local.scss'],
  templateUrl: './customizer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class CustomizerComponent {
  /** Slug of the page being edited — the preview iframe opens it directly. */
  @Input() pageSlug = '';
  /** Widgets this page type accepts; null = everything. */
  @Input() allowedWidgets: string[] | null = null;
  /** Label of the page's immovable core block ("Product grid"), shown in the
   *  section list so a merchant can see where their widgets sit relative to
   *  the page's own output. Empty for a content page, which has no core. */
  @Input() coreBlockTitle = '';
  /** Page type + its stored settings, so the panel can render the manifest
   *  form beside the canvas — settings and layout in one place, previewed live. */
  @Input() pageType = '';
  @Input() pageSettings: Record<string, any> = {};
  @Input() pageSource: any = null;

  @Output() settingsChange = new EventEmitter<Record<string, any>>();
  /** Host-controlled, so the Save button reflects the real round-trip. */
  @Input() saving = false;

  @Output() save = new EventEmitter<void>();
  @Output() back = new EventEmitter<void>();

  currentDevice = signal<DeviceType>('desktop');
  showToast = signal<boolean>(false);
  toastMessage = signal<string>('');
  toastType = signal<'success' | 'error' | 'info'>('success');
  
  // Page selector state
  showPageSelector = signal<boolean>(false);
  currentPage = signal<string>('home');
  expandedPage = signal<string | null>(null);
  pageSearchQuery = '';
  pages = PAGE_DEFINITIONS;
  
  constructor(public customizer: CustomizerService) {}
  
  selectedComponent = computed(() => this.customizer.selectedComponent());
  
  currentPageName = computed(() => {
    const findPage = (pages: PageDefinition[], slug: string): string | null => {
      for (const page of pages) {
        if (page.slug === slug) return page.name;
        if (page.children) {
          const found = findPage(page.children, slug);
          if (found) return found;
        }
      }
      return null;
    };
    return findPage(this.pages, this.currentPage()) || 'Home page';
  });
  
  filteredPages = computed(() => {
    if (!this.pageSearchQuery) return this.pages;
    const query = this.pageSearchQuery.toLowerCase();
    return this.pages.filter(page => {
      const matchesMain = page.name.toLowerCase().includes(query);
      const matchesChildren = page.children?.some(c => c.name.toLowerCase().includes(query));
      return matchesMain || matchesChildren;
    });
  });
  
  setDevice(device: DeviceType): void {
    this.currentDevice.set(device);
  }
  
  togglePageSelector(): void {
    this.showPageSelector.set(!this.showPageSelector());
    if (!this.showPageSelector()) {
      this.pageSearchQuery = '';
      this.expandedPage.set(null);
    }
  }
  
  closePageSelector(): void {
    this.showPageSelector.set(false);
    this.pageSearchQuery = '';
    this.expandedPage.set(null);
  }
  
  selectPage(page: PageDefinition): void {
    // If page has submenu, toggle expansion
    if (page.hasSubmenu) {
      this.expandedPage.set(this.expandedPage() === page.slug ? null : page.slug);
      return;
    }
    
    // Check if page is created
    if (!page.created) {
      if (confirm(`The page "${page.name}" hasn't been created yet. Would you like to create it now?`)) {
        // In real app, this would create the page
        this.currentPage.set(page.slug);
        this.closePageSelector();
        this.showNotification(`Created "${page.name}"`, 'success');
      }
      return;
    }
    
    // Check for unsaved changes
    if (this.customizer.hasUnsavedChanges()) {
      const confirmed = confirm('You have unsaved changes. Do you want to leave this page? Your changes will be lost.');
      if (!confirmed) return;
    }
    
    // Switch to the page
    this.currentPage.set(page.slug);
    this.closePageSelector();
    
    // Reset customizer for new page
    this.customizer.loadPageData(page.slug);
  }
  
  getPageIcon(iconName: string): string {
    const icons: Record<string, string> = {
      'home': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>',
      'tag': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>',
      'folder': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>',
      'list': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
      'gift': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z"/></svg>',
      'cart': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6"/></svg>',
      'checkout': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>',
      'file-text': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
      'file': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
      'book': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 016.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z"/></svg>',
      'edit': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
      'grid': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>',
      'search': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
      'lock': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>',
      'alert': '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    };
    return icons[iconName] || icons['file'];
  }
  
  /**
   * Saving belongs to the host: the editor state is one field on a page row,
   * and the host owns that row. It flips `saving` and reports the outcome.
   */
  handleSave(): void {
    this.save.emit();
  }

  /** Called by the host once the row is persisted. */
  savedOk(message = 'Changes saved!'): void {
    this.showNotification(message, 'success');
  }

  saveFailed(message = 'Could not save the page'): void {
    this.showNotification(message, 'error');
  }
  
  getComponentName(type: string): string {
    const comp = COMPONENT_LIBRARY.find((c: ComponentDefinition) => c.type === type);
    return comp?.name || type;
  }
  
  getComponentSchema(type: string): any[] {
    const comp = COMPONENT_LIBRARY.find((c: ComponentDefinition) => c.type === type);
    return comp?.settingsSchema || [];
  }
  
  updateComponentSetting(key: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    const componentId = this.customizer.selectedComponentId();
    if (componentId) {
      this.customizer.updateComponentSetting(componentId, key, value);
    }
  }
  
  updateComponentToggle(key: string, event: Event): void {
    const value = (event.target as HTMLInputElement).checked;
    const componentId = this.customizer.selectedComponentId();
    if (componentId) {
      this.customizer.updateComponentSetting(componentId, key, value);
    }
  }
  
  removeSelectedComponent(): void {
    const componentId = this.customizer.selectedComponentId();
    if (componentId && confirm('Remove this section?')) {
      this.customizer.removeComponent(componentId);
    }
  }
  
  private showNotification(message: string, type: 'success' | 'error' | 'info'): void {
    this.toastMessage.set(message);
    this.toastType.set(type);
    this.showToast.set(true);
    setTimeout(() => this.showToast.set(false), 2500);
  }
}
