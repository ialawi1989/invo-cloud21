import { EmojiIconComponent } from '@shared/components/emoji-icon/emoji-icon.component';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentLibraryService } from '../../services/content-library.service';

@Component({
  selector: 'app-new-collection-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, EmojiIconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './new-collection-modal.component.html'
})
export class NewCollectionModalComponent {
  ref     = inject<ModalRef>(MODAL_REF);
  private cms = inject(ContentLibraryService);

  name      = '';
  slug      = '';
  icon      = '📝';
  submitted = signal(false);
  loading   = signal(false);
  icons     = ['📝','🖼','👥','⭐','📦','🎯','📊','🔗','💬','🏷','📅','🎨'];

  onNameChange(): void {
    this.slug = '/' + this.name.toLowerCase().replace(/\s+/g,'-').replace(/[^a-z0-9-]/g,'');
  }

  async confirm(): Promise<void> {
    this.submitted.set(true);
    if (!this.name.trim()) return;
    this.loading.set(true);
    try {
      const collection = this.cms.buildNewCollection(this.name.trim());
      collection.template.icon = this.icon;
      const res = await this.cms.saveCollection(collection);
      this.ref.close({ created: true, id: res?.data?.id ?? res?.id });
    } catch (err: any) {
      console.error(err);
    } finally {
      this.loading.set(false);
    }
  }
}
