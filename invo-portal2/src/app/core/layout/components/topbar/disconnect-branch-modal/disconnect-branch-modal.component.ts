import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { MODAL_DATA } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { BranchConnectionService, BranchConnection } from '../../../services/branch.service';

@Component({
  selector: 'app-disconnect-branch-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './disconnect-branch-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './disconnect-branch-modal.component.scss'
})
export class DisconnectBranchModalComponent {
  ref  = inject<ModalRef>(MODAL_REF);
  data = inject<{ branch: BranchConnection }>(MODAL_DATA);
  private svc = inject(BranchConnectionService) as BranchConnectionService;

  password  = '';
  submitted = signal(false);
  loading   = signal(false);
  error     = signal('');

  async confirm(): Promise<void> {
    this.submitted.set(true);
    if (!this.password.trim()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      await this.svc.disconnectWithPassword(this.data.branch.id, this.password);
      this.ref.close({ disconnected: true });
    } catch (err: any) {
      this.error.set(err?.error?.message ?? err?.message ?? 'Incorrect password. Please try again.');
    } finally {
      this.loading.set(false);
    }
  }
}
