import { HrFile } from '../../../services/employee-file.service';

/** One labelled attachment area under a manifest field. */
export interface AttachmentSlotDef {
  /** `employeePersonal` slot, or null when the entity has no slots (contract). */
  slot: string | null;
  /** i18n key for the area's heading. */
  labelKey: string;
}

/** The attachment areas a manifest field carries, and the entity they upload to. */
export interface AttachmentSlotGroup {
  entity: 'employeePersonal' | 'employeeEmployment';
  slots: AttachmentSlotDef[];
}

export interface SlotAttachmentAccess {
  visible: boolean;
  canUpload: boolean;
  reasonKey: string | null;
}

/**
 * The ONE gate for Personal Details / Employment attachments.
 *
 * ── THE SERVER'S CONTRACT ────────────────────────────────────────────────────
 * `employeePersonal` and `employeeEmployment`: view AND upload/delete both
 * require `employeeProfileSecurity.viewSensitive` (there is no profile-edit
 * privilege), and the subject may view their own. So:
 *   canView   = viewSensitive grant OR the record is the viewer's own
 *   canUpload = viewSensitive grant (the subject cannot upload)
 * Visibility also needs the `hr.profile` flag and a saved employee.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function slotAttachmentAccess(opts: {
  /** No saved employee id yet: nothing to attach to. */
  isNew: boolean;
  /** `hr.profile` flag. */
  featureEnabled: boolean;
  /** viewSensitive grant, or the viewer's own record. */
  canView: boolean;
  /** viewSensitive grant (explicit; never the subject-only path). */
  canEdit: boolean;
  storageConfigured: boolean;
}): SlotAttachmentAccess {
  if (!opts.featureEnabled || opts.isNew || !opts.canView) {
    return { visible: false, canUpload: false, reasonKey: null };
  }
  if (!opts.canEdit) {
    return { visible: true, canUpload: false, reasonKey: 'EMPLOYEES.FILES.NO_UPLOAD_PERMISSION' };
  }
  if (!opts.storageConfigured) {
    return { visible: true, canUpload: false, reasonKey: 'EMPLOYEES.FILES.STORAGE_UNCONFIGURED' };
  }
  return { visible: true, canUpload: true, reasonKey: null };
}

/**
 * Files belonging to one slot. A null slot means the entity is ungrouped, so
 * every file belongs to it; a named slot shows ONLY files carrying that slot.
 */
export function filesForSlot(files: readonly HrFile[], slot: string | null): HrFile[] {
  return slot === null ? [...files] : files.filter(f => f.slot === slot);
}
