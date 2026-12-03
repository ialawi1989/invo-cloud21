import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet } from '@angular/router';

import { PreviewService } from './services/preview.service';
import { NavigationService } from './features/navigation/services/navigation.service';
import { SiteNavComponent } from './features/navigation/components/site-nav/site-nav.component';
import { MobileIconBarComponent } from './features/navigation/components/mobile-icon-bar/mobile-icon-bar.component';

/**
 * Root layout shell. Owns the site-wide header and footer so every
 * route — customizer landing, blog index, blog post, category, etc. —
 * renders inside the same chrome. Route content goes into the
 * `<router-outlet>` slot between the two.
 *
 * Header/footer visibility, colours, and copy come from the
 * customizer's `PreviewService.globalSettings` so the dashboard's
 * postMessage updates still drive the entire page.
 */
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, SiteNavComponent, MobileIconBarComponent],
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.component.css',
})
export class AppComponent {
  private navigationService = inject(NavigationService);

  isCustomizeMode = false;
  constructor(private previewService: PreviewService) {
    this.isCustomizeMode = this.previewService.isCustomizeMode();
  }
  get settings() { return this.previewService.globalSettings; }

  /** True once a published/preview menu exists; gates the default links. */
  navHasMenu = computed(() => this.navigationService.hasMenu());
}
