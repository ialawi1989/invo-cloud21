import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { EmployeeFileService, FileEntity, HrFile } from '../../services/employee-file.service';
import { hrFieldsEnabled } from '../../employee-feature-flags';
import { HrFileAttachmentsComponent } from '../hr-file-attachments/hr-file-attachments.component';
import {
  AttachmentSlotDef,
  filesForSlot,
  slotAttachmentAccess,
} from './utils/slot-attachment-access';

/**
 * Attachments for an employee-level entity (`employeePersonal`,
 * `employeeEmployment`): loads the employee's file list ONCE for the entity and
 * renders one labelled `<app-hr-file-attachments>` per slot, each showing only
 * its own files. Upload, download and removal all live in that component.
 */
@Component({
  selector: 'app-employee-slot-attachments',
  standalone: true,
  imports: [TranslateModule, HrFileAttachmentsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './employee-slot-attachments.component.html',
  styleUrl: './employee-slot-attachments.component.scss',
})
export class EmployeeSlotAttachmentsComponent {
  private files = inject(EmployeeFileService);
  private hrOn = hrFieldsEnabled();

  entity = input.required<FileEntity>();
  /** Saved employee id; null/empty on a new employee. */
  employeeId = input<string | null>(null);
  slots = input.required<AttachmentSlotDef[]>();
  /** viewSensitive grant or own record, resolved by the host. */
  canView = input<boolean>(false);
  /** viewSensitive grant, resolved by the host. */
  canEdit = input<boolean>(false);

  private list = signal<HrFile[]>([]);
  private storageConfigured = signal(false);

  readonly access = computed(() => slotAttachmentAccess({
    isNew: !this.employeeId(),
    featureEnabled: this.hrOn(),
    canView: this.canView(),
    canEdit: this.canEdit(),
    storageConfigured: this.storageConfigured(),
  }));

  readonly groups = computed(() =>
    this.slots().map(s => ({ ...s, files: filesForSlot(this.list(), s.slot) })));

  constructor() {
    // One catalogue read for the whole component, for the upload gate.
    this.files.catalog()
      .then(c => this.storageConfigured.set(c.storageConfigured === true))
      .catch(() => this.storageConfigured.set(false));

    effect(() => {
      const id = this.employeeId();
      const entity = this.entity();
      if (!id || !this.hrOn()) { this.list.set([]); return; }
      void this.reload(entity, id);
    });
  }

  async reload(entity = this.entity(), id = this.employeeId()): Promise<void> {
    if (!id) return;
    try {
      this.list.set(await this.files.list(entity, id));
    } catch {
      // A failed list must not break the form around it.
      this.list.set([]);
    }
  }

  trackSlot = (_: number, g: { slot: string | null; labelKey: string }) => g.slot ?? g.labelKey;
}
