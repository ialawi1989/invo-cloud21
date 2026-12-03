import {
  Component, OnInit, inject,
  ElementRef, QueryList, ViewChildren,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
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
}

export interface TwoFaResult {
  pincode?: string;
  OTP?:     string;
  isOTP?:   boolean;
}

@Component({
  selector: 'app-qr-code-two-fa',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './qr-code-two-fa.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './qr-code-two-fa.component.scss'
})
export class QrCodeTwoFaComponent implements OnInit {
  private auth = inject(AuthService);
  private fb   = inject(FormBuilder);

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
    if (!this.pincodeForm.value.pincode.join('')) this.error = null;
  }
  onInput2(event: any, index: number): void {
    if (index < 5) this.OTPInputs.toArray()[index + 1].nativeElement.focus();
    else           this.autoVerifyOTP();
  }
  onBackspace2(event: KeyboardEvent, index: number): void {
    if (event.key === 'Backspace' && index > 0 && !(event.target as HTMLInputElement).value)
      this.OTPInputs.toArray()[index - 1].nativeElement.focus();
    if (!this.pincodeForm.value.OTP.join('')) this.error2 = null;
  }

  private autoVerifyPincode(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(async () => {
      const pincode = this.pincodeForm.value.pincode.join('');
      if (pincode.length === 6) {
        const result = await this.auth.validate2FaCode(this.data.accessToken, pincode);
        this.error = !result.success;
        if (result.success) this.ref.close({ pincode });
      }
    }, 50);
  }
  private autoVerifyOTP(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(async () => {
      const OTP = this.pincodeForm.value.OTP.join('');
      if (OTP.length === 6) {
        const result = await this.auth.validateOTP(this.data.accessToken, OTP);
        this.error2 = !result.success;
        if (result.success) this.ref.close({ OTP, isOTP: true });
      }
    }, 50);
  }

  done(): void {
    const pincode = this.pincodeForm.value.pincode.join('');
    if (pincode.length === 6) this.ref.close({ pincode });
  }
  done2(): void {
    const OTP = this.pincodeForm.value.OTP.join('');
    if (OTP.length === 6) this.ref.close({ OTP, isOTP: true });
  }

  checkDisable():  boolean { return this.pincodeForm.value.pincode.join('').length !== 6; }
  checkDisable2(): boolean { return this.pincodeForm.value.OTP.join('').length !== 6; }

  toggleMode(): void { this.codeMode = this.codeMode === 'scan' ? 'manual' : 'scan'; }
  toggleRecoveryMode(): void {
    this.isRecoveryCode = !this.isRecoveryCode;
    if (this.isRecoveryCode) this.auth.reset2fa(this.data.accessToken);
  }
  copyCode(): void { navigator.clipboard.writeText(this.data.codeStr ?? '').catch(console.error); }

  private maskEmail(email: string): string {
    if (!email) return '';
    const [local, domain] = email.split('@');
    if (!domain) return email;
    return `${local.slice(0, 2)}${'*'.repeat(Math.max(local.length - 2, 2))}@${domain}`;
  }
}
