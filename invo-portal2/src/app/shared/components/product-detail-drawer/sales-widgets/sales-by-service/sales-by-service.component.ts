import { Component, HostBinding, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MynumberPipe } from '../../../../../core/pipes';
import { ProductsService, SalesByServiceRow } from '../../../../../features/products/services/products.service';
import { VisibleDirective } from '../../../../directives/visible.directive';

/**
 * "Sales By Service" widget — lives inside the product details drawer's
 * Sales tab. Loads its own data whenever the parent updates the product id
 * via `[productId]` input.
 */
@Component({
  selector: 'app-sales-by-service',
  standalone: true,
  imports: [CommonModule, TranslateModule, MynumberPipe],
  hostDirectives: [VisibleDirective],
  templateUrl: './sales-by-service.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sales-by-service.component.scss',
})
export class SalesByServiceComponent implements OnInit {
  @Input() productId: string | null = null;

  private svc = inject(ProductsService);
  private visibility = inject(VisibleDirective);

  hasLoaded = false;
  @HostBinding('class.loaded') get loadedClass() { return this.hasLoaded; }
  loading = signal(false);
  rows    = signal<SalesByServiceRow[]>([]);

  ngOnInit(): void {
    this.visibility.visible.subscribe(() => {
      if (!this.hasLoaded) this.load();
    });
  }

  private async load(): Promise<void> {
    if (!this.productId) return;
    this.loading.set(true);
    try {
      const data = await this.svc.getProductSalesByService(this.productId);
      this.rows.set(data);
    } catch (e) {
      console.error('[sales-by-service] load failed', e);
    } finally {
      this.loading.set(false);
      this.hasLoaded = true;
    }
  }
}
