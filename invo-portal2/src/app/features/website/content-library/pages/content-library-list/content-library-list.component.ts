import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { Component, inject, signal, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { ContentLibraryService } from '../../services/content-library.service';
import { Website } from '../../../models/website.model';
import { ModalService } from '../../../../../shared/modal/services/modal.service';
import { NewCollectionModalComponent } from '../../components/new-collection-modal/new-collection-modal.component';
import { withTranslations } from '../../../../../core/i18n/with-translations';
import { BreadcrumbItem } from '../../../../../shared/components/breadcrumbs';
import { SpinnerComponent } from '../../../../../shared/components/spinner';

@Component({
  selector: 'app-content-library-list',
  standalone: true,
  imports: [PageHeaderComponent, CommonModule, FormsModule, RouterModule, SpinnerComponent],
  styleUrl: './content-library-list.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './content-library-list.component.html'
})
export class ContentLibraryListComponent implements OnInit, OnDestroy {
  private cms      = inject(ContentLibraryService);
  private router   = inject(Router);
  private modalSvc = inject(ModalService);

  constructor() { withTranslations('cms'); }

  readonly breadcrumbs: BreadcrumbItem[] = [
    { label: 'Home', routerLink: '/', icon: 'home', iconOnly: true },
    { label: 'Website Content', routerLink: '/website' },
    { label: 'Content Library' },
  ];

  loading     = signal(true);
  collections = signal<any[]>([]);
  openMenuId  = signal<string | null>(null);
  searchQuery = '';
  private clickListener = () => this.openMenuId.set(null);

  filteredCollections() {
    const q = this.searchQuery.toLowerCase().trim();
    if (!q) return this.collections();
    return this.collections().filter(c =>
      (c.template?.displayName || c.name || '').toLowerCase().includes(q)
    );
  }

  ngOnInit(): void {
    document.addEventListener('click', this.clickListener);
    this.load();
  }

  ngOnDestroy(): void {
    document.removeEventListener('click', this.clickListener);
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const list = await this.cms.getCollections();
      const withCounts = await Promise.all(list.map(async (c: Website) => {
        try {
          const { count } = await this.cms.getItems(c.id);
          return { ...c, itemCount: count, ...this.meta(c) };
        } catch { return { ...c, itemCount: 0, ...this.meta(c) }; }
      }));
      this.collections.set(withCounts);
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Row extras the table needs. `updatedAt` is non-enumerable on the Website
   * instance (see the service) so a spread would drop it - it has to be
   * copied across by name.
   */
  private meta(c: any): { fieldCount: number; updatedAt: string | null } {
    return {
      fieldCount: c.template?.fields?.length ?? 0,
      updatedAt: (c as any).updatedAt ?? null,
    };
  }

  openCollection(coll: any): void {
    this.router.navigate(['/website/content-library', coll.id]);
  }

  openNewCollection(): void {
    const ref = this.modalSvc.open(NewCollectionModalComponent, { size: 'sm', closeOnBackdrop: true });
    ref.afterClosed().then((result: any) => {
      if (result?.created) this.load();
    });
  }

  toggleMenu(e: Event, id: string): void {
    e.stopPropagation();
    this.openMenuId.set(this.openMenuId() === id ? null : id);
  }

  async deleteCollection(e: Event, coll: any): Promise<void> {
    e.stopPropagation();
    this.openMenuId.set(null);
    if (!confirm(`Delete "${coll.template?.displayName || coll.name}"? All items will also be deleted.`)) return;
    await this.cms.deleteCollection(coll.id);
    this.collections.update(list => list.filter(c => c.id !== coll.id));
  }
}
