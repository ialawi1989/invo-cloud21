import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef, ModalService } from '../../../../../shared/modal/services/modal.service';
import { BranchConnectionService, BranchConnection } from '../../../services/branch.service';
import { ConnectBranchModalComponent } from '../connect-branch-modal/connect-branch-modal.component';
import { DisconnectBranchModalComponent } from '../disconnect-branch-modal/disconnect-branch-modal.component';

@Component({
  selector: 'app-branches-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './branches-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './branches-panel.component.scss'
})
export class BranchesPanelComponent implements OnInit {
  ref       = inject<ModalRef>(MODAL_REF);
  private modalSvc = inject(ModalService);
  private svc      = inject(BranchConnectionService) as BranchConnectionService;

  readonly branchList     = this.svc.branches;
  readonly branchesLoaded = this.svc.loaded;
  get branchCount(): number { return this.svc.connectedCount; }

  busy = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    if (!this.svc.loaded()) await this.svc.load();
  }

  openConnect(branch: BranchConnection): void {
    const ref = this.modalSvc.open(ConnectBranchModalComponent, {
      size: 'sm', closeOnBackdrop: true,
      data: { branch }
    });
  }

  openDisconnect(branch: BranchConnection): void {
    const ref = this.modalSvc.open(DisconnectBranchModalComponent, {
      size: 'sm', closeOnBackdrop: true,
      data: { branch }
    });
    ref.afterClosed().then((result: any) => {
      if (result?.disconnected) {
        this.svc.branches.update(bs => bs.map(b =>
          b.id === branch.id ? { ...b, terminalId: null, terminalName: null, terminalType: null, isConnected: false } : b
        ));
      }
    });
  }
}
