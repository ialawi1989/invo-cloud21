import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

// Accepts any of the Google tag / container id shapes: Tag Manager (GTM-),
// Google tag (GT-), GA4 measurement (G-) or Google Ads (AW-).
const TAG_ID = /^(GTM|GT|G|AW)-[A-Z0-9]{4,}$/i;

/**
 * Google Tag — a marketing tag/container id (GTM-…, GT-…, G-…, AW-…) that the
 * live storefront injects via gtag.js / Tag Manager. No server-side read-back,
 * so there is no service key or connection test — just the id + enable.
 */
@Component({
  selector: 'app-plugin-google-tag',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './google-tag.component.html',
})
export class GoogleTagComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'GoogleTag';
  protected titleKey = 'PLUGINS.GTAG.TITLE';

  readonly logo = 'assets/images/plugins/google_tag_logo.svg';

  errors: { tagId?: boolean } = {};

  async ngOnInit(): Promise<void> {
    await this.init();
  }

  onChange(): void { this.markDirty(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const s = this.plugin.settings;
    this.errors = { tagId: !TAG_ID.test((s.gtag_tagId ?? '').trim()) };
    return !this.errors.tagId;
  }

  private buildPayload(): Record<string, unknown> {
    const s = this.plugin.settings;
    return {
      ...this.basePayload(),
      settings: {
        enable: !!s.enable,
        gtag_tagId: (s.gtag_tagId ?? '').trim(),
      },
    };
  }

  save(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    void this.persist(this.buildPayload());
  }
}
