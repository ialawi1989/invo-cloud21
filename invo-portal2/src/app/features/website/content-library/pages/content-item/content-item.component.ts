import { Component, inject, signal, OnInit, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { ContentLibraryService } from '../../services/content-library.service';
import { ModalService } from '../../../../../shared/modal/services/modal.service';
import { Website } from '../../../models/website.model';
import { ContentField } from '../../models/content-library.model';
import { ManageFieldsModalComponent } from '../../components/manage-fields-modal/manage-fields-modal.component';
import { BreadcrumbsComponent, BreadcrumbItem } from '../../../../../shared/components/breadcrumbs';
import { SpinnerComponent } from '../../../../../shared/components/spinner';
import { MediaPickerModalComponent, MediaPickerConfig } from '../../../../../shared/components/media-picker';
import { ImageUrlModalComponent } from '../../../../settings/media/components/image-url-modal';
import { ReferencePickerComponent } from '../../components/reference-picker/reference-picker.component';

@Component({
  selector: 'app-content-item',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BreadcrumbsComponent, SpinnerComponent, ReferencePickerComponent],
  styleUrl: './content-item.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './content-item.component.html'
})
export class ContentItemPageComponent implements OnInit {
  private route    = inject(ActivatedRoute);
  private router   = inject(Router);
  private cms      = inject(ContentLibraryService);
  private modalSvc = inject(ModalService);

  collectionId   = '';
  itemId         = '';
  isNew          = false;
  collectionName = signal('Items');

  itemBreadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: 'Home', routerLink: '/', icon: 'home', iconOnly: true },
    { label: 'Content Library', routerLink: '/website/content-library' },
    { label: this.collectionName(), routerLink: `/website/content-library/${this.collectionId}` },
    { label: this.isNew ? 'New Item' : (this.formData['title'] || 'Edit Item') },
  ]);
  fields         = signal<ContentField[]>([]);
  loading        = signal(true);
  saving         = signal(false);
  formData: Record<string, any> = {};
  baseUrl        = window.location.hostname;

  private collection: Website | null = null;
  private item:       Website | null = null;

  async ngOnInit(): Promise<void> {
    this.collectionId = this.route.snapshot.paramMap.get('collectionId') ?? '';
    this.itemId       = this.route.snapshot.paramMap.get('itemId') ?? '';
    this.isNew        = !this.itemId || this.itemId === 'new';

    await this.loadCollection();
    if (!this.isNew) await this.loadItem();
    this.loading.set(false);
  }

  async loadCollection(): Promise<void> {
    this.collection = await this.cms.getCollectionById(this.collectionId);
    this.collectionName.set(this.collection?.template?.displayName ?? 'Items');
    this.fields.set(this.collection?.template?.fields ?? []);
    // init boolean defaults
    this.fields().filter((f: ContentField) => f.type === 'boolean').forEach((f: ContentField) => {
      if (!(f.key in this.formData)) this.formData[f.key] = false;
    });
  }

  async loadItem(): Promise<void> {
    this.item = await this.cms.getItemById(this.itemId);
    this.formData = { ...(this.item?.template?.data ?? {}) };
  }

  onTitleChange(value: string): void {
    const slugField = this.fields().find((f: ContentField) => f.type === 'url');
    if (slugField) {
      this.formData[slugField.key] = '/' + value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    }
  }

  async save(): Promise<void> {
    this.saving.set(true);
    try {
      const website        = this.item ?? this.cms.buildNewItem(this.collectionId, {});
      website.template.data         = { ...this.formData };
      website.template.collectionId = this.collectionId;
      website.template.status       = website.template.status || 'draft';
      website.name                  = this.formData['title'] ?? 'Untitled';
      const res = await this.cms.saveItem(website);
      this.router.navigate(['/website/content-library', this.collectionId]);
    } finally {
      this.saving.set(false);
    }
  }

  async deleteItem(): Promise<void> {
    if (!confirm('Delete this item?')) return;
    await this.cms.deleteItem(this.itemId);
    this.router.navigate(['/website/content-library', this.collectionId]);
  }

  openManageFields(): void {
    if (!this.collection) return;
    const ref = this.modalSvc.open(ManageFieldsModalComponent, {
      size: 'md', closeOnBackdrop: false, data: { collection: this.collection }
    });
    ref.afterClosed().then((result: any) => {
      if (result?.saved) this.loadCollection();
    });
  }

  addListItem(fieldKey: string): void {
    if (!Array.isArray(this.formData[fieldKey])) this.formData[fieldKey] = [];
    this.formData[fieldKey] = [...this.formData[fieldKey], ''];
  }

  removeListItem(fieldKey: string, index: number): void {
    if (!Array.isArray(this.formData[fieldKey])) return;
    this.formData[fieldKey].splice(index, 1);
    this.formData[fieldKey] = [...this.formData[fieldKey]];
  }

  removeGalleryImage(fieldKey: string, index: number): void {
    const arr = this.formData[fieldKey];
    if (Array.isArray(arr)) {
      arr.splice(index, 1);
      this.formData[fieldKey] = [...arr];
    }
  }

  async addVideoUrl(fieldKey: string): Promise<void> {
    const ref = this.modalSvc.open<ImageUrlModalComponent, any, any>(
      ImageUrlModalComponent,
      { size: 'sm', data: { title: 'Add video link (URL)', label: 'Video URL', placeholder: 'https://example.com/video.mp4' } },
    );
    const media = await ref.afterClosed();
    if (media) {
      this.formData[fieldKey] = {
        url: media.imageUrl || media.thumbUrl || media.url?.defaultUrl || '',
        id: media.id,
        name: media.name,
      };
    }
  }

  async addImageUrl(fieldKey: string): Promise<void> {
    const ref = this.modalSvc.open<ImageUrlModalComponent, void, any>(
      ImageUrlModalComponent,
      { size: 'sm' },
    );
    const media = await ref.afterClosed();
    if (media) {
      this.formData[fieldKey] = {
        url: media.imageUrl || media.thumbUrl || media.url?.defaultUrl || '',
        id: media.id,
        name: media.name,
      };
    }
  }

  async openMediaPicker(fieldKey: string, multiple = false, mediaType: string = 'image'): Promise<void> {
    const existing = this.formData[fieldKey];
    const idSet = new Set<string>();
    if (multiple && Array.isArray(existing)) {
      existing.forEach((e: any) => { if (e?.id) idSet.add(e.id); });
    } else if (existing?.id) {
      idSet.add(existing.id);
    }
    const preSelectedIds = [...idSet];
    const titleMap: Record<string, string> = {
      image: multiple ? 'Choose Images' : 'Choose an Image',
      video: 'Choose a Video',
      audio: 'Choose Audio',
      document: 'Choose a Document',
    };

    const ref = this.modalSvc.open<MediaPickerModalComponent, MediaPickerConfig, any>(
      MediaPickerModalComponent,
      {
        size: 'xl',
        data: {
          contentTypes: [mediaType],
          multiple,
          title: titleMap[mediaType] || 'Choose Media',
          preSelectedIds,
        },
      },
    );

    const selected = await ref.afterClosed();
    if (!selected) return;

    if (multiple) {
      // Multi-select: replace with full selection — deduplicate by id
      const items = Array.isArray(selected) ? selected : [selected];
      const seen = new Set<string>();
      const deduped: any[] = [];
      for (const m of items) {
        const id = m.id || '';
        if (id && seen.has(id)) continue;
        if (id) seen.add(id);
        deduped.push({
          url: m.imageUrl || m.thumbUrl || m.url?.defaultUrl || '',
          id: m.id,
          name: m.name,
        });
      }
      this.formData[fieldKey] = deduped;
    } else {
      // Single-select: selected is a single Media
      if (selected.url || selected.imageUrl) {
        this.formData[fieldKey] = {
          url: selected.imageUrl || selected.thumbUrl || '',
          id: selected.id,
          name: selected.name,
        };
      }
    }
  }
}
