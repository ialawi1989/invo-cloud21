import {
  Component, OnInit, inject, signal, computed,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { LanguageService } from '../../../../i18n/language.service';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../../../auth/services/auth.service';
import { CompanyService } from '../../../../auth/services/company.service';
import { PrivilegeService } from '../../../../auth/privileges/services/privilege.service';
import { Company, resolveAvatarUrl, resolveEmployeeName, resolveInitials } from '../../../../auth/models/auth.models';
import { MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef, ModalService } from '../../../../../shared/modal/services/modal.service';
import { EmployeeAvatarService } from '../../../../auth/services/employee-avatar.service';
import { EmployeeAiOverrideComponent } from '../../../../ai/employee-ai-override/employee-ai-override.component';

@Component({
  selector: 'app-company-switcher',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, TranslateModule],
  templateUrl: './company-switcher.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './company-switcher.component.scss'
})
export class CompanySwitcherComponent implements OnInit {
  private auth   = inject(AuthService);
  private modal  = inject(ModalService);
  ref            = inject<ModalRef>(MODAL_REF);
  companyService = inject(CompanyService);
  private privileges = inject(PrivilegeService);
  private avatars    = inject(EmployeeAvatarService);
  /** Group-wide figures: only for employees holding the Companies Overview privilege (super admins always). */
  get canSeeOverview(): boolean { return this.privileges.isSuperAdmin || this.privileges.check('companiesOverviewSecurity.access'); }

  loading    = signal(false);
  langService = inject(LanguageService);
  loggingOut = signal(false);
  switching  = signal<string | null>(null);
  /** The company the user clicked: its password step is open under it. */
  pending    = signal<Company | null>(null);
  /** The other companies are blurred until the user chooses to show them. */
  revealed   = signal(false);
  password   = '';
  pwError    = signal('');

  employee    = toSignal(this.auth.employee$, { initialValue: this.auth.currentEmployee });
  avatarBroken = signal(false);
  avatarUrl   = computed(() => (this.avatarBroken() ? null : resolveAvatarUrl(this.employee())));
  displayName = computed(() => resolveEmployeeName(this.employee()));
  email       = computed(() => this.employee()?.email ?? '');
  initials    = computed(() => resolveInitials(this.employee()));

  /** Open the per-employee Content AI override (personal key that
   *  overrides the company-wide Content AI plugin). */
  openAiOverride(): void {
    this.ref.dismiss();
    this.modal.open(EmployeeAiOverrideComponent, { size: 'md', closeOnBackdrop: true });
  }

  async ngOnInit(): Promise<void> {
    void this.avatars.sync();
    if (this.companyService.companies().length === 0) {
      this.loading.set(true);
      await this.companyService.loadCompanies(
        this.companyService.currentCompany()?.id
      );
      this.loading.set(false);
    }
  }

  /**
   * Blurred = the user sees this company only because they are a super admin, not because someone gave them access to it
   * (`hasGrant`, sent by the backend), so a person at a shared screen cannot read its name. Granted companies, the current one,
   * the one being switched to, and everything after "Show" are clear. Without the flag (older backend) it stays blurred.
   */
  isProtected(company: Company): boolean {
    return !this.revealed()
      && company['hasGrant'] !== true
      && company.id !== this.companyService.currentCompany()?.id
      && this.pending()?.id !== company.id;
  }

  hasProtected = computed(() =>
    this.companyService.companies().some(c => c.id !== this.companyService.currentCompany()?.id && c['hasGrant'] !== true));

  /** Clicking another company opens its password step (clicking it again closes it). */
  onSwitch(company: Company): void {
    if (company.id === this.companyService.currentCompany()?.id || this.switching() !== null) return;
    if (this.pending()?.id === company.id) { this.cancelSwitch(); return; }
    this.password = '';
    this.pwError.set('');
    this.pending.set(company);
  }

  cancelSwitch(): void { this.pending.set(null); this.password = ''; this.pwError.set(''); }

  /** Checks the password, then switches. */
  async confirmSwitch(): Promise<void> {
    const company = this.pending();
    if (!company) return;
    if (!this.password.trim()) { this.pwError.set('COMPANY_SWITCHER.PASSWORD_REQUIRED'); return; }
    this.switching.set(company.id);
    this.pwError.set('');
    try {
      if (!(await this.companyService.validatePassword(this.password))) {
        this.pwError.set('COMPANY_SWITCHER.PASSWORD_WRONG');
        this.switching.set(null);
        return;
      }
    } catch {
      this.pwError.set('COMPANY_SWITCHER.PASSWORD_WRONG');
      this.switching.set(null);
      return;
    }
    await this.doSwitch(company);
  }

  private async doSwitch(company: Company): Promise<void> {
    this.switching.set(company.id);
    try {
      const res = await this.companyService.switchCompany(company.id);

      if (res?.data?.accessToken) {
        // Mirror v16: set the new access token
        this.auth.setAccessToken(res.data.accessToken);

        // Update stored employee if returned
        if (res.data.employee) {
          this.auth.storeSession({ success: true, data: res.data });
        }

        // Update current company
        const newCompany: Company = res.data.company ?? company;
        this.companyService.setCurrentCompany(newCompany);

        this.ref.close({ switched: true, company: newCompany });

        // Full reload to reinitialize all feature data for the new company
        window.location.href = '/';
      }
    } catch (err) {
      console.error('Switch company failed:', err);
    } finally {
      this.switching.set(null);
    }
  }

  async onLogout(): Promise<void> {
    this.loggingOut.set(true);
    this.ref.dismiss();
    await this.auth.logout();
  }
}
