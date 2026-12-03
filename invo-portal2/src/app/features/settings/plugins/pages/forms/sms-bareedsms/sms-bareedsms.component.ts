import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

const ALPHA_ID = /^[A-Za-z0-9]{3,11}$/;
const E164 = /^\+?[0-9]{6,20}$/;

/** SMS via BareedSMS — username + password (secret) + optional sender ID. */
@Component({
  selector: 'app-plugin-sms-bareedsms',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './sms-bareedsms.component.html',
})
export class SmsBareedsmsComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'Sms BareedSMS';
  protected titleKey = 'PLUGINS.SMS.BAREED_TITLE';

  errors: { username?: boolean; senderId?: boolean } = {};

  ngOnInit(): void { void this.init(['bareedsms_password']); }

  onChange(): void { this.markDirty(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const s = this.plugin.settings;
    const sender = (s.bareedsms_senderId ?? '').trim();
    this.errors = {
      username: !(s.bareedsms_username ?? '').trim(),
      senderId: !!sender && !(ALPHA_ID.test(sender) || E164.test(sender)),
    };
    return !this.errors.username && !this.errors.senderId;
  }

  save(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    const s = this.plugin.settings;
    const settings: Record<string, unknown> = {
      enable: !!s.enable,
      bareedsms_username: (s.bareedsms_username ?? '').trim(),
      bareedsms_senderId: (s.bareedsms_senderId ?? '').trim(),
    };
    if (this.shouldSendSecret('bareedsms_password')) settings['bareedsms_password'] = (s.bareedsms_password ?? '').trim();
    void this.persist({ ...this.basePayload(), settings });
  }
}
