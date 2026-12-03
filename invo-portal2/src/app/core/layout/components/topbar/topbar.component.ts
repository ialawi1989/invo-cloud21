import { toSignal } from '@angular/core/rxjs-interop';
import {
  Component, Input, Output, EventEmitter, inject, computed, signal,
  HostListener, ElementRef, ViewChild, effect, untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AssistantService } from '../../../ai/assistant/services/assistant.service';
import { AuthService } from '../../../auth/services/auth.service';
import { CompanyService } from '../../../auth/services/company.service';
import { resolveEmployeeName, resolveInitials, resolveAvatarUrl } from '../../../auth/models/auth.models';
import { ModalService } from '../../../../shared/modal/services/modal.service';
import { CompanySwitcherComponent } from './company-switcher/company-switcher.component';
import { LanguageSwitcherComponent } from '../../../i18n/language-switcher/language-switcher.component';
import { LanguageService } from '../../../i18n/language.service';
import { FavoritesService } from '../../services/favorites.service';
import { QuickActionsComponent } from '../sidebar/quick-actions/quick-actions.component';
import { SIDE_MENU } from '../sidebar/sidebar.component';
import { TooltipDirective } from '../../../../shared/directives/tooltip.directive';
import { BranchConnectionService } from '../../services/branch.service';
import { BranchesPanelComponent } from './branches-panel/branches-panel.component';
import { RecentUpdatesPanelComponent } from './recent-updates-panel/recent-updates-panel.component';
import { NotificationsPanelComponent } from './notifications-panel/notifications-panel.component';
import { GlobalSearchComponent } from '../global-search/global-search.component';
import { PendingOrdersService } from '../../services/pending-orders.service';
import { SettingsModeService } from '../../services/settings-mode.service';

import type { FavPage as FavTab } from '../../services/favorites.service';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, GlobalSearchComponent, LanguageSwitcherComponent, QuickActionsComponent, TooltipDirective],
  templateUrl: './topbar.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './topbar.component.scss'
})
export class TopbarComponent {
  @Input()  collapsed = false;
  @Output() menuToggle      = new EventEmitter<void>();
  @Output() collapsedChange = new EventEmitter<boolean>();

  private modal        = inject(ModalService);
  private router       = inject(Router);
  private favsService  = inject(FavoritesService);
  private translateSvc = inject(TranslateService);
  private elRef        = inject(ElementRef);
  auth                 = inject(AuthService);
  assistant            = inject(AssistantService);
  companyService       = inject(CompanyService);
  langService          = inject(LanguageService);
  branchSvc            = inject(BranchConnectionService) as BranchConnectionService;
  get connectedBranches() { return this.branchSvc.connectedCount; }
  pendingOrders        = inject(PendingOrdersService);
  settingsMode         = inject(SettingsModeService);

  @ViewChild('gearBtn') private gearBtn?: ElementRef<HTMLButtonElement>;

  logoImgError    = false;
  qaOpen          = signal(false);
  favOpen         = signal(false);
  mobileMenuOpen  = signal(false);
  editingFav      = signal<FavTab | null>(null);
  isFullscreen    = signal(false);

  /** The signed-in employee as a signal, so a new name / picture (My Account) shows without a reload. */
  private employee = toSignal(this.auth.employee$, { initialValue: this.auth.currentEmployee });
  displayName = computed(() => resolveEmployeeName(this.employee()));
  initials    = computed(() => resolveInitials(this.employee()));
  /** Set when the picture fails to load, so the initials show instead of a broken image. */
  avatarBroken = signal(false);
  avatarUrl   = computed(() => (this.avatarBroken() ? null : resolveAvatarUrl(this.employee())));

  favTabs     = computed(() => this.favsService.favorites());
  // Different routes can share the same menu label (e.g. multiple list pages
  // translated as "Product List"). Collapse same-named entries to the most
  // recent one so the dropdown doesn't repeat identical-looking chips.
  recentPages = computed(() => {
    const seen = new Set<string>();
    return this.favsService.recentPages().filter(p => {
      const key = p.labelKey || p.label;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });
  isCurrentPageFavorited = computed(() => this.favsService.isFavorite(this.router.url));

  constructor() {
    // Leaving settings mode on purpose (Back, or the gear again) hands focus back to the gear.
    effect(() => {
      if (this.settingsMode.leaveRequest() > 0) untracked(() => setTimeout(() => this.gearBtn?.nativeElement.focus()));
    });
    this.favsService.load();
    // Boot-time warm-up. A failure here is not fatal — the service stays
    // "not loaded" so whoever needs the list next retries it.
    void this.branchSvc.load().catch(() => {});
    void this.pendingOrders.load();
    document.addEventListener('fullscreenchange', () => {
      this.isFullscreen.set(!!document.fullscreenElement);
    });
  }

  toggleFullscreen(): void {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  isActive(link: string): boolean {
    return this.router.url === link || this.router.url.startsWith(link + '?');
  }

  // ── Quick Actions ──────────────────────────────────────────────
  toggleQA(): void {
    const opening = !this.qaOpen();
    this.qaOpen.set(opening);
    this.favOpen.set(false);
    document.body.style.overflow = opening ? 'hidden' : '';
  }

  closeQA(): void {
    this.qaOpen.set(false);
    document.body.style.overflow = '';
  }

  // ── Favorites (desktop) ────────────────────────────────────────
  toggleFav(): void {
    const opening = !this.favOpen();
    this.favOpen.set(opening);
    if (opening) { this.qaOpen.set(false); document.body.style.overflow = ''; }
    this.editingFav.set(null);
  }

  addCurrentPage(): void {
    const url   = this.router.url;
    const flat  = SIDE_MENU.flatMap((m: any) => m.subItems ?? [m]);
    const found = flat.find((i: any) => i.link === url);
    const key   = found?.label ?? url.split('/').pop() ?? url;
    const translated = this.translateSvc.instant(key);
    const hasKey = translated !== key;
    this.favsService.addFavorite({
      label: hasKey ? translated : key,
      labelKey: hasKey ? key : undefined,
      link: url,
    });
  }

  addFavFromRecent(r: FavTab): void { this.favsService.addFavorite(r); }
  removeFav(link: string): void { this.favsService.removeFavorite(link); }
  startEdit(fav: FavTab): void { this.editingFav.set({ ...fav }); }
  saveFav(): void {
    const e = this.editingFav();
    if (!e) return;
    this.favsService.updateFavorite(e.link, e.label);
    this.editingFav.set(null);
  }
  cancelEdit(): void { this.editingFav.set(null); }

  // ── Mobile bottom sheet ────────────────────────────────────────
  toggleMobileMenu(): void {
    const opening = !this.mobileMenuOpen();
    this.mobileMenuOpen.set(opening);
    document.body.style.overflow = opening ? 'hidden' : '';
  }

  openMobileQA(): void {
    this.mobileMenuOpen.set(false);
    document.body.style.overflow = '';
    setTimeout(() => this.toggleQA(), 50);
  }

  addCurrentPageMobile(): void {
    this.addCurrentPage();
    // Stay open so user sees the page added
  }

  removeFavMobile(link: string, e: Event): void {
    e.preventDefault(); e.stopPropagation();
    this.favsService.removeFavorite(link);
  }

  selectLang(code: string): void {
    this.langService.use(code);
    this.mobileMenuOpen.set(false);
    document.body.style.overflow = '';
  }

  // ── Global click — close panels when clicking outside ──────────
  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    if (!this.elRef.nativeElement.contains(e.target as Node)) {
      if (this.qaOpen()) this.closeQA();
      if (this.favOpen()) this.favOpen.set(false);
    }
  }

  toggleSidebar(): void {
    if (window.innerWidth <= 991) {
      this.menuToggle.emit();
    } else {
      this.collapsedChange.emit(!this.collapsed);
    }
  }

  openProfile(): void {
    this.modal.open(CompanySwitcherComponent, {
      drawer: true, drawerWidth: '300px', closeOnBackdrop: true,
    });
  }

  openBranches(): void {
    this.modal.open(BranchesPanelComponent, {
      drawer: true, drawerWidth: '320px', closeOnBackdrop: true,
    });
  }

  openUpdates(): void {
    this.modal.open(RecentUpdatesPanelComponent, {
      drawer: true, drawerWidth: '380px', closeOnBackdrop: true,
    });
  }

  openNotifications(): void {
    this.modal.open(NotificationsPanelComponent, {
      drawer: true, drawerWidth: '380px', closeOnBackdrop: true,
    });
  }
}
