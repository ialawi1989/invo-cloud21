import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { TabDataEditorComponent } from '@shared/components/tab-builder/tab-data-editor/tab-data-editor.component';
import { TabDataMap, TabTemplate } from '@shared/components/tab-builder/models/tab-builder.types';
import { TabBuilderSettingsService } from '../../../../../settings/services/tab-builder.service';
import { Product } from '../../../../models/product-form.model';
import { Fields } from '../../../../models/product-fields.model';

/**
 * Product-form section mounting the shared `TabDataEditorComponent`.
 * Fetches the company-wide templates once, then renders only active tabs
 * for the user to fill in. Writes back to `productInfo.tabBuilder`.
 */
@Component({
  selector: 'app-pf-tab-builder',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterModule, TranslateModule, TabDataEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tab-builder-section.component.html',
  styleUrl: './tab-builder-section.component.scss',
})
export class ProductTabBuilderSectionComponent implements OnInit {
  private tabBuilderSvc = inject(TabBuilderSettingsService);

  productInfo   = input.required<Product>();
  productForm   = input.required<FormGroup>();
  fieldsOptions = input<Fields | null>(null);

  templates = signal<TabTemplate[]>([]);
  value     = signal<TabDataMap>({});
  loading   = signal<boolean>(true);

  async ngOnInit(): Promise<void> {
    // Seed local value from the product first so the editor renders saved data
    // even while templates are still loading.
    const p = this.productInfo();
    this.value.set({ ...((p?.tabBuilder as TabDataMap) ?? {}) });

    try {
      this.templates.set(await this.tabBuilderSvc.getTemplates());
    } finally {
      this.loading.set(false);
    }
  }

  onChange(next: TabDataMap): void {
    this.value.set(next);
    const p = this.productInfo();
    if (p) p.tabBuilder = next;
    this.productForm().markAsDirty();
  }
}
