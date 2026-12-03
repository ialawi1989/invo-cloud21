import { Component, DestroyRef, computed, effect, inject, signal, untracked, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { LayoutService } from '../../core/layout/services/layout.service';
import { SettingsModeService } from './services/settings-mode.service';
import { SettingsSubmenuComponent } from './components/settings-nav/settings-submenu/settings-submenu.component';
import { SettingsBreadcrumbComponent } from './components/settings-nav/settings-breadcrumb/settings-breadcrumb.component';
import { SidebarComponent } from './components/sidebar/sidebar.component';
import { TopbarComponent } from './components/topbar/topbar.component';
import { AssistantPanelComponent } from '../ai/assistant/assistant-panel.component';
import { EmployeeAvatarService } from '../auth/services/employee-avatar.service';
import { UserPreferencesService } from '../preferences/services/user-preferences.service';
import { ScrollTopButtonComponent } from '@shared/components/scroll-top/scroll-top-button.component';

/**
 * How a page sits in the frame, set per route via data.pageWidth:
 *  fluid  no cap (lists, tables, dashboards)
 *  form   capped at --page-form-max (forms, settings)
 *  narrow capped at --page-narrow-max (single-column forms that would look sparse at the form width)
 *  bleed  no gutters (edge-to-edge canvases and document views)
 * All of them keep the same left and top; only the right edge differs.
 *
 * RULE: every route that renders inside this shell must carry data: { pageWidth: 'fluid' | 'form' | 'narrow' | 'bleed' } (on the route
 * or a parent route; the deepest wins). A route without it is treated as 'fluid'. Pages themselves must NOT set an outer padding, margin,
 * max-width, centering or background on their host or outermost wrapper — the page frame owns all of that.
 */
export type PageWidth = 'fluid' | 'form' | 'narrow' | 'bleed';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [CommonModule, RouterModule, SidebarComponent, TopbarComponent, ScrollTopButtonComponent, AssistantPanelComponent, SettingsSubmenuComponent, SettingsBreadcrumbComponent],
  templateUrl: './main-layout.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './main-layout.component.scss'
})
export class MainLayoutComponent {
  readonly layoutSvc   = inject(LayoutService);
  readonly settingsMode = inject(SettingsModeService);
  /** Settings mode always shows the full-width menu, so the app menu's collapsed state is ignored while it is on. */
  readonly navCollapsed = computed(() => this.sidebarCollapsed() && !this.settingsMode.inSettingsMode());
  private readonly router = inject(Router);
  sidebarCollapsed     = signal(false);

  /** data.pageWidth of the active route (deepest wins, so a parent route can set it for all its children). */
  private readonly routeWidth = signal<PageWidth | null>(null);
  /** The frame mode for the current page: whatever the route says with data: { pageWidth }, else 'fluid'. Explicit on purpose. */
  readonly pageWidth = computed<PageWidth>(() => this.routeWidth() ?? 'fluid');
  mobileMenuOpen       = signal(false);

  /** Menu state to restore once a page that asked for it collapsed is left. */
  private restoreCollapsed: boolean | null = null;

  constructor() {
    this.settingsMode.shellActive.set(true);
    inject(DestroyRef).onDestroy(() => this.settingsMode.shellActive.set(false));
    // The employee's own preferences (timezone, formats, language) apply from the first screen after sign-in.
    void inject(UserPreferencesService).load();
    void inject(EmployeeAvatarService).sync();
    // The router's `scrollPositionRestoration: 'top'` runs once, right at
    // NavigationEnd — before a lazy page has rendered. Anything that then
    // focuses or scrolls an element while the page settles (autofocus,
    // dropdown scrollIntoView, layout shifts) leaves the window scrolled a few
    // px, parking the page header behind the fixed top bar. Re-assert the top
    // once the new page has painted, for padded pages (window scrolls) too.
    // Same-path navigations (query-param/tab changes) and #fragment links keep
    // their position.
    const readWidth = () => {
      let r: ActivatedRouteSnapshot | null = this.router.routerState.snapshot.root;
      let w: PageWidth | null = null;
      while (r) { const v = r.data?.['pageWidth']; if (v) w = v as PageWidth; r = r.firstChild; }
      this.routeWidth.set(w);
    };
    readWidth();
    this.router.events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe(readWidth);
    let lastPath = this.router.url.split(/[?#]/)[0];
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(e => {
      const [path, ...rest] = e.urlAfterRedirects.split('#');
      const pathOnly = path.split('?')[0];
      const changed = pathOnly !== lastPath;
      lastPath = pathOnly;
      if (!changed || rest.length) return;
      const settle = () => { if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' }); };
      requestAnimationFrame(() => requestAnimationFrame(settle));
      setTimeout(settle, 250);
    });

    // Entering settings mode on purpose (the gear) opens the phone drawer, which is where the settings menu lives.
    effect(() => {
      if (this.settingsMode.enterRequest() > 0 && window.matchMedia('(max-width: 991px)').matches) {
        untracked(() => this.mobileMenuOpen.set(true));
      }
    });

    effect(() => {
      const wanted = this.layoutSvc.collapseSidebar();
      untracked(() => {
        if (wanted) {
          this.restoreCollapsed = this.sidebarCollapsed();
          this.sidebarCollapsed.set(true);
        } else if (this.restoreCollapsed !== null) {
          this.sidebarCollapsed.set(this.restoreCollapsed);
          this.restoreCollapsed = null;
        }
      });
    });
  }

  toggleMobileMenu() { this.mobileMenuOpen.set(!this.mobileMenuOpen()); }
}
