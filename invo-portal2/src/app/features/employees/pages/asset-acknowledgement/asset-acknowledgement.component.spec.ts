import { ErrorHandler, provideZonelessChangeDetection, signal } from '@angular/core';
import { Location } from '@angular/common';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import employeesEn from '../../i18n/en.json';
import { LanguageService } from '@core/i18n/language.service';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { AssetAcknowledgement, EmployeeAssetService } from '../../services/employee-asset.service';
import { AssetAcknowledgementComponent, ackLanguageFor, canConfirm } from './asset-acknowledgement.component';

const UNRESOLVED_KEY = /[A-Z][A-Z0-9_]*(?:\.[A-Z0-9_]+)+/g;

function ack(over: Partial<AssetAcknowledgement> = {}): AssetAcknowledgement {
  return {
    id: 'ack-1',
    assignmentId: 'as-1',
    employeeId: 'emp-1',
    status: 'Pending',
    formVersion: 1,
    language: 'en',
    renderedText: 'I, Sara Ahmed, hereby acknowledge that I have received the following company asset(s)...\nSignature:',
    assetSnapshot: {
      employeeName: 'Sara Ahmed', category: 'Laptop', description: 'ThinkPad', serialNumber: 'SN1',
      assignedDate: '2026-01-02', assetTag: 'LT-1', companyName: 'Acme',
    },
    signedAt: null, signerEmployeeId: null, signerName: null, signedByRole: null, signatureImage: null,
    canSign: true, createdAt: '2026-01-02',
    ...over,
  };
}

async function render(form: AssetAcknowledgement, extra: Partial<Record<string, unknown>> = {}) {
  const errors: unknown[] = [];
  const service = {
    acknowledgement: vi.fn().mockResolvedValue(form),
    sign: vi.fn().mockResolvedValue({ id: form.id, signedAt: '2026-02-01', signedByRole: 'self' }),
    downloadAcknowledgementPdf: vi.fn().mockResolvedValue({ blob: new Blob(['x'], { type: 'application/pdf' }), fileName: 'a.pdf' }),
    ...extra,
  };
  await TestBed.resetTestingModule().configureTestingModule({
    imports: [AssetAcknowledgementComponent, TranslateModule.forRoot()],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withXhr()),
      { provide: ErrorHandler, useValue: { handleError: (e: unknown) => errors.push(e) } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'as-1' } } } },
      { provide: Location, useValue: { back: vi.fn() } },
      { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: LanguageService, useValue: { current: signal('en') } },
      { provide: EmployeeAssetService, useValue: service },
    ],
  }).compileComponents();
  const translate = TestBed.inject(TranslateService);
  translate.setTranslation('en', { ...(employeesEn as any), COMMON: { CLEAR: 'Clear', UNDO: 'Undo', DISMISS: 'Dismiss' } }, true);
  translate.use('en');

  const fixture = TestBed.createComponent(AssetAcknowledgementComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, service, errors, component: fixture.componentInstance };
}

function expectNoUnresolvedKeys(fixture: ComponentFixture<unknown>) {
  const text = String((fixture.nativeElement as HTMLElement).textContent ?? '');
  expect([...new Set(text.match(UNRESOLVED_KEY) ?? [])]).toEqual([]);
}

describe('asset acknowledgement: rules', () => {
  it('picks Arabic only for an Arabic UI, English otherwise', () => {
    expect(ackLanguageFor('ar')).toBe('ar');
    expect(ackLanguageFor('en')).toBe('en');
    expect(ackLanguageFor('fr')).toBe('en');
    expect(ackLanguageFor(null)).toBe('en');
  });

  it('enables Confirm only for a non-empty pad, a Pending form, a permitted caller and no request in flight', () => {
    const ok = { padEmpty: false, canSign: true, status: 'Pending', busy: false };
    expect(canConfirm(ok)).toBe(true);
    expect(canConfirm({ ...ok, padEmpty: true })).toBe(false);
    expect(canConfirm({ ...ok, canSign: false })).toBe(false);
    expect(canConfirm({ ...ok, status: 'Signed' })).toBe(false);
    expect(canConfirm({ ...ok, status: 'Superseded' })).toBe(false);
    expect(canConfirm({ ...ok, busy: true })).toBe(false);
  });
});

describe('asset acknowledgement: page', () => {
  it('Pending and signable: shows the text, a signature pad and a DISABLED Confirm while the pad is empty', async () => {
    const { el, fixture, errors } = await render(ack());
    expect(errors).toEqual([]);
    expect(el.textContent).toContain('hereby acknowledge');
    expect(el.querySelector('app-signature-pad')).toBeTruthy();
    const confirm = Array.from(el.querySelectorAll('button')).find(b => b.textContent?.includes('Confirm and sign')) as HTMLButtonElement;
    expect(confirm).toBeTruthy();
    expect(confirm.disabled).toBe(true);
    expectNoUnresolvedKeys(fixture);
  });

  it('Pending but the caller may not sign: says it is waiting and offers no pad or Confirm', async () => {
    const { el } = await render(ack({ canSign: false }));
    expect(el.querySelector('app-signature-pad')).toBeNull();
    expect(el.textContent).toContain('waiting for the employee');
    expect(Array.from(el.querySelectorAll('button')).some(b => b.textContent?.includes('Confirm and sign'))).toBe(false);
  });

  it('Signed: shows the signature, who and when, and Download; no pad, no Confirm, no language switch', async () => {
    const { el, fixture } = await render(ack({
      status: 'Signed', canSign: false, signerName: 'Sara Ahmed', signedAt: '2026-02-01T10:00:00',
      signedByRole: 'self', signatureImage: 'data:image/png;base64,AAAA',
    }));
    expect(el.querySelector('img.ack__signature')).toBeTruthy();
    expect(el.textContent).toContain('Sara Ahmed');
    expect(el.textContent).toContain('Download signed copy');
    expect(el.querySelector('app-signature-pad')).toBeNull();
    expect(el.querySelector('app-segmented-toggle')).toBeNull();
    expectNoUnresolvedKeys(fixture);
  });

  it('signs with the signature drawn and echoes the exact text that was displayed', async () => {
    const form = ack();
    const { component, service } = await render(form);
    component.signature.set('data:image/png;base64,SIG');
    component.padEmpty.set(false);
    await component.confirm();
    expect(service.sign).toHaveBeenCalledWith({
      assignmentId: 'as-1',
      signature: 'data:image/png;base64,SIG',
      language: 'en',
      renderedText: form.renderedText,
    });
  });

  it('never calls the server when the pad is empty', async () => {
    const { component, service } = await render(ack());
    await component.confirm();
    expect(service.sign).not.toHaveBeenCalled();
  });

  it('shows the server refusal and does not pretend the form was signed', async () => {
    const { component, el, fixture } = await render(ack(), {
      sign: vi.fn().mockRejectedValue(new Error('The acknowledgement changed since you opened it')),
    });
    component.signature.set('data:image/png;base64,SIG');
    component.padEmpty.set(false);
    await component.confirm();
    fixture.detectChanges();
    expect(component.error()).toBeTruthy();
    expect(el.textContent).toContain('changed since you opened it');
    expect(component.isSigned()).toBe(false);
  });
});
