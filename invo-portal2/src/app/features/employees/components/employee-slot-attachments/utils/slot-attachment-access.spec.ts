import { describe, expect, it } from 'vitest';

import { HrFile } from '../../../services/employee-file.service';
import { filesForSlot, slotAttachmentAccess } from './slot-attachment-access';

const base = { isNew: false, featureEnabled: true, canView: true, canEdit: true, storageConfigured: true };

describe('slotAttachmentAccess - the one gate for Personal / Employment files', () => {
  it('shows and enables upload for a saved employee with the flag, the grant and storage', () => {
    expect(slotAttachmentAccess(base)).toEqual({ visible: true, canUpload: true, reasonKey: null });
  });

  it('is hidden for an unsaved employee', () => {
    expect(slotAttachmentAccess({ ...base, isNew: true }).visible).toBe(false);
  });

  it('is hidden when hr.profile is off', () => {
    const a = slotAttachmentAccess({ ...base, featureEnabled: false });
    expect(a.visible).toBe(false);
    expect(a.canUpload).toBe(false);
  });

  it('is hidden without the viewSensitive grant and not the own record', () => {
    expect(slotAttachmentAccess({ ...base, canView: false, canEdit: false }).visible).toBe(false);
  });

  it('lets the subject view but never upload (view without the grant)', () => {
    expect(slotAttachmentAccess({ ...base, canEdit: false }))
      .toEqual({ visible: true, canUpload: false, reasonKey: 'EMPLOYEES.FILES.NO_UPLOAD_PERMISSION' });
  });

  it('is visible but read-only, with a reason, when storage is not configured', () => {
    expect(slotAttachmentAccess({ ...base, storageConfigured: false }))
      .toEqual({ visible: true, canUpload: false, reasonKey: 'EMPLOYEES.FILES.STORAGE_UNCONFIGURED' });
  });
});

describe('filesForSlot', () => {
  const f = (id: string, slot: string | null): HrFile => ({
    id, fileName: id, contentType: '', sizeBytes: null, uploadedAt: null, uploadedBy: null, slot,
  });
  const files = [f('a', 'identity'), f('b', 'visa'), f('c', 'identity'), f('d', null)];

  it('returns only the files carrying that slot', () => {
    expect(filesForSlot(files, 'identity').map(x => x.id)).toEqual(['a', 'c']);
    expect(filesForSlot(files, 'visa').map(x => x.id)).toEqual(['b']);
    expect(filesForSlot(files, 'qualification')).toEqual([]);
  });

  it('returns everything for an ungrouped entity (null slot)', () => {
    expect(filesForSlot(files, null).length).toBe(4);
  });
});
