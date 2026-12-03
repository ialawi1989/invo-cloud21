import { ErrorHandler, provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import employeesEn from '../../../../i18n/en.json';
import { FieldDescriptor } from '../../../../models/field-manifest.types';
import { buildGroupControl } from '../../../../services/manifest-form.util';
import { AttachmentSlotGroup } from '../../../../components/employee-slot-attachments/utils/slot-attachment-access';
import { EmployeeFileService, HrFile } from '../../../../services/employee-file.service';
import { FeatureService } from '@core/auth/services/feature.service';
import { FieldRendererComponent } from './field-renderer.component';

const FIELDS: FieldDescriptor[] = [
  { key: 'nationality', type: 'text', labelKey: 'NAT' },
  { key: 'education', type: 'text', labelKey: 'EDU' },
  { key: 'contractEndDate', type: 'date', labelKey: 'END', visibleWhen: "employment.employmentType == 'Contract'" },
];

const SLOTS: Record<string, AttachmentSlotGroup> = {
  nationality: {
    entity: 'employeePersonal',
    slots: [
      { slot: 'identity', labelKey: 'EMPLOYEES.FILES.SLOT_IDENTITY' },
      { slot: 'visa', labelKey: 'EMPLOYEES.FILES.SLOT_VISA' },
    ],
  },
  education: {
    entity: 'employeePersonal',
    slots: [{ slot: 'qualification', labelKey: 'EMPLOYEES.FILES.SLOT_QUALIFICATION' }],
  },
  contractEndDate: {
    entity: 'employeeEmployment',
    slots: [{ slot: null, labelKey: 'EMPLOYEES.FILES.SECTION_CONTRACT' }],
  },
};

const file = (id: string, slot: string): HrFile => ({
  id, fileName: `${id}.pdf`, contentType: 'application/pdf', sizeBytes: 1, uploadedAt: null, uploadedBy: null, slot,
});

async function mount(opts: { employeeId: string | null; values?: Record<string, any>; hrOn?: boolean }) {
  await TestBed.resetTestingModule().configureTestingModule({
    imports: [FieldRendererComponent, TranslateModule.forRoot()],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withXhr()),
      { provide: ErrorHandler, useValue: { handleError: (e: unknown) => { throw e; } } },
      {
        provide: EmployeeFileService,
        useValue: {
          catalog: () => Promise.resolve({ maxBytes: 1, accepted: [], storageConfigured: true }),
          list: () => Promise.resolve([file('p1', 'identity'), file('v1', 'visa'), file('q1', 'qualification')]),
        },
      },
    ],
  }).compileComponents();
  TestBed.inject(FeatureService).setFeatures(opts.hrOn === false ? [] : ['hr.profile']);
  const tr = TestBed.inject(TranslateService);
  tr.setTranslation('en', employeesEn as any, true);
  tr.use('en');

  const group = buildGroupControl(TestBed.inject(FormBuilder), FIELDS);
  const fixture = TestBed.createComponent(FieldRendererComponent);
  fixture.componentRef.setInput('descriptors', FIELDS);
  fixture.componentRef.setInput('group', group);
  fixture.componentRef.setInput('path', 'employment');
  fixture.componentRef.setInput('values', opts.values ?? {});
  fixture.componentRef.setInput('employeeId', opts.employeeId);
  fixture.componentRef.setInput('attachmentSlots', SLOTS);
  fixture.componentRef.setInput('canViewAttachments', true);
  fixture.componentRef.setInput('canEditAttachments', true);
  fixture.detectChanges();
  for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 0)); fixture.detectChanges(); }
  return fixture.nativeElement as HTMLElement;
}

describe('field-renderer - attachment slots', () => {
  it('places identity + visa under nationality and qualification under education, each with only its own files', async () => {
    const el = await mount({ employeeId: 'e1', values: { profile: { nationality: 'BH' }, address: { country: 'BH' } } });
    const areas = [...el.querySelectorAll('.fr-attach')];
    // nationality + education; the contract one is hidden (not a Contract).
    expect(areas.length).toBe(2);

    const [nat, edu] = areas;
    const natLabels = [...nat.querySelectorAll('.esa__label')].map(l => l.textContent?.trim());
    expect(natLabels).toEqual(['ID / passport copy', 'Visa and work permit (optional)']);
    const natFiles = [...nat.querySelectorAll('.esa__slot')].map(s => s.textContent ?? '');
    expect(natFiles[0]).toContain('p1.pdf');
    expect(natFiles[0]).not.toContain('v1.pdf');
    expect(natFiles[1]).toContain('v1.pdf');
    expect(natFiles[1]).not.toContain('p1.pdf');

    expect(edu.textContent).toContain('Qualification certificates');
    expect(edu.textContent).toContain('q1.pdf');
    expect(edu.textContent).not.toContain('p1.pdf');
  });

  it('shows the visa area ALWAYS, also when nationality equals the address country', async () => {
    const el = await mount({ employeeId: 'e1', values: { profile: { nationality: 'BH' }, address: { country: 'BH' } } });
    expect(el.textContent).toContain('Visa and work permit (optional)');
  });

  it('shows the contract attachment only while the contract field is visible', async () => {
    const hidden = await mount({ employeeId: 'e1', values: { employment: { employmentType: 'Permanent' } } });
    expect(hidden.textContent).not.toContain('Contract documents');
    const shown = await mount({ employeeId: 'e1', values: { employment: { employmentType: 'Contract' } } });
    expect(shown.textContent).toContain('Contract documents');
  });

  it('renders no attachment area for an unsaved employee', async () => {
    const el = await mount({ employeeId: null });
    expect(el.querySelectorAll('app-hr-file-attachments').length).toBe(0);
  });

  it('renders no attachment area when hr.profile is off', async () => {
    const el = await mount({ employeeId: 'e1', hrOn: false });
    expect(el.querySelectorAll('app-hr-file-attachments').length).toBe(0);
  });
});
