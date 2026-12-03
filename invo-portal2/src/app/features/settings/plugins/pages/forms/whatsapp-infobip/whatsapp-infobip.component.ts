import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { WhatsappTemplatesPanelComponent } from '../../../components/whatsapp-templates-panel/whatsapp-templates-panel.component';
import { PluginFormBase } from '../utils/plugin-form.base';

const INFOBIP_URL = /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.infobip\.com(\/.*)?$/i;
const E164 = /^\+?[0-9]{6,20}$/;

/** WhatsApp via Infobip — base URL + API key (secret) + sender. */
@Component({
  selector: 'app-plugin-whatsapp-infobip',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule,
    PluginFormShellComponent, WhatsappTemplatesPanelComponent,
  ],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './whatsapp-infobip.component.html',
})
export class WhatsappInfobipComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'Whatsapp Infobip';
  protected titleKey = 'PLUGINS.WHATSAPP.INFOBIP_TITLE';

  errors: { baseUrl?: boolean; sender?: boolean } = {};

  /**
   * Persisted "saved AND enabled" state — the templates panel only reveals
   * its lists once this is true. Read from `plugin` on every check (not a
   * signal) since `init()`/`afterSave()` mutate `plugin` directly and this
   * component runs default (non-OnPush) change detection.
   */
  get savedEnabled(): boolean {
    return !!(this.plugin.id && this.plugin.settings.enable);
  }

  ngOnInit(): void { void this.init(['infobip_apiKey']); }

  onChange(): void { this.markDirty(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const s = this.plugin.settings;
    this.errors = {
      baseUrl: !INFOBIP_URL.test((s.infobip_baseUrl ?? '').trim()),
      sender:  !E164.test((s.infobip_sender ?? '').trim()),
    };
    return !this.errors.baseUrl && !this.errors.sender;
  }

  /** Whether the Enable toggle may be switched on — all required fields
   *  must be present first. (API key is only required when creating; on
   *  edit the stored one is kept.) Turning the toggle OFF is always allowed. */
  get canEnable(): boolean {
    const s = this.plugin.settings;
    const baseUrl = (s.infobip_baseUrl ?? '').trim();
    const sender  = (s.infobip_sender ?? '').trim();
    const apiKey  = (s.infobip_apiKey ?? '').trim();
    return !!baseUrl && !!sender && (!this.isNew || !!apiKey);
  }

  save(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    const s = this.plugin.settings;
    const settings: Record<string, unknown> = {
      enable: !!s.enable,
      infobip_baseUrl: (s.infobip_baseUrl ?? '').trim(),
      infobip_sender:  (s.infobip_sender ?? '').trim(),
    };
    if (this.shouldSendSecret('infobip_apiKey')) settings['infobip_apiKey'] = (s.infobip_apiKey ?? '').trim();
    void this.persist({ ...this.basePayload(), settings });
  }

  /** Stay on the form after saving (rather than navigating back to the
   *  list) so the templates panel can reveal itself in place once the
   *  plugin is confirmed saved+enabled. Blank the just-saved secret and
   *  clear its dirty flag so the field falls back to the masked/kept state. */
  protected override afterSave(): void {
    this.plugin.settings.infobip_apiKey = '';
    this.clearSecretDirty('infobip_apiKey');
    this.submitted.set(false);
  }
}
