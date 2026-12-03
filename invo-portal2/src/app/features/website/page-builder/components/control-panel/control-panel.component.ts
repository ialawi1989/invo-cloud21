import { Component, signal, computed, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CustomizerService } from '../../services/customizer.service';
import { PageSettingsFormComponent } from '../../../page-types/page-settings-form/page-settings-form.component';
import { ThemeManagerComponent } from '../theme-manager/theme-manager.component';
import { NavigationBuilderComponent, MenuData } from '../navigation-builder/navigation-builder.component';
import { 
  COMPONENT_LIBRARY, 
  GlobalSettings, 
  FONT_OPTIONS, 
  ComponentType,
  ThemePreset,
  HomepageTemplate,
  themeToGlobalSettings,
  ComponentDefinition
} from '../../models/settings.model';

type PanelView = 'structure' | 'theme-settings';

// Menu interface (from API)
interface MenuOption {
  id: string;
  name: string;
  isPrimaryMenu: boolean;
  isFooterMenu: boolean;
}

// Header Settings
interface HeaderSettings {
  layout: string;
  style: string;
  sticky: boolean;
  showTopBar: boolean;
  topBarContent: string;
  backgroundColor: string;
  textColor: string;
  showSearch: boolean;
  showCart: boolean;
  showAccount: boolean;
  showWishlist: boolean;
  selectedMenuId: string | null;
}

// Footer Settings
interface FooterSettings {
  layout: string;
  backgroundColor: string;
  textColor: string;
  showNewsletter: boolean;
  showSocialLinks: boolean;
  showPaymentIcons: boolean;
  copyrightText: string;
  selectedMenuId: string | null;
}

// Mobile Bar Item
interface MobileBarItem {
  uId: string;
  name: string;
  slug: string;
  icon: string;
  enabled: boolean;
  index: number;
}

const HEADER_LAYOUTS = [
  { value: 'logo-left-menu-right', label: 'Logo Left, Menu Right', icon: 'ui-icon-layout-left' },
  { value: 'logo-center-menu-below', label: 'Logo Center', icon: 'ui-icon-layout-center' },
  { value: 'logo-left-menu-center', label: 'Logo Left, Menu Center', icon: 'ui-icon-layout-right' },
  { value: 'minimal', label: 'Minimal', icon: 'ui-icon-layout-minimal' },
];

const FOOTER_LAYOUTS = [
  { value: '4-columns', label: '4 Columns', icon: 'ui-icon-columns-4' },
  { value: '3-columns', label: '3 Columns', icon: 'ui-icon-columns-3' },
  { value: '2-columns', label: '2 Columns', icon: 'ui-icon-columns-2' },
  { value: 'centered', label: 'Centered', icon: 'ui-icon-layout-circle' },
];

// Static page schemas
const STATIC_PAGE_SCHEMAS: Record<string, any> = {
  'menu': {
    name: 'Menu',
    supportsSubheader: true,
    supportsSidebar: true,
    supportsTopBottom: true,
    settingsGroups: [
      {
        key: 'display',
        label: 'Display Settings',
        fields: [
          { key: 'default_view', label: 'Default View', type: 'select', options: [
            { value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }
          ]},
          { key: 'product_style', label: 'Product Style', type: 'select', options: [
            { value: 'Style 1', label: 'Style 1' }, { value: 'Style 2', label: 'Style 2' }
          ]},
          { key: 'page_limit', label: 'Per Page', type: 'select', options: [
            { value: '12', label: '12' }, { value: '24', label: '24' }, { value: '36', label: '36' }
          ]},
        ]
      },
      {
        key: 'features',
        label: 'Features',
        fields: [
          { key: 'show_filter_by_tag', label: 'Show Tag Filter', type: 'toggle' },
          { key: 'show_pager_button', label: 'Show Pagination', type: 'toggle' },
        ]
      }
    ]
  },
  'shop': {
    name: 'Shop',
    supportsSubheader: true,
    supportsSidebar: true,
    supportsTopBottom: true,
    settingsGroups: [
      {
        key: 'display',
        label: 'Display Settings',
        fields: [
          { key: 'default_view', label: 'Default View', type: 'select', options: [
            { value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }
          ]},
        ]
      }
    ]
  },
  'cart': {
    name: 'Shopping Cart',
    supportsSubheader: true,
    supportsSidebar: false,
    supportsTopBottom: true,
    settingsGroups: [
      {
        key: 'display',
        label: 'Display',
        fields: [
          { key: 'show_thumbnails', label: 'Show Images', type: 'toggle' },
          { key: 'show_promo_code', label: 'Show Promo Code', type: 'toggle' },
        ]
      }
    ]
  },
  'product': {
    name: 'Product',
    supportsSubheader: false,
    supportsSidebar: false,
    supportsTopBottom: true,
    settingsGroups: [
      {
        key: 'layout',
        label: 'Layout',
        fields: [
          { key: 'image_position', label: 'Image Position', type: 'select', options: [
            { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }
          ]},
          { key: 'show_reviews', label: 'Show Reviews', type: 'toggle' },
          { key: 'show_related', label: 'Show Related', type: 'toggle' },
        ]
      }
    ]
  },
};

@Component({
  selector: 'app-control-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, ThemeManagerComponent, NavigationBuilderComponent, PageSettingsFormComponent],
  templateUrl: './control-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './control-panel.component.scss'
})
export class ControlPanelComponent {
  @Input() currentPageSlug: string = 'home';
  @Input() currentPageName: string = 'Home page';
  /** @deprecated Kept so existing bindings don't break; the page TYPE decides
   *  behaviour now — `content` is the only all-canvas page. */
  @Input() isStaticPage: boolean = false;

  /** Page type id, e.g. `product-list`. Drives the settings form. */
  @Input() pageType = '';
  @Input() pageSettings: Record<string, any> = {};
  @Input() pageSource: any = null;
  /** Label of the immovable core row, when the type has one. */
  @Input() coreBlockTitle = '';

  @Output() settingsChange = new EventEmitter<Record<string, any>>();

  /** False when the manifest gives the type no widgets — settings only. */
  get canAddWidgets(): boolean {
    const allowed = this.allowedWidgets;
    if (!allowed) return true;
    return allowed.length > 0;
  }
  @Input() availableMenus: MenuOption[] = [];
  
  @Output() openMenuBuilderEvent = new EventEmitter<void>();
  @Output() openMobileBarBuilderEvent = new EventEmitter<void>();
  @Output() settingsChanged = new EventEmitter<{ header: HeaderSettings; footer: FooterSettings }>();
  @Output() menuSaved = new EventEmitter<MenuData>();
  
  panelView = signal<PanelView>('structure');
  openThemeSection = signal<string | null>('header');
  openSection = signal<string | null>(null);
  showModal = signal(false);
  showThemeManager = signal(false);
  showNavBuilder = signal(false);
  
  // Menu data for editing
  editingMenuData: MenuData = {
    id: '',
    name: '',
    type: 'Menus',
    isPrimaryMenu: false,
    isFooterMenu: false,
    template: { list: [] }
  };
  
  // Header/Footer settings
  headerSettings: HeaderSettings = {
    layout: 'logo-left-menu-right',
    style: 'solid',
    sticky: true,
    showTopBar: false,
    topBarContent: 'Free shipping on orders over $50',
    backgroundColor: '#ffffff',
    textColor: '#1a1a1a',
    showSearch: true,
    showCart: true,
    showAccount: true,
    showWishlist: false,
    selectedMenuId: null
  };
  
  footerSettings: FooterSettings = {
    layout: '4-columns',
    backgroundColor: '#1a1a1a',
    textColor: '#ffffff',
    showNewsletter: true,
    showSocialLinks: true,
    showPaymentIcons: true,
    copyrightText: '© 2024 Your Store. All rights reserved.',
    selectedMenuId: null
  };
  
  headerLayouts = HEADER_LAYOUTS;
  footerLayouts = FOOTER_LAYOUTS;
  
  // Mobile Bar Items (from API typically)
  mobileBarItems: MobileBarItem[] = [
    { uId: '1', name: 'Home', slug: '/', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>', enabled: true, index: 0 },
    { uId: '2', name: 'Menu', slug: 'menu', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="9" x2="15" y2="9"></line><line x1="9" y1="15" x2="15" y2="15"></line></svg>', enabled: true, index: 1 },
    { uId: '3', name: 'Cart', slug: 'cart', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="21" r="1"></circle><circle cx="19" cy="21" r="1"></circle><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path></svg>', enabled: true, index: 2 },
    { uId: '4', name: 'Wishlist', slug: 'wishlist', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m19 14 1.5-1.5c2-2 2-5 0-7s-5-2-7 0l-1.5 1.5L10.5 5.5c-2-2-5-2-7 0s-2 5 0 7L5 14l7 7 7-7z"></path></svg>', enabled: true, index: 3 },
    { uId: '5', name: 'Account', slug: 'account', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>', enabled: true, index: 4 },
    { uId: '6', name: 'Search', slug: 'search', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.35-4.35"></path></svg>', enabled: false, index: 5 },
    { uId: '7', name: 'Categories', slug: 'categories', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="7" height="7" x="3" y="3" rx="1"></rect><rect width="7" height="7" x="14" y="3" rx="1"></rect><rect width="7" height="7" x="14" y="14" rx="1"></rect><rect width="7" height="7" x="3" y="14" rx="1"></rect></svg>', enabled: false, index: 6 },
  ];
  
  // Static page settings
  staticSettings: Record<string, any> = {};
  
  /**
   * Widgets this page may take, per the manifest.
   *
   * A content page is all canvas and takes everything (`['*']`). A system page —
   * a listing, checkout — has a fixed core it exists for, so it can only be
   * DECORATED: offering it a block that has nowhere to go would be a trap. An
   * empty list means settings only.
   */
  @Input() allowedWidgets: string[] | null = null;

  get componentLibrary() {
    const allowed = this.allowedWidgets;
    if (!allowed || allowed.includes('*')) return COMPONENT_LIBRARY;
    return COMPONENT_LIBRARY.filter(c => allowed.includes(c.type));
  }
  fontOptions = FONT_OPTIONS;
  
  constructor(private customizer: CustomizerService) {}
  
  get settings() { return this.customizer.globalSettings; }
  get components() { return this.customizer.components; }
  get selectedComponentId() { return this.customizer.selectedComponentId; }
  get currentSchema() { return STATIC_PAGE_SCHEMAS[this.currentPageSlug]; }
  
  setPanelView(view: PanelView) { this.panelView.set(view); }
  toggleThemeSection(section: string) { this.openThemeSection.set(this.openThemeSection() === section ? null : section); }
  toggleSection(section: string) { this.openSection.set(this.openSection() === section ? null : section); }
  openModal() { this.showModal.set(true); }
  closeModal() { this.showModal.set(false); }
  openThemeManager() { this.showThemeManager.set(true); }
  closeThemeManager() { this.showThemeManager.set(false); }
  selectComponent(id: string) { this.customizer.selectComponent(id); }
  removeComponent(id: string) { this.customizer.removeComponent(id); }
  moveComponent(id: string, dir: 'up' | 'down') { this.customizer.moveComponent(id, dir); }
  getComponentName(type: string) { return COMPONENT_LIBRARY.find((c: ComponentDefinition) => c.type === type)?.name || type; }
  addComponent(type: string) { this.customizer.addComponent(type as ComponentType); this.closeModal(); }
  
  onColorChange(key: keyof GlobalSettings, e: Event) { this.customizer.updateGlobalSetting(key, (e.target as HTMLInputElement).value); }
  onSelectChange(key: keyof GlobalSettings, e: Event) { this.customizer.updateGlobalSetting(key, (e.target as HTMLSelectElement).value as any); }
  onRangeChange(key: keyof GlobalSettings, e: Event) { this.customizer.updateGlobalSetting(key, parseFloat((e.target as HTMLInputElement).value) as any); }
  
  // Emit settings changes to parent
  onSettingsChange() {
    this.settingsChanged.emit({
      header: this.headerSettings,
      footer: this.footerSettings
    });
  }
  
  // Open navigation builder modal
  openMenuBuilder() {
    // Reset to new menu or load existing
    this.editingMenuData = {
      id: '',
      name: 'New Menu',
      type: 'Menus',
      isPrimaryMenu: false,
      isFooterMenu: false,
      template: { list: [] }
    };
    this.showNavBuilder.set(true);
  }
  
  closeNavBuilder() {
    this.showNavBuilder.set(false);
  }
  
  onMenuSave(menuData: MenuData) {
    this.menuSaved.emit(menuData);
    this.closeNavBuilder();
  }
  
  // Open your existing mobile bar builder
  openMobileBarBuilder() {
    this.openMobileBarBuilderEvent.emit();
  }
  
  // Mobile bar methods
  getEnabledMobileItems(): MobileBarItem[] {
    return this.mobileBarItems.filter(item => item.enabled).slice(0, 5);
  }
  
  moveMobileItem(index: number, direction: 'up' | 'down') {
    if (direction === 'up' && index > 0) {
      [this.mobileBarItems[index], this.mobileBarItems[index - 1]] = [this.mobileBarItems[index - 1], this.mobileBarItems[index]];
    } else if (direction === 'down' && index < this.mobileBarItems.length - 1) {
      [this.mobileBarItems[index], this.mobileBarItems[index + 1]] = [this.mobileBarItems[index + 1], this.mobileBarItems[index]];
    }
    this.onSettingsChange();
  }
  
  // Theme Manager handlers
  onThemeApplied(theme: ThemePreset) { 
    const s = themeToGlobalSettings(theme); 
    Object.entries(s).forEach(([k, v]) => { 
      if (v !== undefined) this.customizer.updateGlobalSetting(k as keyof GlobalSettings, v as any); 
    }); 
    this.closeThemeManager(); 
  }
  
  onHomepageApplied(homepage: HomepageTemplate) {
    this.customizer.replaceComponents(homepage.components);
    this.closeThemeManager();
  }
}
