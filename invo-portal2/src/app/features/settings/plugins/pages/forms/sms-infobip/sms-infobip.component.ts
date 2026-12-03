import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

const INFOBIP_URL = /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.infobip\.com(\/.*)?$/i;
const ALPHA_ID = /^[A-Za-z0-9]{3,11}$/;
const E164 = /^\+?[0-9]{6,20}$/;

/** SMS via Infobip — base URL + API key (secret) + sender (alphanumeric
 *  ID or phone). */
@Component({
  selector: 'app-plugin-sms-infobip',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './sms-infobip.component.html',
})
export class SmsInfobipComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'Sms Infobip';
  protected titleKey = 'PLUGINS.SMS.INFOBIP_TITLE';

  errors: { baseUrl?: boolean; sender?: boolean } = {};

  ngOnInit(): void { void this.init(['infobip_apiKey']); }

  onChange(): void { this.markDirty(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const s = this.plugin.settings;
    const sender = (s.infobip_sender ?? '').trim();
    this.errors = {
      baseUrl: !INFOBIP_URL.test((s.infobip_baseUrl ?? '').trim()),
      sender:  !(ALPHA_ID.test(sender) || E164.test(sender)),
    };
    return !this.errors.baseUrl && !this.errors.sender;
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
}
