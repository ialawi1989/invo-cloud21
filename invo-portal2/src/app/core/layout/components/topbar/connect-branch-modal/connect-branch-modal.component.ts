import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { MODAL_DATA } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { BranchConnectionService, BranchConnection } from '../../../services/branch.service';

@Component({
  selector: 'app-connect-branch-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './connect-branch-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './connect-branch-modal.component.scss'
})
export class ConnectBranchModalComponent {
  ref  = inject<ModalRef>(MODAL_REF);
  data = inject<{ branch: BranchConnection }>(MODAL_DATA);
  private svc = inject(BranchConnectionService) as BranchConnectionService;

  token     = '';
  submitted = signal(false);
  loading   = signal(false);
  error     = signal('');

  async confirm(): Promise<void> {
    this.submitted.set(true);
    if (!this.token.trim()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      await this.svc.connect(this.data.branch.id, this.token.trim());
      this.ref.close({ connected: true });
    } catch (err: any) {
      this.error.set(err?.message ?? 'Connection failed. Check the token.');
    } finally {
      this.loading.set(false);
    }
  }
}
