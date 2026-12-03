import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

// URL-prefix property (https://example.com/) OR domain property (sc-domain:example.com).
const SITE_URL = /^(https?:\/\/[^\s]+|sc-domain:[^\s]+)$/i;

/**
 * Google Search Console — the tenant's OWN verified property (only needed
 * for a custom domain) + a service-account JSON key (secret). The shared
 * `sc-domain:invopos.shop` slice is added server-side automatically from the
 * tenant slug, so a slug-only store needs no property here.
 */
@Component({
  selector: 'app-plugin-google-search-console',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './google-search-console.component.html',
})
export class GoogleSearchConsoleComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'GoogleSearchConsole';
  protected titleKey = 'PLUGINS.GSC.TITLE';

  readonly logo = 'assets/images/plugins/google_search_console_logo.svg';

  errors: { siteUrl?: boolean; serviceKey?: boolean } = {};

  async ngOnInit(): Promise<void> {
    await this.init(['gsc_serviceKey']);
  }

  get keyPlaceholder(): string {
    return this.isNew || !this.plugin.settings.gsc_serviceKeySet
      ? ''
      : this.translate.instant('PLUGINS.COMMON.SECRET_KEEP_HINT');
  }

  onChange(): void { this.markDirty(); this.clearTestResult(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const s = this.plugin.settings;
    // Property URL is optional — a slug-only store relies on the server-side
    // shared property. If provided (custom domain), it must be a valid URL.
    const url = (s.gsc_siteUrl ?? '').trim();
    this.errors = {
      siteUrl:    !!url && !SITE_URL.test(url),
      serviceKey: !this.plugin.settings.gsc_serviceKeySet && !(s.gsc_serviceKey ?? '').trim(),
    };
    return !this.errors.siteUrl && !this.errors.serviceKey;
  }

  /** Build the save/test payload (untouched secret omitted). */
  private buildPayload(): Record<string, unknown> {
    const s = this.plugin.settings;
    const settings: Record<string, unknown> = {
      enable: !!s.enable,
      gsc_siteUrl: (s.gsc_siteUrl ?? '').trim(),
    };
    if (this.shouldSendSecret('gsc_serviceKey') && (s.gsc_serviceKey ?? '').trim()) {
      settings['gsc_serviceKey'] = (s.gsc_serviceKey ?? '').trim();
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
