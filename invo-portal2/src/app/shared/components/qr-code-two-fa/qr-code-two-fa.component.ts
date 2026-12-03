import {
  Component, OnInit, inject,
  ElementRef, QueryList, ViewChildren,
  ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { LanguageService } from '../../../core/i18n/language.service';
import { FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { AuthService } from '../../../core/auth/services/auth.service';
import { MODAL_DATA, MODAL_REF } from '../../modal/utils/modal.tokens';
import { ModalRef } from '../../modal/services/modal.service';

export interface TwoFaModalData {
  accessToken: string;
  email:       string;
  qrCode?:     string;
  codeStr?:    string;
  action?:     string;
  /**
   * The caller's own request checks the app code (turning 2FA off: `set2FA` does), so Continue just
   * hands it back. Otherwise the dialog checks it and closes only when the server accepts.
   */
  callerVerifies?: boolean;
}

export interface TwoFaResult {
  pincode?: string;
  OTP?:     string;
  isOTP?:   boolean;
  /** The server's reply to the successful check. */
  response?: any;
}

@Component({
  selector: 'app-qr-code-two-fa',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule],
  templateUrl: './qr-code-two-fa.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './qr-code-two-fa.component.scss'
})
export class QrCodeTwoFaComponent implements OnInit {
  private auth = inject(AuthService);
  private fb   = inject(FormBuilder);
  private lang = inject(LanguageService);
  /** No zone.js: what changes after a server reply has to be marked for rendering. */
  private cdr  = inject(ChangeDetectorRef);

  data = inject<TwoFaModalData>(MODAL_DATA);
  ref  = inject<ModalRef<TwoFaResult>>(MODAL_REF);

  @ViewChildren('pincodeInputs') pincodeInputs!: QueryList<ElementRef>;
  @ViewChildren('OTPInputs')     OTPInputs!: QueryList<ElementRef>;

  pincodeForm!: FormGroup;
  isRecoveryCode = false;
  codeMode       = 'scan';
  error:  boolean | null = null;
  error2: boolean | null = null;
  maskedEmail = '';
  errorText   = '';
  busy        = false;

  private searchTimer: any;

  ngOnInit(): void {
    this.pincodeForm = this.fb.group({
      pincode: this.fb.array(new Array(6).fill('').map(() => [''])),
      OTP:     this.fb.array(new Array(6).fill('').map(() => [''])),
    });
    this.maskedEmail = this.maskEmail(this.data.email);
  }

  get pincodeControls(): FormArray { return this.pincodeForm.get('pincode') as FormArray; }
  get OTPControls(): FormArray     { return this.pincodeForm.get('OTP') as FormArray; }
  getControl(i: number): FormControl    { return this.pincodeControls.at(i) as FormControl; }
  getOTPControl(i: number): FormControl { return this.OTPControls.at(i) as FormControl; }

  onInput(event: any, index: number): void {
    if (!/^\d$/.test(event.target.value)) { event.target.value = ''; return; }
    if (index < 5) this.pincodeInputs.toArray()[index + 1].nativeElement.focus();
    else           this.autoVerifyPincode();
  }
  onBackspace(event: KeyboardEvent, index: number): void {
    if (event.key === 'Backspace' && index > 0 && !(event.target as HTMLInputElement).value)
      this.pincodeInputs.toArray()[index - 1].nativeElement.focus();
    if (!this.pincodeForm.value.pincode.join('')) { this.error = null; this.errorText = ''; }
  }
  onInput2(event: any, index: number): void {
    if (index < 5) this.OTPInputs.toArray()[index + 1].nativeElement.focus();
    else           this.autoVerifyOTP();
  }
  onBackspace2(event: KeyboardEvent, index: number): void {
    if (event.key === 'Backspace' && index > 0 && !(event.target as HTMLInputElement).value)
      this.OTPInputs.toArray()[index - 1].nativeElement.focus();
    if (!this.pincodeForm.value.OTP.join('')) { this.error2 = null; this.errorText = ''; }
  }

  /** The last digit verifies by itself; the short delay lets the form control take that digit first. */
  private autoVerifyPincode(): void {
    if (this.data.callerVerifies) return;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.done(), 50);
  }
  private autoVerifyOTP(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.done2(), 50);
  }

  done(): Promise<void> {
    const pincode = this.pincodeForm.value.pincode.join('');
    if (pincode.length !== 6) return Promise.resolve();
    if (this.data.callerVerifies) { this.ref.close({ pincode }); return Promise.resolve(); }
    return this.verify(() => this.auth.validate2FaCode(this.data.accessToken, pincode), { pincode }, (ok) => (this.error = ok ? false : true));
  }
  done2(): Promise<void> {
    const OTP = this.pincodeForm.value.OTP.join('');
    if (OTP.length !== 6) return Promise.resolve();
    return this.verify(() => this.auth.validateOTP(this.data.accessToken, OTP), { OTP, isOTP: true }, (ok) => (this.error2 = ok ? false : true));
  }

  /**
   * Asks the server once and closes only on success, handing the reply to the caller: it carries the
   * session (or the terms to accept). Never ask twice for one code: an e-mailed code is single-use.
   */
  private async verify(request: () => Promise<any>, result: TwoFaResult, mark: (ok: boolean) => void): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.errorText = '';
    try {
      const response = await request();
      mark(response?.success === true);
      if (response?.success === true) this.ref.close({ ...result, response });
      else this.errorText = this.failureText(response);
    } catch (err) {
      mark(false);
      this.errorText = this.failureText(err);
    } finally {
      this.busy = false;
      this.cdr.markForCheck();
    }
  }

  /** The server's own wording matters when it is not just "wrong code" (a locked account, for one). */
  private failureText(response: any): string {
    const message: string = response?.msg || response?.error?.msg || '';
    if (message && !/^(wrong|invalid)/i.test(message)) return message;
    const wrongCode = response?.success === false || !!message;
    return this.lang.instant(wrongCode ? 'AUTH.TWO_FA.WRONG_CODE' : 'AUTH.ERRORS.GENERAL_ERROR');
  }

  checkDisable():  boolean { return this.pincodeForm.value.pincode.join('').length !== 6; }
  checkDisable2(): boolean { return this.pincodeForm.value.OTP.join('').length !== 6; }

  toggleMode(): void { this.codeMode = this.codeMode === 'scan' ? 'manual' : 'scan'; }
  async toggleRecoveryMode(): Promise<void> {
    this.isRecoveryCode = !this.isRecoveryCode;
    this.errorText = '';
    if (!this.isRecoveryCode) return;
    try {
      const response = await this.auth.reset2fa(this.data.accessToken);
      if (response?.success === false) this.errorText = response.msg || this.lang.instant('AUTH.ERRORS.SEND_CODE_FAILED');
    } catch {
      this.errorText = this.lang.instant('AUTH.ERRORS.SEND_CODE_FAILED');
    }
    this.cdr.markForCheck();
  }
  copyCode(): void { navigator.clipboard.writeText(this.data.codeStr ?? '').catch(console.error); }

  private maskEmail(email: string): string {
    if (!email) return '';
    const [local, domain] = email.split('@');
    if (!domain) return email;
    return `${local.slice(0, 2)}${'*'.repeat(Math.max(local.length - 2, 2))}@${domain}`;
  }
}
