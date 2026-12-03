import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

const MEASUREMENT = /^G-[A-Z0-9]{6,}$/i;

/**
 * Google Analytics 4 — Measurement ID (gtag injected on the live site),
 * numeric Property ID (read stats back via the GA Data API) and a
 * service-account JSON key (secret). Includes step-by-step "how to link"
 * guidance so a non-technical admin can connect it.
 */
@Component({
  selector: 'app-plugin-google-analytics-ga4',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './google-analytics-ga4.component.html',
})
export class GoogleAnalyticsGa4Component extends PluginFormBase implements OnInit {
  protected pluginName = 'GoogleAnalytics4';
  protected titleKey = 'PLUGINS.GA4.TITLE';

  readonly logo = 'assets/images/plugins/google_analytics_ga4_logo.svg';

  errors: { measurementId?: boolean; propertyId?: boolean; serviceKey?: boolean } = {};

  async ngOnInit(): Promise<void> {
    await this.init(['ga4_serviceKey']);
  }

  /** Hint shown in the key field — empty for new, "keep current" otherwise. */
  get keyPlaceholder(): string {
    return this.isNew || !this.plugin.settings.ga4_serviceKeySet
      ? ''
      : this.translate.instant('PLUGINS.COMMON.SECRET_KEEP_HINT');
  }

  onChange(): void { this.markDirty(); this.clearTestResult(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const s = this.plugin.settings;
    this.errors = {
      measurementId: !MEASUREMENT.test((s.ga4_measurementId ?? '').trim()),
      propertyId:    !/^\d{4,}$/.test((s.ga4_propertyId ?? '').trim()),
      // Key required only when none is stored yet and the user typed nothing.
      serviceKey:    !this.plugin.settings.ga4_serviceKeySet && !(s.ga4_serviceKey ?? '').trim(),
    };
    return !this.errors.measurementId && !this.errors.propertyId && !this.errors.serviceKey;
  }

  /** Build the save/test payload (untouched secret omitted). */
  private buildPayload(): Record<string, unknown> {
    const s = this.plugin.settings;
    const settings: Record<string, unknown> = {
      enable: !!s.enable,
      ga4_measurementId: (s.ga4_measurementId ?? '').trim(),
      ga4_propertyId: (s.ga4_propertyId ?? '').trim(),
    };
    if (this.shouldSendSecret('ga4_serviceKey') && (s.ga4_serviceKey ?? '').trim()) {
      settings['ga4_serviceKey'] = (s.ga4_serviceKey ?? '').trim();
    }
    return { ...this.basePayload(), settings };
  }

  test(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    void this.runTest(this.buildPayload());
  }

  save(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    void this.persist(this.buildPayload());
  }
}
