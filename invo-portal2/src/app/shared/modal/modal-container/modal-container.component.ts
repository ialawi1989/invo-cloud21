import {
  Component, Input, OnInit, ViewChild, ViewContainerRef,
  InjectionToken, Injector, Type, ChangeDetectionStrategy, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalRef } from '../services/modal.service';
import { MODAL_DATA, MODAL_REF } from '../utils/modal.tokens';

export { MODAL_DATA, MODAL_REF };

@Component({
  selector: 'app-modal-container',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './modal-container.component.html',
  styleUrl: './modal-container.component.scss',
})
export class ModalContainerComponent implements OnInit {
  @Input() closeable        = true;
  @Input() size: string     = 'md';
  @Input() modalRef!:        ModalRef;
  @Input() contentComponent!: Type<any>;
  @Input() contentInjector!: Injector;   // ← passed from ModalService

  @ViewChild('outlet', { read: ViewContainerRef, static: true })
  outlet!: ViewContainerRef;

  ngOnInit(): void {
    // Pass the child injector so MODAL_DATA and MODAL_REF resolve correctly
    this.outlet.createComponent(this.contentComponent, {
      injector: this.contentInjector,
    });
  }
}
