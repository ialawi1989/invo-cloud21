import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { LanguageService } from '@core/i18n/language.service';
import { SegmentedToggleComponent } from '@shared/components/segmented-toggle/segmented-toggle.component';
import { SignaturePadComponent } from '@shared/components/signature-pad/signature-pad.component';
import { ToastService } from '@shared/components/toast/services/toast.service';
import { ListSkeletonComponent } from '@shared/components/skeleton/list-skeleton/list-skeleton.component';

import { HrError, describeError } from '../../hr-error';
import {
  AckLanguage,
  AssetAcknowledgement,
  EmployeeAssetService,
} from '../../services/employee-asset.service';
import { saveBlob } from './utils/save-blob';

/**
 * Pick the form language: the UI language when the form exists in it, else English.
 * Pure so the fallback rule is tested without a component.
 */
export function ackLanguageFor(uiLang: string | null | undefined): AckLanguage {
  return uiLang === 'ar' ? 'ar' : 'en';
}

/**
 * Whether the Confirm button may be pressed.
 *
 * Empty pad, a form that is not Pending, a caller the server says cannot sign,
 * or a request already in flight all disable it. The server re-checks every one
 * of these; this only stops the obviously futile click.
 */
export function canConfirm(opts: {
  padEmpty: boolean;
  canSign: boolean;
  status: string | null | undefined;
  busy: boolean;
}): boolean {
  return !opts.padEmpty && opts.canSign && opts.status === 'Pending' && !opts.busy;
}

/**
 * The asset acknowledgement page: the full pre-filled text, read-only, a
 * signature pad under it, Clear and Confirm.
 *
 * Reached from an asset card ("Open acknowledgement") or, for the employee
 * themselves, a link on their own account. Who may sign is the SERVER's call
 * (`canSign`): the employee, or an HR user holding `employeeAssetSecurity.sign`
 * in front of the employee on the same device. The route therefore carries no
 * HR grant guard — the assignment id does not say whose asset it is, and the
 * server refuses anyone who is neither the subject nor a viewer.
 */
@Component({
  selector: 'app-asset-acknowledgement',
  standalone: true,
  imports: [CommonModule, TranslateModule, SegmentedToggleComponent, SignaturePadComponent, ListSkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './asset-acknowledgement.component.html',
  styleUrls: ['./asset-acknowledgement.component.scss'],
})
export class AssetAcknowledgementComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(EmployeeAssetService);
  private readonly location = inject(Location);
  private readonly toast = inject(ToastService);
  private readonly lang = inject(LanguageService);

  readonly assignmentId = this.route.snapshot.paramMap.get('assignmentId') ?? '';

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<HrError | null>(null);
  readonly ack = signal<AssetAcknowledgement | null>(null);

  /** PNG data URL from the pad, or '' while it is empty. */
  readonly signature = signal('');
  readonly padEmpty = signal(true);

  /** The form language. Starts from the UI language; switchable while Pending. */
  readonly language = signal<AckLanguage>(ackLanguageFor(this.lang.current()));

  readonly languageOptions = [
    { value: 'en', label: 'EMPLOYEES.ASSETS.ACK.LANG_EN' },
    { value: 'ar', label: 'EMPLOYEES.ASSETS.ACK.LANG_AR' },
  ];

  readonly isPending = computed(() => this.ack()?.status === 'Pending');
  readonly isSigned = computed(() => this.ack()?.status === 'Signed');
  readonly confirmEnabled = computed(() => canConfirm({
    padEmpty: this.padEmpty(),
    canSign: this.ack()?.canSign === true,
    status: this.ack()?.status,
    busy: this.busy(),
  }));

  /** The text is shown in its own language's direction, whatever the UI is. */
  readonly textDir = computed(() => (this.ack()?.language === 'ar' ? 'rtl' : 'ltr'));

  constructor() {
    effect(() => {
      const language = this.language();
      untracked(() => void this.load(language));
    });
  }

  async load(language: AckLanguage = this.language()): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.ack.set(await this.service.acknowledgement(this.assignmentId, language));
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.loading.set(false);
    }
  }

  onLanguage(value: string): void {
    // A signed form is fixed in the language it was signed in.
    if (!this.isPending()) return;
    this.signature.set('');
    this.padEmpty.set(true);
    this.language.set(value === 'ar' ? 'ar' : 'en');
  }

  async confirm(): Promise<void> {
    const a = this.ack();
    if (!a || !this.confirmEnabled()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.service.sign({
        assignmentId: this.assignmentId,
        signature: this.signature(),
        language: a.language,
        // Echo what was on screen: the server refuses if the form changed meanwhile.
        renderedText: a.renderedText,
      });
      this.toast.success('EMPLOYEES.ASSETS.ACK.SAVED');
      this.signature.set('');
      this.padEmpty.set(true);
      await this.load(a.language);
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(false);
    }
  }

  async download(): Promise<void> {
    const a = this.ack();
    if (!a || !this.isSigned()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { blob, fileName } = await this.service.downloadAcknowledgementPdf(a.id);
      saveBlob(blob, fileName);
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(false);
    }
  }

  back(): void { this.location.back(); }
}
