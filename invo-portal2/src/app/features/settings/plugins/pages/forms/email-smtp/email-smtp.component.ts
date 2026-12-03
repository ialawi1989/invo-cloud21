import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email via SMTP — host, port, SSL, username (email), password
 *  (secret) and from address. SSL toggles a sensible port preset. */
@Component({
  selector: 'app-plugin-email-smtp',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './email-smtp.component.html',
})
export class EmailSmtpComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'Email SMTP';
  protected titleKey = 'PLUGINS.SMTP.TITLE';

  errors: { host?: boolean; port?: boolean; user?: boolean; from?: boolean } = {};

  async ngOnInit(): Promise<void> {
    await this.init(['smtp_password']);
    if (this.plugin.settings.smtp_port == null) this.plugin.settings.smtp_port = 587;
    if (this.plugin.settings.smtp_secure == null) this.plugin.settings.smtp_secure = false;
  }

  onChange(): void { this.markDirty(); if (this.submitted()) this.validate(); }

  /** SSL on → port 465; off → 587 (user may override afterward). */
  onSecureToggle(): void {
    this.plugin.settings.smtp_port = this.plugin.settings.smtp_secure ? 465 : 587;
    this.onChange();
  }

  private validate(): boolean {
    const s = this.plugin.settings;
    const port = Number(s.smtp_port);
    this.errors = {
      host: !(s.smtp_host ?? '').trim(),
      port: !Number.isInteger(port) || port < 1 || port > 65535,
      user: !EMAIL.test((s.smtp_user ?? '').trim()),
      from: !EMAIL.test((s.smtp_from ?? '').trim()),
    };
    return !this.errors.host && !this.errors.port && !this.errors.user && !this.errors.from;
  }

  save(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    const s = this.plugin.settings;
    const settings: Record<string, unknown> = {
      enable: !!s.enable,
      smtp_host: (s.smtp_host ?? '').trim(),
      smtp_port: Number(s.smtp_port),
      smtp_secure: !!s.smtp_secure,
      smtp_user: (s.smtp_user ?? '').trim(),
      smtp_from: (s.smtp_from ?? '').trim(),
    };
    if (this.shouldSendSecret('smtp_password')) settings['smtp_password'] = (s.smtp_password ?? '').trim();
    void this.persist({ ...this.basePayload(), settings });
  }
}
