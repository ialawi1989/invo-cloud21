import '../../account-i18n';
import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ApiService } from '@core/http/services/api.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { ModalRef } from '@shared/modal/services/modal.service';
import { MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';

export interface SalespersonRow { id: string; name: string; email: string; }

const PAGE = 20;

/**
 * "Manage Salespersons": the employees flagged as Salesperson, with search; more load as you scroll.
 * Picking a row closes the dialog with it. Employees are flagged on their own form ("Salesperson"),
 * so "New Salesperson" opens that screen in a new tab and the open document is not lost.
 */
@Component({
  selector: 'app-manage-salespersons-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, SearchDropdownComponent],
  templateUrl: './manage-salespersons-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './manage-salespersons-modal.component.scss',
})
export class ManageSalespersonsModalComponent implements OnInit {
  ref = inject<ModalRef<SalespersonRow | null>>(MODAL_REF);
  private api = inject(ApiService);
  private privileges = inject(PrivilegeService);

  roles = signal<{ id: string; name: string }[]>([]);
  role = signal<{ id: string; name: string } | null>(null);
  roleLabel = (r: { name: string }) => r?.name ?? '';
  sameRole = (a: any, b: any) => a?.id === b?.id;
  onRole(r: { id: string; name: string } | null): void { this.role.set(r ?? null); void this.load(true); }

  term = signal('');
  rows = signal<SalespersonRow[]>([]);
  loading = signal(false);
  private page = 1;
  private hasMore = true;
  private timer: any;
  private seq = 0;

  async ngOnInit(): Promise<void> {
    void this.load(true);
    try {
      const res: any = await this.privileges.getPrivilegeList({ page: 1, limit: 1000, searchTerm: '', sortBy: {} });
      const list: any[] = Array.isArray(res) ? res : res?.list ?? [];
      this.roles.set(list.map(p => ({ id: p.id ?? '', name: p.name ?? '' })).filter(p => p.id));
    } catch { this.roles.set([]); }
  }

  private async load(reset: boolean): Promise<void> {
    if (this.loading() && !reset) return;
    if (reset) { this.page = 1; this.hasMore = true; }
    if (!this.hasMore) return;
    const id = ++this.seq;
    this.loading.set(true);
    try {
      const res = await this.api.request<any>(this.api.post('employee/getEmployeeList', {
        page: this.page, limit: PAGE, searchTerm: this.term(), sortBy: {}, salesPersonsOnly: true, privilegeId: this.role()?.id ?? undefined,
      }));
      if (id !== this.seq) return;
      const list: SalespersonRow[] = (res?.data?.list ?? []).map((e: any) => ({ id: e.id, name: e.name, email: e.email ?? '' }));
      this.rows.update(cur => (reset ? list : [...cur, ...list]));
      this.hasMore = this.page < (res?.data?.pageCount ?? 1);
      this.page++;
    } finally {
      if (id === this.seq) this.loading.set(false);
    }
  }

  onTerm(v: string): void {
    this.term.set(v);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(true), 350);
  }

  onScroll(ev: Event): void {
    const el = ev.target as HTMLElement;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) void this.load(false);
  }

  createNew(): void { window.open('/employees/invitation/0', '_blank', 'noopener'); }
}
