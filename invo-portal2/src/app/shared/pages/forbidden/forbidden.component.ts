import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AuthService } from '@core/auth/services/auth.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { ApiService } from '@core/http/services/api.service';
import { ModalService } from '@shared/modal/services/modal.service';
import {
  ConfirmModalComponent,
  ConfirmModalData,
} from '@shared/modal/demo/confirm-modal.component';
import { ToastService } from '@shared/components/toast/services/toast.service';

/**
 * 403 — friendly "you don't have access" page.
 * ────────────────────────────────────────────
 * Reached via `privilegeGuard`, which passes `{ permissionPath, redirectTo,
 * attemptedUrl }` through router state. Shows the viewer their role, the
 * module/page they hit, and a **Request access** action that notifies an
 * administrator (a soft request — the admin decides). Replaces the bare
 * 403 code page.
 */
@Component({
  selector: 'app-forbidden',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule],
  templateUrl: './forbidden.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './forbidden.component.scss',
})
export class ForbiddenComponent implements OnInit {
  private router    = inject(Router);
  private auth      = inject(AuthService);
  private privileges = inject(PrivilegeService);
  private api       = inject(ApiService);
  private modal     = inject(ModalService);
  private toast     = inject(ToastService);
  private translate = inject(TranslateService);

  sending = signal(false);
  /** A request is open for this page, so the button stays off until the admin decides. */
  requested = signal(false);

  /** Router state passed by the guard on deny. */
  private readonly st: { permissionPath?: string; attemptedUrl?: string } =
    (history.state ?? {}) as any;

  roleLabel = computed<string>(() => {
    const emp: any = this.auth.currentEmployee;
    return emp?.role || emp?.privilegeName || emp?.name || emp?.employeeName || '—';
  });

  moduleLabel = computed<string>(() => this.humanize((this.st.permissionPath ?? '').split('.')[0]));

  pageLabel = computed<string>(() => {
    const url = this.st.attemptedUrl ?? '';
    const seg = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
    return seg ? this.humanize(seg) : this.moduleLabel();
  });

  /** "accountSecurity" → "Account"; "bankingOverview" → "Banking Overview". */
  private humanize(key: string): string {
    if (!key) return '—';
    const words = key
      .replace(/Security$/i, '')
      .replace(/[-_]/g, ' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .trim();
    return words
      ? words.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
      : '—';
  }

  /**
   * Access may have been granted since the guard denied this page (an approved
   * access request). Re-load the privileges and, if the page is now allowed,
   * go straight to it.
   */
  async ngOnInit(): Promise<void> {
    const path = this.st.permissionPath;
    if (!path) return;
    if (await this.auth.refreshPrivileges() && this.privileges.check(path)) {
      void this.router.navigateByUrl(this.st.attemptedUrl || '/dashboard');
    }
  }

  async requestAccess(): Promise<void> {
    const ref = this.modal.open<ConfirmModalComponent, ConfirmModalData, boolean>(
      ConfirmModalComponent,
      {
        size: 'sm',
        data: {
          title:   this.translate.instant('ERRORS.FORBIDDEN_REQUEST_TITLE'),
          message: this.translate.instant('ERRORS.FORBIDDEN_REQUEST_MSG', { page: this.pageLabel() }),
          confirm: this.translate.instant('ERRORS.FORBIDDEN_REQUEST_SEND'),
        },
        closeOnBackdrop: true,
      },
    );
    if (!(await ref.afterClosed())) return;

    this.sending.set(true);
    try {
      const emp: any = this.auth.currentEmployee;
      const res = await this.api.request<any>(
        this.api.post('employee/requestAccess', {
          permissionPath: this.st.permissionPath ?? '',
          module:         this.moduleLabel(),
          page:           this.pageLabel(),
          attemptedUrl:   this.st.attemptedUrl ?? '',
          employeeId:     emp?.id ?? null,
        }),
      );
      if (res?.success === false) {
        this.toast.error('ERRORS.FORBIDDEN_REQUEST_FAILED');
      } else if (res?.data?.alreadyPending) {
        this.requested.set(true);
        this.toast.info('ERRORS.FORBIDDEN_REQUEST_PENDING');
      } else {
        this.requested.set(true);
        this.toast.success('ERRORS.FORBIDDEN_REQUEST_SENT');
      }
    } catch {
      this.toast.error('ERRORS.FORBIDDEN_REQUEST_FAILED');
    } finally {
      this.sending.set(false);
    }
  }
}
