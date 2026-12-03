import { Injectable, inject, signal } from '@angular/core';

import { ModalService } from '@shared/modal/services/modal.service';

import { InventoryRequestPrintModalComponent } from '../components/inventory-request-print-modal/inventory-request-print-modal.component';
import type { InventoryRequestPrintOptions } from '../models/inventory-request-print.model';

const STORAGE_KEY = 'inventoryRequestPrintOptions';
const IMAGE_TIMEOUT_MS = 5000;

/**
 * Print flow of an inventory request, shared by the view and the form: ask for the options, let the paper
 * redraw with them, wait for its images, then open the browser print dialog. The choice is remembered.
 */
@Injectable({ providedIn: 'root' })
export class InventoryRequestPrintService {
  private modal = inject(ModalService);
  private readonly _options = signal<InventoryRequestPrintOptions>(this.saved());
  /** The paper binds to this. */
  readonly options = this._options.asReadonly();

  async print(): Promise<void> {
    const chosen = await this.modal
      .open<InventoryRequestPrintModalComponent, InventoryRequestPrintOptions, InventoryRequestPrintOptions>(
        InventoryRequestPrintModalComponent, { size: 'sm', data: this._options() },
      )
      .afterClosed();
    if (!chosen) return;
    this._options.set(chosen);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(chosen)); } catch { /* storage unavailable */ }
    await this.paperReady();
    window.print();
  }

  /** Resolves once the redrawn paper's images have loaded (or failed), so none prints blank. */
  private async paperReady(): Promise<void> {
    await new Promise((r) => setTimeout(r, 100));
    const images = Array.from(
      document.querySelectorAll<HTMLImageElement>('app-document-paper img, app-inventory-request-paper img'),
    );
    const loaded = Promise.all(images.map((img) => img.complete ? null : new Promise((r) => {
      img.addEventListener('load', r, { once: true });
      img.addEventListener('error', r, { once: true });
    })));
    await Promise.race([loaded, new Promise((r) => setTimeout(r, IMAGE_TIMEOUT_MS))]);
  }

  private saved(): InventoryRequestPrintOptions {
    try {
      const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      if (v) return { barcode: !!v.barcode, image: !!v.image };
    } catch { /* unreadable - use the defaults */ }
    // The printed request has always carried the barcode; images are opt-in.
    return { barcode: true, image: false };
  }
}
