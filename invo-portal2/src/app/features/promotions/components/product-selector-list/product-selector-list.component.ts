import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { ProductInfo } from '../../models/coupons.model';
import { PromoProductPickerComponent } from '../product-picker/product-picker.component';

/**
 * A list of product pickers ("this OR that"), each removable, plus an add
 * button — the legacy `app-product-selector-list-component`. Emits the whole
 * new list on every change (empty slots are kept so the user can fill them).
 */
@Component({
  selector: 'app-product-selector-list',
  standalone: true,
  imports: [TranslateModule, PromoProductPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './product-selector-list.component.html',
  styleUrl: './product-selector-list.component.scss',
})
export class ProductSelectorListComponent {
  items = input<ProductInfo[]>([]);
  itemsChange = output<ProductInfo[]>();

  set(index: number, product: ProductInfo | undefined): void {
    const next = [...(this.items() ?? [])];
    next[index] = (product ?? {}) as ProductInfo;
    this.itemsChange.emit(next);
  }
  add(): void {
    this.itemsChange.emit([...(this.items() ?? []), {} as ProductInfo]);
  }
  remove(index: number): void {
    this.itemsChange.emit((this.items() ?? []).filter((_, i) => i !== index));
  }
}
