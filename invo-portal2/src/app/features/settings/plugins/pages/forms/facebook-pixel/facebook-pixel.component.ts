import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

// Meta Pixel IDs are numeric, typically 15–16 digits.
const PIXEL_ID = /^\d{10,20}$/;

/**
 * Facebook (Meta) Pixel — a numeric Pixel ID the live storefront injects to
 * track visits and conversions. An optional Conversions API access token
 * (secret) enables server-side events; blank on load, only sent when re-typed.
 */
@Component({
  selector: 'app-plugin-facebook-pixel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './facebook-pixel.component.html',
})
export class FacebookPixelComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'FacebookPixel';
  protected titleKey = 'PLUGINS.FBPIXEL.TITLE';

  readonly logo = 'assets/images/plugins/facebook_pixel_logo.svg';

  errors: { pixelId?: boolean } = {};

  async ngOnInit(): Promise<void> {
    await this.init(['fbpixel_accessToken']);
  }

  /** Hint shown in the token field — empty for new, "keep current" otherwise. */
  get tokenPlaceholder(): string {
    return this.isNew || !this.plugin.settings.fbpixel_accessTokenSet
      ? ''
      : this.translate.instant('PLUGINS.COMMON.SECRET_KEEP_HINT');
  }

  onChange(): void { this.markDirty(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const s = this.plugin.settings;
    this.errors = { pixelId: !PIXEL_ID.test((s.fbpixel_pixelId ?? '').trim()) };
    return !this.errors.pixelId;
  }

  private buildPayload(): Record<string, unknown> {
    const s = this.plugin.settings;
    const settings: Record<string, unknown> = {
      enable: !!s.enable,
      fbpixel_pixelId: (s.fbpixel_pixelId ?? '').trim(),
      // Public token from Meta's meta-tag verification method; the storefront
      // renders it as <meta name="facebook-domain-verification">.
      fbpixel_domainVerification: (s.fbpixel_domainVerification ?? '').trim(),
    };
    if (this.shouldSendSecret('fbpixel_accessToken') && (s.fbpixel_accessToken ?? '').trim()) {
      settings['fbpixel_accessToken'] = (s.fbpixel_accessToken ?? '').trim();
    }
    return { ...this.basePayload(), settings };
  }

  save(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    void this.persist(this.buildPayload());
  }
}
