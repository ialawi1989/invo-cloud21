import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ListShellComponent } from '@shared/components/list-shell/list-shell.component';
import { DropdownMenuBtnComponent, DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { BreadcrumbItem } from '@shared/components/breadcrumbs';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { QueryParamsService, StringCodec, type ParamDef } from '@shared/services/query-params.service';
import { withTranslations } from '@core/i18n/with-translations';

import { NavigationService } from '../../services/navigation.service';
import { iconsForSlug } from '../mobile-icon-bar/utils/mobile-icon-bar.icons';

interface MenuRow {
  id: string;
  name: string;
  /** 'primary' | 'footer' — drives the location chip. */
  kind: 'primary' | 'footer';
  itemCount: number;
}

/** Snapshot of the (singleton) mobile icon bar for its summary card. */
interface MobileBarSummary {
  id: string;
  enabled: number;
  icons: SafeHtml[];
}

const QP = {
  search: { key: 'q', codec: StringCodec } as ParamDef<string>,
};

@Component({
  selector: 'app-navigation-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, ListShellComponent, DropdownMenuBtnComponent],
  templateUrl: './navigation-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './navigation-list.component.scss',
})
export class NavigationListComponent implements OnInit {
  private nav       = inject(NavigationService);
  private router    = inject(Router);
  private toast     = inject(ToastService);
  private qp        = inject(QueryParamsService);
  private translate = inject(TranslateService);
  private sanitizer = inject(DomSanitizer);

  readonly MOBILE_MAX = 5;

  readonly breadcrumbs: BreadcrumbItem[] = [
    { label: 'Home', routerLink: '/', icon: 'home', iconOnly: true },
    { label: 'Website', routerLink: '/website' },
    { label: 'Navigation' },
  ];

  loading = signal(true);
  search  = signal('');
  mobileBar = signal<MobileBarSummary | null>(null);
  private rows = signal<MenuRow[]>([]);

  filtered = computed(() => {
    const q = this.search().toLowerCase().trim();
    const list = this.rows();
    if (!q) return list;
    return list.filter(r => r.name.toLowerCase().includes(q));
  });

  constructor() { withTranslations('website/navigation'); }

  ngOnInit(): void {
    this.search.set(this.qp.read(QP).search);
    this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const [menus, bar] = await Promise.all([
        this.nav.listMenus(),
        this.nav.getMobileIconBar(),
      ]);

      this.rows.set(menus.map(m => ({
        id: String(m.id),
        name: m.name || this.translate.instant('NAV.LIST.UNTITLED'),
        kind: m.isFooterMenu ? 'footer' : 'primary',
        itemCount: m.template?.list?.length ?? 0,
      })));

      // Mobile icon bar summary (singleton) — enabled shortcuts + their icons.
      const items: any[] = bar?.template?.list ?? [];
      const enabled = items.filter(i => i.enabled);
      this.mobileBar.set({
        id: bar ? String(bar.id) : 'new',
        enabled: enabled.length,
        icons: enabled
          .slice(0, this.MOBILE_MAX)
          .map(i => this.sanitizer.bypassSecurityTrustHtml(i.icon || iconsForSlug(i.slug)[0])),
      });
    } catch (e: any) {
      this.toast.error('NAV.LIST.LOAD_FAILED', e?.message);
    } finally {
      this.loading.set(false);
    }
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.qp.write(QP, { search: value });
  }

  open(row: MenuRow): void {
    this.router.navigate(['/navigation-list', row.id]);
  }

  openMobileBar(): void {
    this.router.navigate(['/mobile-icon-bar', this.mobileBar()?.id ?? 'new']);
  }

  addMenu(): void {
    this.router.navigate(['/navigation-list', 0]);
  }

  rowMenu(row: MenuRow): DropdownMenuBtnItem[] {
    return [
      { label: this.translate.instant('COMMON.EDIT'), click: () => this.open(row) },
      { label: '', click: () => {}, separator: true },
      { label: this.translate.instant('COMMON.DELETE'), click: () => this.remove(row), danger: true },
    ];
  }

  async remove(row: MenuRow): Promise<void> {
    if (!confirm(this.translate.instant('NAV.LIST.DELETE_CONFIRM', { name: row.name }))) return;
    try {
      await this.nav.deleteMenu(row.id);
      this.rows.update(list => list.filter(r => !(r.id === row.id && r.kind === row.kind)));
      this.toast.success('NAV.LIST.DELETED');
    } catch (e: any) {
      this.toast.error('NAV.LIST.DELETE_FAILED', e?.message);
    }
  }
}
