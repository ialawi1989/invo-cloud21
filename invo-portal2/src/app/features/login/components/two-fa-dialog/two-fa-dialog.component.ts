import { Component, ElementRef, EventEmitter, Input, Output, QueryList, ViewChildren, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { AuthService } from '../../../../core/auth/services/auth.service';

@Component({
  selector: 'app-two-fa-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './two-fa-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './two-fa-dialog.component.scss'
})
export class TwoFaDialogComponent {
  @Input() accessToken = '';
  @Input() email = '';
  @Input() qrCode = '';
  @Input() codeStr = '';
  @Input() action = 'unset'; // 'setup' | 'unset'

  @Output() verified = new EventEmitter<{ pincode?: string; OTP?: string; isOTP?: boolean }>();
  @Output() dismiss = new EventEmitter<void>();

  @ViewChildren('pinInputs') pinInputElements!: QueryList<ElementRef>;
  @ViewChildren('otpInputs') otpInputElements!: QueryList<ElementRef>;

  private fb = new FormBuilder();
  private auth: AuthService;

  pincodeForm: FormGroup;
  isRecoveryCode = signal(false);
  codeMode = signal<'scan' | 'manual'>('scan');
  pinError = signal<boolean | null>(null);
  otpError = signal<boolean | null>(null);
  copied = signal(false);

  get maskedEmail(): string {
    if (!this.email) return '***';
    const [user, domain] = this.email.split('@');
    if (!domain) return '***';
    const visible = user.substring(0, Math.min(2, user.length));
    return `${visible}***@${domain}`;
  }

  get pincodeControls(): FormArray {
    return this.pincodeForm.get('pincode') as FormArray;
  }

  get otpControls(): FormArray {
    return this.pincodeForm.get('otp') as FormArray;
  }

  constructor(auth: AuthService) {
    this.auth = auth;
    this.pincodeForm = this.fb.group({
      pincode: this.fb.array(Array(6).fill('').map(() => [''])),
      otp: this.fb.array(Array(6).fill('').map(() => ['']))
    });
  }

  asPinControl(i: number): FormControl {
    return this.pincodeControls.controls[i] as FormControl;
  }

  asOtpControl(i: number): FormControl {
    return this.otpControls.controls[i] as FormControl;
  }

  // ==================== Pin Inputs ====================

  onPinInput(event: any, index: number) {
    const value = event.target.value;
    if (!/^\d$/.test(value)) { event.target.value = ''; return; }
    if (index < 5) {
      this.pinInputElements.toArray()[index + 1].nativeElement.focus();
    } else {
      this.validatePincode();
    }
  }

  onPinBackspace(event: KeyboardEvent, index: number) {
    if (event.key === 'Backspace' && index > 0 && !(event.target as HTMLInputElement).value) {
      this.pinInputElements.toArray()[index - 1].nativeElement.focus();
    }
    if (this.getPincode().length === 0) this.pinError.set(null);
  }

  // ==================== OTP Inputs ====================

  onOtpInput(event: any, index: number) {
    if (index < 5) {
      this.otpInputElements.toArray()[index + 1].nativeElement.focus();
    }
  }

  onOtpBackspace(event: KeyboardEvent, index: number) {
    if (event.key === 'Backspace' && index > 0 && !(event.target as HTMLInputElement).value) {
      this.otpInputElements.toArray()[index - 1].nativeElement.focus();
    }
    if (this.getOtp().length === 0) this.otpError.set(null);
  }

  // ==================== Helpers ====================

  private getPincode(): string {
    return this.pincodeForm.value.pincode.join('');
  }

  private getOtp(): string {
    return this.pincodeForm.value.otp.join('');
  }

  isPincodeComplete(): boolean {
    return this.getPincode().length === 6;
  }

  isOtpComplete(): boolean {
    return this.getOtp().length === 6;
  }

  toggleCodeMode() {
    this.codeMode.set(this.codeMode() === 'scan' ? 'manual' : 'scan');
  }

  copyCode() {
    navigator.clipboard.writeText(this.codeStr).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    });
  }

  sendRecoveryEmail() {
    this.auth.reset2fa(this.accessToken);
  }

  // ==================== Validation ====================

  private debounceTimer: any;

  async validatePincode() {
    const pin = this.getPincode();
    if (pin.length !== 6) return;
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(async () => {
      const result = await this.auth.validate2FaCode(this.accessToken, pin);
      this.pinError.set(!result.success);
    }, 50);
  }

  // ==================== Submit ====================

  submitPincode() {
    const pincode = this.getPincode();
    if (pincode.length !== 6) return;
    this.verified.emit({ pincode });
  }

  submitOTP() {
    const OTP = this.getOtp();
    if (OTP.length !== 6) return;
    this.verified.emit({ OTP, isOTP: true });
  }
}
