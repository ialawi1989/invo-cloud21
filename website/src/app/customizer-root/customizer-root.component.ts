import { Component, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';

import { PreviewService } from '../services/preview.service';
import { DynamicComponentComponent } from '../shared/components/dynamic-component/dynamic-component.component';

/**
 * Customizer landing page body. The site-wide header/footer chrome
 * lives in AppComponent so it wraps every route (blog included);
 * this component only renders the dynamic-component canvas slotted
 * into `<router-outlet>`.
 */
@Component({
  selector: 'app-customizer-root',
  standalone: true,
  imports: [CommonModule, DynamicComponentComponent],
  templateUrl: './customizer-root.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './customizer-root.component.css',
})
export class CustomizerRoot {
  constructor(private previewService: PreviewService) {}
  get components() { return this.previewService.components; }
  sortedComponents = computed(() => [...this.previewService.components()].sort((a, b) => a.order - b.order));
}
