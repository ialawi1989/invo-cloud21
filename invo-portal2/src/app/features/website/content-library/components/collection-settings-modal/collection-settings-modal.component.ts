import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_DATA, MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentLibraryService } from '../../services/content-library.service';
import { Website } from '../../../models/website.model';

type SettingsTab = 'settings' | 'permissions';
type PermMode    = 'show' | 'collect' | 'advanced';
type Audience    = 'everyone' | 'members' | 'collaborators';

interface PermRow { role: string; tooltip: string; view: boolean; add: boolean; update: boolean; del: boolean; locked?: boolean; }

export interface CollectionSettingsData {
  collection: Website;
}

@Component({
  selector: 'app-collection-settings-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styleUrl: './collection-settings-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './collection-settings-modal.component.html'
})
export class CollectionSettingsModalComponent {
  data = inject<CollectionSettingsData>(MODAL_DATA);
  ref  = inject<ModalRef>(MODAL_REF);
  private cms = inject(ContentLibraryService);

  tab    = signal<SettingsTab>('settings');
  saving = signal(false);

  // ── Settings tab state ──
  collName: string;
  controlVisibility = false;
  defaultVisibility: 'visible' | 'hidden' = 'visible';
  hideTableLayout   = false;

  // ── Permissions tab state ──
  permMode: PermMode     = 'show';
  viewAudience: Audience = 'everyone';
  addAudience: Audience  = 'everyone';
  permRows: PermRow[] = [
    { role: 'Everyone',       tooltip: 'Anyone visiting your site',                    view: false, add: false, update: false, del: false },
    { role: 'Members',        tooltip: 'Logged-in site members',                       view: false, add: false, update: false, del: false },
    { role: "Item's creator", tooltip: 'The user who created the item',                view: false, add: false, update: false, del: false },
    { role: 'Collaborators',  tooltip: 'Team members you have added to your site',     view: true,  add: true,  update: true,  del: true },
    { role: 'Admin',          tooltip: 'Full access — cannot be changed',              view: true,  add: true,  update: true,  del: true, locked: true },
  ];

  constructor() {
    const tpl = this.data.collection.template;
    this.collName          = tpl?.displayName ?? this.data.collection.name ?? '';
    this.controlVisibility = tpl?.controlVisibility ?? false;
    this.defaultVisibility = tpl?.defaultVisibility ?? 'visible';
    this.hideTableLayout   = tpl?.hideTableLayout   ?? false;
    this.permMode          = tpl?.permMode           ?? 'show';
    this.viewAudience      = tpl?.viewAudience       ?? 'everyone';
    this.addAudience       = tpl?.addAudience        ?? 'everyone';

    if (tpl?.permRows?.length) {
      // Merge server rows with defaults — server rows may be missing boolean fields
      const defaults = this.permRows;
      this.permRows = defaults.map(def => {
        const srv = tpl.permRows.find((r: any) => r.role === def.role);
        if (!srv) return { ...def };
        return {
          role:    srv.role    ?? def.role,
          tooltip: srv.tooltip ?? def.tooltip,
          view:    srv.view    ?? false,
          add:     srv.add     ?? false,
          update:  srv.update  ?? false,
          del:     srv.del     ?? false,
          locked:  srv.locked  ?? def.locked,
        };
      });
    }
  }

  async save(): Promise<void> {
    this.saving.set(true);
    try {
      const coll = this.data.collection;
      const tpl  = coll.template;

      tpl.displayName        = this.collName;
      tpl.controlVisibility  = this.controlVisibility;
      tpl.defaultVisibility  = this.defaultVisibility;
      tpl.hideTableLayout    = this.hideTableLayout;
      tpl.permMode           = this.permMode;
      tpl.viewAudience       = this.viewAudience;
      tpl.addAudience        = this.addAudience;
      tpl.permRows           = this.permRows.map(r => ({ ...r }));

      coll.name = this.collName;

      await this.cms.saveCollection(coll);
      this.ref.close({ saved: true });
    } finally {
      this.saving.set(false);
    }
  }
}
