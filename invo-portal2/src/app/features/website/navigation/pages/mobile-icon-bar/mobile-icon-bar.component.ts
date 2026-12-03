import { DragIconComponent } from '@shared/components/drag-icon/drag-icon.component';
import { Component, HostListener, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';

import { BreadcrumbsComponent, BreadcrumbItem } from '@shared/components/breadcrumbs';
import { SpinnerComponent } from '@shared/components/spinner';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ModalService } from '@shared/modal/services/modal.service';
import { TranslationModalComponent, TranslationModalData, TranslationLang } from '@shared/components/translation-modal/translation-modal.component';
import { withTranslations } from '@core/i18n/with-translations';

import { NavigationService } from '../../services/navigation.service';
import { Website } from '../../../models/website.model';
import { MobileIconBarList, MobileIconBarItem } from '../../../models/mobileIconBar';
import { Translation } from '@core/models/translation';
import { iconsForSlug } from './utils/mobile-icon-bar.icons';

import { ListSkeletonComponent } from '@shared/components/skeleton/list-skeleton/list-skeleton.component';
/** Default item set, mirroring the legacy `setItems()`. */
const DEFAULT_ITEMS: Array<{ name: string; en: string; ar: string; slug: string; enabled: boolean }> = [
  { name: 'Search',     en: 'Search',     ar: 'بحث',          slug: 'search',           enabled: false },
  { name: 'To Top',     en: 'To Top',     ar: 'إلى الأعلى',    slug: 'toTop',            enabled: false },
  { name: 'Home',       en: 'Home',       ar: 'الرئيسية',      slug: '/',                enabled: true },
  { name: 'Categories', en: 'Categories', ar: 'الأقسام',       slug: 'categories',       enabled: true },
  { name: 'Wishlist',   en: 'Wishlist',   ar: 'المفضلة',       slug: 'wishlist',         enabled: true },
  { name: 'Cart',       en: 'Cart',       ar: 'السلة',         slug: 'cart',             enabled: true },
  { name: 'Profile',    en: 'Account',    ar: 'الحساب',        slug: 'account',          enabled: true },
  { name: 'Menu',       en: 'Menu',       ar: 'قائمة الطعام',  slug: 'menu',             enabled: false },
  { name: 'Store',      en: 'Store',      ar: 'المتجر',        slug: 'shop',             enabled: false },
  { name: 'Orders',     en: 'Orders',     ar: 'الطلبات',       slug: 'my-orders',        enabled: false },
  { name: 'Bookings',   en: 'Bookings',   ar: 'الحجوزات',      slug: 'appointments',     enabled: false },
];

@Component({
  selector: 'app-mobile-icon-bar',
  standalone: true,
  imports: [DragIconComponent, ListSkeletonComponent, CommonModule, FormsModule, DragDropModule, TranslateModule, BreadcrumbsComponent, SpinnerComponent],
  templateUrl: './mobile-icon-bar.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './mobile-icon-bar.component.scss',
})
export class MobileIconBarComponent implements OnInit {
  private nav       = inject(NavigationService);
  private router    = inject(Router);
  private toast     = inject(ToastService);
  private modal     = inject(ModalService);
  private translate = inject(TranslateService);
  private sanitizer = inject(DomSanitizer);
  private iconCache = new Map<string, SafeHtml>();

  readonly MAX = 5;
  private readonly excluded = ['/', 'cart', 'account'];

  loading = signal(true);
  saving  = signal(false);
  bar!: Website;

  /** uId of the item whose icon dropdown is open, or null when all are closed. */
  iconMenu = signal<string | null>(null);

  breadcrumbs: BreadcrumbItem[] = [
    { label: 'Home', routerLink: '/', icon: 'home', iconOnly: true },
    { label: 'Website', routerLink: '/website' },
    { label: 'Navigation', routerLink: '/navigation-list' },
    { label: 'Mobile Icon Bar' },
  ];

  constructor() { withTranslations('website/navigation'); }

  async ngOnInit(): Promise<void> {
    this.loading.set(true);
    try {
      const existing = await this.nav.getMobileIconBar();
      this.bar = existing ?? this.blank();
    } catch {
      this.bar = this.blank();
    }
    if (!(this.bar.template instanceof MobileIconBarList) || !this.bar.template.list?.length) {
      const t = new MobileIconBarList();
      t.ParseJson(this.bar.template ?? {});
      if (!t.list.length) t.list = this.defaultItems();
      this.bar.template = t;
    }
    // Ensure every item has a selected icon.
    this.bar.template.list.forEach((it: MobileIconBarItem) => {
      const icons = this.iconsFor(it);
      if (!it.icon && icons.length) it.icon = icons[0];
    });
    this.loading.set(false);
  }

  private blank(): Website {
    const w = new Website();
    w.name = 'Mobile Icon Bar';
    w.type = 'MobileIconBar';
    const t = new MobileIconBarList();
    t.list = this.defaultItems();
    w.template = t;
    return w;
  }

  private defaultItems(): MobileIconBarItem[] {
    return DEFAULT_ITEMS.map((d, i) => {
      const it = new MobileIconBarItem();
      it.index = i;
      it.name = d.name;
      it.slug = d.slug;
      it.enabled = d.enabled;
      it.translation = new Translation();
      it.translation.title.en = d.en;
      it.translation.title.ar = d.ar;
      return it;
    });
  }

  enabledCount(): number {
    return this.bar?.template?.list?.filter((i: MobileIconBarItem) => i.enabled).length ?? 0;
  }

  canEnable(item: MobileIconBarItem): boolean {
    return item.enabled || this.enabledCount() < this.MAX;
  }

  eyeDisabled(item: MobileIconBarItem): boolean {
    return !item.enabled && !this.canEnable(item);
  }

  eyeTooltip(item: MobileIconBarItem): string {
    if (item.enabled) return this.translate.instant('NAV.MOBILE.DISABLE');
    return this.canEnable(item)
      ? this.translate.instant('NAV.MOBILE.ENABLE')
      : this.translate.instant('NAV.MOBILE.LIMIT', { max: this.MAX });
  }

  toggle(item: MobileIconBarItem): void {
    if (item.enabled) { item.enabled = false; return; }
    if (this.canEnable(item)) { item.enabled = true; }
    else { this.toast.warning('NAV.MOBILE.LIMIT', this.translate.instant('NAV.MOBILE.LIMIT', { max: this.MAX })); }
  }

  /** Open/close the icon dropdown for an item (single icon → nothing to pick). */
  toggleIconMenu(item: MobileIconBarItem, event: Event): void {
    event.stopPropagation();
    if (this.iconsFor(item).length <= 1) return;
    this.iconMenu.set(this.iconMenu() === item.uId ? null : item.uId);
  }

  /** Pick an icon and close the dropdown. */
  selectIcon(item: MobileIconBarItem, icon: string): void {
    item.icon = icon;
    this.iconMenu.set(null);
  }

  /** Any outside click closes an open icon dropdown (the trigger stops
   *  propagation, so opening it doesn't immediately re-close). */
  @HostListener('document:click')
  closeIconMenu(): void {
    if (this.iconMenu() !== null) this.iconMenu.set(null);
  }

  onDrop(event: CdkDragDrop<MobileIconBarItem[]>): void {
    moveItemInArray(this.bar.template.list, event.previousIndex, event.currentIndex);
    this.bar.template.list.forEach((it: MobileIconBarItem, i: number) => (it.index = i));
  }

  translateName(item: MobileIconBarItem): void {
    if (!item.translation.title.en) item.translation.title.en = item.name;
    const title = item.translation.title as Record<string, string>;
    const initial: Record<string, string> = { ...title, en: title['en'] || item.name };
    const ref = this.modal.open<TranslationModalComponent, TranslationModalData, TranslationLang>(
      TranslationModalComponent,
      { size: 'md', data: { initial, label: item.name } },
    );
    ref.afterClosed().then((res) => {
      if (!res) return;
      // Write every language the modal returned, preserving the title map.
      for (const [lang, value] of Object.entries(res)) title[lang] = value;
      item.name = res.en;
    });
  }

  async save(): Promise<void> {
    this.saving.set(true);
    try {
      const { id } = await this.nav.saveMobileIconBar(this.bar);
      if (id) this.bar.id = id;
      this.toast.success('NAV.MOBILE.SAVED');
      this.router.navigate(['/navigation-list']);
    } catch (e: any) {
      this.toast.error('NAV.MOBILE.SAVE_FAILED', e?.message);
    } finally {
      this.saving.set(false);
    }
  }

  cancel(): void {
    this.router.navigate(['/navigation-list']);
  }

  /** Trust the inline SVG string so `[innerHTML]` renders it instead of
   *  Angular's HTML sanitizer stripping the <svg> markup (blank swatch). */
  sanitize(icon: string): SafeHtml {
    let html = this.iconCache.get(icon);
    if (!html) {
      html = this.sanitizer.bypassSecurityTrustHtml(icon);
      this.iconCache.set(icon, html);
    }
    return html;
  }

  /** Candidate icons for an item's slug (user picks one). */
  iconsFor(item: MobileIconBarItem): string[] {
    return iconsForSlug(item.slug);
  }
}
