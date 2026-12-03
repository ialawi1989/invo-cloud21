import { Component, signal, computed, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { 
  ThemePreset, 
  HomepageTemplate, 
  THEME_PRESETS, 
  HOMEPAGE_TEMPLATES,
  ThemeCategory,
  PageComponent,
  themeToGlobalSettings
} from '../../models/settings.model';

type ViewMode = 'themes' | 'homepages';
type ThemeFilter = 'all' | ThemeCategory | 'landing' | 'ecommerce' | 'portfolio' | 'blog' | 'corporate' | 'startup';

@Component({
  selector: 'app-theme-manager',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './theme-manager.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './theme-manager.component.scss'
})
export class ThemeManagerComponent {
  @Output() themeApplied = new EventEmitter<ThemePreset>();
  @Output() homepageApplied = new EventEmitter<HomepageTemplate>();
  @Output() previewRequested = new EventEmitter<{ type: 'theme' | 'homepage', data: ThemePreset | HomepageTemplate }>();

  themes = THEME_PRESETS;
  homepages = HOMEPAGE_TEMPLATES;

  viewMode = signal<ViewMode>('themes');
  activeFilter = signal<ThemeFilter>('all');
  
  appliedTheme = signal<ThemePreset | null>(THEME_PRESETS[0]);
  appliedHomepage = signal<HomepageTemplate | null>(HOMEPAGE_TEMPLATES[0]);
  
  selectedTheme = signal<ThemePreset | null>(null);
  
  showPreviewModal = signal<boolean>(false);
  previewingTheme = signal<ThemePreset | null>(null);
  previewingHomepage = signal<HomepageTemplate | null>(null);
  
  showConfirmModal = signal<boolean>(false);
  confirmType = signal<'theme' | 'homepage'>('theme');
  pendingTheme = signal<ThemePreset | null>(null);
  pendingHomepage = signal<HomepageTemplate | null>(null);

  themeCategories: ThemeFilter[] = ['all', 'minimal', 'modern', 'classic', 'bold', 'elegant', 'playful', 'dark'];
  homepageCategories: ThemeFilter[] = ['all', 'ecommerce', 'startup', 'portfolio', 'corporate', 'blog'];

  currentCategories = computed(() => {
    return this.viewMode() === 'themes' ? this.themeCategories : this.homepageCategories;
  });

  filteredThemes = computed(() => {
    const filter = this.activeFilter();
    if (filter === 'all') return this.themes;
    return this.themes.filter(t => t.category === filter);
  });

  filteredHomepages = computed(() => {
    const filter = this.activeFilter();
    if (filter === 'all') return this.homepages;
    return this.homepages.filter(h => h.category === filter);
  });

  setViewMode(mode: ViewMode): void {
    this.viewMode.set(mode);
    this.activeFilter.set('all');
  }

  setFilter(filter: ThemeFilter): void {
    this.activeFilter.set(filter);
  }

  previewTheme(theme: ThemePreset): void {
    this.previewingTheme.set(theme);
    this.previewingHomepage.set(null);
    this.showPreviewModal.set(true);
  }

  previewHomepage(homepage: HomepageTemplate): void {
    this.previewingHomepage.set(homepage);
    this.previewingTheme.set(null);
    this.showPreviewModal.set(true);
  }

  closePreview(): void {
    this.showPreviewModal.set(false);
    this.previewingTheme.set(null);
    this.previewingHomepage.set(null);
  }

  confirmApplyTheme(theme: ThemePreset): void {
    this.pendingTheme.set(theme);
    this.confirmType.set('theme');
    this.showConfirmModal.set(true);
  }

  confirmApplyHomepage(homepage: HomepageTemplate): void {
    this.pendingHomepage.set(homepage);
    this.confirmType.set('homepage');
    this.showConfirmModal.set(true);
  }

  cancelConfirm(): void {
    this.showConfirmModal.set(false);
    this.pendingTheme.set(null);
    this.pendingHomepage.set(null);
  }

  executeConfirm(): void {
    if (this.confirmType() === 'theme' && this.pendingTheme()) {
      this.applyTheme(this.pendingTheme()!);
    } else if (this.confirmType() === 'homepage' && this.pendingHomepage()) {
      this.applyHomepage(this.pendingHomepage()!);
    }
    this.showConfirmModal.set(false);
    this.pendingTheme.set(null);
    this.pendingHomepage.set(null);
  }

  applyTheme(theme: ThemePreset): void {
    this.appliedTheme.set(theme);
    this.themeApplied.emit(theme);
    this.closePreview();
  }

  applyHomepage(homepage: HomepageTemplate): void {
    this.appliedHomepage.set(homepage);
    this.homepageApplied.emit(homepage);
    this.closePreview();
  }

  getComponentName(type: string): string {
    const names: Record<string, string> = {
      hero: 'Hero Section',
      features: 'Features Grid',
      testimonials: 'Testimonials',
      cta: 'Call to Action',
      pricing: 'Pricing Table',
      stats: 'Statistics',
      faq: 'FAQ Section',
      contact: 'Contact Form',
      newsletter: 'Newsletter',
      gallery: 'Image Gallery',
      team: 'Team Section',
      products: 'Products Grid',
      categories: 'Categories',
      banner: 'Promo Banner',
      about: 'About Section'
    };
    return names[type] || type;
  }

  getThemeById(id: string): ThemePreset | undefined {
    return this.themes.find(t => t.id === id);
  }

  getThemeColors(theme: ThemePreset) {
    return [
      { name: 'Primary', value: theme.colors.primaryColor },
      { name: 'Secondary', value: theme.colors.secondaryColor },
      { name: 'Accent', value: theme.colors.accentColor },
      { name: 'Background', value: theme.colors.backgroundColor },
      { name: 'Surface', value: theme.colors.surfaceColor },
      { name: 'Text', value: theme.colors.textPrimary },
      { name: 'Border', value: theme.colors.borderColor },
      { name: 'Success', value: theme.colors.successColor }
    ];
  }

  selectRecommendedTheme(themeId: string): void {
    const theme = this.getThemeById(themeId);
    if (theme) {
      this.closePreview();
      this.setViewMode('themes');
      setTimeout(() => this.previewTheme(theme), 100);
    }
  }
}
